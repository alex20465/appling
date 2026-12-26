import { AstUtils, isAstNode, isReference, type AstNode, type Reference, type ReferenceInfo } from 'langium';
import {
    ExpressionTyper, LAYER_OF, doesTargets, effectEntity, isCreateEffect, isDeleteEffect, isEntity, isForEffect, isNameExpr, isUpdateEffect, isUseCase, isEnumLiteral, isExport, isExpr, isMemberExpr, show, isEmitEffect, isEndpoint, isInvariant, isPolicy, isSetEffect, isTransition, modulePath, print,
    type ApplingServices, type Entity, type Expr, type Layer, type Model, type Module
} from '@appling/lang';

import { subAnchors, type GraphAnchor } from './anchors.js';

export type Level = 'out' | 'medium' | 'in';

export interface GraphNode {
    qn: string;
    kind: string;
    layer: Layer;
    level: Level;
    module: string;
    /** Properties for display: scalars, plus nested parts such as types and expressions as canonical text. */
    props: Record<string, unknown>;
    /** The same properties for tools: references as qualified names, nested parts as objects with `$type`, expressions with their `type` and `target`. */
    data: Record<string, unknown>;
}

/** An expression inside `GraphNode.data`: its AST properties, its type and, for names, the element it stands for. */
export interface ExprData {
    $type: 'BinaryExpr' | 'UnaryExpr' | 'NameExpr' | 'MemberExpr' | 'IndexExpr' | 'ListExpr' | 'StringExpr' | 'NumberExpr' | 'BoolExpr' | 'NullExpr';
    type: string;
    target?: string;
    op?: string;
    left?: ExprData;
    right?: ExprData;
    operand?: ExprData;
    name?: string;
    member?: string;
    receiver?: ExprData;
    call?: boolean;
    args?: ExprData[];
    index?: ExprData;
    items?: ExprData[];
    value?: string | number | boolean;
}

/** A type inside `GraphNode.data`; `decl` is the qualified name of an enum, value type or entity. */
export interface TypeData {
    $type: 'TypeRef';
    primitive?: string;
    decl?: string;
    many?: boolean;
    optional?: boolean;
}

export interface GraphEdge {
    from: string;
    to: string;
    kind: string;
}

export interface Graph {
    nodes: GraphNode[];
    edges: GraphEdge[];
    /**
     * Declaring lines that are not elements (use case steps and their handlers, `requires`, page components, navigation
     * items, messages) by their sub-anchor address (`anchors.ts`), so they can carry code references. Absent when none.
     */
    anchors?: GraphAnchor[];
}

export interface Dependency {
    from: string;
    to: string;
    count: number;
}

/** Element kinds that become graph nodes. Everything else folds into the props of the nearest element. */
const NAMED = new Set([
    'Module', 'Role', 'Actor', 'Tenant', 'Enum', 'EnumLiteral', 'ValueType', 'Entity', 'Field', 'Event', 'Action',
    'Param', 'ErrorDecl', 'Machine', 'Job', 'Query', 'Projection', 'ProjectionField', 'External', 'ExternalKey', 'ExternalOperation',
    'UseCase', 'Interface', 'Page', 'Navigation', 'Flow', 'Messages', 'Migration', 'Scenario', 'Layout'
]);

/** The key of an unnamed element, derived from its content (concept.md section 4). Undefined for other nodes. */
function keyOf(node: AstNode): string | undefined {
    if (isInvariant(node)) return `invariant[${JSON.stringify(node.label)}]`;
    if (isPolicy(node)) {
        const fields = node.fields.length ? `fields ${node.fields.map(refText).join(',')}` : '';
        return `policy[${[node.operations.join(','), fields].filter(Boolean).join(' ')}]`;
    }
    if (isTransition(node)) return `transition[${node.from.join(',')}->${node.to}]`;
    if (isEndpoint(node)) return `endpoint[${node.verb} ${node.path}]`;
    if (isSetEffect(node)) return `effect[set ${refText(node.field)}]`;
    if (isCreateEffect(node)) return `effect[create ${refText(node.entity)}]`;
    if (isEmitEffect(node)) return `effect[emit ${refText(node.event)}]`;
    if (isForEffect(node)) return `effect[for ${node.variable}]`;
    if (isUpdateEffect(node)) return `effect[update ${lastSegment(node.target)}]`;
    if (isDeleteEffect(node)) return `effect[delete ${node.self ? 'self' : lastSegment(node.target)}]`;
    return undefined;
}

export function isElement(node: AstNode): boolean {
    return NAMED.has(node.$type) || keyOf(node) !== undefined;
}

/**
 * Builds the graph of resolved models. Node and edge order follows the documents. Names used inside
 * expressions become `uses` edges from the element that owns the expression.
 */
export function buildGraph(models: Model[], services: ApplingServices): Graph {
    const qns = qualifiedNames(models);
    const typer = new ExpressionTyper(services);
    models.forEach(m => typer.checkModel(m));
    const byNode = new Map<AstNode, GraphNode>();
    for (const [node, qn] of qns) {
        const parent = byNode.get(parentElement(node, qns)!);
        const isModule = node.$type === 'Module';
        const topLevel = parent?.kind === 'Module';
        byNode.set(node, {
            qn,
            kind: node.$type,
            layer: isModule ? 'cross' : topLevel ? LAYER_OF[node.$type] : parent!.layer,
            level: isModule || node.$type === 'UseCase' ? 'out' : topLevel ? 'medium' : 'in',
            module: isModule ? (parent?.qn ?? '') : topLevel ? parent!.qn : parent!.module,
            props: props(node),
            data: data(node, qns, typer)
        });
    }
    const nodes = [...byNode.values()];
    const startedBy: { policy: string, useCase: string, by: string[] }[] = [];
    // Who starts a use case is also its permission: `by A, B` stands as the policy `actor.is(A) || actor.is(B)`.
    for (const [node, qn] of qns) {
        if (!isUseCase(node)) continue;
        const by = node.by.map(b => b.ref && qns.get(b.ref)).filter(b => b !== undefined);
        if (!by.length) continue;
        const useCase = byNode.get(node)!;
        const is = (target: string): ExprData => ({
            $type: 'MemberExpr', receiver: { $type: 'NameExpr', name: 'actor', type: 'actor' }, member: 'is', call: true,
            args: [{ $type: 'NameExpr', name: target.slice(target.lastIndexOf('.') + 1), type: 'unknown', target }], type: 'Bool'
        });
        const condition = by.map(is).reduce((left, right) => ({ $type: 'BinaryExpr', op: '||', left, right, type: 'Bool' }));
        const text = node.by.map(b => `actor.is(${b.$refText})`).join(' || ');
        nodes.push({ qn: `${qn}.policy[by]`, kind: 'Policy', layer: useCase.layer, level: 'in', module: useCase.module, props: { condition: text }, data: { condition } });
        startedBy.push({ policy: `${qn}.policy[by]`, useCase: qn, by });
    }

    const edges: GraphEdge[] = [];
    const seen = new Set<string>();
    const add = (edge: GraphEdge) => {
        const key = `${edge.from} ${edge.kind} ${edge.to}`;
        if (!seen.has(key)) {
            seen.add(key);
            edges.push(edge);
        }
    };
    for (const [node, qn] of qns) {
        for (const child of elementsBelow(node)) add({ from: qn, to: qns.get(child)!, kind: 'contains' });
        for (const ref of referencesOf(node)) {
            if (isExport(ref.container)) continue;
            const referenced = AstUtils.getReferenceNodes(ref.reference)[0];
            const target = referenced && qns.get(referenced);
            if (target) add({ from: qn, to: target, kind: ref.property === 'decl' ? 'type' : ref.property });
        }
    }
    for (const { policy, useCase, by } of startedBy) {
        add({ from: useCase, to: policy, kind: 'contains' });
        for (const to of by) add({ from: policy, to, kind: 'uses' });
    }
    // `@Name` in a `describe` or annotation text uses the element it names.
    for (const [node, qn] of qns) {
        for (const { target } of doesTargets(node, services)) {
            const to = target && qns.get(target);
            if (to) add({ from: qn, to, kind: 'uses' });
        }
    }
    for (const [expr, target] of typer.targets) {
        const owner = parentElement(expr, qns);
        for (const each of typer.candidates.get(expr) ?? [target]) {
            const to = qns.get(each);
            if (owner && to) add({ from: qns.get(owner)!, to, kind: 'uses' });
        }
    }
    const anchors = subAnchors(qns).map(({ address, owner, kind }): GraphAnchor => ({ address, owner, kind }));
    // the qualified name is the identity: of elements declared twice, such as in two versions of a module, the last one stands
    const unique = [...new Map(nodes.map(n => [n.qn, n])).values()];
    return anchors.length ? { nodes: unique, edges, anchors } : { nodes: unique, edges };
}

/** The qualified name of every element, in document order. */
export function qualifiedNames(models: Model[]): Map<AstNode, string> {
    const qns = new Map<AstNode, string>();
    const visit = (node: AstNode, parent: string, siblings: Map<string, number>): void => {
        const qn = node.$type === 'Module' ? modulePath(node as Module) : `${parent}.${localName(node, siblings)}`;
        qns.set(node, qn);
        const children = new Map<string, number>();
        for (const child of elementsBelow(node)) visit(child, qn, children);
    };
    for (const model of models) {
        for (const module of model.modules) visit(module, '', new Map());
    }
    return qns;
}

/** The nearest element that contains a node. */
export function parentElement(node: AstNode, qns: Map<AstNode, string>): AstNode | undefined {
    let current = node.$container;
    while (current && !qns.has(current)) current = current.$container;
    return current;
}

/** Module to module dependencies, aggregated from every edge that crosses a module boundary. */
export function dependencies(graph: Graph): Dependency[] {
    const moduleOf = new Map(graph.nodes.map(n => [n.qn, n.kind === 'Module' ? n.qn : n.module]));
    const counts = new Map<string, Dependency>();
    for (const edge of graph.edges.filter(e => e.kind !== 'contains')) {
        const from = moduleOf.get(edge.from)!;
        const to = moduleOf.get(edge.to)!;
        if (from === to) continue;
        const dependency = counts.get(`${from} ${to}`) ?? { from, to, count: 0 };
        dependency.count++;
        counts.set(`${from} ${to}`, dependency);
    }
    return [...counts.values()];
}

function localName(node: AstNode, siblings: Map<string, number>): string {
    if (NAMED.has(node.$type)) return (node as AstNode & { name: string }).name;
    const key = keyOf(node)!;
    const count = (siblings.get(key) ?? 0) + 1;
    siblings.set(key, count);
    return count === 1 ? key : `${key}#${count}`;
}

/** The nearest elements below a node, looking through non element nodes such as preconditions. */
function* elementsBelow(node: AstNode): Generator<AstNode> {
    for (const child of AstUtils.streamContents(node)) {
        if (isElement(child)) yield child;
        else yield* elementsBelow(child);
    }
}

/** References made by a node itself or by the non element nodes it contains. */
function* referencesOf(node: AstNode): Generator<ReferenceInfo> {
    yield* AstUtils.streamReferences(node);
    for (const child of AstUtils.streamContents(node)) {
        if (!isElement(child)) yield* referencesOf(child);
    }
}

/** Parts shown by their own properties, not as one text, so each of their checks has its own text as the first step's do. */
const STRUCTURED = new Set(['ScenarioStep']);

/** Scalar properties as they are, contained non element nodes as canonical source text. References become edges. */
function props(node: AstNode): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
        if (key.startsWith('$') || key === 'name' || value === undefined || value === false) continue;
        const values = Array.isArray(value) ? value : [value];
        if (values.length === 0 || values.some(v => isReference(v) || (isAstNode(v) && isElement(v)))) continue;
        const shown = values.map(v => !isAstNode(v) ? v : STRUCTURED.has(v.$type) ? props(v) : print(v).trim());
        result[key] = Array.isArray(value) ? shown : shown[0];
    }
    return result;
}

function data(node: AstNode, qns: Map<AstNode, string>, typer: ExpressionTyper): Record<string, unknown> {
    const serialize = (value: unknown): unknown => {
        if (isReference(value)) {
            const target = AstUtils.getReferenceNodes(value)[0];
            return (target && qns.get(target)) ?? null;
        }
        if (Array.isArray(value)) return value.map(serialize).filter(v => v !== undefined);
        if (!isAstNode(value)) return value;
        if (isElement(value)) return undefined;
        if (!isExpr(value)) return { $type: value.$type, ...fields(value, true) };
        const type = show(typer.types.get(value) ?? { kind: 'error' });
        const target = typer.targets.get(value);
        const targetQn = target && qns.get(target);
        // `Status.open` names an enum value together with its enum; tools get the value as a bare name.
        if (isMemberExpr(value) && isEnumLiteral(target)) return { $type: 'NameExpr', name: value.member, type, target: targetQn };
        return { $type: value.$type, ...fields(value, true), type, ...(targetQn && { target: targetQn }) };
    };
    const fields = (owner: AstNode, withName: boolean): Record<string, unknown> => {
        const result: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(owner)) {
            if (key.startsWith('$') || (key === 'name' && !withName) || value === false) continue;
            const serialized = serialize(value);
            if (serialized !== undefined && !(Array.isArray(serialized) && serialized.length === 0)) result[key] = serialized;
        }
        return result;
    };
    const changed = changedEntity(node, typer);
    const entity = changed && qns.get(changed);
    return entity ? { ...fields(node, false), entity } : fields(node, false);
}

/** The last name of a relationship path such as `item.product`; keys hold no dots, which separate qualified names. */
function lastSegment(path: Expr | undefined): string {
    if (isMemberExpr(path)) return path.member;
    return isNameExpr(path) ? path.name : 'record';
}

/** For `update` and `delete`: the entity of the record they change, which a relationship path does not name. */
function changedEntity(node: AstNode, typer: ExpressionTyper): Entity | undefined {
    if (isDeleteEffect(node) && node.self) return effectEntity(node);
    if (!isUpdateEffect(node) && !isDeleteEffect(node)) return undefined;
    const type = node.target && typer.types.get(node.target);
    return type?.kind === 'decl' && isEntity(type.decl) ? type.decl : undefined;
}

function refText(ref: Reference): string {
    return ref.$refText;
}
