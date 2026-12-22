import { aboutOf, flatStructure, type MapContext, type Step } from '@appling/codegen';
import type { GraphNode, TypeData } from '@appling/model';
import { appOf, lastOf, parentOf, snake } from './python.js';

const PYTHON_TYPES: Record<string, [string, string?]> = {
    String: ['str'], Text: ['str'], Int: ['int'], Bool: ['bool'], File: ['str'],
    Decimal: ['Decimal', 'from decimal import Decimal'], Money: ['Decimal', 'from decimal import Decimal'],
    Date: ['date', 'from datetime import date'], DateTime: ['datetime', 'from datetime import datetime'],
    Duration: ['timedelta', 'from datetime import timedelta'], Uuid: ['UUID', 'from uuid import UUID']
};

export function template(file: string, write: (existing: string | undefined) => string): Step {
    return { kind: 'template', file, write };
}

/** The kinds of code that get one module per owner, such as `sales/actions/order.py`; in the flat structure each is one file. */
const PER_OWNER = new Set(['models', 'actions', 'queries', 'policies', 'serializers', 'usecases', 'api', 'pages', 'tests']);

/** Django's own names for what the flat structure names differently. */
const DJANGO_NAMES: Record<string, string> = { jobs: 'tasks', pages: 'views', factories: 'tests.factories' };

/**
 * The Python module of a kind of code of an app, named as in the flat structure (`sales.jobs`). Otherwise it has
 * Django's own name (`sales.tasks`), and with an owner it is the owner's module in the kind's package
 * (`sales.actions.order`), whose `__init__.py` imports its names: `from sales.actions import ...` holds in both.
 */
export function moduleOf(context: MapContext, app: string, kind: string, owner?: string): string {
    if (flatStructure(context)) return `${app}.${kind}`;
    const base = `${app}.${DJANGO_NAMES[kind] ?? kind}`;
    return owner && PER_OWNER.has(kind) ? `${base}.${kind === 'tests' ? 'test_' : ''}${owner}` : base;
}

/**
 * What a node's code is filed under: the entity of an action, a query, a projection, a machine or a rule of an
 * entity, else the declaration itself, such as a use case, a page or an action without an entity.
 */
export function ownerOf(node: GraphNode, context: MapContext): string {
    const entity = node.kind === 'Machine' ? parentOf(String(node.data.field))
        : node.kind === 'Projection' ? sourceEntity(node, context)
            : node.kind === 'Action' || node.kind === 'Query' ? node.data.entity as string | undefined : undefined;
    if (entity) return snake(lastOf(entity));
    const nested = ['Field', 'Invariant', 'Policy', 'Transition'].includes(node.kind);
    return nested ? ownerOf(context.node(parentOf(node.qn))!, context) : snake(lastOf(node.qn));
}

function sourceEntity(projection: GraphNode, context: MapContext): string {
    const source = context.node(projection.data.source as string)!;
    return source.kind === 'Query' ? source.data.entity as string : source.qn;
}

export function fileOf(module: string): string {
    return `${module.replaceAll('.', '/')}.py`;
}

/**
 * Writes into a module of an app. The `__init__.py` of a module in a package imports the names the module
 * defines for others, so they are imported from the package wherever the code lives.
 */
export function writeModule(module: string, names: string[], write: (existing: string | undefined) => string): Step[] {
    const at = module.lastIndexOf('.');
    if (module.indexOf('.') === at) return [template(fileOf(module), write)];
    const index = `${module.slice(0, at).replaceAll('.', '/')}/__init__.py`;
    return [
        template(index, existing => names.length ? pythonFile(existing, [`from ${module} import ${names.join(', ')}`], '') : existing ?? ''),
        template(fileOf(module), write)
    ];
}

/** A node's `describe` text and annotation as Python comment lines, for a template; empty without a text. */
export function comment(node: GraphNode): string {
    const text = aboutOf(node);
    return text ? text.split('\n').map(line => line ? `# ${line}` : '#').join('\n') : '';
}

/** A Python docstring holding a node's `describe` text and annotation at the given indentation, for a template; empty without a text. */
export function doc(node: GraphNode, indent = '    '): string {
    const text = aboutOf(node);
    if (!text) return '';
    const escaped = text.replace(/\\/g, '\\\\').replace(/"(?="")|"$/g, '\\"');
    const lines = escaped.split('\n');
    if (lines.length === 1) return `${indent}"""${escaped}"""`;
    return [`${indent}"""${lines[0]}`, ...lines.slice(1).map(l => l ? indent + l : ''), `${indent}"""`].join('\n');
}

export function task(what: string): Step {
    return { kind: 'task', what };
}

/** A registry task the model leaves to the code by design (`docs/concept.md` section 8): it does not lower the coverage. */
export function leftToCode(what: string): Step {
    return { kind: 'task', what, leftToCode: true };
}

/** Adds a node's block of code to the module of its kind and owner; `names` are what the block defines for other modules. */
export function blockSteps(node: GraphNode, kind: string, names: string[], imports: Iterable<string>, block: string, context: MapContext): Step[] {
    return writeModule(moduleOf(context, appOf(node.module), kind, ownerOf(node, context)), names, existing => pythonFile(existing, imports, block));
}

/** Adds a block of code to a Python file, merging its imports into the file's import block. */
export function pythonFile(existing: string | undefined, imports: Iterable<string>, block: string): string {
    const lines = (existing ?? '').replace(/\n# Create your [a-z ]+ here\.\n/, '\n').split('\n');
    const end = lines.findIndex(l => l.trim() !== '' && !/^(from|import) /.test(l));
    const header = (end < 0 ? lines : lines.slice(0, end)).filter(l => l.trim() !== '');
    const body = (end < 0 ? [] : lines.slice(end)).join('\n').trim();
    return [mergeImports([...header, ...imports]).join('\n'), body, block].filter(Boolean).join('\n\n\n') + '\n';
}

const STANDARD_LIBRARY = ['contextvars', 'datetime', 'decimal', 'itertools', 'json', 're', 'typing', 'unittest', 'uuid'];

/** One line per module with its names sorted; standard library first, then Django and REST framework, then the project's apps. */
function mergeImports(lines: string[]): string[] {
    const names = new Map<string, Set<string>>();
    const plain = new Set<string>();
    for (const line of lines) {
        const match = /^from (\S+) import (.+)$/.exec(line);
        if (!match) plain.add(line);
        else for (const name of match[2].split(',')) names.set(match[1], (names.get(match[1]) ?? new Set()).add(name.trim()));
    }
    const merged = [...plain, ...[...names].map(([module, list]) => `from ${module} import ${[...list].sort().join(', ')}`)];
    const rank = (line: string) => {
        const module = line.split(' ')[1].split('.')[0];
        return STANDARD_LIBRARY.includes(module) ? 0 : module === 'django' || module === 'rest_framework' ? 1 : 2;
    };
    const key = (line: string) => line.split(' ')[1];
    return merged.sort((a, b) => rank(a) - rank(b) || key(a).localeCompare(key(b)) || a.localeCompare(b));
}

/** The Python annotation of a type, adding the imports it needs. */
export function annotation(type: TypeData, context: MapContext, imports: Set<string>): string {
    let base = 'object';
    if (type.primitive) {
        const [name, line] = PYTHON_TYPES[type.primitive];
        if (line) imports.add(line);
        base = name;
    } else if (type.decl) {
        const decl = context.node(type.decl)!;
        base = lastOf(decl.qn);
        imports.add(`from ${appOf(decl.module)}.${decl.kind === 'Entity' ? 'models' : decl.kind === 'Enum' ? 'enums' : 'values'} import ${base}`);
    }
    const many = type.many ? `list[${base}]` : base;
    return type.optional ? `${many} | None` : many;
}

export function children(node: GraphNode, context: MapContext, kind?: string): GraphNode[] {
    return context.children(node.qn).filter(c => !kind || c.kind === kind);
}

export function hasKind(context: MapContext, ...kinds: string[]): boolean {
    return context.graph.nodes.some(n => kinds.includes(n.kind));
}

/** Adds routes to a URL module of an app, `<app>/<file>.py`, whose views live in `<app>/<views>.py`. */
export function routesStep(app: string, file: string, views: string, routes: string[], context: MapContext): Step {
    return template(`${app}/${file}.py`, existing => existing
        ? existing.replace(/\n\]\n$/, `\n${routes.join('\n')}\n]\n`)
        : pythonFile(undefined, ['from django.urls import path', `from ${app} import ${views}`], context.render('urls/urls.py.njk', { routes })));
}

/** Mounts a URL module of an app in `config/urls.py` under a prefix, such as "api/" or "" for the site root. */
export function includeStep(app: string, file: string, prefix: string): Step {
    const line = `path(${JSON.stringify(prefix)}, include(${JSON.stringify(`${app}.${file}`)})),`;
    return template('config/urls.py', existing => existing!.includes(line) ? existing! : existing!
        .replace('from django.urls import path', 'from django.urls import include, path')
        .replace(/urlpatterns = \[\n([\s\S]*?)\]/, (_, paths) => `urlpatterns = [\n${paths}    ${line}\n]`));
}

/** Imports `<app>/<file>.py` in the app's `AppConfig.ready`, so its receivers are connected when Django starts. */
export function importOnReady(module: string, file: string): Step {
    const line = `        from . import ${file}  # noqa: F401`;
    return template(`${appOf(module)}/apps.py`, existing => existing!.includes(line)
        ? existing!
        : existing!.includes('def ready(')
            ? existing!.replace(/( +def ready\(self\):\n)/, `$1${line}\n`)
            : `${existing!.trimEnd()}\n\n    def ready(self):\n${line}\n`);
}
