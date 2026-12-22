import type { CommandStep, MapContext, Step } from '@appling/codegen';
import type { ExprData, GraphNode, TypeData } from '@appling/model';
import { ashExpr, lastOf } from './elixir.js';

export const TYPES: Record<string, string> = {
    String: 'string', Text: 'string', Int: 'integer', Decimal: 'decimal', Money: 'decimal', Bool: 'boolean',
    Date: 'date', DateTime: 'utc_datetime_usec', Duration: 'duration', File: 'string', Uuid: 'uuid'
};

export function attributeType(type: TypeData, context: MapContext, asCode = false): string {
    if (type.primitive) return asCode ? `:${TYPES[type.primitive]}` : TYPES[type.primitive];
    return typeModule(context.node(type.decl!)!, context);
}

/** The Ash type of an action argument; an input that names a record of an entity takes its id. */
export function argumentType(type: TypeData, context: MapContext): string {
    const base = type.decl && context.node(type.decl)?.kind === 'Entity' ? ':uuid' : attributeType(type, context, true);
    return type.many ? `{:array, ${base}}` : base;
}

export function relationTarget(field: GraphNode, context: MapContext): GraphNode | undefined {
    const decl = (field.data.type as TypeData | undefined)?.decl;
    const target = decl ? context.node(decl) : undefined;
    return target?.kind === 'Entity' ? target : undefined;
}

export function fieldsOf(node: GraphNode, context: MapContext): GraphNode[] {
    return context.children(node.qn).filter(f => f.kind === 'Field');
}

export function app(context: MapContext): string {
    return context.name.toLowerCase().replace(/[^a-z0-9_]/g, '_');
}

export function moduleName(moduleQn: string, context: MapContext): string {
    return [app(context), ...moduleQn.split('.')].map(pascal).join('.');
}

export function typeModule(node: GraphNode, context: MapContext): string {
    return `${moduleName(node.module, context)}.${lastOf(node.qn)}`;
}

export function fileOf(node: GraphNode, context: MapContext): string {
    return ['lib', app(context), ...node.module.split('.').map(snake), `${snake(lastOf(node.qn))}.ex`].join('/');
}

/** The file of the domain of a model module, `<App>.<Module>`. */
export function domainFile(module: string, context: MapContext): string {
    return ['lib', app(context), ...module.split('.').map(snake)].join('/') + '.ex';
}

export function pascal(name: string): string {
    return name.split('_').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('');
}

export function snake(name: string): string {
    return name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

/** The lines of a rendered template, for a DSL section; none when it renders nothing. */
export function sectionLines(context: MapContext, template: string, data: object): string[] {
    const text = context.render(template, data);
    return text ? text.split('\n') : [];
}

export function mix(args: string[]): CommandStep {
    return { kind: 'command', run: ['mix', ...args, '--yes'] };
}

export function task(what: string): Step {
    return { kind: 'task', what };
}

/** A registry task the model leaves to the code by design (`docs/concept.md` section 8): it does not lower the coverage. */
export function leftToCode(what: string): Step {
    return { kind: 'task', what, leftToCode: true };
}

export function children(node: GraphNode, context: MapContext, kind?: string): GraphNode[] {
    return context.children(node.qn).filter(c => !kind || c.kind === kind);
}

/** The attributes of a resource that are stored columns, not calculations or relationships. */
export function storedAttributes(entity: GraphNode, context: MapContext): Set<string> {
    return new Set(fieldsOf(entity, context).filter(f => !f.data.derived && !relationTarget(f, context)).map(f => f.qn));
}

/** Patches a generated module after every resource and relationship exists, so expressions may follow relationships. */
export function patch(file: string, write: (existing: string) => string): Step {
    return { kind: 'template', file, write: existing => write(existing!), phase: 2 };
}

/**
 * The calculation for a derived field, or undefined when Ash expressions cannot say it. It is private unless a field
 * policy names it: Ash field policies take only public attributes and calculations.
 */
export function calculation(field: GraphNode, context: MapContext): string | undefined {
    const type = field.data.type as TypeData;
    const body = field.data.derived && !type.many && ashExpr(field.data.derived as ExprData, context.node);
    return body ? `calculate :${lastOf(field.qn)}, ${attributeType(type, context, true)}, expr(${body})${fieldPolicyOf(field, context) ? ', public?: true' : ''}` : undefined;
}

/** The first policy that guards reads of a field (`policy read fields ...`), if any. */
export function fieldPolicyOf(field: GraphNode, context: MapContext): GraphNode | undefined {
    return context.graph.nodes.find(p => p.kind === 'Policy' && ((p.data.fields ?? []) as string[]).includes(field.qn)
        && (!((p.data.operations ?? []) as string[]).length || ((p.data.operations ?? []) as string[]).includes('read')));
}
