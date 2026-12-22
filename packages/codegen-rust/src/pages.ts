import { pageLayout, pagesAt, shellCss, shellOf, type MapContext, type Step } from '@appling/codegen';
import type { GraphNode, TypeData } from '@appling/model';
import { about, guardOf, hasFinder, last, projectedEntity, takesActor, task, typeOf } from './index.js';
import { modulePath, qualify, signature, snake } from './rust.js';
import { placeOf } from './place.js';
import { declare, moduleBlock } from './store.js';
import { actorSteps, callHandler, controllerSteps, formWidget, isRecord, label, labelMessages, mounted, OUTSIDE, shownFields, title, type Shown } from './web.js';

interface Component {
    $type: 'ListView' | 'DetailView' | 'FormView';
    query?: string;
    projection?: string;
    picks?: string[];
    actions?: string[];
    submits?: string;
}

/** The view a layout's pages extend. */
function layoutView(layout: GraphNode): string {
    return `layouts/${layout.module.replaceAll('.', '_')}_${snake(last(layout.qn))}.html`;
}

/** A layout becomes the Tera view its pages extend: its regions with their links, the drawer, the main grid and the screen sizes as CSS, and a `look` block. */
export function layoutSteps(layout: GraphNode, context: MapContext): Step[] {
    const shell = shellOf(layout, context);
    const html = context.render('web/layout.html.njk', { shell, structure: shellCss(shell), about: about(layout) });
    return [{ kind: 'template', file: `assets/views/${layoutView(layout)}`, write: () => `${html}\n` }];
}

/** The views every page shares: the base view of pages without a layout and the components. */
function sharedViews(context: MapContext): Step[] {
    return [
        { kind: 'template', file: 'assets/views/appling/base.html', write: existing => existing ?? `${context.render('web/base.html.njk', {})}\n` },
        { kind: 'template', file: 'assets/views/appling/components.html', write: () => `${context.render('web/components.html.njk', {})}\n` },
        { kind: 'template', file: 'src/views/appling.rs', write: () => `${context.render('web/appling.rs.njk', {})}\n` },
        declare('src/views/mod.rs', 'pub mod appling;')
    ];
}

/** Navigation becomes the links of the base view, for the pages without a layout; links to pages that need an id are left out. */
export function navigationSteps(navigation: GraphNode, context: MapContext): Step[] {
    const items = (navigation.data.items ?? []) as { label: string, page: string }[];
    const links = items.map(item => ({ label: item.label, route: String(context.node(item.page)?.data.route ?? '') })).filter(link => link.route && !link.route.includes('{'));
    const html = links.map(link => `      <a class="shell-link" href="${link.route}">${link.label}</a>\n`).join('');
    return [
        ...sharedViews(context),
        { kind: 'template', file: 'assets/views/appling/base.html', write: existing => existing!.includes(html) ? existing! : existing!.replace('    <nav class="shell-header">\n', anchor => `${anchor}${html}`) }
    ];
}

/** The messages the pages show become their labels; another language is a task. */
export function messagesSteps(messages: GraphNode, context: MapContext): Step[] {
    return labelMessages(messages.module, context)?.qn === messages.qn ? [] : [task(`offer the pages in ${last(messages.qn)} as well, for example with Loco's Fluent i18n in assets/i18n`)];
}

/**
 * A page becomes a handler in a Loco controller that reads the records of its lists and its detail and renders its
 * view `assets/views/<module>/<page>.html` through the page's function in `src/views/<module>.rs`. The view extends
 * its layout and includes the shared components. Row actions, detail actions and forms post to one runner per action.
 * A component Rust cannot serve is a task.
 */
export function pageSteps(page: GraphNode, context: MapContext): Step[] {
    const route = String(page.data.route);
    const params = [...route.matchAll(/\{(\w+)\}/g)].map(m => m[1]);
    const layout = pageLayout(page, context);
    const fields = new Map<string, string>([['notice', 'Option<String>']]);
    const body: string[] = [];
    const open: string[] = [];
    const runners = new Set<string>();
    let actor = false;
    const pathTypes = new Map(params.map(p => [p, p === 'id' ? 'i64' : 'String']));
    const used = new Set<string>();
    for (const [at, component] of ((page.data.components ?? []) as Component[]).entries()) {
        const span = layout?.spans[at] ?? 0;
        const built = componentCode(component, page, params, context);
        if ('why' in built) {
            open.push(`show the ${component.$type === 'ListView' ? 'list' : component.$type === 'DetailView' ? 'detail' : 'form'} ${last(component.query ?? component.projection ?? component.submits ?? '')} (${built.why})`);
            continue;
        }
        for (const [name, type] of built.query) {
            if (fields.has(name) && fields.get(name) !== type) {
                open.push(`read ${name} as ${type} as well`);
                continue;
            }
            fields.set(name, type);
        }
        for (const [name, type] of built.path) {
            pathTypes.set(name, type);
            used.add(name);
        }
        for (const action of built.runners) runners.add(action);
        actor ||= built.actor;
        body.push('{', ...built.lines.map(l => `    ${l}`), `    components.push(data!({ ${[...built.data, `"span": ${span}`].join(', ')} }));`, '}');
    }
    const name = snake(last(page.qn));
    const view = `${page.module.replaceAll('.', '/')}/${name}.html`;
    const handler = [
        ...(actor ? [
            'let Ok(auth) = auth else {',
            '    return format::redirect("/sign-in");',
            '};',
            'let actor = crate::models::actors::current(&ctx.db, &auth).await?;'
        ] : []),
        body.length ? 'let mut components = Vec::new();' : 'let components: Vec<serde_json::Value> = Vec::new();',
        ...body,
        `crate::views::${page.module.replaceAll('.', '::')}::${name}(&v, uri.path(), input.notice, components)`
    ];
    const shown = String(page.data.title ?? title(last(page.qn)));
    const paramTypes = params.map(p => pathTypes.get(p)!);
    const bound = params.map(p => used.has(p) ? p : `_${p}`);
    const code = context.render('web/page.rs.njk', {
        qn: page.qn, route, about: about(page),
        input: { name: `${last(page.qn)}Input`, fields: [...fields].map(([field, type]) => ({ name: field, type })) },
        signature: signature(`async fn ${name}`, [
            ...(actor ? ['auth: Result<auth::JWT, Error>'] : []),
            'ViewEngine(v): ViewEngine<TeraView>',
            `State(${body.some(l => l.includes('ctx.')) || actor ? '' : '_'}ctx): State<AppContext>`,
            'axum::extract::OriginalUri(uri): axum::extract::OriginalUri',
            ...(params.length === 1 ? [`Path(${bound[0]}): Path<${paramTypes[0]}>`] : params.length ? [`Path((${bound.join(', ')})): Path<(${paramTypes.join(', ')})>`] : []),
            `Query(input): Query<${last(page.qn)}Input>`
        ], ' -> Result<Response>'),
        body: handler
    });
    const signsIn = actor || [...runners].some(a => takesActor(context.node(a)!, context));
    const served = [...[...runners].map(a => runnerPath(context.node(a)!)), ...(signsIn ? ['/sign-in', '/sign-out'] : [])];
    const viewHtml = context.render('web/view.html.njk', { layout: layout ? layoutView(layout.layout) : 'appling/base.html', title: shown });
    return [
        ...sharedViews(context),
        ...controllerSteps(placeOf(page, context, 'controllers'), [{ code, route: { path: route, verb: 'get', handler: name }, uses: code.includes('cell(') ? 'use crate::views::appling::cell;' : undefined }], context),
        { kind: 'template', file: `assets/views/${view}`, write: () => `${viewHtml.trimStart()}\n` },
        ...moduleBlock('views', page.module, context.render('web/views.rs.njk', { module: page.module }), context.render('web/view.rs.njk', { qn: page.qn, name, view, title: shown })),
        ...[...runners].flatMap(action => runnerSteps(context.node(action)!, context)),
        ...(signsIn ? signInSteps(context) : []),
        ...served.flatMap(path => pagesAt(path, context).map(taken => task(`move the route of the page ${last(taken.qn)}: the generated code answers ${path} as well`))),
        ...(open.length ? [task(`finish the page ${last(page.qn)}: ${[...new Set(open)].join('; ')}`)] : [])
    ];
}

interface Built {
    lines: string[];
    data: string[];
    /** Inputs from the query string and from the route, with their types. */
    query: [string, string][];
    path: [string, string][];
    runners: string[];
    actor: boolean;
}

function componentCode(component: Component, page: GraphNode, params: string[], context: MapContext): Built | { why: string } {
    if (component.$type === 'ListView') return listCode(component, page, params, context);
    if (component.$type === 'DetailView') return detailCode(component, params, context);
    return formCode(component, params, context);
}

/** Row and detail actions that need no input post to their runner; the URL ends where the record's id goes. */
function buttons(actions: string[] | undefined, entity: GraphNode, context: MapContext): { data: string[], runners: string[] } | { why: string } {
    const runners: string[] = [];
    for (const qn of actions ?? []) {
        const action = context.node(qn)!;
        if (action.kind !== 'Action' || action.data.entity !== entity.qn) return { why: `${last(qn)} is no action on ${last(entity.qn)}` };
        if (context.children(qn).some(c => c.kind === 'Param' && !(c.data.type as TypeData).optional)) return { why: `${last(qn)} needs inputs, so it needs a form` };
        runners.push(qn);
    }
    return { data: runners.map(qn => `{ "label": ${JSON.stringify(title(last(qn)))}, "url": ${JSON.stringify(`${runnerUrl(context.node(qn)!)}/`)} }`), runners };
}

function runnerPath(action: GraphNode): string {
    return `${runnerUrl(action)}${action.data.entity ? '/{id}' : ''}`;
}

function runnerUrl(action: GraphNode): string {
    return `/${action.module.replaceAll('.', '/')}/${snake(last(action.qn))}`;
}

/** The value of each shown field of `shown`, empty where the actor may not read it. */
function cells(shown: Shown[], record: string): string[] {
    return shown.map(f => f.guard ? `if ${f.guard}(&actor, ${record}) { cell(&shown.${f.name}) } else { String::new() }` : `cell(&shown.${f.name})`);
}

function listCode(component: Component, page: GraphNode, params: string[], context: MapContext): Built | { why: string } {
    const query = context.node(component.query!)!;
    if (!hasFinder(query, context)) return { why: `${last(query.qn)} has no finder yet` };
    const entity = context.node(query.data.entity as string)!;
    const inputs = context.children(query.qn).filter(c => c.kind === 'Param');
    const records = inputs.filter(i => !params.includes(last(i.qn)) && isRecord(i.data.type as TypeData, context));
    // A route parameter feeds the input of its name, `{id}` otherwise the query's only input of a record.
    const fromRoute = (input: GraphNode) => params.includes(last(input.qn)) ? last(input.qn) : params.includes('id') && records.length === 1 && records[0] === input ? 'id' : undefined;
    const lines: string[] = [];
    const queryInputs: [string, string][] = [];
    const path: [string, string][] = [];
    const args: string[] = [];
    for (const input of inputs) {
        const type = input.data.type as TypeData;
        const name = last(input.qn);
        const record = isRecord(type, context);
        if (type.many || type.primitive === 'Duration') return { why: `the URL cannot give ${name}` };
        const routed = fromRoute(input);
        if (routed && !record && (type.primitive !== 'String' || type.optional)) return { why: `the route gives ${name} as text` };
        if (routed) path.push([routed, record ? 'i64' : 'String']);
        else queryInputs.push([name, `Option<${record ? 'i64' : typeOf({ ...type, optional: false }, OUTSIDE(context))}>`]);
        const value = routed ? (record ? routed : `${routed}.clone()`)
            : type.optional ? `input.${name}.clone()`
            : `input.${name}.clone().ok_or_else(|| Error::BadRequest(${JSON.stringify(`${name} is missing`)}.to_string()))?`;
        if (!record) {
            args.push(value);
            continue;
        }
        const entityPath = qualify(context.node(type.decl!)!, OUTSIDE(context));
        lines.push(type.optional
            ? `let ${name} = match ${value} { Some(id) => Some(Box::new(crate::models::stored::found(${entityPath}::find_by_id(&ctx.db, id).await)?)), None => None };`
            : `let ${name} = crate::models::stored::found(${entityPath}::find_by_id(&ctx.db, ${value}).await)?;`);
        args.push(type.optional ? name : `&${name}`);
    }
    const shown = shownFields(component.projection!, component.picks, context);
    const size = query.data.pageSize as number | undefined;
    const actor = !!guardOf(query, context) || shown.some(f => f.guard);
    if (size) queryInputs.push(['page', 'Option<usize>']);
    const acts = buttons(component.actions, entity, context);
    if ('why' in acts) return acts;
    lines.push(
        `let records = ${modulePath(entity.module)}::${last(entity.qn)}::${snake(last(query.qn))}(${['&ctx.db', ...(guardOf(query, context) ? ['&actor'] : []), ...args, ...(size ? ['input.page.unwrap_or(0)'] : [])].join(', ')}).await?;`,
        'let mut rows = Vec::new();',
        'for record in &records {',
        `    let shown = ${qualify(context.node(component.projection!)!, OUTSIDE(context))}::from(record);`,
        `    rows.push(data!({ "id": record.id, "values": [${cells(shown, 'record').join(', ')}] }));`,
        '}'
    );
    return {
        lines, query: queryInputs, path, runners: acts.runners, actor,
        data: [
            '"kind": "list"',
            `"columns": [${shown.map(f => JSON.stringify(f.label)).join(', ')}]`,
            `"width": ${shown.length + 1}`,
            '"rows": rows',
            `"actions": [${acts.data.join(', ')}]`,
            `"page": ${size ? 'input.page.unwrap_or(0)' : '0'}`,
            `"more": ${size ? `records.len() == ${size}` : 'false'}`
        ]
    };
}

function detailCode(component: Component, params: string[], context: MapContext): Built | { why: string } {
    if (!params.includes('id')) return { why: 'the route has no {id}' };
    const projection = context.node(component.projection!)!;
    const entity = projectedEntity(projection, context);
    const shown = shownFields(projection.qn, component.picks, context);
    const read = guardOf(entity, context) ? `${modulePath(entity.module)}::can_read_${snake(last(entity.qn))}` : undefined;
    const acts = buttons(component.actions, entity, context);
    if ('why' in acts) return acts;
    return {
        lines: [
            `let record = crate::models::stored::found(${qualify(entity, OUTSIDE(context))}::find_by_id(&ctx.db, id).await)?;`,
            ...(read ? [`if !${read}(&actor, &record) {`, `    return Err(Error::CustomError(axum::http::StatusCode::FORBIDDEN, loco_rs::controller::ErrorDetail::new("forbidden", ${JSON.stringify(`the actor may not read this ${last(entity.qn)}`)})));`, '}'] : []),
            `let shown = ${qualify(projection, OUTSIDE(context))}::from(&record);`
        ],
        query: [], path: [['id', 'i64']], runners: acts.runners, actor: !!read || shown.some(f => f.guard),
        data: [
            '"kind": "detail"',
            `"fields": [${shown.map((f, i) => `[${JSON.stringify(f.label)}, ${cells(shown, '&record')[i]}]`).join(', ')}]`,
            `"actions": [${acts.data.map(a => a.replace(/"url": ("[^"]*")/, (_, url: string) => `"url": format!("${url.slice(1, -1)}{id}")`)).join(', ')}]`
        ]
    };
}

function formCode(component: Component, params: string[], context: MapContext): Built | { why: string } {
    const action = context.node(component.submits!)!;
    if (action.kind !== 'Action') return { why: `${last(action.qn)} is no action` };
    if (action.data.entity && !params.includes('id')) return { why: `the route has no {id} for the ${last(String(action.data.entity))} it runs on` };
    const inputs = context.children(action.qn).filter(c => c.kind === 'Param');
    const widgets = inputs.map(input => ({ input, widget: formWidget(input, context) }));
    const missing = widgets.find(w => !w.widget);
    if (missing) return { why: `a form cannot ask for ${last(missing.input.qn)}` };
    const url = runnerUrl(action);
    return {
        lines: [], query: [], path: action.data.entity ? [['id', 'i64']] : [], runners: [action.qn], actor: false,
        data: [
            '"kind": "form"',
            `"label": ${JSON.stringify(title(last(action.qn)))}`,
            `"url": ${action.data.entity ? `format!("${url}/{id}")` : JSON.stringify(url)}`,
            `"inputs": [${widgets.map(({ input, widget }) => `{ "name": ${JSON.stringify(last(input.qn))}, "label": ${JSON.stringify(label(`${last(action.qn)}.${last(input.qn)}`, last(input.qn), action.module, context))}, "widget": ${JSON.stringify(widget!.widget)}, "choices": [${widget!.choices.map(c => JSON.stringify(c)).join(', ')}], "optional": ${!!(input.data.type as TypeData).optional} }`).join(', ')}]`
        ]
    };
}

/** One runner per action that pages offer: a handler that runs it with the posted form and goes back to the page with the outcome. */
function runnerSteps(action: GraphNode, context: MapContext): Step[] {
    const name = snake(last(action.qn));
    const path = runnerPath(action);
    const handler = callHandler({ name: `run_${name}`, verb: 'POST', path, target: action.qn, auth: false, form: true }, context);
    if ('why' in handler) return [task(`run ${last(action.qn)} from its form: ${handler.why}`)];
    const handlers = [{ code: handler.code, route: { path, verb: 'post', handler: `run_${name}` } }];
    return [...controllerSteps(placeOf(action, context, 'controllers'), handlers, context), ...(handler.actor ? actorSteps(context) : [])];
}

/** Signing in for the pages: the session controller and its view, and the JWT read from the cookie `auth_token` as well. */
function signInSteps(context: MapContext): Step[] {
    const home = context.graph.nodes.find(n => n.kind === 'Page' && !String(n.data.route).includes('{'))?.data.route ?? '/';
    const location = '    location:\n      - from: Bearer\n      - from: Cookie\n        name: auth_token\n';
    const config = (file: string): Step => ({
        kind: 'template', file,
        write: existing => existing!.includes(location) ? existing! : existing!.replace(/(\n  jwt:\n(?:    .*\n)*?    expiration: [^\n]*\n)/, `$1${location}`)
    });
    return [
        ...actorSteps(context),
        ...sharedViews(context),
        { kind: 'template', file: 'src/controllers/session.rs', write: () => `${context.render('web/session.rs.njk', { home })}\n` },
        ...mounted('session'),
        { kind: 'template', file: 'src/views/session.rs', write: () => `${context.render('web/session-view.rs.njk', {})}\n` },
        declare('src/views/mod.rs', 'pub mod session;'),
        { kind: 'template', file: 'assets/views/appling/sign_in.html', write: () => `${context.render('web/sign_in.html.njk', {})}\n` },
        config('config/development.yaml'), config('config/test.yaml'), config('config/production.yaml')
    ];
}
