import { fileURLToPath } from 'node:url';
import { aboutOf, type CodegenExtension, type MapContext, type Step } from '@appling/codegen';
import { coveredByScenarios, scenarioSteps, Simulator, throughPath, UNKNOWN, type Actor as SimActor, type ExprData, type Graph, type GraphNode, type Record as SimRecord, type ScenarioStepData, type TypeData, type Value } from '@appling/model';
import { accessFile, accessOf, accessSteps, actorFields, actorFieldType, declareStep, durationAttribute, durationSteps, PRIMITIVES, roleCondition, tenantOf, tenantPaths } from './access.js';
import { encryptionSetup, moduleBlock, storeSteps, tableOf } from './store.js';
import { interfaceSteps } from './web.js';
import { layoutSteps, messagesSteps, navigationSteps, pageSteps } from './pages.js';
import { placeOf } from './place.js';
import { enumVariant, KEYWORDS, moduleFile, modulePath, pascal, qualify, rustExpr, rustTerm, signature, snake, type RustScope } from './rust.js';

const OPERATIONS = ['read', 'create', 'update', 'delete'];

/** The phase of `cargo fmt`, after the last step that writes Rust. */
const FORMATTED = 2;

const extension: CodegenExtension = {
    name: '@appling/codegen-rust',
    templates: fileURLToPath(new URL('../templates', import.meta.url)),
    test: ['cargo', 'test'],
    syncExclude: ['target/**', 'Cargo.lock', '*.sqlite', '*.sqlite-*'],
    prerequisites: [
        { name: 'Rust', command: ['cargo', '--version'], expect: /cargo 1\.(9[4-9]|\d{3})/, hint: 'install Rust 1.94 or later' },
        { name: 'rustfmt', command: ['cargo', 'fmt', '--version'], hint: 'install rustfmt: rustup component add rustfmt' },
        { name: 'Loco', command: ['loco', '--version'], expect: /\b1\.4\./, hint: 'install the Loco CLI: cargo install loco --version 1.4.0 --locked' }
    ],

    // `loco new` writes the SaaS starter (SQLite, async workers, server side views) into the out folder, named by the crate.
    setup: context => [
        { kind: 'command', run: ['loco', 'new', '-p', '.', '-n', crate(context), '--db', 'sqlite', '--bg', 'async', '--assets', 'serverside', '-a'], cwd: '..', creates: ['Cargo.toml', 'src/', 'migration/', 'config/', 'assets/', 'tests/'] },
        { kind: 'command', run: ['cargo', 'add', 'chrono', '--features', 'serde'] },
        { kind: 'command', run: ['cargo', 'add', 'rust_decimal', '--features', 'serde'] },
        ...encryptionSetup(context),
        // After every template: the CI that `loco new` ships checks the formatting, of Loco's own files too.
        { kind: 'command', run: ['cargo', 'fmt', '--all'], phase: FORMATTED }
    ],

    steps(node, context) {
        switch (node.kind) {
            case 'Module': return moduleSteps(node, context);
            case 'Enum': return [append(node, context, enumBlock(node, context))];
            case 'ValueType': return [append(node, context, structBlock(node, context, 'value type')), ...storedDurations(node, context)];
            case 'Event': return [
                append(node, context, structBlock(node, context, 'event')),
                ...storedDurations(node, context),
                patch(moduleFile(node.module), text => text.replace(/(pub enum Event \{[\s\S]*?)(\n\})/, (_, head, end) => `${head}\n    ${last(node.qn)}(${last(node.qn)}),${end}`))
            ];
            case 'ErrorDecl': return [patch(moduleFile(node.module), text => text.includes(`    ${last(node.qn)},\n`) ? text : text.replace(/(pub enum Error \{[\s\S]*?)(\n\})/, (_, head, end) => `${head}\n    ${last(node.qn)},${end}`))];
            case 'Entity': return [...entityFileSteps(node, context), append(node, context, entityBlock(node, context)), ...storedDurations(node, context), ...storeSteps(node, context), ...guardSteps(node, context)];
            case 'Field': return fieldSteps(node, context);
            case 'Invariant': return [...(validation(node, context) ? [] : [task(`check the invariant "${node.data.label}" in validate: ${node.props.condition}`)]), ...invariantTestSteps(node, context)];
            case 'Policy': return [...policySteps(node, context), ...policyTestSteps(node, context)];
            case 'Role':
            case 'Actor':
            case 'Tenant':
                return accessSteps(node, context);
            case 'Action': return actionSteps(node, context);
            case 'Machine': return machineSteps(node, context);
            case 'Transition': return transitionTestSteps(node, context);
            case 'Scenario': return node.data.call ? scenarioTestSteps(node, context) : [];
            case 'EnumLiteral':
            case 'Param':
            case 'SetEffect':
            case 'CreateEffect':
            case 'EmitEffect':
            case 'ForEffect':
            case 'UpdateEffect':
            case 'DeleteEffect':
            case 'ExternalOperation':
            case 'ProjectionField':
            case 'Endpoint':
                return [];
            case 'Query': return [...guardSteps(node, context), ...queryFilterSteps(node, context), ...queryLoadSteps(node, context)];
            case 'UseCase':
                return [...guardSteps(node, context), task(`implement the use case ${last(node.qn)} on top of the generated domain module, with the storage, HTTP and scheduling crates of your choice`)];
            case 'External':
                return [leftToCode(`implement a client for ${last(node.qn)} with the HTTP library of your choice`)];
            case 'Projection': return projectionSteps(node, context);
            case 'Interface': return interfaceSteps(node, context);
            case 'Page': return pageSteps(node, context);
            case 'Layout': return layoutSteps(node, context);
            case 'Navigation': return navigationSteps(node, context);
            case 'Messages': return messagesSteps(node, context);
            case 'Flow': return [task(`guide people through ${((node.data.pages ?? []) as string[]).map(last).join(', ')} for the use case ${last(String(node.data.usecase))}, for example with links between the pages`)];
            case 'Job':
                return [task(`implement the ${node.kind.toLowerCase()} ${last(node.qn)} on top of the generated domain module, with the storage, HTTP and scheduling crates of your choice`)];
            default: return undefined;
        }
    }
};

export default extension;

/** A module becomes `src/models/<module>.rs` with its error and event enums and a test module, declared by its parent. */
function moduleSteps(module: GraphNode, context: MapContext): Step[] {
    const start = `${context.render('domain/module.rs.njk', { qn: module.qn })}\n`;
    const declaration = `pub mod ${last(module.qn)};`;
    return [
        module.qn.includes('.') ? declared(moduleFile(module.qn.slice(0, module.qn.lastIndexOf('.'))), `${declaration}\n`) : declareStep('src/models/mod.rs', declaration),
        patch(moduleFile(module.qn), existing => existing || start)
    ];
}

/** Declares the files below a module's file at its top, after the header: its test module stays the end of the file. */
function declared(file: string, lines: string): Step {
    return patch(file, text => text.includes(lines) ? text : text.replace(/^(\/\/![^\n]*\n\n(?:pub (?:mod|use) [\w:*]+;\n)*)\n?/, (_, head: string) => `${head}${lines}\n`));
}

/**
 * The file of an entity that has one of its own: declared in its module's file, which exports what the file holds,
 * so every name keeps its path `<module>::<name>`.
 */
function entityFileSteps(entity: GraphNode, context: MapContext): Step[] {
    const place = placeOf(entity, context);
    const root = moduleFile(entity.module);
    if (place.file === root) return [];
    const name = snake(last(entity.qn));
    return [
        declared(root, `pub mod ${name};\npub use ${name}::*;\n`),
        patch(place.file, text => text || `${context.render('domain/entity-file.rs.njk', place)}\n`)
    ];
}

function enumBlock(node: GraphNode, context: MapContext): string {
    const variants = context.children(node.qn).map(l => ({ literal: last(l.qn), name: pascal(last(l.qn)) }));
    return context.render('domain/enum.rs.njk', { qn: node.qn, name: last(node.qn), about: about(node), variants });
}

/** A node's `describe` text and annotation as doc comment lines, trimmed so an indented line does not become a doctest. */
export function about(node: GraphNode): string[] {
    return aboutOf(node)?.split('\n').map(line => line.trim()) ?? [];
}

function structBlock(node: GraphNode, context: MapContext, what: string): string {
    const scope = rustScope(node, context);
    const fields = fieldsOf(node, context).filter(f => !f.data.derived).map(f => fieldData(f, scope));
    return context.render('domain/struct.rs.njk', { what, qn: node.qn, name: last(node.qn), about: about(node), fields });
}

/** A stored field of a struct, with its serde attribute when it holds a duration. */
function fieldData(field: GraphNode, scope: RustScope) {
    const type = field.data.type as TypeData;
    return { attribute: durationAttribute(type), name: last(field.qn), type: typeOf(type, scope) };
}

/** The serde helper for durations, when a stored field of the struct holds one. */
function storedDurations(node: GraphNode, context: MapContext): Step[] {
    return durationSteps(context, fieldsOf(node, context).filter(f => !f.data.derived).map(f => f.data.type as TypeData));
}

/** An entity becomes a struct with an id, `new` taking the fields without default, methods for derived fields, and `validate`. */
function entityBlock(entity: GraphNode, context: MapContext): string {
    const name = last(entity.qn);
    const scope = rustScope(entity, context);
    const fields = fieldsOf(entity, context);
    const stored = fields.filter(f => !f.data.derived);
    const initial = stored.map(f => {
        const type = f.data.type as TypeData;
        const value = defaultValue(f, scope) ?? (type.many ? 'Vec::new()' : type.optional ? 'None' : last(f.qn));
        return value === last(f.qn) ? value : `${last(f.qn)}: ${value}`;
    });
    const derived = fields.filter(f => f.data.derived).flatMap(field => {
        const code = rustExpr(field.data.derived as ExprData, { ...scope, self: 'self' });
        return code ? [{ qn: field.qn, name: last(field.qn), type: typeOf(field.data.type as TypeData, scope), code: coerce(code, field) }] : [];
    });
    const checks = context.children(entity.qn).filter(n => n.kind === 'Invariant').flatMap(invariant => {
        const condition = validation(invariant, context);
        return condition ? [{ condition, label: String(invariant.data.label) }] : [];
    });
    const path = tenantPaths(context).get(entity.qn);
    const tenant = path && tenantOf(context)!;
    return context.render('domain/entity.rs.njk', {
        qn: entity.qn, name, about: about(entity),
        fields: stored.map(f => fieldData(f, scope)),
        create: signature('pub fn new', requiredFields(entity, context, scope).map(f => `${last(f.qn)}: ${typeOf(f.data.type as TypeData, scope)}`), ' -> Self', '    '),
        initial, derived, checks,
        tenant: tenant && {
            trait: accessPath(scope, 'Tenanted'),
            entity: tenant.data.entity,
            qn: tenant.qn,
            path: ['self', ...path.map(f => (f.data.type as TypeData).optional ? `${last(f.qn)}.as_ref()?` : last(f.qn))].join('.')
        }
    });
}

/** The stored fields that `new` takes: required, not lists, and without a default Rust can say. */
function requiredFields(entity: GraphNode, context: MapContext, scope: RustScope): GraphNode[] {
    return fieldsOf(entity, context).filter(f => {
        const type = f.data.type as TypeData;
        return !f.data.derived && !type.optional && !type.many && !defaultValue(f, scope);
    });
}

function fieldSteps(field: GraphNode, context: MapContext): Step[] | undefined {
    const owner = context.node(parentOf(field.qn))!;
    if (owner.kind === 'Event' || owner.kind === 'ValueType') return [];
    if (owner.kind === 'Actor') return actorFieldType(field, context) ? [] : [task(`add the field ${last(field.qn)} of ${owner.qn} to the Actor of the access module; enums and value types have no form there yet`)];
    if (owner.kind !== 'Entity') return undefined;
    const scope = { ...rustScope(owner, context), self: 'self' };
    const tasks: Step[] = [];
    if (field.data.derived && !rustExpr(field.data.derived as ExprData, scope)) tasks.push(task(`implement the derived field ${last(field.qn)} = ${field.props.derived}`));
    if (field.data.default && !defaultValue(field, scope)) tasks.push(task(`set the default of ${last(field.qn)} to ${field.props.default} in ${last(owner.qn)}::new`));
    return tasks;
}

function validation(invariant: GraphNode, context: MapContext): string | undefined {
    return rustExpr(invariant.data.condition as ExprData, { ...rustScope(context.node(parentOf(invariant.qn))!, context), self: 'self' });
}

/**
 * An action becomes a function on `&mut` its entity: preconditions, the state transition, effects, and the emitted
 * events. Its guessed test is left out when a scenario calls the action; the scenario's test replaces it.
 */
function actionSteps(action: GraphNode, context: MapContext): Step[] {
    const { code, tasks } = actionCode(action, context);
    return [append(action, context, code), ...guardSteps(action, context), ...tasks, ...(covered(context).has(action.qn) ? [] : testSteps(action, context))];
}

/** The function of an action, the tasks for what Rust cannot say in it, and the entities it creates through `create_<entity>`. */
export function actionCode(action: GraphNode, context: MapContext): { code: string, tasks: Step[], creating: Creating } {
    const entity = action.data.entity ? context.node(action.data.entity as string) : undefined;
    const self = entity ? snake(last(entity.qn)) : undefined;
    const scope = { ...rustScope(action, context), self };
    const tasks: Step[] = [];
    const body: string[] = [];
    const guard = guardOf(action, context);
    if (guard) body.push(`if !${guard.name}(${guardArgs(guard, 'action', context)}) {`, `    return Err(Error::Forbidden { action: ${JSON.stringify(last(action.qn))} });`, '}');
    ((action.data.preconditions ?? []) as { condition: ExprData, error?: string }[]).forEach((precondition, i) => {
        const condition = rustExpr(precondition.condition, scope);
        const text = (action.props.preconditions as string[])[i];
        if (!condition) {
            tasks.push(task(`check the precondition ${text} in ${last(action.qn)}`));
            return;
        }
        const error = precondition.error ? `Error::${last(precondition.error)}` : `Error::Precondition { action: ${JSON.stringify(last(action.qn))}, condition: ${JSON.stringify(text)} }`;
        body.push(`if !(${condition}) {`, `    return Err(${error});`, '}');
    });
    const transitions = context.graph.nodes.filter(n => n.kind === 'Transition' && n.data.action === action.qn);
    const creating = storing(action);
    if (transitions.length && self) body.push(...transitionMatch(transitions, self, last(action.qn), scope, context, tasks, creating));
    body.push(...effectBlock(action, self, scope, context, tasks, creating));
    const emits = body.some(l => l.includes('events.push('));
    const params = context.children(action.qn).filter(c => c.kind === 'Param').map(p => {
        const used = body.some(l => new RegExp(`\\b${last(p.qn)}\\b`).test(l));
        return `${used ? '' : '_'}${last(p.qn)}: ${typeOf(p.data.type as TypeData, scope)}`;
    });
    const actor = guard || enforced(context) ? [`${body.some(l => /\bactor\b/.test(l)) ? '' : '_'}actor: &${accessPath(scope, 'Actor')}`] : [];
    const stores = storeFunctions(creating).map(([name, e, verb]) => `${name}: &mut dyn FnMut(${verb === 'create' ? '' : '&'}${qualify(e, scope)}) -> Result<(), Error>`);
    const code = context.render('behavior/action.rs.njk', {
        qn: action.qn,
        about: about(action),
        signature: signature(`pub fn ${snake(last(action.qn))}`, [...actor, ...(entity ? [`${self}: &mut ${qualify(entity, scope)}`] : []), ...params, ...stores], ' -> Result<Vec<Event>, Error>'),
        stores: stores.length > 0, emits, body
    });
    return { code, tasks, creating };
}

/** Whether an action's function takes the actor: when a check guards it or the model has any policy. */
export function takesActor(action: GraphNode, context: MapContext): boolean {
    return !!guardOf(action, context) || enforced(context);
}

/**
 * `in_<query>`: whether a record is among the query's results for its inputs, by the filter. Loading, sorting and
 * paging stay with the storage, the query's task; nothing when the filter does not translate.
 */
function queryFilterSteps(query: GraphNode, context: MapContext): Step[] {
    if (!query.data.filter) return [];
    const entity = context.node(query.data.entity as string)!;
    const self = snake(last(entity.qn));
    const scope = { ...rustScope(query, context), self };
    const condition = rustExpr(query.data.filter as ExprData, scope);
    if (!condition) return [];
    const used = (name: string) => new RegExp(`\\b${name}\\b`).test(condition) ? name : `_${name}`;
    const inputs = context.children(query.qn).filter(c => c.kind === 'Param');
    const params = [
        `${used(self)}: &${qualify(entity, scope)}`,
        ...inputs.map(p => `${used(last(p.qn))}: ${borrowed(p, context) ? `&${qualify(context.node((p.data.type as TypeData).decl!)!, scope)}` : typeOf(p.data.type as TypeData, scope)}`)
    ];
    const code = context.render('application/query-filter.rs.njk', { qn: query.qn, about: about(query), inputs: inputs.length > 0, signature: signature(`pub fn in_${snake(last(query.qn))}`, params, ' -> bool'), condition });
    return [append(query, context, code)];
}

/**
 * A query as a finder on its entity in the entity's model file: loads every record, keeps those the filter and
 * the query's check let through, sorts and pages them. A task when the filter or a sort does not translate.
 */
function queryLoadSteps(query: GraphNode, context: MapContext): Step[] {
    const entity = context.node(query.data.entity as string)!;
    const self = snake(last(entity.qn));
    const scope = { ...rustScope(query, context), self };
    const inputs = context.children(query.qn).filter(c => c.kind === 'Param');
    const { filter, sorts } = finderParts(query, context);
    if (!hasFinder(query, context)) {
        return [task(`implement the query ${last(query.qn)} as a finder on ${last(entity.qn)}; its filter or a sort does not translate`)];
    }
    const args = inputs.map(p => borrowed(p, context) ? last(p.qn) : `${last(p.qn)}.clone()`);
    const guard = guardOf(query, context);
    const keep = [
        ...(filter ? [`${modulePath(query.module)}::in_${snake(last(query.qn))}(${[self, ...args].join(', ')})`] : []),
        ...(guard ? [`${modulePath(query.module)}::${guard.name}(${guardArgs(guard, 'check', context)})`] : [])
    ];
    const size = query.data.pageSize as number | undefined;
    const params = [
        'db: &C',
        ...(guard ? [`actor: &${accessPath(scope, 'Actor')}`] : []),
        ...inputs.map(p => `${last(p.qn)}: ${borrowed(p, context) ? `&${qualify(context.node((p.data.type as TypeData).decl!)!, { ...scope, module: '' })}` : typeOf(p.data.type as TypeData, { ...scope, module: '' })}`),
        ...(size ? ['page: usize'] : [])
    ];
    const code = context.render('application/query.rs.njk', {
        qn: query.qn, about: about(query), record: `${modulePath(entity.module)}::${last(entity.qn)}`,
        signature: signature(`pub async fn ${snake(last(query.qn))}<C: ConnectionTrait + Sync>`, params, ' -> Result<Vec<Self>, DbErr>', '    '),
        self, keep: keep.join(' && '), order: (sorts as string[]).reduce((all, key) => all ? `${all}.then_with(|| ${key})` : key, ''), size
    });
    return [{ kind: 'template', file: `src/models/${tableOf(entity)}.rs`, write: existing => `${existing!.trimEnd()}\n\n${code}\n` }];
}

/** The filter and the sort keys of a query's finder in Rust, undefined where they do not translate. */
function finderParts(query: GraphNode, context: MapContext): { filter?: string, sorts: (string | undefined)[] } {
    const scope = { ...rustScope(query, context), self: snake(last(query.data.entity as string)) };
    const filter = query.data.filter ? rustExpr(query.data.filter as ExprData, scope) : undefined;
    const sorts = ((query.data.sorts ?? []) as { field: string, direction: string }[]).map(sort => sortKey(context.node(sort.field)!, sort.direction === 'desc', context));
    return { filter, sorts };
}

/** Whether the query gets a finder on its entity, which an endpoint can call. */
export function hasFinder(query: GraphNode, context: MapContext): boolean {
    const { filter, sorts } = finderParts(query, context);
    return !(query.data.filter && !filter) && !sorts.includes(undefined);
}

/** How two records compare by a field for a sort: enums by their literal, records by their id, values by their order. */
function sortKey(field: GraphNode, desc: boolean, context: MapContext): string | undefined {
    const type = field.data.type as TypeData;
    if (type.many || field.data.derived) return undefined;
    const name = last(field.qn);
    const [first, second] = desc ? ['b', 'a'] : ['a', 'b'];
    const decl = type.decl ? context.node(type.decl) : undefined;
    const key = decl?.kind === 'Enum' ? (type.optional ? '.map(|v| v.as_str())' : '.as_str()') : decl?.kind === 'Entity' ? (type.optional ? '.as_ref().map(|v| v.id)' : '.id') : '';
    if (decl && !key) return undefined;
    return `${first}.${name}${key}.cmp(&${second}.${name}${key})`;
}

/** The entity a projection shows: its source, or the entity of its source query. */
export function projectedEntity(projection: GraphNode, context: MapContext): GraphNode {
    const source = context.node(projection.data.source as string)!;
    return source.kind === 'Query' ? context.node(source.data.entity as string)! : source;
}

/**
 * A projection becomes a response type in `src/dtos/<module>.rs`, a struct with `From<&Entity>`: a field of the entity is copied (a record as its id), a
 * derived field calls its method, a computed field translates its expression. A task for a field Rust cannot say.
 */
function projectionSteps(projection: GraphNode, context: MapContext): Step[] {
    const entity = projectedEntity(projection, context);
    // The file is outside the models, so every name is written by its crate path.
    const scope = { ...rustScope(projection, context), module: '', self: 'record' };
    const tasks: Step[] = [];
    const fields = context.children(projection.qn).filter(c => c.kind === 'ProjectionField').flatMap(field => {
        const name = last(field.qn);
        const shown = projectedField(field, entity, scope, context);
        if (!shown) tasks.push(task(`add the field ${name} to the projection ${last(projection.qn)}: ${field.props.value ?? name}`));
        return shown ? [{ name, ...shown }] : [];
    });
    const code = context.render('application/projection.rs.njk', { qn: projection.qn, source: entity.qn, about: about(projection), name: last(projection.qn), entity: qualify(entity, scope), fields });
    return [...moduleBlock('dtos', projection.module, context.render('application/dtos.rs.njk', { module: projection.module }), code), ...tasks];
}

function projectedField(field: GraphNode, entity: GraphNode, scope: RustScope, context: MapContext): { type: string, value: string } | undefined {
    const value = field.data.value as ExprData | undefined;
    if (value) {
        const primitive = /^(\w+)(\?)?$/.exec(value.type ?? '');
        if (!primitive || !PRIMITIVES[primitive[1]]) return undefined;
        const type: TypeData = { $type: 'TypeRef', primitive: primitive[1], optional: !!primitive[2] };
        const code = assigned({ ...field, data: { type } }, value, scope);
        return code ? { type: typeOf(type, scope), value: code } : undefined;
    }
    const source = context.node(`${entity.qn}.${last(field.qn)}`);
    if (source?.kind !== 'Field') return undefined;
    const type = source.data.type as TypeData;
    const name = last(source.qn);
    if (source.data.derived) return rustExpr(source.data.derived as ExprData, { ...scope, self: 'self' }) ? { type: typeOf(type, scope), value: `record.${name}()` } : undefined;
    if (type.decl && context.node(type.decl)?.kind === 'Entity') {
        if (type.many) return { type: 'Vec<i64>', value: `record.${name}.iter().map(|item| item.id).collect()` };
        return type.optional ? { type: 'Option<i64>', value: `record.${name}.as_ref().map(|item| item.id)` } : { type: 'i64', value: `record.${name}.id` };
    }
    return { type: typeOf(type, scope), value: `record.${name}.clone()` };
}

/** What the policy checks of an element receive besides the actor: the record they guard and the inputs. */
interface Guard {
    /** The guarded record's entity: the entity itself, or the entity of the action or query. */
    entity?: GraphNode;
    params: GraphNode[];
    /** The public check, such as `can_place_order`. */
    name: string;
}

/**
 * The public check of an element, when one applies. Once the model has any policy, every entity gets
 * `can_<op>_<entity>`, every action `can_<action>` (its entity's update check and its own policies; an action
 * without an entity that only creates records leaves the check to the create check of the created entity),
 * and every query `can_<query>` (its entity's read check and its own policies); what no policy covers is
 * denied. A use case gets `can_<use case>` for its own policies. Without policies, only the tenant guards actions.
 */
export function guardOf(owner: GraphNode, context: MapContext): Guard | undefined {
    const own = policiesOf(owner, context);
    const entityQn = owner.kind === 'Entity' ? owner.qn : owner.data.entity as string | undefined;
    const entity = entityQn ? context.node(entityQn) : undefined;
    const applies = own.length > 0 || (enforced(context)
        ? owner.kind === 'Entity' || owner.kind === 'Query' || (owner.kind === 'Action' && (!!entity || !creates(owner, context)))
        : owner.kind === 'Action' && !!entity && tenantPaths(context).has(entity.qn));
    if (!applies) return undefined;
    const params = owner.kind === 'Action' || owner.kind === 'UseCase' || owner.kind === 'Query' ? context.children(owner.qn).filter(c => c.kind === 'Param') : [];
    return { entity, params, name: checkName(owner, context) };
}

/**
 * `can_<element>`, or `can_run_<element>` for an action, query or use case whose name would be the check of an
 * entity of its module, such as the action `CreateCard` and `can_create_card` of the entity `Card`.
 */
function checkName(owner: GraphNode, context: MapContext): string {
    const name = `can_${snake(last(owner.qn))}`;
    if (owner.kind === 'Entity') return name;
    const taken = context.children(owner.module).some(n => n.kind === 'Entity' && OPERATIONS.some(op => name === `can_${op}_${snake(last(n.qn))}`));
    return taken ? `can_run_${snake(last(owner.qn))}` : name;
}

/** Whether the model has any policy: then an operation that no policy covers is denied. */
export function enforced(context: MapContext): boolean {
    return context.graph.nodes.some(n => n.kind === 'Policy');
}

/** Whether an action, or a transition it runs, creates a record. */
function creates(action: GraphNode, context: MapContext): boolean {
    const transitions = context.graph.nodes.filter(n => n.kind === 'Transition' && n.data.action === action.qn);
    return [action, ...transitions].some(n => context.children(n.qn).some(c => c.kind === 'CreateEffect'));
}

function policiesOf(owner: GraphNode, context: MapContext): GraphNode[] {
    return context.children(owner.qn).filter(c => c.kind === 'Policy');
}

/** A parameter that a check borrows: a single, required record. Everything else is passed by value. */
export function borrowed(param: GraphNode, context: MapContext): boolean {
    const type = param.data.type as TypeData;
    return !!type.decl && !type.many && !type.optional && context.node(type.decl)?.kind === 'Entity';
}

/** The parameters of a check, with `_` before those the body does not read. */
function guardParams(guard: Guard, scope: RustScope, context: MapContext, body: string): string[] {
    const used = (name: string) => new RegExp(`\\b${name}\\b`).test(body) ? name : `_${name}`;
    return [
        `${used('actor')}: &${accessPath(scope, 'Actor')}`,
        ...(guard.entity ? [`${used(snake(last(guard.entity.qn)))}: &${qualify(guard.entity, scope)}`] : []),
        ...guard.params.map(p => `${used(last(p.qn))}: ${borrowed(p, context) ? `&${qualify(context.node((p.data.type as TypeData).decl!)!, scope)}` : typeOf(p.data.type as TypeData, scope)}`)
    ];
}

/** The arguments of a call to a check: from an action, which holds the inputs by value, or from another check. */
function guardArgs(guard: Guard, from: 'action' | 'check', context: MapContext): string {
    return [
        'actor',
        ...(guard.entity ? [snake(last(guard.entity.qn))] : []),
        ...guard.params.map(p => borrowed(p, context) ? (from === 'action' ? `&${last(p.qn)}` : last(p.qn)) : `${last(p.qn)}.clone()`)
    ].join(', ');
}

/**
 * The public checks of an element, combining its policies (and, for an action or a query, the update or read
 * check of its entity, or the tenant) with `&&`, false when there is nothing to combine. An entity gets one per
 * operation, false where no policy grants it, and one per operation and field that a field policy narrows.
 */
function guardSteps(owner: GraphNode, context: MapContext): Step[] {
    const guard = guardOf(owner, context);
    if (!guard) return [];
    const scope = rustScope(owner, context);
    const args = guardArgs(guard, 'check', context);
    const record = guard.entity && snake(last(guard.entity.qn));
    const tenant = guard.entity && tenantPaths(context).has(guard.entity.qn) ? `${accessPath(scope, 'in_tenant')}(actor, ${record})` : undefined;
    const policies = policiesOf(owner, context);
    const call = (policy: GraphNode) => `${policyName(policy, context)}(${args})`;
    const check = (doc: string, name: string, parts: string[]) => {
        const body = parts.join(' && ');
        return { doc, signature: signature(`pub fn ${name}`, guardParams(guard, scope, context, body), ' -> bool'), body };
    };
    const blocks: ReturnType<typeof check>[] = [];
    if (owner.kind === 'Entity') {
        const name = snake(last(owner.qn));
        for (const op of OPERATIONS) {
            const covering = policies.filter(p => covers(p, op) && !(p.data.fields as string[] | undefined)?.length);
            blocks.push(check(
                `Whether the policies of ${owner.qn} let the actor ${op} the record${covering.length ? '' : `; no policy grants ${op}`}.`,
                `can_${op}_${name}`,
                covering.length ? [...(tenant ? [tenant] : []), ...covering.map(call)] : ['false']
            ));
            const fields = [...new Set(policies.filter(p => covers(p, op)).flatMap(p => (p.data.fields ?? []) as string[]))];
            for (const field of fields) {
                const narrowing = policies.filter(p => covers(p, op) && ((p.data.fields ?? []) as string[]).includes(field));
                blocks.push(check(`Whether the actor may ${op} the field ${last(field)} of the record.`, `can_${op}_${name}_${last(field)}`, [`can_${op}_${name}(${args})`, ...narrowing.map(call)]));
            }
        }
    } else {
        const op = owner.kind === 'Query' ? 'read' : 'update';
        const entity = guard.entity;
        const inherited = entity && owner.kind !== 'UseCase' && enforced(context)
            ? [`${entity.module === owner.module ? '' : `${modulePath(entity.module)}::`}can_${op}_${snake(last(entity.qn))}(actor, ${record})`]
            : tenant ? [tenant] : [];
        const what = owner.kind === 'Query' ? `read a record through ${owner.qn}` : `run ${owner.qn}`;
        const parts = [...inherited, ...policies.map(call)];
        blocks.push(check(`Whether the actor may ${what}${inherited.length ? `, including the ${inherited[0] === tenant ? 'tenant' : op} check of ${entity!.qn}` : ''}${parts.length ? '' : '; no policy grants it'}.`, guard.name, parts.length ? parts : ['false']));
    }
    return [append(owner, context, context.render('access/checks.rs.njk', { checks: blocks })), ...accessFile(context, accessOf(context))];
}

/** One function per policy, `<owner>_policy_<operations>`, with the arguments of its element's check; false with a task when Rust cannot say the condition. */
function policySteps(policy: GraphNode, context: MapContext): Step[] {
    const guard = guardOf(context.node(parentOf(policy.qn))!, context)!;
    const scope: RustScope = { ...rustScope(policy, context), self: guard.entity && snake(last(guard.entity.qn)), actor: 'actor' };
    const condition = rustExpr(policy.data.condition as ExprData, scope);
    const name = policyName(policy, context);
    const body = condition ?? 'false';
    const code = context.render('access/policy.rs.njk', { qn: policy.qn, condition: policy.props.condition, signature: signature(`fn ${name}`, guardParams(guard, scope, context, body), ' -> bool'), body });
    return [append(policy, context, code), ...(condition ? [] : [task(`implement the policy ${policy.qn} in ${name}: ${policy.props.condition}`)])];
}

function policyName(policy: GraphNode, context: MapContext): string {
    const owner = parentOf(policy.qn);
    const words = /\[(.*)\]$/.exec(policy.qn)![1].split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => `_${snake(w)}`).join('');
    const same = policiesOf(context.node(owner)!, context).filter(p => p.qn === policy.qn);
    return `${snake(last(owner))}_policy${words}${same.length > 1 ? `_${same.indexOf(policy) + 1}` : ''}`;
}

/** The fields of an entity that a policy narrows for reading, each with its check `can_read_<entity>_<field>(actor, record)`. */
export function readGuardedFields(entity: GraphNode, context: MapContext): Map<string, string> {
    if (!guardOf(entity, context)) return new Map();
    const fields = policiesOf(entity, context).filter(p => covers(p, 'read')).flatMap(p => (p.data.fields ?? []) as string[]);
    return new Map(fields.map(field => [last(field), `${modulePath(entity.module)}::can_read_${snake(last(entity.qn))}_${last(field)}`]));
}

function covers(policy: GraphNode, op: string): boolean {
    const operations = policy.data.operations as string[] | undefined;
    return !operations?.length || operations.includes(op);
}

/** A path into the access module. */
export function accessPath(scope: RustScope, name: string): string {
    return `${modulePath(scope.access!.module)}::${name}`;
}

function transitionMatch(transitions: GraphNode[], self: string, label: string, scope: RustScope, context: MapContext, tasks: Step[], creating?: Creating): string[] {
    const machine = context.node(parentOf(transitions[0].qn))!;
    const field = context.node(machine.data.field as string)!;
    const enumNode = context.node((field.data.type as TypeData).decl!)!;
    const state = `${self}.${last(field.qn)}`;
    const lines = [`match ${state} {`];
    for (const transition of transitions) {
        const from = (transition.data.from as string[]).map(s => enumVariant(context.node(`${enumNode.qn}.${s}`)!, scope)).join(' | ');
        let pattern = from;
        if (transition.data.guard) {
            const guard = rustExpr(transition.data.guard as ExprData, scope);
            if (guard) pattern = `${from} if ${guard}`;
            else tasks.push(task(`check the guard ${transition.props.guard} of ${last(transition.qn)}`));
        }
        lines.push(`    ${pattern} => {`);
        lines.push(...effectBlock(transition, self, scope, context, tasks, creating).map(l => `        ${l}`));
        lines.push(`        ${state} = ${enumVariant(context.node(`${enumNode.qn}.${transition.data.to}`)!, scope)};`, '    }');
    }
    lines.push(`    _ => return Err(Error::InvalidTransition { action: ${JSON.stringify(label)}, from: format!("{:?}", ${state}) }),`, '}');
    return lines;
}

/**
 * The records an action writes besides its own: each created, updated or deleted entity becomes a `create_<entity>`,
 * `update_<entity>` or `delete_<entity>` function parameter that stores the change.
 */
interface Creating {
    action: string;
    entities: Map<string, GraphNode>;
    updates: Map<string, GraphNode>;
    deletes: Map<string, GraphNode>;
}

function storing(action: GraphNode): Creating {
    return { action: last(action.qn), entities: new Map(), updates: new Map(), deletes: new Map() };
}

/** The store functions an action takes, in order: creates, updates, deletes. */
export function storeFunctions(creating: Creating): [string, GraphNode, 'create' | 'update' | 'delete'][] {
    return ([['create', creating.entities], ['update', creating.updates], ['delete', creating.deletes]] as const)
        .flatMap(([verb, map]) => [...map.values()].map(e => [`${verb}_${snake(last(e.qn))}`, e, verb] as [string, GraphNode, 'create' | 'update' | 'delete']));
}

/** The effects below an action, a transition or a loop in order; an `as` name is a variable for the effects after it. */
function effectBlock(owner: GraphNode, self: string | undefined, scope: RustScope, context: MapContext, tasks: Step[], creating?: Creating): string[] {
    const lines: string[] = [];
    let current = scope;
    for (const effect of context.children(owner.qn).filter(c => c.kind.endsWith('Effect'))) {
        lines.push(...effectLines(effect, self, current, context, tasks, creating));
        const variable = effect.data.variable as string | undefined;
        if (effect.kind === 'CreateEffect' && variable) current = { ...current, vars: new Map([...(current.vars ?? []), [variable, 'other']]) };
    }
    return lines;
}

function effectLines(effect: GraphNode, self: string | undefined, scope: RustScope, context: MapContext, tasks: Step[], creating?: Creating): string[] {
    if (effect.kind === 'ForEffect') return loopLines(effect, self, scope, context, tasks, creating);
    if (effect.kind === 'UpdateEffect' || effect.kind === 'DeleteEffect') return recordLines(effect, self, scope, context, tasks, creating);
    if (effect.kind === 'SetEffect') {
        const field = context.node(effect.data.field as string)!;
        const value = self && assigned(field, effect.data.value as ExprData, scope);
        if (!value) {
            tasks.push(task(`apply the effect set ${last(field.qn)} = ${effect.props.value}`));
            return [];
        }
        return [`${self}.${last(field.qn)} = ${value};`];
    }
    if (effect.kind === 'EmitEffect') {
        const event = context.node(effect.data.event as string)!;
        const given = new Map(((effect.data.assignments ?? []) as { name: string, value: ExprData }[]).map(a => [a.name, a.value]));
        const values: string[] = [];
        const missing: string[] = [];
        for (const field of fieldsOf(event, context).filter(f => !f.data.derived)) {
            const type = field.data.type as TypeData;
            const expr = given.get(last(field.qn));
            const value = expr ? assigned(field, expr, scope) : type.many ? 'Vec::new()' : type.optional ? 'None' : undefined;
            if (value) values.push(`${last(field.qn)}: ${value}`);
            else missing.push(last(field.qn));
        }
        if (missing.length) {
            tasks.push(task(`emit ${last(event.qn)} with its fields ${missing.join(', ')}, which the model does not give or Rust cannot say`));
            return [];
        }
        const path = event.module === scope.module ? 'Event' : `${modulePath(event.module)}::Event`;
        return [`events.push(${path}::${last(event.qn)}(${qualify(event, scope)} { ${values.join(', ')} }));`];
    }
    if (effect.kind === 'CreateEffect') {
        const entity = context.node(effect.data.entity as string)!;
        const lines = creating && createLines(effect, entity, scope, context, creating);
        if (lines) return lines;
        const check = enforced(context) && runByActor(effect, context)
            ? `, after checking ${entity.module === scope.module ? '' : `${modulePath(entity.module)}::`}can_create_${snake(last(entity.qn))}(actor, &record)`
            : '';
        tasks.push(task(`create the ${last(entity.qn)} through your storage layer${check}`));
        return [];
    }
    tasks.push(task(`apply the effect ${last(effect.qn)}, for example through your storage layer`));
    return [];
}

/**
 * `for x in items` loops over the record's list, by `iter_mut()` when an `update` changes a record the loop
 * variable leads to. A loop that would also borrow the whole record (a method call on it) becomes a task.
 */
function loopLines(effect: GraphNode, self: string | undefined, scope: RustScope, context: MapContext, tasks: Step[], creating?: Creating): string[] {
    const variable = effect.data.variable as string;
    const inner = { ...scope, vars: new Map([...(scope.vars ?? []), [variable, 'other' as const]]) };
    // A dry run decides whether the loop is kept before it registers stores and tasks.
    const draft = self ? effectBlock(effect, self, inner, context, [], creating && { ...creating, entities: new Map(), updates: new Map(), deletes: new Map() }) : [];
    const mutates = context.children(effect.qn).some(c => c.kind === 'UpdateEffect' && rootOf(c.data.target as ExprData) === variable);
    if (!self || (mutates && new RegExp(`\\b${self}\\.\\w+\\(`).test(draft.join('\n')))) {
        tasks.push(task(`apply the effect ${last(effect.qn)}`));
        return [];
    }
    const body = effectBlock(effect, self, inner, context, tasks, creating);
    const used = body.some(l => new RegExp(`\\b${variable}\\b`).test(l));
    return [`for ${used ? variable : '_'} in ${self}.${last(effect.data.collection as string)}.${mutates ? 'iter_mut' : 'iter'}() {`, ...body.map(l => `    ${l}`), '}'];
}

/** The first name of a relationship path, such as `item` in `item.product`. */
function rootOf(path: ExprData | undefined): string | undefined {
    return path?.$type === 'MemberExpr' ? rootOf(path.receiver) : path?.name;
}

/**
 * `update <path>` sets the fields of the related record and hands it to `update_<entity>`, `delete <path>` and
 * `delete self` hand it to `delete_<entity>`; once the model has policies, the actor needs the entity's update
 * or delete check first. An optional record at the end of the path is changed through `if let`; a path through
 * an optional record in the middle, or code outside an action, becomes a task.
 */
function recordLines(effect: GraphNode, self: string | undefined, scope: RustScope, context: MapContext, tasks: Step[], creating?: Creating): string[] {
    const entity = context.node(effect.data.entity as string);
    const operation = effect.kind === 'UpdateEffect' ? 'update' : 'delete';
    const target = effect.data.target as ExprData | undefined;
    const optional = !!target?.type.endsWith('?');
    const through = target && hopsOf(target).slice(0, -1).some(h => h.type.endsWith('?'));
    // An optional record is bound to `record`, so the sets read and write it through that name.
    const path: ExprData | undefined = optional ? { $type: 'NameExpr', name: 'record', type: target!.type.slice(0, -1) } : target;
    const inner = optional ? { ...scope, vars: new Map([...(scope.vars ?? []), ['record', 'other' as const]]) } : scope;
    const code = effect.data.self ? self : path && rustTerm(path, inner)?.raw;
    const outer = optional ? rustTerm(target!, scope)?.raw : code;
    const sets: string[] = [];
    const wanted = operation === 'update' ? context.children(effect.qn).filter(c => c.kind === 'SetEffect') : [];
    for (const set of wanted) {
        const field = context.node(set.data.field as string)!;
        const value = entity && assigned(field, throughPath(set.data.value as ExprData, entity.qn, path!), inner);
        if (!value) break;
        sets.push(`${code}.${last(field.qn)} = ${value};`);
    }
    if (!creating || !entity || !code || !outer || through || sets.length < wanted.length) {
        tasks.push(task(`apply the effect ${last(effect.qn)}: ${operation} ${effect.data.self ? 'self' : effect.props.target}, for example through your storage layer`));
        return [];
    }
    (operation === 'update' ? creating.updates : creating.deletes).set(entity.qn, entity);
    // An `as` name holds the record itself; everything else is a reference or a box to dereference.
    const named = !optional && target?.$type === 'NameExpr' && !target.target && !effect.qn.includes(`.effect[for ${target.name}].`);
    const record = named ? `&${code}` : `&*${code}`;
    const check = enforced(context) ? [
        `if !${entity.module === effect.module ? '' : `${modulePath(entity.module)}::`}can_${operation}_${snake(last(entity.qn))}(actor, ${record}) {`,
        `    return Err(Error::Forbidden { action: ${JSON.stringify(creating.action)} });`,
        '}'
    ] : [];
    const write = [...check, ...sets, `${operation}_${snake(last(entity.qn))}(${record})?;`];
    return optional ? [`if let Some(record) = ${outer}.as_deref_mut() {`, ...write.map(l => `    ${l}`), '}'] : write;
}

/** The names and fields along a path, outermost first: `item`, then `item.product`. */
function hopsOf(path: ExprData): ExprData[] {
    return path.$type === 'MemberExpr' ? [...hopsOf(path.receiver!), path] : [path];
}

/**
 * A create effect in an action: a block that builds the record with `<Entity>::new` and the given fields, checks
 * `can_create_<entity>` once the model has policies, and hands the record to `create_<entity>`. Undefined when a
 * required field without default is not given or a value does not translate.
 */
function createLines(effect: GraphNode, entity: GraphNode, scope: RustScope, context: MapContext, creating: Creating): string[] | undefined {
    const given = new Map(((effect.data.assignments ?? []) as { name: string, value: ExprData }[]).map(a => [a.name, a.value]));
    const required = requiredFields(entity, context, scope);
    const args: string[] = [];
    for (const field of required) {
        const expr = given.get(last(field.qn));
        const value = expr && assigned(field, expr, scope);
        if (!value) return undefined;
        args.push(value);
    }
    // A named row stays a variable for the effects after it, so the store gets a copy; an unnamed one lives in its own block.
    const variable = effect.data.variable as string | undefined;
    const record = variable ?? 'created';
    const sets: string[] = [];
    for (const field of fieldsOf(entity, context).filter(f => !f.data.derived && !required.includes(f))) {
        const expr = given.get(last(field.qn));
        if (!expr) continue;
        const value = assigned(field, expr, scope);
        if (!value) return undefined;
        sets.push(`${record}.${last(field.qn)} = ${value};`);
    }
    const check = enforced(context) ? [
        `if !${entity.module === effect.module ? '' : `${modulePath(entity.module)}::`}can_create_${snake(last(entity.qn))}(actor, &${record}) {`,
        `    return Err(Error::Forbidden { action: ${JSON.stringify(creating.action)} });`,
        '}'
    ] : [];
    creating.entities.set(entity.qn, entity);
    const code = [
        `let ${sets.length || variable ? 'mut ' : ''}${record} = ${qualify(entity, scope)}::new(${args.join(', ')});`,
        ...sets, ...check,
        `create_${snake(last(entity.qn))}(${variable ? `${record}.clone()` : record})?;`
    ];
    return variable ? code : ['{', ...code.map(l => `    ${l}`), '}'];
}

/** Whether an effect runs in an action, which takes the actor, rather than in a transition on an event. */
function runByActor(effect: GraphNode, context: MapContext): boolean {
    let owner = context.node(effect.qn.slice(0, effect.qn.lastIndexOf('.effect[')));
    while (owner?.kind.endsWith('Effect')) owner = context.node(owner.qn.slice(0, owner.qn.lastIndexOf('.effect[')));
    return owner?.kind === 'Action' || (owner?.kind === 'Transition' && !!owner.data.action);
}

/**
 * An expression as the value of a field, owned: paths are cloned (the record is borrowed), records are boxed,
 * an optional field takes an `Option` as it is and a value in `Some`, and number literals become decimals for
 * decimal fields.
 */
function assigned(field: GraphNode, expr: ExprData, scope: RustScope): string | undefined {
    const term = rustTerm(expr, scope);
    if (!term) return undefined;
    const type = field.data.type as TypeData;
    if (term.null) return type.optional && !type.many ? 'None' : undefined;
    if (term.empty) return type.many ? 'Vec::new()' : undefined;
    const owned = (code: string) => /^[a-z_]\w*(\.[a-z_]\w*)*$/.test(code) && !['true', 'false'].includes(code) ? `${code}.clone()` : code;
    if (type.many) return owned(term.value);
    if (type.optional && term.option) return owned(term.raw);
    const entity = !!type.decl && scope.node(type.decl)?.kind === 'Entity';
    const value = entity ? `Box::new((*${term.value}).clone())` : owned(coerce(term.value, field));
    return type.optional ? `Some(${value})` : value;
}

/** Transitions on an event become a function that applies them to the record the event carries. */
function machineSteps(machine: GraphNode, context: MapContext): Step[] {
    const field = context.node(machine.data.field as string)!;
    const entity = context.node(parentOf(field.qn))!;
    const steps: Step[] = [];
    const byEvent = Map.groupBy(context.children(machine.qn).filter(t => t.kind === 'Transition' && t.data.event), t => t.data.event as string);
    for (const [eventQn, transitions] of byEvent) {
        const event = context.node(eventQn)!;
        const carrier = fieldsOf(event, context).find(f => (f.data.type as TypeData).decl === entity.qn);
        if (!carrier) {
            steps.push(task(`apply the transitions of ${last(machine.qn)} on ${last(eventQn)}; the event carries no ${last(entity.qn)}`));
            continue;
        }
        const scope = { ...rustScope(machine, context), self: last(carrier.qn) };
        const tasks: Step[] = [];
        const body = transitionMatch(transitions, scope.self, last(eventQn), scope, context, tasks);
        const emits = body.some(l => l.includes('events.push('));
        const name = `${snake(last(machine.qn))}_on_${snake(last(eventQn))}`;
        steps.push(append(machine, context, context.render('behavior/machine.rs.njk', {
            qn: machine.qn, about: about(machine), event: last(eventQn), name, eventType: qualify(event, scope), record: scope.self, carrier: last(carrier.qn), emits, body
        })), ...tasks);
    }
    return steps;
}

/** An ignored test per rule in the module's test module; writing its body is a registry task, with the reason when one is known. */
function testSteps(node: GraphNode, context: MapContext, name = testName(node), why?: string): Step[] {
    return [testBlock(node, context, context.render('tests/ignored.rs.njk', { qn: node.qn, name }), false), task(`write the test ${name}${why ? `: ${why}` : ''}`)];
}

const POLICY_CASES = [{ label: 'allows permitted actors', suffix: 'allows_permitted_actors' }, { label: 'denies other actors', suffix: 'denies_other_actors' }];

/**
 * The tests of a policy on a whole entity whose condition reads the actor only through `actor.is(...)`: the
 * entity's valid record and `Actor::<actor>()` of a declared actor go to `can_<op>_<entity>`.
 * `<test>_allows_permitted_actors` takes the first actor the simulator proves this policy lets through and asserts
 * every operation whose whole record policies all read the actor that way and grant it;
 * `<test>_denies_other_actors` takes the first actor the simulator proves this policy keeps out and refutes every
 * operation it covers (the checks combine with `&&`). A case without such an actor stays ignored as a task; field
 * policies, policies on other elements and a condition that reads more of the actor or that Rust cannot say keep
 * the test ignored.
 */
function policyTestSteps(policy: GraphNode, context: MapContext): Step[] {
    const entity = context.node(parentOf(policy.qn));
    if (entity?.kind !== 'Entity' || ((policy.data.fields ?? []) as string[]).length) return testSteps(policy, context);
    const wholes = policiesOf(entity, context).filter(p => !((p.data.fields ?? []) as string[]).length);
    const record = snake(last(entity.qn));
    const dry: RustScope = { ...rustScope(entity, context), self: record, actor: 'actor' };
    const checkable = (p: GraphNode) => onlyActorKinds(p.data.condition as ExprData, context) && !!rustExpr(p.data.condition as ExprData, dry);
    if (!checkable(policy)) return testSteps(policy, context);
    const scope = rustScope(policy, context);
    const valid = validRecord(entity, scope, context);
    if (!valid) return testSteps(policy, context);
    const sim = simulator(context);
    const verdict = (p: GraphNode, actor: GraphNode) => sim.evaluate(p.data.condition as ExprData, { self: valid.record, actor: { actor: actor.qn, fields: {} } });
    const operations = OPERATIONS.filter(op => covers(policy, op));
    const actors = context.graph.nodes.filter(n => n.kind === 'Actor');
    const allowed = actors.map(actor => ({ actor, operations: operations.filter(op => wholes.filter(p => covers(p, op)).every(p => checkable(p) && verdict(p, actor) === true)) }))
        .find(a => verdict(policy, a.actor) === true && a.operations.length);
    const deniedActor = actors.find(actor => verdict(policy, actor) === false);
    const denied = deniedActor && { actor: deniedActor, operations };
    if (!allowed && !denied) return testSteps(policy, context);
    const name = testName(policy);
    const [allows, denies] = POLICY_CASES.map(c => `${name}_${c.suffix}`);
    const testCase = (caseName: string, found: { actor: GraphNode, operations: string[] } | undefined, want: boolean) => ({
        name: caseName, want,
        actor: found && `${accessPath(scope, 'Actor')}::${snake(accessOf(context).name(found.actor.qn))}()`,
        asserts: (found?.operations ?? []).map(op => ({ check: `can_${op}_${record}`, message: rustMessage(`can_${op}_${record}: want ${want} for ${found!.actor.qn}`) }))
    });
    const code = context.render('tests/policy.rs.njk', { qn: policy.qn, record, valid: valid.name, cases: [testCase(allows, allowed, true), testCase(denies, denied, false)] });
    const missing = [allowed ? undefined : allows, denied ? undefined : denies].filter(c => c !== undefined);
    return [valid.step, testBlock(policy, context, code), ...missing.map(fn => task(`write the test ${fn}`))];
}

/**
 * Whether the condition reads the actor only through `actor.is(X)` with an X whose verdict needs no actor field
 * (an actor, or a role without a condition), and not the tenant, so `Actor::<actor>()` has the simulated verdict.
 */
function onlyActorKinds(expr: ExprData | undefined, context: MapContext): boolean {
    if (!expr) return true;
    if (expr.$type === 'MemberExpr' && expr.member === 'is' && expr.call && expr.receiver?.$type === 'NameExpr' && expr.receiver.name === 'actor' && !expr.receiver.target) {
        const target = expr.args?.[0]?.target;
        const node = target ? context.node(target) : undefined;
        return node?.kind === 'Actor' || node?.kind === 'Role' && !node.data.condition;
    }
    if (expr.$type === 'NameExpr' && (expr.name === 'actor' || expr.name === 'tenant') && !expr.target) return false;
    const parts = [expr.left, expr.right, expr.operand, expr.receiver, expr.index, ...(expr.args ?? []), ...(expr.items ?? [])];
    return parts.every(p => onlyActorKinds(p, context));
}

function testName(node: GraphNode): string {
    return snake(`${last(parentOf(node.qn))}_${String(node.data.label ?? last(node.qn))}`).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

/** Adds a block to the test module of the file that holds the node's code, which then imports that code (`use super::*;`). */
function testBlock(node: GraphNode, context: MapContext, block: string, glob = true): Step {
    return rustFile(node, context, text => text.replace(/(#\[cfg\(test\)\]\nmod tests \{\n)([\s\S]*?)(\}\n?$)/, (_, head: string, body: string, end: string) => {
        const uses = !glob || body.startsWith('    use super::*;\n') ? body : `    use super::*;\n\n${body}`;
        return `${head}${uses}${block.split('\n').map(l => l ? `    ${l}` : l).join('\n')}\n${end}`;
    }));
}

const simulators = new WeakMap<Graph, Simulator>();

/** One simulator per graph, which proves that a test record satisfies or breaks an invariant. */
function simulator(context: MapContext): Simulator {
    let found = simulators.get(context.graph);
    if (!found) simulators.set(context.graph, found = new Simulator(context.graph));
    return found;
}

/**
 * The test of an invariant that `validate` checks: the entity's valid record passes `validate`, and the same
 * record with one field the simulator proves to break the invariant fails with its label. Without a valid record
 * the test stays ignored; without such a field value the violation case is a registry task.
 */
function invariantTestSteps(invariant: GraphNode, context: MapContext): Step[] {
    const entity = context.node(parentOf(invariant.qn))!;
    if (!validation(invariant, context)) return testSteps(invariant, context);
    const scope = rustScope(entity, context);
    const valid = validRecord(entity, scope, context);
    if (!valid) return testSteps(invariant, context);
    const name = testName(invariant);
    const violation = violating(invariant, entity, valid.record, scope, context);
    const code = context.render('tests/invariant.rs.njk', {
        name, valid: valid.name, violation, label: String(invariant.data.label),
        validMessage: rustMessage(`a valid ${last(entity.qn)}`),
        violationMessage: violation && rustMessage(`${violation} breaks ${String(invariant.data.label)}`, ': {errors:?}')
    });
    return [valid.step, testBlock(invariant, context, code), ...(violation ? [] : [task(`write the violation case of the test ${name}`)])];
}

/**
 * The test of a transition an action runs: the entity's valid record in a `from` state goes to the `to` state
 * through the action, and, when the action allows a state no transition leaves, the action refuses it with
 * `Error::InvalidTransition`. The simulator must prove that the preconditions and the guard hold and that no
 * earlier arm of the match takes the record; without that (an actor to pass, an input or state it cannot say,
 * code in another module) the test stays ignored as a registry task.
 */
function transitionTestSteps(transition: GraphNode, context: MapContext): Step[] {
    // A scenario that calls the transition's action has the test of it.
    if (covered(context).has(transition.qn)) return [];
    const plan = transitionTest(transition, context);
    if (!plan) return testSteps(transition, context);
    const { action, valid, state, from, to, invalid, args, actor } = plan;
    const fn = snake(last(action.qn));
    const call = `${fn}(${[...(actor ? ['&actor'] : []), '&mut x', ...args].join(', ')})`;
    const code = context.render('tests/transition.rs.njk', {
        name: testName(transition), actor, valid: valid.name, state, call,
        from: from.rust, to: to.rust, invalid: invalid?.rust,
        runs: rustMessage(`${fn} from ${from.label}`),
        goes: rustMessage(`${fn} from ${from.label} goes to ${to.label}`),
        refuses: invalid && rustMessage(`${fn} refuses ${invalid.label}`)
    });
    return [valid.step, testBlock(transition, context, code)];
}

interface Literal { rust: string, label: string }

/**
 * Whether every policy the simulator weighs for an action is one Rust checks: those of the action, of its entity
 * and of the entities it creates. Otherwise Rust denies where the simulator allows.
 */
function checksTranslate(action: GraphNode, context: MapContext): boolean {
    const written = storeFunctions(actionCode(action, context).creating).map(([, e]) => e.qn);
    const owners = [action.qn, ...(action.data.entity ? [action.data.entity as string] : []), ...written];
    const entity = action.data.entity ? context.node(action.data.entity as string) : undefined;
    const scope: RustScope = { ...rustScope(action, context), self: entity && snake(last(entity.qn)), actor: 'actor' };
    const roles = context.graph.nodes.filter(n => n.kind === 'Role' && n.data.condition);
    return owners.flatMap(qn => context.children(qn)).filter(c => c.kind === 'Policy').every(p => rustExpr(p.data.condition as ExprData, scope))
        && roles.every(r => roleCondition(r, context));
}

function transitionTest(transition: GraphNode, context: MapContext) {
    const action = transition.data.action ? context.node(transition.data.action as string) : undefined;
    const machine = context.node(parentOf(transition.qn))!;
    const entity = action?.data.entity ? context.node(action.data.entity as string) : undefined;
    if (!action || !entity || !(machine.data.field as string).startsWith(`${entity.qn}.`)) return undefined;
    // Code in another module is more than a generated test sets up.
    if (action.module !== transition.module || entity.module !== transition.module) return undefined;
    const scope = rustScope(transition, context);
    const valid = validRecord(entity, scope, context);
    if (!valid) return undefined;
    const transitions = context.graph.nodes.filter(n => n.kind === 'Transition' && n.data.action === action.qn);
    const self = snake(last(entity.qn));
    const dry: RustScope = { ...rustScope(action, context), self };
    const acting = takesActor(action, context);
    if (acting && !checksTranslate(action, context)) return undefined;
    const args: string[] = [];
    const inputs: { [name: string]: Value } = {};
    for (const param of context.children(action.qn).filter(c => c.kind === 'Param')) {
        const sample = rustSample(last(param.qn), param.data.type as TypeData, scope, context, 0);
        if (!sample || sample.value === UNKNOWN) return undefined;
        args.push(sample.rust);
        inputs[last(param.qn)] = sample.value;
    }
    // The create functions the action takes; the test stores nothing.
    args.push(...storeArgs(action, scope, context));
    const field = context.node(machine.data.field as string)!;
    if ((field.data.type as TypeData).optional) return undefined;
    const enumNode = context.node((field.data.type as TypeData).decl!)!;
    const literal = (value: string): Literal => ({ rust: enumVariant(context.node(`${enumNode.qn}.${value}`)!, scope), label: value });
    const sim = simulator(context);
    const holds = (record: SimRecord) => ((action.data.preconditions ?? []) as { condition: ExprData }[]).every(p => sim.evaluate(p.condition, { self: record, inputs }) === true);
    const guard = (t: GraphNode, record: SimRecord) => t.data.guard ? sim.evaluate(t.data.guard as ExprData, { self: record, inputs }) : true;
    const fieldName = last(field.qn);
    const from = (transition.data.from as string[]).find(state => {
        const record = { ...valid.record, [fieldName]: state };
        if (!holds(record)) return false;
        for (const t of transitions) {
            if (!(t.data.from as string[]).includes(state)) continue;
            const verdict = guard(t, record);
            if (t === transition) return verdict === true && (!t.data.guard || !!rustExpr(t.data.guard as ExprData, dry));
            // An earlier arm takes the record unless Rust checks its guard and the guard is false.
            if (verdict !== false || !rustExpr(t.data.guard as ExprData, dry)) return false;
        }
        return false;
    });
    if (!from) return undefined;
    let actor: string | undefined;
    if (acting) {
        // The first declared actor the simulator proves the policies let run the action, created as Actor::<actor>() makes it.
        const record = { ...valid.record, [fieldName]: from };
        const found = context.graph.nodes.filter(n => n.kind === 'Actor').find(a => sim.run(action.qn, record, { actor: a.qn }, inputs).allowed === 'yes');
        if (!found) return undefined;
        actor = `${accessPath(scope, 'Actor')}::${snake(accessOf(context).name(found.qn))}()`;
    }
    const left = new Set(transitions.flatMap(t => t.data.from as string[]));
    const invalid = context.children(enumNode.qn).map(c => last(c.qn)).find(state => !left.has(state) && holds({ ...valid.record, [fieldName]: state }));
    return {
        action, valid, args, actor,
        state: fieldName,
        from: literal(from),
        to: literal(transition.data.to as string),
        invalid: invalid ? literal(invalid) : undefined
    };
}

/** The create functions an action takes, as closures that store nothing. */
function storeArgs(action: GraphNode, scope: RustScope, context: MapContext): string[] {
    return storeFunctions(actionCode(action, context).creating).map(([, e, verb]) => `&mut |_: ${verb === 'create' ? '' : '&'}${qualify(e, scope)}| Ok(())`);
}

const coverage = new WeakMap<Graph, Set<string>>();

/** The actions and transitions a scenario calls: the scenario tests replace their guessed tests. */
function covered(context: MapContext): Set<string> {
    let found = coverage.get(context.graph);
    if (!found) coverage.set(context.graph, found = coveredByScenarios(context.graph));
    return found;
}

/** A scenario inside `GraphNode.data`; its steps are read through `scenarioSteps`. */
interface ScenarioData {
    describe?: string;
    fixtures?: { name?: string, entity: string, assignments?: Assignment[] }[];
}

interface Assignment { name: string, value: ExprData }

/** Why a scenario test cannot be generated; the scenario's test stays ignored with this as its task. */
class Unsupported extends Error {}

/** Names a given row cannot have in the test: Rust keywords and the test's own variables. */
const RESERVED = new Set([...KEYWORDS, 'actor', 'outcome', 'events', 'emitted', 'fired', 'error']);

/**
 * A scenario becomes one test in the test module of its file, `scenario_<name>`: the given rows built with `new`
 * (samples for the required fields the scenario does not give) and distinct ids, then per step the actor, one
 * call of the action and its `then`. What Rust cannot reproduce exactly as the simulator runs it leaves the test
 * ignored, with a registry task.
 */
function scenarioTestSteps(scenario: GraphNode, context: MapContext): Step[] {
    const name = `scenario_${snake(last(scenario.qn))}`;
    try {
        const { code, local } = scenarioTest(scenario, name, context);
        return [testBlock(scenario, context, code, local)];
    } catch (error) {
        if (!(error instanceof Unsupported)) throw error;
        return testSteps(scenario, context, name, error.message);
    }
}

/**
 * The test's code, and whether it calls only actions of its own module: then it names that module's declarations
 * as the module's other tests do, through `use super::*;`, otherwise it qualifies every name with its crate path.
 */
function scenarioTest(scenario: GraphNode, name: string, context: MapContext): { code: string, local: boolean } {
    const steps = scenarioSteps(scenario);
    const several = steps.length > 1;
    // What one step of a journey cannot do is named by its step.
    const inStep = <T>(i: number, run: () => T): T => {
        try {
            return run();
        } catch (error) {
            if (several && error instanceof Unsupported) throw new Unsupported(`step ${i + 1}: ${error.message}`);
            throw error;
        }
    };
    const actions = steps.map(({ data: step }, i) => inStep(i, () => {
        const action = context.node(step.call!.target)!;
        if (action.kind !== 'Action') throw new Unsupported(`the ${action.kind === 'UseCase' ? 'use case' : action.kind} ${last(action.qn)} has no generated function to call`);
        return action;
    }));
    const result = simulator(context).scenario(scenario.qn);
    if (!result.passed) throw new Unsupported(`the simulator does not pass it: ${result.failures.join(' ')}`);
    actions.forEach((action, i) => inStep(i, () => {
        if (actionCode(action, context).tasks.length) throw new Unsupported(`${snake(last(action.qn))} has registry tasks of its own, so it does not do all the model says yet`);
    }));
    const data = scenario.data as ScenarioData;
    const fixtures = data.fixtures ?? [];
    const named = new Set(fixtures.flatMap(f => f.name ? [f.name] : []));
    for (const binding of named) if (RESERVED.has(binding)) throw new Unsupported(`the name ${binding} is a Rust keyword or a variable of the test`);
    const local = actions.every(action => action.module === scenario.module);
    const scope: RustScope = { ...rustScope(scenario, context), module: local ? scenario.module : '', vars: new Map([...named].map(n => [n, 'other' as const])) };
    const lines: string[] = [];
    const rows = new Map<string, GraphNode>();

    // given: each row through `new`, with an id of its own, so records compare as the simulator compares them.
    fixtures.forEach((fixture, i) => {
        const entity = context.node(fixture.entity)!;
        const variable = fixture.name ?? `_given_${i + 1}`;
        if (fixture.name) rows.set(fixture.name, entity);
        const given = new Map((fixture.assignments ?? []).map(a => [a.name, a.value]));
        const stored = fieldsOf(entity, context).filter(f => !f.data.derived);
        for (const field of given.keys()) if (!stored.some(f => last(f.qn) === field)) throw new Unsupported(`${last(entity.qn)} stores no field ${field}`);
        const required = requiredFields(entity, context, rustScope(entity, context));
        const args = required.map(field => {
            const expr = given.get(last(field.qn));
            if (expr) return givenValue(field.data.type as TypeData, expr, scope, context);
            const sample = rustSample(last(field.qn), field.data.type as TypeData, scope, context, 0);
            if (!sample) throw new Unsupported(`there is no sample for the field ${last(field.qn)} of ${last(entity.qn)}`);
            return sample.rust;
        });
        lines.push(`let mut ${variable} = ${qualify(entity, scope)}::new(${args.join(', ')});`, `${variable}.id = ${i + 1};`);
        for (const field of stored.filter(f => !required.includes(f) && given.has(last(f.qn)))) {
            lines.push(`${variable}.${last(field.qn)} = ${givenValue(field.data.type as TypeData, given.get(last(field.qn))!, scope, context)};`);
        }
    });

    // The rows as the simulator holds them before the first step and after each one, and the rows each given row
    // holds a clone of: Rust changes only the row a step calls, and a clone keeps the row as it was given.
    const states = several ? journeyRows(scenario, context) : [{}, result.rows];
    const holds = clonedRows(fixtures, named);
    const changed: { name: string, entity: GraphNode }[] = [];
    let persona: ScenarioStepData['actor'];
    let actorQn: string | undefined;
    let declared: unknown;

    steps.forEach(({ data: step, props }, i) => inStep(i, () => {
        const action = actions[i];
        const fn = snake(last(action.qn));
        const call = { target: step.call!.target, args: step.call!.args ?? [] };
        if (several) lines.push(`// Step ${i + 1}: ${props.actor ? `${props.actor}, ` : ''}when ${props.call}`);

        // as: the declared actor (a role stands for the first actor holding it), kept by the steps after it until
        // one names another; before the first, a function that checks an actor gets the first declared actor the
        // simulator passes the scenario as.
        const acting = takesActor(action, context);
        if (step.actor) {
            persona = step.actor;
            const node = context.node(persona.persona)!;
            actorQn = node.kind === 'Role' ? context.graph.nodes.find(n => n.kind === 'Actor' && ((n.data.roles ?? []) as string[]).includes(node.qn))?.qn : node.qn;
            if (!actorQn) throw new Unsupported(`no declared actor holds the role ${last(node.qn)}`);
        } else if (!actorQn && acting) {
            actorQn = actorFor(scenario, context);
            if (!actorQn) throw new Unsupported(`${fn} always checks an actor, and the simulator passes the scenario as no declared actor`);
        }
        const actorUsed = !!actorQn && (acting || JSON.stringify(step.checks ?? []).includes('"name":"actor"'));
        if (actorUsed && declared !== (persona ?? actorQn)) {
            declared = persona ?? actorQn;
            const sets = (persona?.assignments ?? []).map(a => actorField(a, scope, context));
            lines.push(`let ${sets.length ? 'mut ' : ''}actor = ${accessPath(scope, 'Actor')}::${snake(accessOf(context).name(actorQn!))}();`, ...sets);
        }
        if (acting && !step.refused && enforced(context) && !checksTranslate(action, context)) {
            throw new Unsupported(`a policy or role condition that ${fn} checks has no Rust translation, so Rust denies what the simulator allows`);
        }

        // when: the action's function, the row first, then the inputs in order; missing optional inputs are None.
        const args = [...call.args];
        const rustArgs = acting ? ['&actor'] : [];
        let subject: string | undefined;
        if (action.data.entity) {
            const row = args.shift();
            if (row?.$type !== 'NameExpr' || !named.has(row.name!)) throw new Unsupported(`the first argument of ${fn} is not a given row`);
            subject = row.name!;
            rustArgs.push(`&mut ${subject}`);
        }
        const params = context.children(action.qn).filter(c => c.kind === 'Param');
        const inputs: string[] = params.map((param, i) => {
            const type = param.data.type as TypeData;
            const expr = args[i];
            if (expr) return givenValue(type, expr, scope, context);
            if (type.many) return 'Vec::new()';
            if (type.optional) return 'None';
            throw new Unsupported(`the scenario gives no value for the input ${last(param.qn)} of ${fn}`);
        });
        if (subject && inputs.some(i => new RegExp(`\\b${subject}\\b`).test(i))) throw new Unsupported(`an input of ${fn} reads ${subject}, which the call borrows mutably`);
        if (several) staleRows(call.args, holds, changed, states[i], states[i + 1], subject, fn, named);
        if (subject && !changed.some(row => row.name === subject)) changed.push({ name: subject, entity: rows.get(subject)! });
        rustArgs.push(...inputs, ...storeArgs(action, scope, context));
        const path = local ? '' : `${modulePath(action.module)}::`;
        lines.push(`let outcome = ${path || (named.has(fn) ? 'super::' : '')}${fn}(${rustArgs.join(', ')});`);

        // then
        if (step.refused) {
            if (!guardOf(action, context)) throw new Unsupported(`${fn} checks no policy before it runs`);
            lines.push(`assert!(matches!(outcome, Err(${path}Error::Forbidden { .. })), ${rustMessage(`${fn} refuses the actor`, ': {outcome:?}')});`);
        } else if (step.fails) {
            failsFirst(action, call.args, step, states[i + 1], persona, actorQn, context);
            lines.push(step.error
                ? `assert!(matches!(outcome, Err(${path}Error::${last(step.error)})), ${rustMessage(`${fn} fails with ${last(step.error)}`, ': {outcome:?}')});`
                : `assert!(matches!(outcome, Err(ref error) if !matches!(error, ${path}Error::Forbidden { .. })), ${rustMessage(`${fn} fails`, ': {outcome:?}')});`);
        } else {
            const checks = step.checks ?? [];
            const shown = (props.checks ?? []) as string[];
            const asserts = checks.map((check, i) => {
                if (check.$type === 'Expectation') return `assert!(${expectation(check.condition!, changed, actorUsed, scope, context)}, ${rustMessage(shown[i])});`;
                return `assert!(events.iter().any(|emitted| ${emittedPattern(check.event!, check.assignments ?? [], action, path, scope, context)}), ${rustMessage(`${fn} emits ${shown[i].replace(/^emitted /, '')}`, ': {events:?}')});`;
            });
            lines.push(`${checks.some(c => c.$type === 'Emitted') ? 'let events = ' : ''}outcome.expect(${rustMessage(`${fn} runs`)});`, ...asserts);
        }
    }));

    // A row nothing reads is named with `_`, so the test compiles without warnings.
    const body = [...lines];
    for (const binding of named) {
        const declared = new RegExp(`^(let mut |)${binding}\\b`);
        const reads = body.filter(l => !l.startsWith('//') && !declared.test(l) && new RegExp(`\\b${binding}\\b`).test(l));
        if (!reads.length) body.forEach((l, i) => { if (declared.test(l)) body[i] = l.replace(new RegExp(`\\b${binding}\\b`), `_${binding}`); });
    }
    return { code: context.render('tests/scenario.rs.njk', { doc: data.describe || `The scenario ${scenario.qn}.`, name, body }), local };
}

/** The given rows as the simulator holds them before the first step of a journey and after each step. */
function journeyRows(scenario: GraphNode, context: MapContext): { [name: string]: SimRecord }[] {
    const later = scenario.data.steps as unknown[];
    const shown = (scenario.props.steps ?? []) as unknown[];
    const now = new Date();
    return Array.from({ length: later.length + 2 }, (_, count) => {
        const steps = count > 1 ? later.slice(0, count - 1) : undefined;
        const data = { ...scenario.data, call: count ? scenario.data.call : undefined, steps };
        const node = { ...scenario, data, props: { ...scenario.props, steps: shown.slice(0, Math.max(count - 1, 0)) } };
        return new Simulator({ ...context.graph, nodes: context.graph.nodes.map(n => n === scenario ? node : n) }, now).scenario(scenario.qn).rows;
    });
}

/** The named rows each given row holds a clone of, directly or through the rows it holds. */
function clonedRows(fixtures: NonNullable<ScenarioData['fixtures']>, named: Set<string>): Map<string, Set<string>> {
    const holds = new Map<string, Set<string>>();
    for (const fixture of fixtures) {
        if (!fixture.name) continue;
        const held = new Set<string>();
        for (const row of namesIn(fixture.assignments ?? [], named)) for (const name of [row, ...(holds.get(row) ?? [])]) held.add(name);
        holds.set(fixture.name, held);
    }
    return holds;
}

/** The named rows an expression tree reads. */
function namesIn(tree: unknown, named: Set<string>): string[] {
    if (Array.isArray(tree)) return tree.flatMap(item => namesIn(item, named));
    if (!tree || typeof tree !== 'object') return [];
    const node = tree as ExprData;
    const own = node.$type === 'NameExpr' && named.has(node.name!) ? [node.name!] : [];
    return [...own, ...Object.values(node).flatMap(value => namesIn(value, named))];
}

/**
 * For a step of a journey: the rows the call reads must not hold a clone of a row an earlier step changed, and the
 * call must change no given row but the one it is called on, since Rust changes only that one.
 */
function staleRows(args: ExprData[], holds: Map<string, Set<string>>, changed: { name: string }[], before: { [name: string]: SimRecord }, after: { [name: string]: SimRecord }, subject: string | undefined, fn: string, named: Set<string>): void {
    for (const row of new Set(namesIn(args, named))) {
        const stale = changed.find(c => c.name !== row && holds.get(row)?.has(c.name));
        if (stale) throw new Unsupported(`${row} holds a clone of ${stale.name} from before an earlier step changed it`);
    }
    const flat = (record: SimRecord) => JSON.stringify(Object.entries(record).map(([field, value]) => [field, Array.isArray(value) ? value.map(rowId) : rowId(value as Value)]));
    const other = Object.keys(after).find(row => row !== subject && before[row] && flat(before[row]) !== flat(after[row]));
    if (other) throw new Unsupported(`${fn} changes ${other} through another row, and Rust changes only the clone that row holds`);
}

/** A value with every record in it named by its id, so rows compare without the rows they hold. */
function rowId(value: Value): Value {
    return value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date) && '$id' in value ? `#${String(value.$id)}` : value;
}

/**
 * The pattern an emitted event matches: its variant of the action module's `Event`, and the given field values,
 * records by id (the event holds a clone from when it was emitted, the simulator compares rows by identity).
 */
function emittedPattern(eventQn: string, assignments: Assignment[], action: GraphNode, path: string, scope: RustScope, context: MapContext): string {
    const event = context.node(eventQn)!;
    if (event.module !== action.module) throw new Unsupported(`${last(event.qn)} is not an event of the module of ${last(action.qn)}`);
    const variant = `${path}Event::${last(event.qn)}`;
    if (!assignments.length) return `matches!(emitted, ${variant}(_))`;
    const conditions = assignments.map(({ name, value }) => {
        const field = fieldsOf(event, context).find(f => last(f.qn) === name);
        const type = field?.data.type as TypeData | undefined;
        if (!field || !type || type.many) throw new Unsupported(`Rust cannot compare the field ${name} of ${last(event.qn)}`);
        if (type.decl && context.node(type.decl)?.kind === 'Entity') {
            if (value.$type === 'NullExpr') return `fired.${name}.is_none()`;
            const term = rustTerm(value, scope);
            if (!term || term.option || term.null) throw new Unsupported(`the value of ${name} in emitted ${last(event.qn)} is not a given row`);
            return type.optional ? `fired.${name}.as_ref().map(|r| r.id) == Some(${term.value}.id)` : `fired.${name}.id == ${term.value}.id`;
        }
        const expected = assigned(field, value, scope);
        if (!expected) throw new Unsupported(`Rust cannot say the value of ${name} in emitted ${last(event.qn)}`);
        return `fired.${name} == ${expected}`;
    });
    return `matches!(emitted, ${variant}(fired) if ${conditions.join(' && ')})`;
}

/** A string literal for an assertion message: braces doubled, then the format arguments. */
function rustMessage(text: string, args = ''): string {
    return JSON.stringify(text.replace(/\{/g, '{{').replace(/\}/g, '}}') + args);
}

/** A field type as the pseudo field `assigned` reads. */
function typed(type: TypeData): GraphNode {
    return { qn: '', kind: 'Field', data: { type } } as unknown as GraphNode;
}

/**
 * A value the scenario gives to a field or an input: a record is a clone of the given row in a `Box`, a list of
 * records holds clones, other values as effects assign them.
 */
function givenValue(type: TypeData, expr: ExprData, scope: RustScope, context: MapContext): string {
    const entity = !!type.decl && context.node(type.decl)?.kind === 'Entity';
    const record = (e: ExprData) => {
        const term = rustTerm(e, scope);
        if (!term || term.option || term.null) throw new Unsupported(`the record ${JSON.stringify(e.name ?? e.member ?? e.$type)} is not a given row Rust can clone`);
        return `${term.value}.clone()`;
    };
    if (type.many && expr.$type === 'ListExpr') {
        const items = (expr.items ?? []).map(item => entity ? record(item) : givenValue({ ...type, many: false, optional: false }, item, scope, context));
        return items.length ? `vec![${items.join(', ')}]` : 'Vec::new()';
    }
    if (entity && !type.many) {
        if (expr.$type === 'NullExpr' && type.optional) return 'None';
        return type.optional ? `Some(Box::new(${record(expr)}))` : `Box::new(${record(expr)})`;
    }
    const value = assigned(typed(type), expr, scope);
    if (!value) throw new Unsupported(`Rust cannot say the value of type ${type.primitive ?? type.decl} it gives`);
    return value;
}

/** A field value of the actor: records by id, everything else in `Some`. */
function actorField(assignment: Assignment, scope: RustScope, context: MapContext): string {
    const field = actorFields(context).find(f => last(f.qn) === assignment.name);
    const type = field?.data.type as TypeData | undefined;
    if (!field || !type || !actorFieldType(field, context) || type.many) throw new Unsupported(`the Actor has no field ${assignment.name} that Rust can set`);
    if (assignment.value.$type === 'NullExpr') return `actor.${assignment.name} = None;`;
    if (type.decl) {
        const term = rustTerm(assignment.value, scope);
        if (!term || term.option) throw new Unsupported(`the actor field ${assignment.name} is not a given row`);
        return `actor.${assignment.name} = Some(${term.value}.id);`;
    }
    const value = assigned(typed({ ...type, optional: true }), assignment.value, scope);
    if (!value) throw new Unsupported(`Rust cannot say the value of the actor field ${assignment.name}`);
    return `actor.${assignment.name} = ${value};`;
}

/** The first declared actor the simulator passes the scenario as, for a call without `as` to a function that checks an actor. */
function actorFor(scenario: GraphNode, context: MapContext): string | undefined {
    return context.graph.nodes.filter(n => n.kind === 'Actor').find(actor => {
        const nodes = context.graph.nodes.map(n => n === scenario ? { ...n, data: { ...n.data, actor: { $type: 'ScenarioActor', persona: actor.qn } } } : n);
        return new Simulator({ ...context.graph, nodes }).scenario(scenario.qn).passed;
    })?.qn;
}

/**
 * For a call that should fail: the policies must allow it (else Rust returns `Forbidden`), and the first
 * precondition that does not hold, the one Rust returns, must be proven false and carry the expected error.
 */
function failsFirst(action: GraphNode, args: ExprData[], data: ScenarioStepData, rows: { [name: string]: SimRecord }, persona: ScenarioStepData['actor'], actorQn: string | undefined, context: MapContext): void {
    const sim = simulator(context);
    const vars = new Map<string, Value>(Object.entries(rows));
    const actor: SimActor | undefined = actorQn ? { actor: actorQn, fields: Object.fromEntries((persona?.assignments ?? []).map(a => [a.name, sim.evaluate(a.value, { vars })])) } : undefined;
    const values = args.map(a => sim.evaluate(a, { actor, vars }));
    const self = action.data.entity ? values.shift() as SimRecord : {};
    const inputs = Object.fromEntries(context.children(action.qn).filter(c => c.kind === 'Param').map((p, i) => [last(p.qn), values[i] ?? null]));
    if (actor && enforced(context) && sim.run(action.qn, self, actor, inputs).allowed !== 'yes') throw new Unsupported(`the simulator cannot prove that the policies let the actor call ${last(action.qn)}`);
    if (!data.error) return;
    for (const precondition of (action.data.preconditions ?? []) as { condition: ExprData, error?: string }[]) {
        const holds = sim.evaluate(precondition.condition, { self, actor, inputs });
        if (holds === true) continue;
        if (holds === false && precondition.error === data.error) return;
        break;
    }
    throw new Unsupported(`the simulator cannot prove that ${last(data.error)} is the first error ${last(action.qn)} returns`);
}

/**
 * A `then` expression in Rust, over the rows as local variables. A comparison of records (a `Box` against a row)
 * and a read of a called row through another record (a clone from before the call) are left to a task.
 */
function expectation(condition: ExprData, called: { name: string, entity: GraphNode }[], actor: boolean, scope: RustScope, context: MapContext): string {
    const entities = new Set(context.graph.nodes.filter(n => n.kind === 'Entity').map(n => last(n.qn)));
    const base = (e?: ExprData) => e?.type?.replace(/\?$/, '').replace(/\[\]$/, '') ?? '';
    const actorRooted = (e?: ExprData): boolean => !!e && (e.$type === 'NameExpr' ? e.name === 'actor' || (!!e.target && context.node(e.target)?.kind === 'Tenant') : actorRooted(e.receiver));
    const walk = (e: unknown): void => {
        if (Array.isArray(e)) { e.forEach(walk); return; }
        if (!e || typeof e !== 'object') return;
        const node = e as ExprData;
        if (node.$type === 'BinaryExpr' && ['==', '!=', 'in'].includes(node.op!)) {
            const sides = [node.left, node.op === 'in' ? node.right?.items?.[0] : node.right];
            if (sides.some(s => entities.has(base(s))) && !sides.some(actorRooted)) throw new Unsupported('a check compares records, which Rust holds as clones');
        }
        if (node.$type === 'MemberExpr' && node.receiver && !(node.receiver.$type === 'NameExpr' && scope.vars?.has(node.receiver.name!))) {
            const read = called.find(row => base(node.receiver) === last(row.entity.qn));
            if (read) throw new Unsupported(`a check reads ${read.name} through another record, which holds a clone from before the call`);
        }
        for (const value of Object.values(node)) walk(value);
    };
    walk(condition);
    const code = rustExpr(condition, { ...scope, actor: actor ? '(&actor)' : undefined });
    if (!code) throw new Unsupported('Rust cannot say one of its checks');
    // Reading an optional field must not move it out of the row, which later checks read again.
    return code.replace(/\b([a-z_]\w*(?:\.[a-z_]\w*)+)\.unwrap\(\)/g, '$1.clone().unwrap()');
}

/**
 * The test helper `valid_<entity>` in the module's test module: `<Entity>::new` with a sample for every argument,
 * and the record the simulator sees. Undefined when an argument has no sample or an invariant `validate` checks
 * is not proven to hold.
 */
function validRecord(entity: GraphNode, scope: RustScope, context: MapContext): { name: string, record: SimRecord, step: Step } | undefined {
    const built = construct(entity, scope, context, 0);
    if (!built) return undefined;
    const checked = context.children(entity.qn).filter(n => n.kind === 'Invariant' && validation(n, context));
    if (!checked.every(i => simulator(context).evaluate(i.data.condition as ExprData, { self: built.value }) === true)) return undefined;
    const name = `valid_${snake(last(entity.qn))}`;
    const code = `${context.render('tests/valid-record.rs.njk', { article: /^[AEIOU]/.test(last(entity.qn)) ? 'An' : 'A', entity: last(entity.qn), name, code: built.rust })}\n`;
    const block = testBlock(entity, context, code) as Extract<Step, { kind: 'template' }>;
    return { name, record: built.value, step: { ...block, write: existing => existing?.includes(`\n    fn ${name}() `) ? existing : block.write(existing) } };
}

/** `<Entity>::new(...)` with samples for its arguments, and the record the simulator sees. */
function construct(entity: GraphNode, scope: RustScope, context: MapContext, depth: number): { rust: string, value: SimRecord } | undefined {
    if (depth > 3) return undefined;
    const required = requiredFields(entity, context, scope);
    const value: SimRecord = { $type: entity.qn };
    const args: string[] = [];
    for (const field of fieldsOf(entity, context).filter(f => !f.data.derived)) {
        const type = field.data.type as TypeData;
        if (required.includes(field)) {
            const sample = rustSample(last(field.qn), type, scope, context, depth);
            if (!sample) return undefined;
            args.push(sample.rust);
            value[last(field.qn)] = sample.value;
        } else if (type.many) value[last(field.qn)] = [];
        else if (field.data.default) value[last(field.qn)] = simulator(context).evaluate(field.data.default as ExprData, { self: value });
        else value[last(field.qn)] = null;
    }
    return { rust: `${qualify(entity, scope)}::new(${args.join(', ')})`, value };
}

/** A sample of a required value in Rust and as the simulator sees it: entities through their `new`, value types field by field. */
function rustSample(name: string, type: TypeData, scope: RustScope, context: MapContext, depth: number): { rust: string, value: Value } | undefined {
    if (type.many) return { rust: 'Vec::new()', value: [] };
    if (type.optional) return { rust: 'None', value: null };
    if (type.decl) {
        const decl = context.node(type.decl);
        if (decl?.kind === 'Enum') {
            const first = context.children(decl.qn)[0];
            return first && { rust: enumVariant(first, scope), value: last(first.qn) };
        }
        if (decl?.kind === 'Entity') {
            const built = construct(decl, scope, context, depth + 1);
            return built && { rust: `Box::new(${built.rust})`, value: built.value };
        }
        if (decl?.kind === 'ValueType') {
            const value: SimRecord = { $type: decl.qn };
            const fields: string[] = [];
            for (const field of fieldsOf(decl, context).filter(f => !f.data.derived)) {
                const sample = rustSample(last(field.qn), field.data.type as TypeData, scope, context, depth + 1);
                if (!sample) return undefined;
                fields.push(`${last(field.qn)}: ${sample.rust}`);
                value[last(field.qn)] = sample.value;
            }
            return { rust: `${qualify(decl, scope)} { ${fields.join(', ')} }`, value };
        }
        return undefined;
    }
    switch (type.primitive) {
        case 'String':
        case 'Text':
        case 'File': return { rust: `${JSON.stringify(`${name}-1`)}.to_string()`, value: `${name}-1` };
        case 'Uuid': return { rust: '"00000000-0000-4000-8000-000000000001".to_string()', value: '00000000-0000-4000-8000-000000000001' };
        case 'Int': return { rust: '1', value: 1 };
        case 'Decimal':
        case 'Money': return { rust: 'rust_decimal::Decimal::from(1)', value: 1 };
        case 'Bool': return { rust: 'false', value: false };
        case 'Date': return { rust: 'chrono::NaiveDate::from_ymd_opt(2026, 1, 1).unwrap()', value: UNKNOWN };
        case 'DateTime': return { rust: 'chrono::Utc::now()', value: UNKNOWN };
        case 'Duration': return { rust: 'chrono::TimeDelta::hours(1)', value: 3_600_000 };
    }
    return undefined;
}

/** An assignment such as `x.discount = -1;` that makes the invariant false on the valid record, trying the fields the condition reads in order. */
function violating(invariant: GraphNode, entity: GraphNode, record: SimRecord, scope: RustScope, context: MapContext): string | undefined {
    const condition = invariant.data.condition as ExprData;
    const read = targets(condition);
    for (const field of fieldsOf(entity, context).filter(f => read.has(f.qn) && !f.data.derived && !(f.data.type as TypeData).many)) {
        for (const candidate of candidates(field.data.type as TypeData, scope, context)) {
            if (simulator(context).evaluate(condition, { self: { ...record, [last(field.qn)]: candidate.value } }) !== false) continue;
            return `x.${last(field.qn)} = ${candidate.rust};`;
        }
    }
    return undefined;
}

/** The values tried on a field: a few numbers, both booleans, the empty string, every enum literal, and `None` when optional. */
function candidates(type: TypeData, scope: RustScope, context: MapContext): { rust: string, value: Value }[] {
    const found: { rust: string, value: Value }[] = [];
    if (type.decl) {
        const decl = context.node(type.decl);
        if (decl?.kind === 'Enum') for (const literal of context.children(decl.qn)) found.push({ rust: enumVariant(literal, scope), value: last(literal.qn) });
    } else {
        const numbers = [-1, 0, 1_000_000];
        switch (type.primitive) {
            case 'Int': found.push(...numbers.map(n => ({ rust: String(n), value: n }))); break;
            case 'Decimal':
            case 'Money': found.push(...numbers.map(n => ({ rust: `rust_decimal::Decimal::from(${n})`, value: n }))); break;
            case 'Bool': found.push(...[true, false].map(b => ({ rust: String(b), value: b }))); break;
            case 'String':
            case 'Text': found.push({ rust: 'String::new()', value: '' }); break;
        }
    }
    if (!type.optional) return found;
    return [{ rust: 'None', value: null }, ...found.map(c => ({ ...c, rust: `Some(${c.rust})` }))];
}

/** The qualified names the expression compares; a name only tested by `has()` is left out, its null is meant. */
function targets(expr: unknown, found: Set<string> = new Set()): Set<string> {
    if (Array.isArray(expr)) {
        for (const item of expr) targets(item, found);
    } else if (expr && typeof expr === 'object') {
        const node = expr as { $type?: string, target?: unknown, call?: unknown, name?: unknown };
        if (node.$type === 'NameExpr' && node.call && node.name === 'has') return found;
        if (node.$type === 'NameExpr' && typeof node.target === 'string') found.add(node.target);
        for (const value of Object.values(expr)) targets(value, found);
    }
    return found;
}

function defaultValue(field: GraphNode, scope: RustScope): string | undefined {
    const expr = field.data.default as ExprData | undefined;
    const code = expr && rustExpr(expr, scope);
    if (!code) return undefined;
    return (field.data.type as TypeData).optional ? `Some(${coerce(code, field)})` : coerce(code, field);
}

/** Number literals assigned to decimal fields become decimals, string literals assigned to text fields owned `String`s. */
function coerce(code: string, field: GraphNode): string {
    const type = field.data.type as TypeData;
    if (!type.many && ['String', 'Text', 'File', 'Uuid'].includes(type.primitive ?? '') && /^"([^"\\]|\\.)*"$/.test(code)) return `${code}.to_string()`;
    if (!(type.primitive === 'Money' || type.primitive === 'Decimal') || !/^-?[\d.]+$/.test(code)) return code;
    return code.includes('.') ? `rust_decimal::Decimal::from_str_exact(${JSON.stringify(code)}).unwrap()` : `rust_decimal::Decimal::from(${code})`;
}

export function typeOf(type: TypeData, scope: RustScope): string {
    let base = 'String';
    if (type.primitive) base = PRIMITIVES[type.primitive];
    else if (type.decl) {
        const declaration = scope.node(type.decl)!;
        base = declaration.kind === 'Entity' ? `Box<${qualify(declaration, scope)}>` : qualify(declaration, scope);
    }
    if (type.many) return `Vec<${base.replace(/^Box<(.*)>$/, '$1')}>`;
    return type.optional ? `Option<${base}>` : base;
}

/** Inserts a block before the test module of the file that holds the node's code. */
function append(node: GraphNode, context: MapContext, block: string): Step {
    return rustFile(node, context, text => text.replace('#[cfg(test)]\nmod tests {', `${block}\n\n#[cfg(test)]\nmod tests {`));
}

function rustFile(node: GraphNode, context: MapContext, write: (text: string) => string): Step {
    return patch(placeOf(node, context).file, write);
}

function patch(file: string, write: (text: string) => string): Step {
    return { kind: 'template', file, write: existing => write(existing ?? '') };
}

function rustScope(node: GraphNode, context: MapContext): RustScope {
    return { node: context.node, module: node.module || node.qn, access: accessOf(context) };
}

function fieldsOf(node: GraphNode, context: MapContext): GraphNode[] {
    return context.children(node.qn).filter(c => c.kind === 'Field');
}

export function crate(context: MapContext): string {
    return context.name.toLowerCase().replace(/[^a-z0-9_]/g, '_');
}

function parentOf(qn: string): string {
    return qn.slice(0, qn.lastIndexOf('.'));
}

export function last(qn: string): string {
    return qn.slice(qn.lastIndexOf('.') + 1);
}

export function task(what: string): Step {
    return { kind: 'task', what };
}

/** A registry task the model leaves to the code by design (`docs/concept.md` section 8): it does not lower the coverage. */
export function leftToCode(what: string): Step {
    return { kind: 'task', what, leftToCode: true };
}
