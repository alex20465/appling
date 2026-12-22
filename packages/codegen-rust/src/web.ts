import type { MapContext, Step } from '@appling/codegen';
import type { ExprData, GraphNode, TypeData } from '@appling/model';
import { about, actionCode, borrowed, guardOf, hasFinder, last, projectedEntity, readGuardedFields, storeFunctions, takesActor, task, typeOf } from './index.js';
import { modulePath, pascal, qualify, signature, snake, type RustScope } from './rust.js';
import { placeOf, type Place } from './place.js';
import { declare, entityDeclarations, migrationList, storedHelpers } from './store.js';
import { durationAttribute, durationSteps } from './access.js';

/** Paths in a controller are written in full, so a scope that is in no module of the model. */
export const OUTSIDE = (context: MapContext): RustScope => ({ node: context.node, module: '' });

/**
 * A REST interface becomes a Loco controller under `/api`: one slim handler per endpoint that reads the inputs, asks
 * the signed in user's actor when the call checks one, and calls the query finder or the action.
 */
export function interfaceSteps(iface: GraphNode, context: MapContext): Step[] {
    if (iface.data.protocol !== 'rest') return [task(`implement the ${iface.data.protocol} interface ${last(iface.qn)} as a Loco controller`)];
    const open: string[] = [];
    const handlers: Handler[] = [];
    let actor = false;
    for (const endpoint of context.children(iface.qn).filter(c => c.kind === 'Endpoint')) {
        const verb = String(endpoint.data.verb);
        const path = String(endpoint.data.path);
        const name = `${verb.toLowerCase()}_${path.replace(/[{}]/g, '').split(/[^A-Za-z0-9]+/).filter(Boolean).map(snake).join('_') || 'root'}`;
        const handler = callHandler({ name, verb, path: `/api${path}`, target: endpoint.data.target as string, projection: endpoint.data.projection as string | undefined, picks: endpoint.data.picks as string[] | undefined, auth: !!iface.data.auth, form: false }, context);
        if ('why' in handler) {
            open.push(`serve ${verb} ${path} (${handler.why})`);
            continue;
        }
        handlers.push({ code: handler.code, route: { path: `/api${path}`, verb: verb.toLowerCase(), handler: name } });
        actor ||= handler.actor;
    }
    if (iface.data.rateLimit) open.push(`limit it to ${iface.data.rateLimit} requests per ${iface.data.rateUnit ?? 'minute'}, for example with a Loco middleware`);
    const place = placeOf(iface, context, 'controllers');
    return [
        ...controllerSteps(place, handlers, context, place.holds.includes(iface.qn) ? about(iface) : []),
        ...storedHelpers(context),
        ...durationSteps(context, context.children(iface.qn).flatMap(e => context.children(String(e.data.target)).filter(c => c.kind === 'Param').map(p => p.data.type as TypeData))),
        ...(actor ? actorSteps(context) : []),
        ...(open.length ? [task(`finish the controller of ${last(iface.qn)}: ${open.join('; ')}`)] : [])
    ];
}

/** A handler of a controller with its route, and the `use` line it needs besides Loco's prelude. */
export interface Handler {
    code: string;
    route: { path: string, verb: string, handler: string };
    uses?: string;
}

const PRELUDE = 'use loco_rs::prelude::*;';

/**
 * Adds handlers and their routes to a controller file. A file that does not exist yet starts with `routes()` alone
 * and is declared in the file above it, which takes its routes: `src/app.rs` at the anchor `cargo loco generate`
 * uses, or, for a file in a folder, the controller of that folder, which `merge`s them into its own.
 */
export function controllerSteps(place: Place, handlers: Handler[], context: MapContext, about: string[] = []): Step[] {
    const parts = place.file.slice('src/controllers/'.length, -'.rs'.length).split('/');
    const file = (count: number) => `src/controllers/${parts.slice(0, count).join('/')}.rs`;
    const header = (count: number) => count === parts.length ? { holds: place.holds, about } : { holds: `The controllers of the module ${parts.slice(0, count).join('.')} of the model.`, about: [] };
    return [
        ...parts.flatMap((name, i): Step[] => [
            { kind: 'template', file: file(i + 1), write: existing => existing ?? `${context.render('web/controller.rs.njk', header(i + 1))}\n` },
            ...(i ? [merged(file(i), name)] : mounted(name))
        ]),
        { kind: 'template', file: place.file, write: existing => handlers.reduce(handled, existing!) }
    ];
}

function handled(text: string, { code, route, uses }: Handler): string {
    if (text.includes(`async fn ${route.handler}(`)) return text;
    return (uses && !text.includes(uses) ? text.replace(PRELUDE, `${PRELUDE}\n\n${uses}`) : text)
        .replace('pub fn routes() -> Routes {', `${code}\n\npub fn routes() -> Routes {`)
        .replace(/\n\}\n$/, `\n        .add(${JSON.stringify(route.path)}, ${route.verb}(${route.handler}))\n}\n`);
}

/** Declares a controller in `controllers/mod.rs` and adds its routes to the app's. */
export function mounted(name: string): Step[] {
    const line = `.add_route(controllers::${name}::routes())`;
    return [
        declare('src/controllers/mod.rs', `pub mod ${name};`),
        {
            kind: 'template', file: 'src/app.rs',
            write: existing => existing!.includes(line) ? existing! : existing!.replace(/AppRoutes::with_default_routes\(\)(\s*\/\/[^\n]*)?/, anchor => `${anchor}\n            ${line}`)
        }
    ];
}

/** Declares a controller in the controller of its folder and merges its routes into that one's. */
function merged(file: string, name: string): Step {
    return {
        kind: 'template', file,
        write: existing => existing!.includes(`pub mod ${name};`) ? existing! : existing!
            .replace(`\n\n${PRELUDE}`, `${existing!.includes('\npub mod ') ? '' : '\n'}\npub mod ${name};\n\n${PRELUDE}`)
            .replace(/\n\}\n$/, `\n        .merge(${name}::routes())\n}\n`)
    };
}

export interface Call {
    name: string;
    verb: string;
    path: string;
    target: string;
    projection?: string;
    picks?: string[];
    /** The interface asks for a signed in user even where the call checks no actor. */
    auth: boolean;
    /** A form of a page posts the call and goes back to the page, rather than JSON in and out. */
    form: boolean;
}

/** An input of the call and where it comes from: the path, or the query string, JSON or form body. */
interface Source {
    param: GraphNode;
    from: 'path' | 'input';
}

/**
 * One handler that runs a query or an action: the inputs from the path and the query string, JSON or form body, records
 * loaded by their id, the actor of the signed in user when the call checks one, the call and the answer: JSON, or for
 * a form the way back to its page with a notice. The reason instead when Rust cannot serve the call.
 */
export function callHandler(call: Call, context: MapContext): { code: string, actor: boolean } | { why: string } {
    const { name, verb, path, form } = call;
    const target = context.node(call.target);
    const names = [...path.matchAll(/\{(\w+)\}/g)].map(m => m[1]);
    if (target?.kind !== 'Query' && target?.kind !== 'Action') return { why: `Rust calls only queries and actions from an endpoint, not ${target?.kind ?? 'nothing'}` };
    if (target.kind === 'Query' && !hasFinder(target, context)) return { why: `${last(target.qn)} has no finder yet` };
    const inputs = context.children(target.qn).filter(c => c.kind === 'Param');
    const entity = target.data.entity ? context.node(target.data.entity as string) : undefined;
    // `{id}` is the action's record; every other path segment names an input.
    const record = target.kind === 'Action' && entity && names.includes('id') && !inputs.some(i => last(i.qn) === 'id');
    const unknown = names.find(n => !(record && n === 'id') && !inputs.some(i => last(i.qn) === n));
    if (unknown) return { why: `the path segment {${unknown}} names no input of ${last(target.qn)}` };
    const sources: Source[] = inputs.map(param => ({ param, from: names.includes(last(param.qn)) ? 'path' : 'input' }));
    if (sources.some(s => manyRecords(s.param, context))) return { why: 'an input holds a list of records' };
    const unposted = form ? sources.find(s => !formWidget(s.param, context)) : undefined;
    if (unposted) return { why: `a form cannot ask for ${last(unposted.param.qn)}` };
    const outside = OUTSIDE(context);
    const pathTypes = names.map(n => record && n === 'id' ? 'i64' : wireType(sources.find(s => last(s.param.qn) === n)!.param, context));
    const fromInput = sources.filter(s => s.from === 'input');
    const query = target.kind === 'Query';
    const size = query ? target.data.pageSize as number | undefined : undefined;
    const inputName = `${pascal(name)}Input`;
    const input = fromInput.length || size || form ? {
        name: inputName,
        fields: [
            ...(form ? [{ name: 'next', type: 'Option<String>', attribute: '#[serde(default)]' }] : []),
            ...fromInput.map(s => ({ name: last(s.param.qn), type: wireType(s.param, context), attribute: durationAttribute(s.param.data.type as TypeData) ?? ((s.param.data.type as TypeData).optional ? '#[serde(default)]' : undefined) })),
            ...(size ? [{ name: 'page', type: 'Option<usize>', attribute: '#[serde(default)]' }] : [])
        ]
    } : undefined;
    const shown = query && call.projection ? shownFields(call.projection, call.picks, context) : [];
    const actor = (query ? !!guardOf(target, context) : takesActor(target, context)) || shown.some(f => f.guard);
    const auth = actor || call.auth;
    const params = [
        ...(auth ? [`${actor ? '' : '_'}auth: auth::JWT`] : []),
        'State(ctx): State<AppContext>',
        ...(names.length === 1 ? [`Path(${names[0]}): Path<${pathTypes[0]}>`] : names.length ? [`Path((${names.join(', ')})): Path<(${pathTypes.join(', ')})>`] : []),
        ...(input ? [form ? `Form(input): Form<${inputName}>` : query || verb === 'GET' || verb === 'DELETE' ? `Query(input): Query<${inputName}>` : `Json(input): Json<${inputName}>`] : [])
    ];
    const body: string[] = [];
    if (form) body.push('let next = input.next.clone();');
    if (actor) body.push('let actor = crate::models::actors::current(&ctx.db, &auth).await?;');
    const args = sources.map(s => {
        const value = s.from === 'path' ? last(s.param.qn) : `input.${last(s.param.qn)}`;
        const loaded = loadRecord(s.param, value, !query || !borrowed(s.param, context), context);
        if (!loaded) return value;
        body.push(`let ${last(s.param.qn)} = ${loaded};`);
        return borrowed(s.param, context) && query ? `&${last(s.param.qn)}` : last(s.param.qn);
    });
    if (query) {
        const owner = `${modulePath(entity!.module)}::${last(entity!.qn)}`;
        body.push(`let records = ${owner}::${snake(last(target.qn))}(${['&ctx.db', ...(actor && guardOf(target, context) ? ['&actor'] : []), ...args, ...(size ? ['input.page.unwrap_or(0)'] : [])].join(', ')}).await?;`);
        body.push(...answer(call, shown, context));
    } else {
        const self = entity && snake(last(entity.qn));
        if (record) body.push(`let mut ${self} = crate::models::stored::found(${qualify(entity!, outside)}::find_by_id(&ctx.db, id).await)?;`);
        else if (entity) return { why: `the path has no {id} for the ${last(entity.qn)} that ${last(target.qn)} runs on` };
        const stores = storeFunctions(actionCode(target, context).creating);
        for (const [store] of stores) body.push(`let mut ${store} = Vec::new();`);
        const closures = stores.map(([store, e, verb]) => verb === 'create'
            ? `&mut |record: ${qualify(e, outside)}| { ${store}.push(record); Ok(()) }`
            : `&mut |record: &${qualify(e, outside)}| { ${store}.push(record.clone()); Ok(()) }`);
        const run = `${modulePath(target.module)}::${snake(last(target.qn))}(${[...(actor ? ['&actor'] : []), ...(self ? [`&mut ${self}`] : []), ...args, ...closures].join(', ')})`;
        if (form) body.push(`if let Err(error) = ${run} {`, '    return format::redirect(&crate::views::appling::back(next.as_deref(), &error.to_string()));', '}');
        else body.push(`${run}?;`);
        if (self) body.push(`${self}.save(&ctx.db).await?;`);
        for (const [store, , verb] of stores) {
            body.push(verb === 'delete' ? `for record in ${store} {` : `for mut record in ${store} {`, `    record.${verb === 'delete' ? 'delete' : 'save'}(&ctx.db).await?;`, '}');
        }
        body.push(form ? `format::redirect(&crate::views::appling::back(next.as_deref(), ${JSON.stringify(`${title(last(target.qn))}: done`)}))` : self ? `format::json(&${self})` : 'format::empty()');
    }
    const what = query ? `the records of ${target.qn}` : `runs ${target.qn}`;
    const code = context.render('web/handler.rs.njk', { verb, path, what, input, signature: signature(`async fn ${name}`, params, ' -> Result<Response>'), body });
    return { code, actor };
}

/** The answer of a query endpoint: the records, as the projection when it names one, with only the picked fields and without those the actor may not read. */
function answer(call: Call, shown: Shown[], context: MapContext): string[] {
    if (!call.projection) return ['format::json(records)'];
    const projection = qualify(context.node(call.projection)!, OUTSIDE(context));
    const picked = call.picks?.length ? `        object.retain(|key, _| [${shown.map(f => JSON.stringify(f.name)).join(', ')}].contains(&key.as_str()));` : undefined;
    const guarded = shown.filter(f => f.guard);
    if (!picked && !guarded.length) return [`let shown: Vec<${projection}> = records.iter().map(Into::into).collect();`, 'format::json(shown)'];
    return [
        'let mut shown = Vec::new();',
        'for record in &records {',
        `    let mut value = crate::models::stored::to_json(&${projection}::from(record))?;`,
        '    if let Some(object) = value.as_object_mut() {',
        ...(picked ? [picked] : []),
        ...guarded.flatMap(f => [`        if !${f.guard}(&actor, record) {`, `            object.remove(${JSON.stringify(f.name)});`, '        }']),
        '    }',
        '    shown.push(value);',
        '}',
        'format::json(shown)'
    ];
}

export interface Shown {
    name: string;
    label: string;
    /** The check that lets the actor read the field, when a policy narrows it. */
    guard?: string;
}

/**
 * The fields a component or endpoint shows of a projection: the picked ones or all, each with its label from the
 * module's messages and the read check of the entity field it shows (or a computed field names) when a policy narrows it.
 */
export function shownFields(projectionQn: string, picks: string[] | undefined, context: MapContext): Shown[] {
    const projection = context.node(projectionQn)!;
    const guards = readGuardedFields(projectedEntity(projection, context), context);
    const chosen = picks?.length ? picks.map(p => context.node(p)!) : context.children(projection.qn).filter(c => c.kind === 'ProjectionField');
    return chosen.map(field => {
        const named = field.data.value ? namesIn(field.data.value as ExprData) : [last(field.qn)];
        const guard = named.map(n => guards.get(n)).find(Boolean);
        return { name: last(field.qn), label: label(`${last(projection.qn)}.${last(field.qn)}`, last(field.qn), projection.module, context), guard };
    });
}

function namesIn(expr: unknown): string[] {
    if (!expr || typeof expr !== 'object') return [];
    const node = expr as { $type?: string, name?: string };
    const own = node.$type === 'NameExpr' && node.name ? [node.name] : [];
    return [...own, ...Object.values(expr).flatMap(value => Array.isArray(value) ? value.flatMap(namesIn) : namesIn(value))];
}

/** The text of a message key in the module's messages, the language that pages show; the name as words without one. */
export function label(key: string, name: string, module: string, context: MapContext): string {
    const messages = labelMessages(module, context);
    const entry = ((messages?.data.entries ?? []) as { key: string, text: string }[]).find(e => e.key === key);
    return entry?.text ?? title(name);
}

/** The messages of a module that the generated pages show: English if the module has it, else its first. */
export function labelMessages(module: string, context: MapContext): GraphNode | undefined {
    const all = context.children(module).filter(c => c.kind === 'Messages');
    return all.find(m => last(m.qn) === 'en') ?? all[0];
}

/** "placed_at" and "OrderDetail" as "Placed at" and "Order detail". */
export function title(name: string): string {
    const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

/** How an input travels over HTTP: a record as its id, everything else as its own type. */
function wireType(param: GraphNode, context: MapContext): string {
    const type = param.data.type as TypeData;
    if (isRecord(type, context)) return type.optional ? 'Option<i64>' : 'i64';
    return typeOf(type, OUTSIDE(context));
}

const WIDGETS: { [primitive: string]: string } = {
    String: 'text', Uuid: 'text', File: 'text', Text: 'textarea', Int: 'number', Decimal: 'number', Money: 'number', Date: 'date', Bool: 'select'
};

/** The input of a form that asks for an input of an action: undefined where a form cannot post the value, such as a time, a list or a value object. */
export function formWidget(param: GraphNode, context: MapContext): { widget: string, choices: string[] } | undefined {
    const type = param.data.type as TypeData;
    if (type.many) return undefined;
    const decl = type.decl ? context.node(type.decl) : undefined;
    if (decl?.kind === 'Entity') return { widget: 'number', choices: [] };
    if (decl?.kind === 'Enum') return { widget: 'select', choices: context.children(decl.qn).filter(c => c.kind === 'EnumLiteral').map(l => last(l.qn)) };
    if (decl) return undefined;
    const widget = WIDGETS[type.primitive ?? ''];
    if (!widget) return undefined;
    const name = last(param.qn);
    if (widget === 'select') return { widget, choices: ['true', 'false'] };
    return { widget: widget === 'text' && /password/.test(name) ? 'password' : widget === 'text' && /email/.test(name) ? 'email' : widget, choices: [] };
}

/** Loads the record an id names, as the call takes it; undefined for an input that is no record. */
function loadRecord(param: GraphNode, id: string, boxed: boolean, context: MapContext): string | undefined {
    const type = param.data.type as TypeData;
    if (!isRecord(type, context)) return undefined;
    const entity = qualify(context.node(type.decl!)!, OUTSIDE(context));
    if (type.optional) return `match ${id} { Some(id) => Some(Box::new(crate::models::stored::found(${entity}::find_by_id(&ctx.db, id).await)?)), None => None }`;
    return boxed ? `Box::new(crate::models::stored::found(${entity}::find_by_id(&ctx.db, ${id}).await)?)` : `crate::models::stored::found(${entity}::find_by_id(&ctx.db, ${id}).await)?`;
}

export function isRecord(type: TypeData, context: MapContext): boolean {
    return !!type.decl && context.node(type.decl)?.kind === 'Entity';
}

function manyRecords(param: GraphNode, context: MapContext): boolean {
    const type = param.data.type as TypeData;
    return !!type.many && isRecord(type, context);
}

/**
 * Which actor of the model a signed in user acts as: the `actors` table (one row per user, the actor as JSON), its
 * entity and model file with `current` and `grant`, and the task `cargo loco task actor` that grants one.
 */
export function actorSteps(context: MapContext): Step[] {
    const migration = 'm20260101_000000_actors';
    const example = context.graph.nodes.find(n => n.kind === 'Actor')?.qn ?? 'Shopper';
    return [
        { kind: 'template', file: `migration/src/${migration}.rs`, write: () => `${context.render('actors/migration.rs.njk', {})}\n` },
        migrationList(migration),
        { kind: 'template', file: 'src/models/_entities/actors.rs', write: () => `${context.render('actors/entity.rs.njk', {})}\n` },
        ...entityDeclarations('actors'),
        { kind: 'template', file: 'src/models/actors.rs', write: () => `${context.render('actors/model.rs.njk', {})}\n` },
        declare('src/models/mod.rs', 'pub mod actors;'),
        { kind: 'template', file: 'src/tasks/actor.rs', write: () => `${context.render('actors/task.rs.njk', { example })}\n` },
        declare('src/tasks/mod.rs', 'pub mod actor;'),
        {
            kind: 'template', file: 'src/app.rs',
            write: existing => existing!.includes('tasks::actor::GrantActor') ? existing! : existing!.replace(/( *)\/\/ tasks-inject[^\n]*/, (anchor, indent: string) => `${anchor}\n${indent}tasks.register(tasks::actor::GrantActor);`)
        }
    ];
}
