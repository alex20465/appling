import type { ExprData, GraphNode } from '@appling/model';

export interface PythonScope {
    node(qn: string): GraphNode | undefined;
    /** The instance expression, such as `self`; undefined at class level. */
    self?: string;
    vars?: Set<string>;
    /** The variable holding the current actor, a Django user; undefined where there is none. */
    actor?: string;
    imports: Set<string>;
}

const OPERATORS: Record<string, string> = { '&&': 'and', '||': 'or' };
const LOOKUPS: Record<string, string> = { '==': '', '<': '__lt', '<=': '__lte', '>': '__gt', '>=': '__gte' };
const FLIPPED: Record<string, string> = { '<': '>', '<=': '>=', '>': '<', '>=': '<=', '==': '==', '!=': '!=' };
const ALL_ROWS = 'models.Q(pk__isnull=False)';
const NO_ROWS = 'models.Q(pk__in=[])';
const DURATION_UNITS: Record<string, string> = { d: 'days', h: 'hours', m: 'minutes', s: 'seconds', ms: 'milliseconds' };

/** Translates an expression to Python, or returns undefined when it uses something without a Python counterpart, such as `actor`. */
export function python(expr: ExprData, scope: PythonScope): string | undefined {
    const sub = (e: ExprData) => python(e, scope);
    switch (expr.$type) {
        case 'StringExpr': return JSON.stringify(expr.value);
        case 'NumberExpr': return String(expr.value);
        case 'BoolExpr': return String(expr.value) === 'true' ? 'True' : 'False';
        case 'NullExpr': return 'None';
        case 'ListExpr': return joined((expr.items ?? []).map(sub), items => `[${items.join(', ')}]`);
        case 'UnaryExpr': {
            const operand = sub(expr.operand!);
            return operand && (expr.op === '!' ? `not ${wrap(operand)}` : `-${wrap(operand)}`);
        }
        case 'BinaryExpr': {
            const [left, right] = [sub(expr.left!), sub(expr.right!)];
            if (right === 'None' && (expr.op === '==' || expr.op === '!=')) return left && `${wrap(left)} ${expr.op === '==' ? 'is' : 'is not'} None`;
            return left && right && `${wrap(left)} ${OPERATORS[expr.op!] ?? expr.op} ${wrap(right)}`;
        }
        case 'IndexExpr': {
            const [receiver, index] = [sub(expr.receiver!), sub(expr.index!)];
            return receiver && index && `${receiver}[${index}]`;
        }
        case 'NameExpr': return expr.call ? call(expr, scope) : name(expr, scope);
        case 'MemberExpr': return expr.call ? method(expr, scope) : member(expr, scope);
    }
}

/**
 * Translates a condition over stored fields of one model to a `models.Q`, or undefined. With a scope,
 * values may also be expressions that do not depend on the row, such as `now - duration("720h")`.
 */
export function q(expr: ExprData, stored: Set<string>, node: (qn: string) => GraphNode | undefined, scope?: PythonScope): string | undefined {
    const row = rowQ(expr, stored, node, scope);
    if (row || !scope) return row;
    // A condition that reads no field of the row, such as `since == null` over a query input, is all rows or none.
    const constant = python(expr, { ...scope, self: undefined });
    return constant && `${ALL_ROWS} if ${constant} else ${NO_ROWS}`;
}

function rowQ(expr: ExprData, stored: Set<string>, node: (qn: string) => GraphNode | undefined, scope?: PythonScope): string | undefined {
    // the actor as a value is its key, so an anonymous user matches no row instead of failing the lookup
    const literal = (e: ExprData) => literalOf(e, node) ?? (scope?.actor && isActor(e) ? `getattr(${scope.actor}, "pk", None)` : scope && python(e, { ...scope, self: undefined }));
    /**
     * A stored field of the row, or in a filter (with a scope) a path through references to one: `list.owner` is
     * `list__owner`. Without a scope the Q is a check constraint, which cannot follow references.
     */
    const field = (e: ExprData | undefined): string | undefined => {
        if (!e || e.call || !e.target) return undefined;
        if (e.$type === 'NameExpr') return stored.has(e.target) ? e.name : undefined;
        if (!scope) return undefined;
        const target = node(e.target);
        const receiver = e.$type === 'MemberExpr' ? field(e.receiver) : undefined;
        const stays = target?.kind === 'Field' && node(parentOf(target.qn))?.kind === 'Entity' && !target.data.derived && !(target.data.type as { many?: boolean }).many;
        return receiver && stays ? `${receiver}__${e.member}` : undefined;
    };
    if (expr.$type === 'BinaryExpr' && (expr.op === '&&' || expr.op === '||')) {
        // A side that reads no field of the row, such as `since == null`, decides in Python first, so the other side
        // is only built when it matters: `placed_at >= since` as a lookup fails while since is None.
        const fixed = (e: ExprData) => scope && python(e, { ...scope, self: undefined });
        const [leftFixed, rightFixed] = [fixed(expr.left!), fixed(expr.right!)];
        if ((leftFixed === undefined) !== (rightFixed === undefined)) {
            const rest = q(leftFixed === undefined ? expr.left! : expr.right!, stored, node, scope);
            const decided = leftFixed ?? rightFixed;
            const other = rest?.includes(' if ') ? `(${rest})` : rest;
            return other && (expr.op === '||' ? `${ALL_ROWS} if ${decided} else ${other}` : `${other} if ${decided} else ${NO_ROWS}`);
        }
        const [left, right] = [q(expr.left!, stored, node, scope), q(expr.right!, stored, node, scope)];
        return left && right && `(${left}) ${expr.op === '&&' ? '&' : '|'} (${right})`;
    }
    if (expr.$type === 'UnaryExpr' && expr.op === '!') {
        const operand = q(expr.operand!, stored, node, scope);
        return operand && `~(${operand})`;
    }
    if (expr.$type === 'NameExpr' && expr.call && expr.name === 'has' && field(expr.args?.[0])) return `models.Q(${field(expr.args![0])}__isnull=False)`;
    if (field(expr) && (node(expr.target!)?.data.type as { primitive?: string }).primitive === 'Bool') return `models.Q(${field(expr)}=True)`;
    if (expr.$type !== 'BinaryExpr') return undefined;
    if (expr.op === 'in') {
        const values = expr.right?.$type === 'ListExpr' ? joined(expr.right.items!.map(literal), v => v.join(', ')) : undefined;
        return field(expr.left) && values !== undefined ? `models.Q(${field(expr.left)}__in=[${values}])` : undefined;
    }
    const [name, other, op] = field(expr.left) ? [field(expr.left)!, expr.right!, expr.op!] : field(expr.right) ? [field(expr.right)!, expr.left!, FLIPPED[expr.op!]] : [];
    if (!name || !op || !other) return undefined;
    const value = field(other) ? `models.F(${JSON.stringify(field(other))})` : literal(other);
    if (value === undefined) return undefined;
    if (value === 'None' && (op === '==' || op === '!=')) return `models.Q(${name}__isnull=${op === '==' ? 'True' : 'False'})`;
    if (op === '!=') return `~models.Q(${name}=${value})`;
    return op in LOOKUPS ? `models.Q(${name}${LOOKUPS[op]}=${value})` : undefined;
}

/** Whether an expression is the bare name `actor`. */
function isActor(expr: ExprData): boolean {
    return expr.$type === 'NameExpr' && expr.name === 'actor' && !expr.target && !expr.call;
}

/** Whether an expression reads the current actor anywhere. */
export function readsActor(expr: ExprData | undefined): boolean {
    if (!expr) return false;
    return isActor(expr) || [expr.left, expr.right, expr.operand, expr.receiver, expr.index, ...(expr.args ?? []), ...(expr.items ?? [])].some(readsActor);
}

/** A constant for a database lookup; enum values are stored as their name. */
function literalOf(expr: ExprData, node: (qn: string) => GraphNode | undefined): string | undefined {
    if (expr.$type === 'NameExpr' && !expr.call && expr.target && node(expr.target)?.kind === 'EnumLiteral') return JSON.stringify(expr.name);
    return ['StringExpr', 'NumberExpr', 'BoolExpr', 'NullExpr'].includes(expr.$type) ? python(expr, { node: () => undefined, imports: new Set() }) : undefined;
}

function name(expr: ExprData, scope: PythonScope): string | undefined {
    const id = expr.name!;
    if (scope.vars?.has(id)) return id;
    if (id === 'this' && !expr.target) return scope.self;
    if (id === 'actor' && !expr.target) return scope.actor;
    if (id === 'now' && !expr.target) {
        scope.imports.add('from django.utils import timezone');
        return 'timezone.now()';
    }
    const target = expr.target ? scope.node(expr.target) : undefined;
    if (target?.kind === 'Field' && scope.node(parentOf(target.qn))?.kind === 'Entity') return scope.self && `${scope.self}.${id}${related(target, scope)}`;
    if (target?.kind === 'Param') return id;
    if (target?.kind === 'Tenant') {
        scope.imports.add(`from ${appOf(target.module)}.tenants import ${tenantGetter(target)}`);
        return `${tenantGetter(target)}()`;
    }
    if (target?.kind === 'EnumLiteral') {
        const enumQn = parentOf(target.qn);
        const enumNode = scope.node(enumQn)!;
        scope.imports.add(`from ${appOf(enumNode.module)}.enums import ${lastOf(enumQn)}`);
        return `${lastOf(enumQn)}.${constantOf(id)}`;
    }
    return undefined;
}

function member(expr: ExprData, scope: PythonScope): string | undefined {
    const receiver = python(expr.receiver!, scope);
    const target = expr.target ? scope.node(expr.target) : undefined;
    if (!receiver || target?.kind !== 'Field') return undefined;
    const owner = scope.node(parentOf(target.qn))?.kind;
    if (owner === 'ValueType') {
        const item = `${receiver}[${JSON.stringify(expr.member)}]`;
        if (!['Decimal', 'Money'].includes((target.data.type as { primitive?: string }).primitive ?? '')) return item;
        scope.imports.add('from decimal import Decimal');
        return `Decimal(${item})`;
    }
    if (owner !== 'Entity' && owner !== 'Actor') return undefined;
    // an anonymous user has no fields: they read as None, so a condition on the actor fails instead of raising
    if (receiver === scope.actor) return `getattr(${receiver}, ${JSON.stringify(expr.member)}, None)${related(target, scope)}`;
    return `${receiver}.${expr.member}${related(target, scope)}`;
}

/** `.all()` for a list of entities, a `ManyToManyField` whose manager is neither iterable nor sized. */
function related(field: GraphNode, scope: PythonScope): string {
    const type = field.data.type as { many?: boolean, decl?: string };
    return type.many && type.decl && scope.node(type.decl)?.kind === 'Entity' ? '.all()' : '';
}

function call(expr: ExprData, scope: PythonScope): string | undefined {
    const [arg] = expr.args ?? [];
    if (expr.name === 'duration') return arg?.$type === 'StringExpr' ? duration(String(arg.value), scope) : undefined;
    const value = arg && python(arg, scope);
    if (!value) return undefined;
    switch (expr.name) {
        case 'sum':
        case 'min':
        case 'max': return `${expr.name}(${value})`;
        case 'size': return `len(${value})`;
        case 'has': return `${wrap(value)} is not None`;
        // a FileField takes the file's name, and its value compares equal to that name
        case 'file': return value;
    }
    return undefined;
}

function method(expr: ExprData, scope: PythonScope): string | undefined {
    const receiver = python(expr.receiver!, scope);
    if (!receiver) return undefined;
    const args = expr.args ?? [];
    if (expr.member === 'is' && receiver === scope.actor) {
        const role = args[0]?.target ? scope.node(args[0].target) : undefined;
        if (role?.kind !== 'Role' && role?.kind !== 'Actor') return undefined;
        scope.imports.add(`from ${appOf(role.module)}.${role.kind === 'Role' ? 'roles' : 'actors'} import ${rolePredicate(role)}`);
        return `${rolePredicate(role)}(${receiver})`;
    }
    if (['map', 'filter', 'exists', 'all'].includes(expr.member!)) {
        const variable = args[0].name!;
        const body = python(args[1], { ...scope, vars: new Set([...(scope.vars ?? []), variable]) });
        if (!body) return undefined;
        switch (expr.member) {
            case 'map': return `[${body} for ${variable} in ${receiver}]`;
            case 'filter': return `[${variable} for ${variable} in ${receiver} if ${body}]`;
            case 'exists': return `any(${body} for ${variable} in ${receiver})`;
            default: return `all(${body} for ${variable} in ${receiver})`;
        }
    }
    if (expr.member === 'size') return `len(${receiver})`;
    const arg = args[0] && python(args[0], scope);
    if (!arg) return undefined;
    switch (expr.member) {
        case 'contains': return `${wrap(arg)} in ${wrap(receiver)}`;
        case 'startsWith': return `${receiver}.startswith(${arg})`;
        case 'endsWith': return `${receiver}.endswith(${arg})`;
        case 'matches':
            scope.imports.add('import re');
            return `re.search(${arg}, ${receiver}) is not None`;
    }
    return undefined;
}

/** `720h`, `1h30m`, `2d` in the style of Go and CEL durations. */
function duration(text: string, scope: PythonScope): string | undefined {
    const parts = [...text.matchAll(/(\d+(?:\.\d+)?)(ms|d|h|m|s)/g)];
    if (!parts.length || parts.map(p => p[0]).join('') !== text) return undefined;
    scope.imports.add('from datetime import timedelta');
    return `timedelta(${parts.map(([, amount, unit]) => `${DURATION_UNITS[unit]}=${amount}`).join(', ')})`;
}

/** Parenthesizes code unless it is one operand already: a name, a literal, or calls, indexes and attributes of one. */
export function wrap(code: string): string {
    if (/^"(?:[^"\\]|\\.)*"$/.test(code)) return code;
    let i = /^[\w.]+/.exec(code)?.[0].length ?? 0;
    if (!i) return `(${code})`;
    while (i < code.length) {
        const attribute = /^\.\w+/.exec(code.slice(i));
        if (attribute) {
            i += attribute[0].length;
            continue;
        }
        if (code[i] !== '(' && code[i] !== '[') return `(${code})`;
        const end = closing(code, i);
        if (end < 0) return `(${code})`;
        i = end + 1;
    }
    return code;
}

/** The index of the bracket that closes the one at `start`, skipping string literals; -1 when there is none. */
function closing(code: string, start: number): number {
    let depth = 0;
    for (let i = start; i < code.length; i++) {
        const c = code[i];
        if (c === '"') {
            for (i++; i < code.length && code[i] !== '"'; i++) if (code[i] === '\\') i++;
        } else if (c === '(' || c === '[') {
            depth++;
        } else if (c === ')' || c === ']') {
            if (--depth === 0) return i;
        }
    }
    return -1;
}

function joined(parts: (string | undefined)[], combine: (parts: string[]) => string): string | undefined {
    return parts.every(p => p !== undefined) ? combine(parts as string[]) : undefined;
}

export function parentOf(qn: string): string {
    return qn.slice(0, qn.lastIndexOf('.'));
}

export function lastOf(qn: string): string {
    return qn.slice(qn.lastIndexOf('.') + 1);
}

export function appOf(module: string): string {
    return module.replaceAll('.', '_');
}

export function constantOf(name: string): string {
    return name.toUpperCase();
}

/** The django-rules predicate of a role or an actor, such as `is_operator`. */
export function rolePredicate(role: GraphNode): string {
    return `is_${snake(lastOf(role.qn))}`;
}

/** The function that returns the current tenant, such as `current_company`. */
export function tenantGetter(tenant: GraphNode): string {
    return `current_${snake(lastOf(tenant.qn))}`;
}

/** The function that applies a machine's transitions on an event, such as `order_flow_on_payment_received`. */
export function eventTransitionName(machine: GraphNode, event: GraphNode): string {
    return `${snake(lastOf(machine.qn))}_on_${snake(lastOf(event.qn))}`;
}

export function snake(name: string): string {
    return name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}
