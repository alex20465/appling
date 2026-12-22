import { flatStructure, type MapContext, type MigrationChange, type ProjectFiles, type Step } from '@appling/codegen';
import type { GraphNode, TypeData } from '@appling/model';
import { fileOf, moduleOf, task, template } from './files.js';
import { djangoField } from './models.js';
import { appOf, constantOf, lastOf, parentOf, snake } from './python.js';

/**
 * Carries one Appling migration step into the generated project: a Django migration with the
 * operation that keeps the data (rename instead of drop and add), and the same change in the model code.
 */
export function migrationSteps(change: MigrationChange, context: MapContext, files: ProjectFiles): Step[] {
    const element = change.current ? context.node(change.current) : undefined;
    const parent = change.parent ? context.node(change.parent) : undefined;
    const old = lastOf(change.target);
    const follow = task(`update the code that uses ${change.target} after the ${change.kind}${change.newName ? ` to ${change.newName}` : ''}; models and migrations are done`);

    if (parent?.kind === 'Entity' && (element?.kind === 'Field' || (change.kind === 'remove' && !element))) {
        const app = appOf(parent.module);
        const model = lastOf(parent.qn);
        const imports = new Set<string>();
        const models = modelFile(app, model, context, files);
        if (change.kind === 'rename') {
            return [
                operation(app, change.block, files, `migrations.RenameField(model_name=${JSON.stringify(model.toLowerCase())}, old_name=${JSON.stringify(old)}, new_name=${JSON.stringify(change.newName)})`, imports, context),
                template(models, text => inClass(text!, model, body => body.replace(new RegExp(`\\n    ${old} = `), `\n    ${change.newName} = `))),
                follow
            ];
        }
        if (change.kind === 'retype') {
            const field = djangoField(element!, context, imports);
            return [
                operation(app, change.block, files, `migrations.AlterField(model_name=${JSON.stringify(model.toLowerCase())}, name=${JSON.stringify(old)}, field=${frozen(field, context)})`, frozenImports(imports), context),
                template(models, text => withImports(inClass(text!, model, body => body.replace(new RegExp(`\\n    ${old} = [^\\n]*`), `\n    ${old} = ${field}`)), imports)),
                follow
            ];
        }
        return [
            operation(app, change.block, files, `migrations.RemoveField(model_name=${JSON.stringify(model.toLowerCase())}, name=${JSON.stringify(old)})`, imports, context),
            template(models, text => inClass(text!, model, body => body.replace(new RegExp(`\\n    ${old} = [^\\n]*`), ''))),
            follow
        ];
    }
    if (element?.kind === 'Entity' && change.kind === 'rename') {
        const app = appOf(element.module);
        const renamed = (text: string) => text.replace(new RegExp(`\\nclass ${old}\\(models\\.Model\\):`), `\nclass ${change.newName}(models.Model):`);
        return [
            operation(app, change.block, files, `migrations.RenameModel(old_name=${JSON.stringify(old)}, new_name=${JSON.stringify(change.newName)})`, new Set(), context),
            ...movedModel(app, old, change.newName!, renamed, context, files),
            follow
        ];
    }
    if (change.kind === 'remove' && !element && parent?.kind === 'Module') {
        const app = appOf(parent.qn);
        return [
            operation(app, change.block, files, `migrations.DeleteModel(name=${JSON.stringify(old)})`, new Set(), context),
            ...movedModel(app, old, undefined, text => text.replace(new RegExp(`\\n\\n\\nclass ${old}\\(models\\.Model\\):[\\s\\S]*?(?=\\n\\n\\n|\\n?$)`), ''), context, files),
            follow
        ];
    }
    if (element?.kind === 'EnumLiteral' && change.kind === 'rename') return enumRename(change, element, context, files, follow);
    return [task(`carry the ${change.kind} of ${change.target} into the database and the code`)];
}

/** The Python files of an app and of its packages, such as `sales/actions/order.py`; migrations are history and stay. */
function pythonFiles(app: string, files: ProjectFiles): string[] {
    const inFolder = (dir: string) => files.list(dir).filter(f => f.endsWith('.py')).map(f => `${dir}/${f}`);
    return [...inFolder(app), ...files.list(app).filter(f => f !== 'migrations').flatMap(f => inFolder(`${app}/${f}`))];
}

/** The file that holds a model class in the project: `models.py`, or the module in `models/` that defines it. */
function modelFile(app: string, model: string, context: MapContext, files: ProjectFiles): string {
    const own = fileOf(moduleOf(context, app, 'models', snake(model)));
    const holds = (file: string) => files.read(file)?.includes(`\nclass ${model}(`);
    return holds(own) ? own : files.list(`${app}/models`).map(f => `${app}/models/${f}`).find(holds) ?? own;
}

/**
 * A model class under a new name, or removed without one. Its own module in `models/` moves with it: the new
 * module gets the changed code, the old one is removed and `__init__.py` imports the new name.
 */
function movedModel(app: string, old: string, name: string | undefined, change: (text: string) => string, context: MapContext, files: ProjectFiles): Step[] {
    const from = modelFile(app, old, context, files);
    if (flatStructure(context)) return [template(from, text => change(text!))];
    const to = name ? fileOf(moduleOf(context, app, 'models', snake(name))) : undefined;
    const module = (file: string) => file.replace(/\.py$/, '').replaceAll('/', '.');
    const code = files.read(from);
    return [
        ...(to === from ? [] : [{ kind: 'template' as const, file: from, write: () => undefined }]),
        ...(to ? [template(to, () => change(code!))] : []),
        template(`${app}/models/__init__.py`, text => text!.replace(new RegExp(`from ${module(from).replaceAll('.', '\\.')} import [^\\n]*\\n`), to ? `from ${module(to)} import ${name}\n` : ''))
    ];
}

/** A renamed enum value: the stored values change in a data migration, the choices and the enum class follow. */
function enumRename(change: MigrationChange, literal: GraphNode, context: MapContext, files: ProjectFiles, follow: Step): Step[] {
    const enumNode = context.node(parentOf(literal.qn))!;
    const old = lastOf(change.target);
    const uses = context.graph.nodes.filter(n => n.kind === 'Field' && (n.data.type as TypeData | undefined)?.decl === enumNode.qn && context.node(parentOf(n.qn))?.kind === 'Entity');
    const steps: Step[] = uses.flatMap(field => {
        const entity = context.node(parentOf(field.qn))!;
        const app = appOf(entity.module);
        const imports = new Set<string>();
        const code = frozen(djangoField(field, context, imports), context);
        const name = lastOf(field.qn);
        const fn = `rename_${snake(lastOf(entity.qn))}_${name}_${old}`;
        const body = context.render('migrations/rename-value.py.njk', { name: fn, app, model: lastOf(entity.qn), field: name, old, new: change.newName });
        return [
            operation(app, change.block, files, `migrations.AlterField(model_name=${JSON.stringify(lastOf(entity.qn).toLowerCase())}, name=${JSON.stringify(name)}, field=${code})`, frozenImports(imports), context),
            dataOperation(app, change.block, files, fn, body, context)
        ];
    });
    const [from, to] = [`${lastOf(enumNode.qn)}.${constantOf(old)}`, `${lastOf(enumNode.qn)}.${constantOf(change.newName!)}`];
    const apps = context.graph.nodes.filter(n => n.kind === 'Module').map(m => appOf(m.qn));
    const references = apps.flatMap(app => pythonFiles(app, files)).filter(f => files.read(f)?.includes(from));
    return [
        ...steps,
        template(`${appOf(enumNode.module)}/enums.py`, text => text!.replace(`    ${constantOf(old)} = ${JSON.stringify(old)}`, `    ${constantOf(change.newName!)} = ${JSON.stringify(change.newName)}`)),
        ...references.map(file => template(file, text => text!.replaceAll(from, to))),
        follow
    ];
}

/**
 * This run's schema migration for a block in an app, after the app's latest migration, and the data
 * migration that follows it. Every run gets new files, so applied migrations never change.
 */
function migrationFiles(app: string, block: string, files: ProjectFiles): { schema: string, data: string, previous?: string } {
    const existing = files.list(`${app}/migrations`).filter(f => /^\d{4}_.*\.py$/.test(f));
    const number = existing.length ? Number(existing.at(-1)!.slice(0, 4)) + 1 : 1;
    const name = (n: number, suffix: string) => `${String(n).padStart(4, '0')}_appling_${block}${suffix}.py`;
    return { schema: name(number, ''), data: name(number + 1, '_data'), previous: existing.at(-1) };
}

/** Adds a data migration function to the block's data migration, which runs after its schema migration. */
function dataOperation(app: string, block: string, files: ProjectFiles, fn: string, body: string, context: MapContext): Step {
    const { schema, data } = migrationFiles(app, block, files);
    return template(`${app}/migrations/${data}`, text => {
        const start = text ?? `${context.render('migrations/data.py.njk', { app, schema: schema.replace(/\.py$/, '') })}\n`;
        return start
            .replace('\n\n\nclass Migration', `\n\n\n${body}\n\n\nclass Migration`)
            .replace(/\n    \]\n$/, `\n        migrations.RunPython(${fn}, migrations.RunPython.noop),\n    ]\n`);
    });
}

/** Adds an operation to the app's schema migration for this block, creating it after the app's latest migration. */
function operation(app: string, block: string, files: ProjectFiles, code: string, imports: Set<string>, context: MapContext): Step {
    const { schema: file, previous } = migrationFiles(app, block, files);
    return template(`${app}/migrations/${file}`, text => {
        const start = text ?? `${context.render('migrations/schema.py.njk', { app, previous: previous?.replace(/\.py$/, '') ?? '' })}\n`;
        return withImports(start.replace(/\n    \]\n$/, `\n        ${code},\n    ]\n`), imports);
    });
}

/** Field code for a migration: enum choices and values written out, as Django does, so history does not follow later code. */
function frozen(code: string, context: MapContext): string {
    for (const enumNode of context.graph.nodes.filter(n => n.kind === 'Enum')) {
        const name = lastOf(enumNode.qn);
        const values = context.children(enumNode.qn).map(l => lastOf(l.qn));
        code = code.replaceAll(`${name}.choices`, `[${values.map(v => `(${JSON.stringify(v)}, ${JSON.stringify(label(v))})`).join(', ')}]`);
        for (const value of values) code = code.replaceAll(`${name}.${constantOf(value)}`, JSON.stringify(value));
    }
    return code;
}

/** The label Django's TextChoices derives from a member name. */
function label(value: string): string {
    return value.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).replace(/ (\w)/g, m => m.toLowerCase()).replace(/^./, c => c.toUpperCase());
}

function frozenImports(imports: Set<string>): Set<string> {
    return new Set([...imports].filter(line => !line.includes('.enums import')));
}

function inClass(text: string, model: string, change: (body: string) => string): string {
    return text.replace(new RegExp(`(\\nclass ${model}\\(models\\.Model\\):)([\\s\\S]*?)(?=\\n\\n\\nclass |\\n?$)`), (_, head, body) => head + change(body));
}

function withImports(text: string, imports: Set<string>): string {
    const missing = [...imports].filter(line => !text.includes(line));
    return missing.length ? `${missing.sort().join('\n')}\n${text}` : text;
}
