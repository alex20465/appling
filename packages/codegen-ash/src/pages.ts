import { flatStructure, pageLayout, shellCss, shellOf, type MapContext, type Step } from '@appling/codegen';
import type { ExprData, GraphNode, TypeData } from '@appling/model';
import { destroyEffect } from './behavior.js';
import { ashExpr, lastOf, moduledoc } from './elixir.js';
import { actionFunction, callArguments, getFunction } from './interface.js';
import { app, calculation, children, pascal, patch, snake, task, TYPES } from './naming.js';

interface Column {
    label: string;
    field: string;
    load?: boolean;
}

/** Whether the model has pages, which makes the generated project a Phoenix application. */
export function hasPages(context: MapContext): boolean {
    return context.graph.nodes.some(n => n.kind === 'Page');
}

export function web(context: MapContext): string {
    return `${pascal(app(context))}Web`;
}

/**
 * The LiveView of a page: its module under `<App>Web` and its file, which Phoenix expects to match. LiveViews are
 * grouped by the page's model module; the flat structure keeps them in one folder, as projects generated earlier have them.
 */
function liveView(page: GraphNode, context: MapContext): { name: string, file: string } {
    const group = flatStructure(context) ? [] : page.module.split('.');
    return {
        name: [...group.map(pascal), `${lastOf(page.qn)}Live`].join('.'),
        file: [`lib/${app(context)}_web/live`, ...group.map(snake), `${snake(lastOf(page.qn))}_live.ex`].join('/')
    };
}

/**
 * A page becomes a LiveView: lists read through the query's read action into a `.table`, details load
 * the record of the route's `:id` into a `.list`, forms are AshPhoenix forms for the action. Row actions
 * and forms run the action and report the outcome as a flash. Every read and action goes through its function
 * of the domain, and a page that loads a record adds the function that gets it by id.
 */
export function pageSteps(page: GraphNode, context: MapContext): Step[] {
    const tasks: Step[] = [];
    const defines = new Map<string, Step>();
    /** `<Domain>.get_<resource>_by_id!(<arguments>)`, with the function defined on the domain. */
    const get = (entity: GraphNode, args: string) => {
        const read = getFunction(entity, context);
        defines.set(`${read.domain}.${read.name}`, read.define);
        return `${read.domain}.${read.name}!(${args})`;
    };
    const { name, file } = liveView(page, context);
    const route = String(page.data.route).replace(/\{(\w+)\}/g, ':$1');
    const byId = route.includes(':id');
    const components: object[] = [];
    const events = new Map<string, object>();
    let params = false;
    const layout = pageLayout(page, context);
    ((page.data.components ?? []) as { $type: string, query?: string, projection?: string, picks?: string[], actions?: string[], submits?: string }[]).forEach((component, i) => {
        const id = `${component.$type === 'ListView' ? 'list' : component.$type === 'DetailView' ? 'record' : 'form'}_${i + 1}`;
        const actions = (component.actions ?? []).map(qn => context.node(qn)!).filter(action => {
            const ok = !!action.data.entity && !children(action, context, 'Param').some(p => !(p.data.type as TypeData).optional);
            if (!ok) tasks.push(task(`offer ${lastOf(action.qn)} on ${lastOf(page.qn)}; it needs inputs, so it needs a form`));
            return ok;
        }).map(action => {
            const event = `run_${snake(lastOf(action.qn))}`;
            const entity = context.node(action.data.entity as string)!;
            const run = actionFunction(entity, snake(lastOf(action.qn)), context);
            // A destroy action answers `:ok`, without the record.
            events.set(event, { kind: 'run', event, call: `${run.domain}.${run.name}(${get(entity, 'id')})`, ok: destroyEffect(action, context) ? ':ok' : '{:ok, _}', label: lastOf(action.qn) });
            return { event, label: lastOf(action.qn) };
        });
        if (component.$type === 'ListView') {
            const query = context.node(component.query!)!;
            const entity = context.node(query.data.entity as string)!;
            const columns = columnsOf(component.projection!, component.picks, context, tasks);
            const load = columns.filter(c => c.load).map(c => `:${c.field}`);
            const options = [...(load.length ? [`load: [${load.join(', ')}]`] : []), ...(query.data.pageSize ? [`page: [limit: ${query.data.pageSize}]`] : [])];
            // The query's inputs come from the page's parameters, the route and the query string.
            const inputs = children(query, context, 'Param').map(p => JSON.stringify(lastOf(p.qn)));
            if (inputs.length) params = true;
            const list = actionFunction(entity, snake(lastOf(query.qn)), context);
            const read = `${list.domain}.${list.name}!(${[...(inputs.length ? [`Map.take(socket.assigns.params, [${inputs.join(', ')}])`] : []), ...options].join(', ')})`;
            components.push({ span: layout?.spans[i] ?? 0, type: 'list', id, domId: id.replace('_', '-'), load: query.data.pageSize ? `${read}.results` : read, columns, actions });
        } else if (component.$type === 'DetailView') {
            if (!byId) {
                tasks.push(task(`show ${lastOf(component.projection!)} on ${lastOf(page.qn)}; the route has no :id`));
                return;
            }
            const entity = sourceEntity(component.projection!, context);
            const columns = columnsOf(component.projection!, component.picks, context, tasks);
            const load = columns.filter(c => c.load).map(c => `:${c.field}`);
            components.push({ span: layout?.spans[i] ?? 0, type: 'detail', id, load: get(entity, callArguments('socket.assigns.id', [], load.length ? [`load: [${load.join(', ')}]`] : [])), columns, actions });
        } else if (component.$type === 'FormView') {
            const action = context.node(component.submits!)!;
            const entity = action.kind === 'Action' && action.data.entity ? context.node(action.data.entity as string) : undefined;
            if (!entity || !byId) {
                tasks.push(task(`offer the form ${lastOf(action.qn)} on ${lastOf(page.qn)}`));
                return;
            }
            const event = `submit_${snake(lastOf(action.qn))}`;
            events.set(event, { kind: 'submit', event, id, label: lastOf(action.qn) });
            components.push({
                span: layout?.spans[i] ?? 0, type: 'form', id, event, label: lastOf(action.qn),
                load: `AshPhoenix.Form.for_update(${get(entity, 'socket.assigns.id')}, :${snake(lastOf(action.qn))}) |> to_form()`,
                inputs: children(action, context, 'Param').map(p => ({ name: lastOf(p.qn), label: title(lastOf(p.qn)) }))
            });
        }
    });
    const code = context.render('pages/live.ex.njk', {
        web: web(context), name, moduledoc: moduledoc(page), title: title(lastOf(page.qn)), params, byId, components, events: [...events.values()],
        // a layout holds the navigations of its pages
        nav: layout ? [] : navigationLinks(page.module, context), layout: layout ? `${layoutModule(layout.layout, context)}.shell` : 'Layouts.app'
    });
    return [
        { kind: 'template', file, write: () => `${code}\n`, phase: 2 },
        ...defines.values(),
        patch(`lib/${app(context)}_web/router.ex`, existing => existing.includes(`live "${route}", ${name}`) ? existing
            : existing.replace(/(\n(\s*)get "\/", PageController, :home\n)/, `$1$2live "${route}", ${name}\n`)),
        ...tasks
    ];
}

function layoutModule(layout: GraphNode, context: MapContext): string {
    return `${web(context)}.${lastOf(layout.qn)}Layout`;
}

/** A layout becomes a function component around the content of its pages: its regions with their links, the drawer, the main grid and the screen sizes as CSS. */
export function layoutSteps(layout: GraphNode, context: MapContext): Step[] {
    const shell = shellOf(layout, context);
    const code = context.render('pages/layout.ex.njk', { web: web(context), name: `${lastOf(layout.qn)}Layout`, moduledoc: moduledoc(layout), shell, structure: shellCss(shell) });
    return [{ kind: 'template', file: `lib/${app(context)}_web/components/${snake(lastOf(layout.qn))}_layout.ex`, write: () => `${code}\n`, phase: 2 }];
}

/** The navigation of the module as links; items to pages that need an id are left out. */
function navigationLinks(module: string, context: MapContext): { route: string, label: string }[] {
    const items = context.graph.nodes.filter(n => n.kind === 'Navigation' && n.module === module).flatMap(n => (n.data.items ?? []) as { label: string, page: string }[]);
    return items.filter(i => !String(context.node(i.page)?.data.route ?? '').includes('{')).map(i => ({ route: String(context.node(i.page)!.data.route), label: i.label }));
}

export function navigationSteps(navigation: GraphNode, context: MapContext): Step[] {
    return ((navigation.data.items ?? []) as { label: string, page: string }[])
        .filter(i => String(context.node(i.page)?.data.route ?? '').includes('{'))
        .map(i => task(`link ${i.label} in ${lastOf(navigation.qn)}; its page needs an id`));
}

/** Projection fields as columns: stored attributes as they are, derived and computed fields through their calculations. */
function columnsOf(projectionQn: string, picks: string[] | undefined, context: MapContext, tasks: Step[]): Column[] {
    const projection = context.node(projectionQn)!;
    const entity = sourceEntity(projectionQn, context);
    const fields = new Map(children(entity, context, 'Field').map(f => [lastOf(f.qn), f]));
    const chosen = picks?.length ? picks.map(p => context.node(p)!) : children(projection, context, 'ProjectionField');
    return chosen.flatMap(field => {
        const name = lastOf(field.qn);
        const label = labelOf(projection, name, context);
        const value = field.data.value as ExprData | undefined;
        if (value) {
            if (ashExpr(value, context.node) && TYPES[value.type.replace(/\?$/, '')]) return [{ label, field: name, load: true }];
        } else {
            const source = fields.get(name);
            if (source && !source.data.derived) return [{ label, field: name }];
            if (source && calculation(source, context)) return [{ label, field: name, load: true }];
        }
        tasks.push(task(`show ${name} of ${lastOf(projection.qn)} on pages`));
        return [];
    });
}

function labelOf(projection: GraphNode, field: string, context: MapContext): string {
    const key = `${lastOf(projection.qn)}.${field}`;
    for (const messages of context.graph.nodes.filter(n => n.kind === 'Messages' && n.module === projection.module)) {
        const entry = ((messages.data.entries ?? []) as { key: string, text: string }[]).find(e => e.key === key);
        if (entry) return entry.text;
    }
    return title(field);
}

function sourceEntity(projectionQn: string, context: MapContext): GraphNode {
    const source = context.node(context.node(projectionQn)!.data.source as string)!;
    return source.kind === 'Query' ? context.node(source.data.entity as string)! : source;
}

function title(name: string): string {
    const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}
