import type { MapContext, Step } from '@appling/codegen';
import type { Graph, GraphNode } from '@appling/model';
import { lastOf, parentOf } from './elixir.js';
import { domainFile, moduleName, patch, snake, typeModule } from './naming.js';
import { addDefine } from './resource.js';

/**
 * A function of the code interface of a domain: the generated LiveViews and tests call a resource's actions through
 * these, as `<domain>.<name>(...)`, `<name>!`, `can_<name>?` and `changeset_to_<name>`, never through `Ash.update`
 * and the like. `define` writes it into the `resources` section of the domain.
 */
export interface DomainFunction {
    domain: string;
    name: string;
    define: Step;
}

/** The function of an action the generator writes for an action, a query or the transitions on an event. */
export function actionFunction(resource: GraphNode, action: string, context: MapContext): DomainFunction {
    const others = [...claims(context).get(`${resource.module}.${action}`) ?? []].filter(qn => qn !== resource.qn);
    return domainFunction(resource, others.length ? `${action}_${snake(lastOf(resource.qn))}` : action, action, '', context);
}

/** The function that reads one record by its id. */
export function getFunction(resource: GraphNode, context: MapContext): DomainFunction {
    return domainFunction(resource, getName(resource), 'read', ', get_by: [:id]', context);
}

/** The function of the default `create` action. */
export function createFunction(resource: GraphNode, context: MapContext): DomainFunction {
    return domainFunction(resource, createName(resource), 'create', '', context);
}

/** The arguments of a call: the record, the inputs as a map when there are any, then the options. */
export function callArguments(record: string | undefined, inputs: [string, string][], options: string[] = []): string {
    const map = inputs.length ? [`%{${inputs.map(([name, value]) => `${name}: ${value}`).join(', ')}}`] : [];
    return [...(record ? [record] : []), ...map, ...options].join(', ');
}

function getName(resource: GraphNode): string {
    return `get_${snake(lastOf(resource.qn))}_by_id`;
}

function createName(resource: GraphNode): string {
    return `create_${snake(lastOf(resource.qn))}`;
}

function domainFunction(resource: GraphNode, name: string, action: string, options: string, context: MapContext): DomainFunction {
    const line = `define :${name}${name === action ? '' : `, action: :${action}`}${options}`;
    return {
        domain: moduleName(resource.module, context), name,
        define: patch(domainFile(resource.module, context), existing => addDefine(existing, typeModule(resource, context), line))
    };
}

const claimed = new WeakMap<Graph, Map<string, Set<string>>>();

/**
 * Who names each function of a domain, as `<module>.<function>` to the resources: the functions of a domain share
 * one module, so an action whose name another resource of the domain also takes is named after its resource too.
 */
function claims(context: MapContext): Map<string, Set<string>> {
    let found = claimed.get(context.graph);
    if (found) return found;
    claimed.set(context.graph, found = new Map());
    const claim = (resource: GraphNode | undefined, name: string, by = resource?.qn) => {
        if (!resource) return;
        const key = `${resource.module}.${name}`;
        found.set(key, (found.get(key) ?? new Set()).add(by!));
    };
    for (const node of context.graph.nodes) {
        if (node.kind === 'Entity') for (const name of [getName(node), createName(node)]) claim(node, name, '');
        if (node.kind === 'Action' || node.kind === 'Query') claim(context.node(node.data.entity as string), snake(lastOf(node.qn)));
        // the entity of the state field of the transition's machine
        if (node.kind === 'Transition' && node.data.event) claim(context.node(parentOf(context.node(parentOf(node.qn))!.data.field as string)), snake(lastOf(node.data.event as string)));
    }
    return found;
}
