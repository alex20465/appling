import { aboutOf, flatStructure, pagesAt, type MapContext, type Step } from '@appling/codegen';
import type { ExprData, GraphNode, TypeData } from '@appling/model';
import { inputLines, pageSizeName, queryCall, queryCode, sourcePath } from './application.js';
import { canName, enforced, fieldGuards, policyImport } from './access.js';
import { children, comment, doc, includeStep, moduleOf, ownerOf, pythonFile, routesStep, task, template, writeModule } from './files.js';
import { appOf, lastOf, snake } from './python.js';
import { layoutOfPage } from './layout.js';

/** What the page helpers use. */
const HELPER_IMPORTS = [
    'import json', 'from decimal import Decimal', 'from django.shortcuts import get_object_or_404', 'from django.utils import timezone',
    'from django.utils.dateparse import parse_date, parse_datetime, parse_duration', 'from django.utils.translation import get_language'
];
const HELPERS = ['label', 'posted', 'value'];

/**
 * Adds a view to an app's page views. In the flat structure the helpers head `pages.py`; otherwise they are
 * `<app>/helpers.py` and the view goes to the module of its owner in `views/`, which imports the helpers it calls.
 */
function viewSteps(app: string, owner: string, name: string, imports: Set<string>, view: string, context: MapContext): Step[] {
    const helperImports = [...HELPER_IMPORTS, `from ${app}.messages import LABELS`];
    const helpers = context.render('pages/helpers.py.njk', {});
    const defined = (existing: string | undefined) => !!existing?.includes(`\ndef ${name}(`);
    if (flatStructure(context)) {
        return [template(`${app}/pages.py`, existing => defined(existing) ? existing! : pythonFile(existing ?? helpers, [...helperImports, ...imports], view))];
    }
    const used = HELPERS.filter(helper => view.includes(`${helper}(`));
    if (used.length) imports.add(`from ${app}.helpers import ${used.join(', ')}`);
    if (view.includes('get_object_or_404(')) imports.add('from django.shortcuts import get_object_or_404');
    return [
        template(`${app}/helpers.py`, existing => existing ?? pythonFile(undefined, helperImports, helpers)),
        ...writeModule(moduleOf(context, app, 'pages', owner), [name], existing => defined(existing) ? existing! : pythonFile(existing, imports, view))
    ];
}

/** How `posted()` in the page helpers reads a form value of a primitive type, and the input that asks for it. */
const POSTED: { [primitive: string]: [kind: string, widget: string] } = {
    Bool: ['bool', 'checkbox'], Int: ['int', 'number'], Decimal: ['decimal', 'number'], Money: ['decimal', 'number'],
    Date: ['date', 'date'], DateTime: ['datetime', 'datetime-local'], Duration: ['duration', 'text'], Text: ['text', 'textarea']
};

/** The input of a form for an action input, with the kind `posted()` reads it as and the model of a record. */
function formInput(input: GraphNode, context: MapContext, imports: Set<string>): { name: string, title: string, widget: string, choices: string, kind: string, model: string } {
    const name = lastOf(input.qn);
    const type = input.data.type as TypeData;
    const decl = type.decl ? context.node(type.decl) : undefined;
    const field = { name, title: title(name), choices: '', model: '' };
    if (type.many) return { ...field, widget: 'text', kind: 'list' };
    if (decl?.kind === 'ValueType') return { ...field, widget: 'textarea', kind: 'json' };
    if (decl?.kind === 'Enum') {
        imports.add(`from ${appOf(decl.module)}.enums import ${lastOf(decl.qn)}`);
        return { ...field, widget: 'select', kind: 'text', choices: `${lastOf(decl.qn)}.choices` };
    }
    if (decl?.kind === 'Entity') {
        imports.add(`from ${appOf(decl.module)}.models import ${lastOf(decl.qn)}`);
        return { ...field, widget: 'select', kind: 'record', model: lastOf(decl.qn), choices: `[(row.pk, str(row)) for row in ${lastOf(decl.qn)}.objects.all()]` };
    }
    const [kind, widget] = POSTED[type.primitive ?? ''] ?? ['text', /password/.test(name) ? 'password' : /email/.test(name) ? 'email' : 'text'];
    return { ...field, widget, kind };
}

/**
 * A page becomes a Django view that collects its components (list, detail, form) for the
 * shared `page.html` template, and a route in the app's `urls.py` at the site root. Row actions and forms
 * post to one runner view per action, which calls the generated action and reports the outcome.
 */
export function pageSteps(page: GraphNode, context: MapContext): Step[] {
    const app = appOf(page.module);
    const imports = new Set(['from django.shortcuts import render']);
    const tasks: Step[] = [];
    const runners: GraphNode[] = [];
    const route = String(page.data.route);
    const byId = route.includes('{id}');
    const params = [...route.matchAll(/\{(\w+)\}/g)].map(m => m[1]);
    const lines: string[] = [];
    const layout = layoutOfPage(page, context);
    for (const [at, component] of ((page.data.components ?? []) as { $type: string, query?: string, projection?: string, picks?: string[], actions?: string[], submits?: string }[]).entries()) {
        const span = layout?.spans[at] ?? 0;
        const actions = (component.actions ?? []).map(qn => context.node(qn)!).filter(action => {
            const ok = !children(action, context, 'Param').some(p => !(p.data.type as TypeData).optional);
            if (!ok) tasks.push(task(`offer ${lastOf(action.qn)} on ${lastOf(page.qn)}; it needs inputs, so it needs a form`));
            return ok;
        });
        runners.push(...actions);
        const buttons = actions.map(a => ({ label: lastOf(a.qn), name: snake(lastOf(a.qn)) }));
        if (component.$type === 'ListView') {
            const query = context.node(component.query!)!;
            // The query's inputs come from the route of the page, then from its query string.
            const fromRoute = routeInputs(query, params, context);
            const inputs = inputLines(query, ['request.GET', ...fromRoute ? [fromRoute] : []], 'raise BadRequest(inputs.errors)', context, imports);
            if (!queryCode(query, context, new Set()) || !inputs) {
                const why = !queryCode(query, context, new Set()) ? `the query ${lastOf(query.qn)} is not generated` : 'its inputs cannot be read from the URL';
                tasks.push(task(`list ${lastOf(query.qn)} on ${lastOf(page.qn)}; ${why}`));
                continue;
            }
            if (inputs.length) imports.add('from django.core.exceptions import BadRequest');
            const columns = fields(component.projection!, component.picks, context, tasks, 'row', imports);
            imports.add(`from ${appOf(query.module)}.queries import ${snake(lastOf(query.qn))}${query.data.pageSize ? `, ${pageSizeName(query)}` : ''}`);
            if (query.data.pageSize) imports.add('from django.core.paginator import Paginator');
            lines.push(...context.render('pages/list.py.njk', {
                app,
                inputs,
                query: queryCall(query, 'request.user', context, inputs.length ? ['**inputs.validated_data'] : []),
                pageSize: query.data.pageSize ? pageSizeName(query) : '',
                columns,
                actions: buttons,
                span
            }).split('\n'));
        } else if (component.$type === 'DetailView') {
            if (!byId) {
                tasks.push(task(`show ${lastOf(component.projection!)} on ${lastOf(page.qn)}; the route has no {id}`));
                continue;
            }
            const entity = sourceEntity(component.projection!, context);
            imports.add(`from ${appOf(entity.module)}.models import ${lastOf(entity.qn)}`);
            const columns = fields(component.projection!, component.picks, context, tasks, 'record', imports);
            if (enforced(context)) imports.add('from django.core.exceptions import PermissionDenied');
            lines.push(...context.render('pages/detail.py.njk', {
                app,
                model: lastOf(entity.qn),
                readCheck: enforced(context) ? policyImport(entity, canName(entity, 'read'), imports) : '',
                columns,
                actions: buttons,
                span
            }).split('\n'));
        } else if (component.$type === 'FormView') {
            const action = context.node(component.submits!)!;
            if (action.kind !== 'Action' || (action.data.entity && !byId)) {
                tasks.push(task(`offer the form ${lastOf(action.qn)} on ${lastOf(page.qn)}`));
                continue;
            }
            runners.push(action);
            const inputs = children(action, context, 'Param').map(p => formInput(p, context, imports));
            lines.push(...context.render('pages/form.py.njk', { app, label: lastOf(action.qn), action: snake(lastOf(action.qn)), byEntity: !!action.data.entity, inputs, span }).split('\n'));
        }
    }
    const name = snake(lastOf(page.qn));
    const view = context.render('pages/view.py.njk', { name, params, doc: doc(page), body: lines, template: `${app}/page.html`, title: title(lastOf(page.qn)), layout: layout?.template ?? '' });
    const views = viewsOf(app, context);
    return [
        template(`${app}/messages.py`, existing => existing ?? 'LABELS = {}\n'),
        ...viewSteps(app, ownerOf(page, context), name, imports, view, context),
        ...sharedTemplates(app, context),
        routesStep(app, 'urls', views, [`    path(${JSON.stringify(djangoRoute(route))}, ${views}.${name}),`], context),
        includeStep(app, 'urls', ''),
        // the admin site that startproject mounts at admin/ would shadow the page
        ...(/^\/?admin(\/|$)/.test(route) ? [template('config/urls.py', existing => existing!.replace("path('admin/', admin.site.urls)", "path('django-admin/', admin.site.urls)"))] : []),
        ...[...new Set(runners)].flatMap(action => runnerSteps(action, context)),
        ...tasks
    ];
}

/** The name an app's URL module knows its page views by: `pages`, or `views` with Django's own names. */
function viewsOf(app: string, context: MapContext): string {
    return moduleOf(context, app, 'pages').slice(app.length + 1);
}

/**
 * The inputs of a list's query that the page's route gives, as a dict of the view's parameters: a parameter feeds
 * the input of its name, and `{id}`, the record the page is about, otherwise the query's only input of an entity.
 */
function routeInputs(query: GraphNode, params: string[], context: MapContext): string | undefined {
    const inputs = children(query, context, 'Param');
    const named = (name: string) => inputs.find(i => lastOf(i.qn) === name);
    const records = inputs.filter(i => !params.includes(lastOf(i.qn)) && context.node((i.data.type as TypeData).decl ?? '')?.kind === 'Entity');
    const pairs = params.flatMap(p => {
        const input = named(p) ?? (p === 'id' && records.length === 1 ? records[0] : undefined);
        return input ? [`${JSON.stringify(lastOf(input.qn))}: ${p}`] : [];
    });
    return pairs.length ? `{${pairs.join(', ')}}` : undefined;
}

/**
 * The templates every page of an app shares: the base template and `page.html`. The app's module writes them first,
 * so they are the module's code, not that of the page generated first.
 */
export function sharedTemplates(app: string, context: MapContext): Step[] {
    return [
        template(`${app}/templates/${app}/base.html`, existing => existing ?? `${context.render('pages/base.html.njk', {})}\n`),
        template(`${app}/templates/${app}/page.html`, () => `${context.render('pages/page.html.njk', { app })}\n`)
    ];
}

/** One view per action that pages offer: runs the action as the signed in user and reports the outcome. */
function runnerSteps(action: GraphNode, context: MapContext): Step[] {
    const app = appOf(action.module);
    const entity = action.data.entity ? context.node(action.data.entity as string) : undefined;
    const name = snake(lastOf(action.qn));
    const imports = new Set(['from django.contrib import messages', 'from django.shortcuts import redirect', 'from django.views.decorators.http import require_POST', `from ${app}.actions import ${name}`]);
    const errors = children(action, context, 'ErrorDecl').map(e => lastOf(e.qn));
    if (context.graph.nodes.some(n => n.kind === 'Transition' && n.data.action === action.qn)) errors.push('InvalidTransition');
    if (errors.length) imports.add(`from ${app}.errors import ${errors.join(', ')}`);
    if (entity) imports.add(`from ${appOf(entity.module)}.models import ${lastOf(entity.qn)}`);
    const inputs = children(action, context, 'Param').map(p => {
        const { name, kind, model } = formInput(p, context, imports);
        return `${name}=posted(request, ${JSON.stringify(name)}, ${JSON.stringify(kind)}${model ? `, ${model}` : ''})`;
    });
    const instance = entity ? snake(lastOf(entity.qn)) : undefined;
    const view = context.render('pages/runner.py.njk', {
        name,
        instance: instance ?? '',
        model: entity ? lastOf(entity.qn) : '',
        errors,
        label: lastOf(action.qn),
        call: `${name}(${[...(instance ? [instance] : []), ...inputs, 'actor=request.user'].join(', ')})`
    });
    const views = viewsOf(app, context);
    return [
        ...viewSteps(app, ownerOf(action, context), `run_${name}`, imports, view, context),
        template(`${app}/urls.py`, existing => {
            const line = `    path("${app}/${name}/${entity ? '<int:id>/' : ''}", ${views}.run_${name}),`;
            return existing!.includes(line) ? existing! : existing!.replace(/\n\]\n$/, `\n${line}\n]\n`);
        }),
        ...pagesAt(`/${app}/${name}${entity ? '/{id}' : ''}`, context).map(taken => task(`move the route of the page ${lastOf(taken.qn)}: the runner of ${lastOf(action.qn)} answers /${app}/${name}/ as well`))
    ];
}

/** Navigation becomes the menu of the app's base template; items link to pages that need no id. */
export function navigationSteps(navigation: GraphNode, context: MapContext): Step[] {
    const app = appOf(navigation.module);
    const tasks: Step[] = [];
    const items = (navigation.data.items ?? []) as { label: string, page: string }[];
    const links = items.flatMap(item => {
        const route = String(context.node(item.page)?.data.route ?? '');
        if (route.includes('{')) {
            tasks.push(task(`link ${item.label} in ${lastOf(navigation.qn)}; its page needs an id`));
            return [];
        }
        return [{ route, label: item.label }];
    });
    const nav = context.render('pages/navigation.html.njk', { links, about: aboutOf(navigation)?.split('\n') ?? [] });
    return [...sharedTemplates(app, context), template(`${app}/templates/${app}/base.html`, existing => existing!.replace('    <nav>\n', `    <nav>\n${nav}\n`)), ...tasks];
}

/** Message entries become labels for the columns and fields of pages, per language. */
export function messagesSteps(messages: GraphNode, context: MapContext): Step[] {
    const line = context.render('pages/messages.py.njk', { name: lastOf(messages.qn), about: comment(messages), entries: messages.data.entries ?? [] });
    return [template(`${appOf(messages.module)}/messages.py`, existing => `${(existing ?? 'LABELS = {}\n').trimEnd()}\n${line}\n`)];
}

/** The shown fields of a projection; a field that a read policy guards shows None to actors that may not read it. */
function fields(projectionQn: string, picks: string[] | undefined, context: MapContext, tasks: Step[], record: string, imports: Set<string>): { key: string, title: string, value: string }[] {
    const projection = context.node(projectionQn)!;
    const entity = sourceEntity(projectionQn, context);
    const guards = fieldGuards(entity, context);
    const chosen = picks?.length ? picks.map(p => context.node(p)!) : children(projection, context, 'ProjectionField');
    return chosen.flatMap(field => {
        const path = field.data.value ? sourcePath(field.data.value as ExprData, context) : lastOf(field.qn);
        if (!path) {
            tasks.push(task(`show the computed field ${lastOf(field.qn)} of ${lastOf(projection.qn)} on pages`));
            return [];
        }
        const guard = guards.get(path.split('.')[0]);
        const value = `value(${record}, ${JSON.stringify(path)})`;
        return [{ key: `${lastOf(projection.qn)}.${lastOf(field.qn)}`, title: title(lastOf(field.qn)), value: guard ? `(${value} if ${policyImport(entity, guard, imports)}(request.user, ${record}) else None)` : value }];
    });
}

function sourceEntity(projectionQn: string, context: MapContext): GraphNode {
    const source = context.node(context.node(projectionQn)!.data.source as string)!;
    return source.kind === 'Query' ? context.node(source.data.entity as string)! : source;
}

function djangoRoute(route: string): string {
    return route.replace(/^\//, '').replace(/\{id\}/g, '<int:id>').replace(/\{(\w+)\}/g, '<str:$1>');
}

/** "placed_at" and "OrderDetail" as "Placed at" and "Order detail". */
function title(name: string): string {
    const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}
