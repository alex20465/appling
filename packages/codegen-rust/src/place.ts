import { flatStructure, type MapContext } from '@appling/codegen';
import { scenarioSteps, type GraphNode } from '@appling/model';
import { KEYWORDS, snake } from './rust.js';
import { plural } from './store.js';

/** A generated file: its path in the project and what its header says it holds. */
export interface Place {
    file: string;
    holds: string;
}

/** The names a file in a module's folder cannot have: no Rust module is named by a keyword, and `tests` is the test module. */
const RESERVED = new Set([...KEYWORDS, 'tests', 'mod']);

/**
 * The entity an element belongs to by its declaration: an entity and what it contains, an action `on` it, a query
 * `from` it, a machine on one of its fields, a projection of it, a scenario whose first `when` calls an action on
 * it, and a page by its first component that names one (the query of a list, the projection of a detail, the
 * action of a form). Everything else belongs to its module.
 */
export function ownerOf(node: GraphNode, context: MapContext): GraphNode | undefined {
    const declaration = context.node(`${node.module}.${node.qn.slice(node.module.length + 1).split(/[.[]/)[0]}`) ?? node;
    const entityOf = (of: GraphNode | undefined): GraphNode | undefined => {
        switch (of?.kind) {
            case 'Entity': return of;
            case 'Action':
            case 'Query': return of.data.entity ? context.node(of.data.entity as string) : undefined;
            case 'Machine': return context.node(String(of.data.field).slice(0, String(of.data.field).lastIndexOf('.')));
            case 'Projection': return entityOf(context.node(of.data.source as string));
            case 'Scenario': return entityOf(context.node(scenarioSteps(of)[0]?.data.call?.target ?? ''));
            case 'Page': return ((of.data.components ?? []) as { query?: string, projection?: string, submits?: string }[])
                .map(c => entityOf(context.node(c.query ?? c.projection ?? c.submits ?? ''))).find(Boolean);
            default: return undefined;
        }
    };
    return entityOf(declaration);
}

const OWN: { [kind: string]: (node: GraphNode) => { suffix: string, holds: string } } = {
    Interface: node => ({ suffix: '', holds: `The REST interface ${node.qn}, under /api.` }),
    Page: node => ({ suffix: '_page', holds: `The page ${node.qn} at ${String(node.data.route)}.` }),
    Action: node => ({ suffix: '_form', holds: `The form of ${node.qn}, which runs it and goes back to its page.` })
};

/**
 * The file that holds a node's code, the one place that knows the two structures. Under `src/models` an element is
 * in the file of the entity it belongs to, `<module>/<entity>.rs`, and in the module's file `<module>.rs` when it
 * belongs to none or to an entity of another module. Under `src/controllers` a REST interface is
 * `<module>/<interface>.rs`, and a page or the form runner of an action is in the file of the resource it belongs
 * to, `<module>/<entities>.rs`, or in one of its own name. A name that a nested module or a Rust keyword takes
 * leaves the code in the module's own file. With `"structure": "flat"` everything of a module is in
 * `src/models/<module>.rs`, and every interface, page and form runner has a controller of its own.
 */
export function placeOf(node: GraphNode, context: MapContext, folder: 'models' | 'controllers' = 'models'): Place {
    const module = node.kind === 'Module' ? node.qn : node.module;
    const path = module.replaceAll('.', '/');
    const owner = ownerOf(node, context);
    const free = (name: string) => !RESERVED.has(name) && context.node(`${module}.${name}`)?.kind !== 'Module';
    if (folder === 'models') {
        const name = owner?.module === module ? snake(last(owner.qn)) : undefined;
        return name && !flatStructure(context) && free(name)
            ? { file: `src/models/${path}/${name}.rs`, holds: `The entity ${owner!.qn} of the model and what belongs to it.` }
            : { file: `src/models/${path}.rs`, holds: `The module ${module} of the model.` };
    }
    const own = OWN[node.kind](node);
    if (flatStructure(context)) return { file: `src/controllers/${module.replaceAll('.', '_')}_${snake(last(node.qn))}${own.suffix}.rs`, holds: own.holds };
    const resource = node.kind !== 'Interface' && owner;
    const name = resource ? plural(snake(last(resource.qn))) : snake(last(node.qn));
    if (!free(name)) return { file: `src/controllers/${path}.rs`, holds: `The controllers of the module ${module} of the model.` };
    return { file: `src/controllers/${path}/${name}.rs`, holds: resource ? `The pages and forms of ${resource.qn}.` : own.holds };
}

function last(qn: string): string {
    return qn.slice(qn.lastIndexOf('.') + 1);
}
