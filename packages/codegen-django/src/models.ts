import type { ExprData, GraphNode, TypeData } from '@appling/model';
import { flatStructure, type MapContext, type Step } from '@appling/codegen';
import { annotation, blockSteps, children, doc, fileOf, moduleOf, ownerOf, pythonFile, task, template, writeModule } from './files.js';
import { encryptionTest, invariantTests } from './model-tests.js';
import { isSensitive } from './vendors.js';
import { sharedTemplates } from './pages.js';
import { appOf, constantOf, lastOf, parentOf, python, q, snake, type PythonScope } from './python.js';

const PRIMITIVES: Record<string, string> = {
    String: 'models.CharField(max_length=255',
    Text: 'models.TextField(',
    Int: 'models.IntegerField(',
    Decimal: 'models.DecimalField(max_digits=19, decimal_places=4',
    Money: 'models.DecimalField(max_digits=19, decimal_places=2',
    Bool: 'models.BooleanField(',
    Date: 'models.DateField(',
    DateTime: 'models.DateTimeField(',
    Duration: 'models.DurationField(',
    File: 'models.FileField(',
    Uuid: 'models.UUIDField('
};

export function moduleSteps(node: GraphNode, context: MapContext): Step[] {
    const app = appOf(node.qn);
    const pages = context.children(node.qn).some(n => n.kind === 'Page' || n.kind === 'Navigation');
    return [
        ...(flatStructure(context) ? [{ kind: 'command' as const, run: ['uv', 'run', 'python', 'manage.py', 'startapp', app], creates: [`${app}/`] }] : appSkeleton(app, context)),
        installApp(app),
        ...(pages ? sharedTemplates(app, context) : [])
    ];
}

/** What `startapp` writes, without its `models.py`, `tests.py` and `views.py`, which would stand in the way of the packages of those names. */
function appSkeleton(app: string, context: MapContext): Step[] {
    return [
        template(`${app}/__init__.py`, existing => existing ?? ''),
        template(`${app}/apps.py`, existing => existing ?? `${context.render('models/apps.py.njk', { app, name: app.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('') })}\n`),
        template(`${app}/migrations/__init__.py`, existing => existing ?? '')
    ];
}

export function installApp(app: string): Step {
    return template('config/settings.py', existing => existing!.replace(/INSTALLED_APPS = \[\n([\s\S]*?)\]/, (_, apps) => `INSTALLED_APPS = [\n${apps}    '${app}',\n]`));
}

export function enumSteps(node: GraphNode, context: MapContext): Step[] {
    const literals = children(node, context).map(l => ({ constant: constantOf(lastOf(l.qn)), value: lastOf(l.qn) }));
    const code = context.render('models/enum.py.njk', { name: lastOf(node.qn), doc: doc(node), literals });
    return [template(`${appOf(node.module)}/enums.py`, existing => pythonFile(existing, ['from django.db import models'], code))];
}

export function valueSteps(node: GraphNode, context: MapContext): Step[] {
    const imports = new Set(['from typing import TypedDict']);
    const fields = children(node, context, 'Field').filter(f => !f.data.derived).map(f => ({ name: lastOf(f.qn), annotation: annotation(f.data.type as TypeData, context, imports) }));
    const code = context.render('models/value.py.njk', { name: lastOf(node.qn), doc: doc(node), fields });
    return [template(`${appOf(node.module)}/values.py`, existing => pythonFile(existing, imports, code))];
}

export function entitySteps(entity: GraphNode, context: MapContext): Step[] {
    const imports = new Set(['from django.db import models']);
    const code = modelClass(entity, context, imports);
    const model = blockSteps(entity, 'models', [lastOf(entity.qn)], imports, code, context);
    if (userEntity(context) !== entity.qn) return model;
    const setting = `AUTH_USER_MODEL = ${JSON.stringify(modelLabel(entity))}`;
    return [...model, template('config/settings.py', existing => `${existing!.trimEnd()}\n\n${setting}\n`)];
}

/** The entity the actors are bound to with `is`, which becomes the Django user model; undefined unless there is exactly one. */
export function userEntity(context: MapContext): string | undefined {
    const bound = new Set(context.graph.nodes.filter(n => n.kind === 'Actor' && n.data.entity).map(n => n.data.entity as string));
    return bound.size === 1 ? [...bound][0] : undefined;
}

/** The Django user model that stores the actors and their fields. */
export interface UserModel {
    app: string;
    name: string;
    /** The entity the actors are bound to, when there is one. */
    entity?: GraphNode;
    /** Without a bound entity: the first actor with fields, which declares a `User` model for all of them. */
    owner?: GraphNode;
}

/**
 * The user model: the entity actors are bound to with `is`, or, when no actor is bound and some declare fields,
 * a `User` model in the module of the first such actor. Undefined when actors are bound to several entities,
 * or when the default `auth.User` will do.
 */
export function userModel(context: MapContext): UserModel | undefined {
    const qn = userEntity(context);
    if (qn) {
        const entity = context.node(qn)!;
        return { app: appOf(entity.module), name: lastOf(entity.qn), entity };
    }
    if (context.graph.nodes.some(n => n.kind === 'Actor' && n.data.entity)) return undefined;
    const owner = context.graph.nodes.find(n => n.kind === 'Actor' && context.children(n.qn).some(c => c.kind === 'Field'));
    if (!owner) return undefined;
    const taken = context.children(owner.module).some(n => lastOf(n.qn) === 'User');
    return { app: appOf(owner.module), name: taken ? 'ActorUser' : 'User', owner };
}

/** The fields declared on actors, one per name (the first declaration wins); stored on the user model. */
export function actorFields(context: MapContext): GraphNode[] {
    const byName = new Map<string, GraphNode>();
    for (const actor of context.graph.nodes.filter(n => n.kind === 'Actor')) {
        for (const field of children(actor, context, 'Field')) if (!byName.has(lastOf(field.qn))) byName.set(lastOf(field.qn), field);
    }
    return [...byName.values()];
}

/** The `AbstractUser` model of actors without a bound entity, holding the fields the actors declare. */
export function actorUserSteps(user: UserModel, context: MapContext): Step[] {
    const imports = new Set(['from django.db import models', 'from django.contrib.auth.models import AbstractUser']);
    const code = context.render('models/actor-user.py.njk', { name: user.name, ...actorFieldData(context, imports, new Set()) });
    return [
        ...writeModule(moduleOf(context, user.app, 'models', snake(user.name)), [user.name], existing => pythonFile(existing, imports, code)),
        template('config/settings.py', existing => `${existing!.trimEnd()}\n\nAUTH_USER_MODEL = ${JSON.stringify(`${user.app}.${user.name}`)}\n`)
    ];
}

/** The actor fields that the user model does not already have, as fields and properties; all are optional, since not every actor declares them. */
function actorFieldData(context: MapContext, imports: Set<string>, existing: Set<string>) {
    const fields = actorFields(context).filter(f => !existing.has(lastOf(f.qn)));
    return {
        fields: fields.filter(f => !f.data.derived).map(field => {
            const optional = { ...field, data: { ...field.data, type: { ...(field.data.type as TypeData), optional: true } } };
            return { name: lastOf(field.qn), field: djangoField(optional, context, imports) };
        }),
        properties: properties(fields, context, imports)
    };
}

/** The derived fields that translate to Python, as properties. */
function properties(fields: GraphNode[], context: MapContext, imports: Set<string>): { name: string, code: string }[] {
    return fields.filter(f => f.data.derived).flatMap(field => {
        const code = property(field, context, imports);
        return code ? [{ name: lastOf(field.qn), code }] : [];
    });
}

export function fieldSteps(field: GraphNode, context: MapContext): Step[] | undefined {
    const owner = context.node(parentOf(field.qn))!.kind;
    if (owner === 'Event') return [];
    if (owner === 'Actor') {
        if (!userModel(context)) return [task(`store the actor field ${lastOf(field.qn)}, for example on the user model`)];
        return field.data.derived && !property(field, context, new Set()) ? [task(`implement the derived actor field ${lastOf(field.qn)} = ${field.props.derived}`)] : [];
    }
    if (owner !== 'Entity' && owner !== 'ValueType') return undefined;
    const tasks: Step[] = [];
    if (field.data.derived && (owner === 'ValueType' || !property(field, context, new Set()))) {
        tasks.push(task(`implement the derived field ${lastOf(field.qn)} = ${field.props.derived}`));
    }
    if (field.data.default && (owner === 'ValueType' || defaultValue(field, context, new Set()) === undefined)) {
        tasks.push(task(`set the default of ${lastOf(field.qn)} to ${field.props.default}`));
    }
    if (isSensitive(field)) tasks.push(...encryptionTest(field, context));
    return tasks;
}

/**
 * An invariant that a check constraint can hold adds its constraint to the `Meta` of its entity's model, which the
 * entity's template opens; one that it cannot hold is a task.
 */
export function invariantSteps(invariant: GraphNode, context: MapContext): Step[] {
    const condition = constraint(invariant, context);
    const entity = context.node(parentOf(invariant.qn))!;
    const line = condition && context.render('models/constraint.py.njk', { condition, name: constraintName(entity, invariant) });
    const rule = line
        ? [template(modelsFile(entity, context), existing => {
            const lines = existing!.split('\n');
            const model = lines.findIndex(l => l.startsWith(`class ${lastOf(entity.qn)}(`));
            const close = lines.findIndex((l, i) => i > model && l === '        ]');
            lines.splice(close, 0, line.trimEnd());
            return lines.join('\n');
        })]
        : [task(`enforce the invariant "${invariant.data.label}": ${invariant.props.condition}`)];
    return [...rule, ...invariantTests(invariant, !!line, context)];
}

function constraintName(entity: GraphNode, invariant: GraphNode): string {
    return `${appOf(entity.module)}_${lastOf(entity.qn)}_${String(invariant.data.label)}`.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function modelClass(entity: GraphNode, context: MapContext, imports: Set<string>): string {
    const name = lastOf(entity.qn);
    const fields = children(entity, context, 'Field');
    const user = userEntity(context) === entity.qn;
    const actor = user ? actorFieldData(context, imports, new Set(fields.map(f => lastOf(f.qn)))) : { fields: [], properties: [] };
    const constraints = children(entity, context, 'Invariant').some(invariant => constraint(invariant, context) !== undefined);
    if (user) imports.add('from django.contrib.auth.models import AbstractUser');
    return context.render('models/entity.py.njk', {
        name,
        base: user ? 'AbstractUser' : 'models.Model',
        doc: doc(entity),
        fields: fields.filter(f => !f.data.derived).map(field => ({ name: lastOf(field.qn), field: djangoField(field, context, imports) })),
        properties: properties(fields, context, imports),
        actorFields: actor.fields,
        actorProperties: actor.properties,
        constraints
    });
}

export function djangoField(field: GraphNode, context: MapContext, imports: Set<string>): string {
    const type = field.data.type as TypeData;
    const modifiers = (field.data.modifiers ?? []) as string[];
    const options: string[] = [];
    if (type.optional) options.push('null=True', 'blank=True');
    if (modifiers.includes('unique')) options.push('unique=True');
    if (typeof field.data.describe === 'string') options.push(`help_text=${JSON.stringify(field.data.describe)}`);
    const fallback = defaultValue(field, context, imports);
    if (fallback !== undefined) options.push(`default=${fallback}`);
    const decl = type.decl ? context.node(type.decl) : undefined;
    const call = (start: string) => `${start}${start.endsWith('(') || !options.length ? '' : ', '}${options.join(', ')})`;
    if (type.many && decl?.kind === 'Entity') return `models.ManyToManyField(${JSON.stringify(modelLabel(decl))})`;
    if (type.many || decl?.kind === 'ValueType') {
        if (fallback === undefined && !type.optional) options.push(`default=${type.many ? 'list' : 'dict'}`);
        imports.add('from django.core.serializers.json import DjangoJSONEncoder');
        return call('models.JSONField(encoder=DjangoJSONEncoder');
    }
    if (decl?.kind === 'Entity') {
        const onDelete = modifiers.includes('owned') ? 'models.CASCADE' : 'models.PROTECT';
        return call(`models.ForeignKey(${JSON.stringify(modelLabel(decl))}, on_delete=${onDelete}`);
    }
    if (decl?.kind === 'Enum') {
        imports.add(`from ${appOf(decl.module)}.enums import ${lastOf(decl.qn)}`);
        const longest = Math.max(...context.children(decl.qn).map(l => lastOf(l.qn).length));
        return call(`models.CharField(max_length=${Math.max(longest, 32)}, choices=${lastOf(decl.qn)}.choices`);
    }
    if (isSensitive(field)) {
        imports.add('from encrypted_fields.fields import EncryptedTextField');
        return call('EncryptedTextField(');
    }
    if (type.primitive === 'File') return call(`models.FileField(upload_to=${JSON.stringify(`${appOf(field.module)}/${lastOf(parentOf(field.qn)).toLowerCase()}/`)}`);
    return call(PRIMITIVES[type.primitive!]);
}

export function defaultValue(field: GraphNode, context: MapContext, imports: Set<string>): string | undefined {
    const expr = field.data.default as ExprData | undefined;
    if (!expr) return undefined;
    if (expr.$type === 'NameExpr' && expr.name === 'now' && !expr.target) {
        imports.add('from django.utils import timezone');
        return 'timezone.now';
    }
    return python(expr, scope(context, imports));
}

export function property(field: GraphNode, context: MapContext, imports: Set<string>): string | undefined {
    return python(field.data.derived as ExprData, { ...scope(context, imports), self: 'self' });
}

function constraint(invariant: GraphNode, context: MapContext): string | undefined {
    return q(invariant.data.condition as ExprData, storedFields(context.node(parentOf(invariant.qn))!, context), context.node);
}

/** The fields of an entity that are database columns. */
export function storedFields(entity: GraphNode, context: MapContext): Set<string> {
    return new Set(children(entity, context, 'Field').filter(f => !f.data.derived && !(f.data.type as TypeData).many).map(f => f.qn));
}

export function scope(context: MapContext, imports: Set<string>): PythonScope {
    return { node: context.node, imports };
}

/** The file that holds an entity's model class. */
export function modelsFile(entity: GraphNode, context: MapContext): string {
    return fileOf(moduleOf(context, appOf(entity.module), 'models', ownerOf(entity, context)));
}

function modelLabel(entity: GraphNode): string {
    return `${appOf(entity.module)}.${lastOf(entity.qn)}`;
}
