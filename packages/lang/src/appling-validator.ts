import { AstUtils, WorkspaceCache, type AstNode, type ValidationAcceptor, type ValidationChecks } from 'langium';
import {
    isAction, isActor, isBinaryExpr, isBoolExpr, isEntity, isExpr, isField, isExternal, isScenario, isRole, isExternalOperation, isMemberExpr, isNameExpr, isEnum, isLayout, isMachine, isMigration, isModule, isValueType,
    type ApplingAstType, type Endpoint, type External, type ExternalKey, type Interface, type Machine, type Migration, type MigrationStep, type Model,
    type Area, type Expr, type Field, type Sort, type Layout, type LayoutVariant, type NavItem, type Policy, type Projection, type Query, type RenameStep, type Scenario, type UseCase, type Actor, type Module, type SetEffect, type CreateEffect, type DeleteEffect, type ForEffect, type UpdateEffect
} from './generated/ast.js';
import { scenarioTarget } from './appling-scenario.js';
import { icons } from 'lucide';
import { areasIn, cellsOf, LayoutAreas, layoutChain, layoutPages } from './appling-layout.js';
import { effectEntity, namedPaths, projectionSourceEntity } from './appling-scope.js';
import { ExpressionTyper } from './appling-types.js';
import { doesTargets } from './appling-does.js';
import type { ApplingServices } from './appling-module.js';
import { LAYER_OF, mayReference } from './layers.js';

export function registerValidationChecks(services: ApplingServices): void {
    const validator = new ApplingValidator(services);
    const checks: ValidationChecks<ApplingAstType> = {
        Model: [validator.checkLayerReferences, validator.checkTypes, validator.checkDoesNames],
        Machine: validator.checkMachine,
        SetEffect: validator.checkSetEffect,
        ForEffect: [validator.checkForEffect, validator.checkEffectBinding],
        CreateEffect: validator.checkEffectBinding,
        UpdateEffect: validator.checkRecordPath,
        DeleteEffect: validator.checkRecordPath,
        Policy: validator.checkPolicyScope,
        Field: validator.checkSensitive,
        Sort: validator.checkSort,
        Projection: validator.checkProjectionFields,
        Endpoint: [validator.checkEndpointShape, validator.checkQueryEndpoint],
        Query: validator.checkQueryInputs,
        Migration: validator.checkMigration,
        ExternalKey: validator.checkExternalKey,
        External: validator.checkExternalUsed,
        Interface: validator.checkInterfaceSource,
        Scenario: validator.checkScenario,
        Layout: validator.checkLayout,
        NavItem: validator.checkIcon,
        UseCase: validator.checkStartedBy,
        Actor: validator.checkOneSystem,
        Module: validator.checkUniqueNames
    };
    services.validation.ValidationRegistry.register(checks, validator);
}

class ApplingValidator {

    /** The machines of the workspace by the field they govern, rebuilt when a document changes. */
    private readonly machines: WorkspaceCache<string, Map<AstNode, Machine[]>>;

    /** The externals some reference names, itself or through one of its operations, rebuilt when a document changes. */
    private readonly usedExternals: WorkspaceCache<string, Set<AstNode>>;

    /** The layouts of the workspace, rebuilt when a document changes. */
    private readonly layouts: WorkspaceCache<string, Layout[]>;

    constructor(private readonly services: ApplingServices) {
        this.layouts = new WorkspaceCache(services.shared);
        this.machines = new WorkspaceCache(services.shared);
        this.usedExternals = new WorkspaceCache(services.shared);
    }

    checkStartedBy(useCase: UseCase, accept: ValidationAcceptor): void {
        if (!useCase.by.length) accept('error', `Use case "${useCase.name}" must name who starts it: by <actor>.`, { node: useCase, property: 'name' });
    }

    /** An element is identified by its qualified name, so two declarations of a module may not share one. */
    checkUniqueNames(module: Module, accept: ValidationAcceptor): void {
        const kind = (node: AstNode) => node.$type.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
        const seen = new Map<string, AstNode>();
        for (const member of module.members) {
            const name = (member as { name?: unknown }).name;
            if (typeof name !== 'string') continue;
            const first = seen.get(name);
            if (!first) seen.set(name, member);
            else accept('error', `"${name}" already names the ${kind(first)} of module ${module.name}; rename one.`, { node: member, property: 'name' });
        }
    }

    checkOneSystem(actor: Actor, accept: ValidationAcceptor): void {
        if (actor.kind !== 'system') return;
        const first = new ExpressionTyper(this.services).actors.find(a => a.kind === 'system');
        if (first && first !== actor) accept('error', `The application acts on its own as one system actor; "${first.name}" is already declared.`, { node: actor, property: 'name' });
    }

    checkLayerReferences(model: Model, accept: ValidationAcceptor): void {
        for (const node of AstUtils.streamAst(model)) {
            for (const ref of AstUtils.streamReferences(node)) {
                const target = AstUtils.getReferenceNodes(ref.reference)[0];
                const from = memberOf(node);
                const to = target && memberOf(target);
                if (!from || !to || !LAYER_OF[from.$type] || isAllowed(from, to)) continue;
                accept('error',
                    `${LAYER_OF[from.$type]} element ${from.$type} may not reference ${LAYER_OF[to.$type]} element ${to.$type} "${ref.reference.$refText}".`,
                    { node, property: ref.property, index: ref.index });
            }
        }
    }

    /** `@Name` in a `describe` or annotation text must name a visible element, within the layer rules of a reference. */
    checkDoesNames(model: Model, accept: ValidationAcceptor): void {
        for (const node of AstUtils.streamAst(model)) {
            for (const { name, target, property } of doesTargets(node, this.services)) {
                if (!target) {
                    accept('error', `Unknown element "@${name}" in ${property}.`, { node, property });
                    continue;
                }
                const from = memberOf(node);
                const to = memberOf(target);
                if (!from || !to || isModule(from) || !LAYER_OF[from.$type] || isAllowed(from, to)) continue;
                accept('error',
                    `${LAYER_OF[from.$type]} element ${from.$type} may not reference ${LAYER_OF[to.$type]} element ${to.$type} "@${name}".`,
                    { node, property });
            }
        }
    }

    checkTypes(model: Model, accept: ValidationAcceptor): void {
        const typer = new ExpressionTyper(this.services);
        typer.checkModel(model);
        for (const { node, message, property } of typer.problems) accept('error', message, { node, property });
        for (const [node, target] of typer.targets) {
            if (isExpr(node) && isSensitive(target) && AstUtils.findRootNode(node) === model && !AstUtils.getContainerOfType(node, isScenario)) {
                accept('error', unreadable(target), { node });
            }
        }
    }

    checkSort(sort: Sort, accept: ValidationAcceptor): void {
        if (isSensitive(sort.field?.ref)) accept('error', unreadable(sort.field.ref), { node: sort, property: 'field' });
    }

    checkSensitive(field: Field, accept: ValidationAcceptor): void {
        if (!isSensitive(field)) return;
        const entity = field.$container;
        const text = (field.type?.primitive === 'String' || field.type?.primitive === 'Text') && !field.type.many;
        if (!isEntity(entity) || !text || field.derived || field.modifiers.includes('unique') || field.modifiers.includes('state')) {
            accept('error', '"sensitive" marks a stored String or Text field of an entity, without "unique" or "state".', { node: field, property: 'modifiers' });
        } else if (!entity.policies.some(p => p.fields.some(f => f.ref === field) && (p.operations.length === 0 || p.operations.includes('read')))) {
            accept('error', `Sensitive field ${field.name} needs "policy read fields ${field.name}".`, { node: field, property: 'name' });
        }
    }

    checkMachine(machine: Machine, accept: ValidationAcceptor): void {
        const field = machine.field.ref;
        if (!field) return;
        const enumDecl = field.type.decl?.ref;
        if (!isEntity(field.$container) || !field.modifiers.includes('state') || !isEnum(enumDecl)) {
            accept('error', 'A machine must govern an entity field marked "state" with an enum type.', { node: machine, property: 'field' });
            return;
        }
        if ((this.machinesByField().get(field)?.length ?? 0) > 1) {
            accept('error', `State field ${field.name} is already owned by another machine.`, { node: machine, property: 'field' });
        }
        const states = new Set(enumDecl.literals.map(l => l.name));
        for (const transition of machine.transitions) {
            [...transition.from, transition.to].forEach(state => {
                if (!states.has(state)) accept('error', `"${state}" is not a value of ${enumDecl.name}.`, { node: transition });
            });
        }
    }

    checkSetEffect(effect: SetEffect, accept: ValidationAcceptor): void {
        if (effect.field.ref?.modifiers.includes('state')) {
            accept('error', 'A state field changes only through a machine transition.', { node: effect, property: 'field' });
        }
    }

    checkForEffect(effect: ForEffect, accept: ValidationAcceptor): void {
        const field = effect.collection.ref;
        if (field && !(field.type.many && isEntity(field.type.decl?.ref))) {
            accept('error', `"for" iterates a collection relationship of ${field.$container.name}, and ${field.name} is no list of records.`, { node: effect, property: 'collection' });
        }
    }

    /** A loop variable or `as` name may not hide a name the effect already sees. */
    checkEffectBinding(effect: ForEffect | CreateEffect, accept: ValidationAcceptor): void {
        if (effect.variable && new ExpressionTyper(this.services).namesAt(effect).includes(effect.variable)) {
            accept('error', `"${effect.variable}" is already a name here; pick another one.`, { node: effect, property: 'variable' });
        }
    }

    /** `update` and `delete` change one record: their own (`delete self`) or one a relationship path leads to. */
    checkRecordPath(effect: UpdateEffect | DeleteEffect, accept: ValidationAcceptor): void {
        const keyword = effect.$type === 'UpdateEffect' ? 'update' : 'delete';
        if (effect.$type === 'DeleteEffect' && effect.self) {
            if (!effectEntity(effect)) accept('error', '"delete self" needs an action on an entity.', { node: effect, property: 'self' });
            return;
        }
        const target = effect.target!;
        const typer = new ExpressionTyper(this.services);
        const type = typer.typeOf(target);
        if (!type || type.kind === 'error') return;
        const record = type.kind === 'decl' && isEntity(type.decl);
        if (!record || !relationshipPath(target, typer)) {
            const hint = type.kind === 'list' ? '; for every record of a collection, use "for"' : '';
            accept('error', `"${keyword}" takes a relationship path to one record, such as item.product${hint}.`, { node: effect, property: 'target' });
        }
    }

    checkPolicyScope(policy: Policy, accept: ValidationAcceptor): void {
        if (!isEntity(policy.$container) && (policy.operations.length > 0 || policy.fields.length > 0)) {
            accept('error', 'Operations and fields narrow entity policies only.', { node: policy });
        }
        if (!grantsByRole(policy.condition)) {
            accept('warning', 'A policy grants by role: every "||" branch needs actor.is(Role), or write { false }.', { node: policy, property: 'condition' });
        }
    }

    checkProjectionFields(projection: Projection, accept: ValidationAcceptor): void {
        const entity = projectionSourceEntity(projection);
        if (!entity) return;
        const names = new Set(entity.fields.map(f => f.name));
        for (const field of projection.fields.filter(f => !f.value && !names.has(f.name))) {
            accept('error', `${entity.name} has no field "${field.name}". Use "${field.name} = <expression>" for a computed field.`, { node: field, property: 'name' });
        }
    }

    checkEndpointShape(endpoint: Endpoint, accept: ValidationAcceptor): void {
        if (endpoint.target.ref?.$type === 'Query' && !endpoint.projection) {
            accept('error', 'An endpoint exposes query results only through a projection: add "as <Projection>".', { node: endpoint, property: 'target' });
        }
    }

    /** An input named like a field of the query's entity would hide that field inside the query. */
    checkQueryInputs(query: Query, accept: ValidationAcceptor): void {
        const entity = query.entity.ref;
        if (!entity) return;
        for (const input of query.inputs.filter(i => entity.fields.some(f => f.name === i.name))) {
            accept('error', `Input ${input.name} of query ${query.name} hides the field ${input.name} of ${entity.name}; rename the input.`, { node: input, property: 'name' });
        }
    }

    /**
     * A query endpoint takes the query's inputs from its path (`{name}`) and the query string, so every path
     * parameter names an input, and every input has a type a URL can carry: a primitive other than File, an enum,
     * an entity (by its id), or a list of those.
     */
    checkQueryEndpoint(endpoint: Endpoint, accept: ValidationAcceptor): void {
        const query = endpoint.target.ref;
        if (query?.$type !== 'Query') return;
        const inputs = new Set(query.inputs.map(i => i.name));
        for (const [, name] of endpoint.path.matchAll(/\{(\w+)\}/g)) {
            if (!inputs.has(name)) accept('error', `Path parameter {${name}} is not an input of query ${query.name}.`, { node: endpoint, property: 'path' });
        }
        for (const input of query.inputs) {
            const decl = input.type.decl?.ref;
            if (input.type.primitive === 'File' || isValueType(decl)) {
                accept('error', `Input ${input.name} of query ${query.name} has the type ${input.type.primitive ?? decl!.name}, which a URL cannot carry.`, { node: endpoint, property: 'target' });
            }
        }
    }

    checkExternalKey(key: ExternalKey, accept: ValidationAcceptor): void {
        if (!key.type.primitive || key.type.many) {
            accept('error', `A ${key.kind} has a primitive type, not ${key.type.$cstNode?.text ?? 'this one'}.`, { node: key, property: 'type' });
        }
    }

    checkExternalUsed(external: External, accept: ValidationAcceptor): void {
        if (external.keys.length === 0 || this.externalsInUse().has(external)) return;
        accept('warning', `External ${external.name} declares settings or secrets, but nothing calls or names it.`, { node: external, property: 'name' });
    }

    checkInterfaceSource(api: Interface, accept: ValidationAcceptor): void {
        if (api.protocol !== 'webhook') return;
        if (!api.source) {
            accept('error', `A webhook interface names its vendor: "interface webhook ${api.name} from <External>".`, { node: api, property: 'name' });
        }
        if (api.endpoints.length === 0) accept('warning', `Webhook interface ${api.name} has no endpoints.`, { node: api, property: 'name' });
    }

    checkScenario(scenario: Scenario, accept: ValidationAcceptor): void {
        const names = new Set<string>();
        for (const fixture of scenario.fixtures.filter(f => f.name)) {
            if (names.has(fixture.name!)) accept('error', `"${fixture.name}" is already given in this scenario.`, { node: fixture, property: 'name' });
            names.add(fixture.name!);
        }
        if (!scenario.call) {
            accept('warning', `Scenario ${scenario.name} is a story the model does not cover yet: add "when" and "then" once it does.`, { node: scenario, property: 'name' });
        }
        const actors = this.services.shared.workspace.LangiumDocuments.all.flatMap(d => AstUtils.streamAst(d.parseResult.value)).filter(isActor).toArray();
        for (const step of [scenario, ...scenario.steps]) {
            const persona = step.actor?.persona.ref;
            if (isRole(persona) && !actors.some(a => a.roles.some(r => r.ref === persona))) {
                accept('error', `No actor holds the role ${persona.name}: declare one with "roles ${persona.name}" or name an actor.`, { node: step.actor!, property: 'persona' });
            }
            const target = scenarioTarget(step);
            if (target && !isAction(target) && target.$type !== 'UseCase') {
                const message = `A scenario's when calls an action or a use case, not ${target.$type === 'Query' ? 'query' : 'external operation'} ${target.name}.`;
                accept('error', message, { node: step.call!, property: 'target' });
            }
        }
    }

    checkLayout(layout: Layout, accept: ValidationAcceptor): void {
        const areas = new LayoutAreas(layout);
        /** The areas of one holder, each named once with a whole grid, and one arrangement per level. */
        const stated = (own: Area[], holders: (Layout | LayoutVariant | Area)[], where: string) => {
            const names = new Set<string>();
            for (const area of own) {
                if (names.has(area.name)) accept('error', `${where} already has an area "${area.name}".`, { node: area, property: 'name' });
                names.add(area.name);
                if (area.columns !== undefined && !(Number.isInteger(area.columns) && area.columns >= 1)) {
                    accept('error', 'A grid has one or more whole columns.', { node: area, property: 'columns' });
                }
            }
            for (const holder of holders) {
                if (holder.arrangements[1]) accept('error', 'The areas here are already arranged.', { node: holder.arrangements[1] });
            }
        };
        /** The arrangements a holder states, and the overlays it states that still stand in one it keeps. */
        const arranged = (at: LayoutAreas, holder: Layout | LayoutVariant, own: Area[]) => {
            for (const level of [undefined, ...at.names]) {
                const arrangement = at.arrangement(level);
                if (!arrangement) continue;
                const mine = arrangement.$container === holder || own.includes(arrangement.$container as Area);
                const cells = cellsOf(arrangement);
                const named = [...new Set(cells.flat())].filter(name => name !== '.');
                for (const name of named.filter(name => at.floats(name) && at.parent(name) === level)) {
                    const area = at.of(name)[0];
                    if (mine) accept('error', `Area "${name}" floats as a ${area.shown} and stands in no arrangement.`, { node: arrangement });
                    else if (own.includes(area)) accept('error', `Area "${name}" is a ${area.shown} here and still stands in the arrangement: restate "arrange" without it.`, { node: area, property: 'shown' });
                }
                if (!mine) continue;
                arrangement.rows.forEach((row, i) => {
                    if (cells[i].length !== cells[0].length) accept('error', `Every row of an arrangement has as many cells: this one has ${cells[i].length}, the first ${cells[0].length}.`, { node: row });
                });
                for (const name of named) {
                    if (!at.has(name) || at.parent(name) !== level) {
                        accept('error', `No area "${name}" here: an arrangement names the areas beside it, or "." for an empty cell.`, { node: arrangement });
                        continue;
                    }
                    const where = cells.flatMap((row, y) => row.flatMap((cell, x) => cell === name ? [{ x, y }] : []));
                    const xs = where.map(c => c.x), ys = where.map(c => c.y);
                    if (where.length !== (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1)) {
                        accept('error', `Area "${name}" is not a rectangle in this arrangement.`, { node: arrangement });
                    }
                }
                if (at.main !== undefined && at.parent(at.main) === level && !named.includes(at.main)) {
                    accept('error', `The arrangement leaves out "${at.main}", the main area.`, { node: arrangement });
                }
            }
        };
        const own = areasIn(layout.areas);
        stated(own, [layout, ...own], `Layout "${layout.name}"`);
        if (layout.parent?.ref && layoutChain(layout.parent.ref).includes(layout)) accept('error', `Layout "${layout.name}" is in itself.`, { node: layout, property: 'parent' });
        const mains = areas.names.filter(name => areas.role(name) === 'main');
        if (!mains.length) accept('error', `Layout "${layout.name}" needs a main area, where its pages stand.`, { node: layout, property: 'name' });
        for (const area of own.filter(a => a.role === 'main' && a.name !== mains.at(-1))) {
            accept('error', `Layout "${layout.name}" already has a main area, "${mains.at(-1)}".`, { node: area, property: 'role' });
        }
        arranged(areas, layout, own);
        this.checkAreaIcons(areas, own, accept);

        const sizes = new Set<string>();
        for (const variant of layout.variants) {
            if (sizes.has(variant.size)) accept('error', `Layout "${layout.name}" already says what changes when ${variant.size}.`, { node: variant, property: 'size' });
            sizes.add(variant.size);
            const restated = areasIn(variant.areas);
            stated(restated, [variant, ...restated], `"when ${variant.size}"`);
            for (const area of restated.filter(a => !areas.has(a.name))) {
                accept('error', `Layout "${layout.name}" has no area "${area.name}" to change when ${variant.size}.`, { node: area, property: 'name' });
            }
            const sized = new LayoutAreas(layout, variant);
            arranged(sized, variant, restated);
            this.checkAreaIcons(sized, restated, accept);
        }

        const others = this.layouts.get('all', () => this.services.shared.workspace.LangiumDocuments.all
            .flatMap(d => AstUtils.streamAst(d.parseResult.value)).filter(isLayout).toArray()).filter(l => l !== layout);
        if (!layout.pages.length) {
            const first = others.find(l => !l.pages.length && l.$container === layout.$container);
            if (first) accept('error', `Layout "${first.name}" already arranges every page of this module: name the pages of "${layout.name}" after "for".`, { node: layout, property: 'name' });
        }
        layout.pages.forEach((page, index) => {
            const other = page.ref && others.find(l => l.pages.some(p => p.ref === page.ref));
            if (other) accept('error', `Page ${page.ref!.name} is already arranged by layout "${other.name}".`, { node: layout, property: 'pages', index });
        });

        // a page another layout names after `for` is not one of the pages a layout without `for` arranges
        const arrangedPages = new Set(layoutPages(layout).filter(page => layout.pages.length || !others.some(l => l.pages.some(p => p.ref === page))));
        const shown = new Map<AstNode, string>();
        for (const show of layout.shows) {
            if (!areas.has(show.area)) accept('error', `Layout "${layout.name}" has no area "${show.area}".`, { node: show, property: 'area' });
            show.pages.forEach((reference, index) => {
                const page = reference.ref;
                if (!page) return;
                if (!arrangedPages.has(page)) accept('error', `Layout "${layout.name}" does not arrange page ${page.name}: name it after "for".`, { node: show, property: 'pages', index });
                if (shown.has(page)) accept('error', `Page ${page.name} is already shown in area "${shown.get(page)}".`, { node: show, property: 'pages', index });
                shown.set(page, show.area);
            });
        }
        const placed = new Set<AstNode>();
        for (const placement of layout.placements) {
            const page = placement.page.ref;
            if (!page) continue;
            if (!arrangedPages.has(page)) accept('error', `Layout "${layout.name}" does not arrange page ${page.name}: name it after "for".`, { node: placement, property: 'page' });
            if (placed.has(page)) accept('error', `Page ${page.name} is already placed in this layout.`, { node: placement, property: 'page' });
            placed.add(page);
            const stands = shown.get(page) ?? areas.main;
            const columns = areas.columns(stands);
            placement.parts.forEach((part, i) => {
                const kind = page.components[i]?.$type.replace('View', '').toLowerCase();
                if (!kind) accept('error', `Page ${page.name} has ${page.components.length} components, not ${i + 1}.`, { node: part, property: 'kind' });
                else if (kind !== part.kind) accept('error', `Component ${i + 1} of page ${page.name} is a ${kind}, not a ${part.kind}.`, { node: part, property: 'kind' });
                if (part.area !== undefined && !areas.has(part.area)) accept('error', `Layout "${layout.name}" has no area "${part.area}".`, { node: part, property: 'area' });
                if (part.span !== undefined && !(Number.isInteger(part.span) && part.span >= 1 && part.span <= columns)) {
                    accept('error', `A part spans 1 to ${columns} columns, the grid of area "${stands}".`, { node: part, property: 'span' });
                }
            });
        }
    }

    /** An area that shows only icons needs one on every entry of its navigations, the ones of its nearest statement that lists any. */
    private checkAreaIcons(areas: LayoutAreas, own: Area[], accept: ValidationAcceptor): void {
        for (const area of own.filter(a => a.icons)) {
            const items = areas.of(area.name).find(a => a.items.length)?.items ?? [];
            for (const navigation of items.flatMap(i => i.navigation.ref ?? [])) {
                for (const item of navigation.items.filter(i => !i.icon)) {
                    accept('error', `"${item.label}" of navigation ${navigation.name} needs an icon: area "${area.name}" shows only icons.`, { node: area, property: 'icons' });
                }
            }
        }
    }

    checkIcon(item: NavItem, accept: ValidationAcceptor): void {
        const name = item.icon?.split('-').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('');
        if (name !== undefined && !(name in icons)) accept('error', `No Lucide icon "${item.icon}". Names are those of lucide.dev, in lower case with hyphens.`, { node: item, property: 'icon' });
    }

    private externalsInUse(): Set<AstNode> {
        return this.usedExternals.get('used', () => {
            const used = new Set<AstNode>();
            for (const doc of this.services.shared.workspace.LangiumDocuments.all) {
                for (const node of AstUtils.streamAst(doc.parseResult.value)) {
                    for (const ref of AstUtils.streamReferences(node)) {
                        const target = AstUtils.getReferenceNodes(ref.reference)[0];
                        if (isExternal(target)) used.add(target);
                        if (isExternalOperation(target)) used.add(target.$container);
                    }
                }
            }
            return used;
        });
    }

    checkMigration(migration: Migration, accept: ValidationAcceptor): void {
        const module = migration.$container;
        const nameOf = (node: AstNode) => this.services.references.NameProvider.getName(node);
        const paths = new Set(module.members.flatMap(m => [...namedPaths(m, nameOf)].map(([path]) => path)));
        const steps = module.members.filter(isMigration).flatMap(m => m.steps);
        for (const step of migration.steps) {
            const path = step.$type === 'RenameStep' ? renamed(step) : step.target;
            const current = followSteps(path, steps.slice(steps.indexOf(step) + 1));
            if (current === undefined) continue;
            if (step.$type === 'RemoveStep' ? paths.has(current) : !paths.has(current)) {
                accept('error', step.$type === 'RemoveStep'
                    ? `Removed element ${current} still exists.`
                    : `Module ${module.name} has no element ${current}.`, { node: step, property: 'target' });
            }
        }
    }

    private machinesByField(): Map<AstNode, Machine[]> {
        return this.machines.get('byField', () => {
            const byField = new Map<AstNode, Machine[]>();
            const machines = this.services.shared.workspace.LangiumDocuments.all
                .flatMap(doc => AstUtils.streamAst(doc.parseResult.value))
                .filter(isMachine);
            for (const machine of machines) {
                const field = machine.field.ref;
                if (field) byField.set(field, [...(byField.get(field) ?? []), machine]);
            }
            return byField;
        });
    }
}

/** Where a path ends up after the later migration steps, or undefined when one of them removes it. */
function isSensitive(node: AstNode | undefined): node is Field {
    return isField(node) && node.modifiers.includes('sensitive');
}

function unreadable(field: Field): string {
    return `${field.name} is sensitive and stored encrypted: no expression or sort reads it.`;
}

function followSteps(path: string, steps: MigrationStep[]): string | undefined {
    for (const step of steps) {
        if (path !== step.target && !path.startsWith(`${step.target}.`)) continue;
        if (step.$type === 'RemoveStep') return undefined;
        if (step.$type === 'RenameStep') path = renamed(step) + path.slice(step.target.length);
    }
    return path;
}

function renamed(step: RenameStep): string {
    return step.target.replace(/[^.]+$/, step.newName);
}

/** The top level declaration inside a module that owns this node. */
function memberOf(node: AstNode): AstNode | undefined {
    let current: AstNode | undefined = node;
    while (current && !isModule(current.$container)) current = current.$container;
    return current;
}

function isAllowed(from: AstNode, to: AstNode): boolean {
    return mayReference(from.$type, to.$type);
}

/** A field, loop variable or `as` name, followed by fields: `item.product`, not `this`, an input or a call. */
function relationshipPath(expr: Expr, typer: ExpressionTyper): boolean {
    if (isMemberExpr(expr)) return !expr.call && isField(typer.targets.get(expr)) && relationshipPath(expr.receiver, typer);
    if (!isNameExpr(expr) || expr.call) return false;
    const target = typer.targets.get(expr);
    return target ? isField(target) && isEntity(target.$container) : !['this', 'actor', 'now', 'tenant'].includes(expr.name);
}

/** `false`, or every `||` branch has a positive `actor.is(...)` among its `&&` conditions. */
function grantsByRole(condition: Expr): boolean {
    if (isBoolExpr(condition) && condition.value === 'false') return true;
    const split = (expr: Expr, op: string): Expr[] => isBinaryExpr(expr) && expr.op === op ? [...split(expr.left, op), ...split(expr.right, op)] : [expr];
    const isRole = (expr: Expr) => isMemberExpr(expr) && expr.call && expr.member === 'is' && isNameExpr(expr.receiver) && expr.receiver.name === 'actor';
    return split(condition, '||').every(branch => split(branch, '&&').some(isRole));
}
