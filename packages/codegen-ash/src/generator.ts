import type { MapContext, Step } from '@appling/codegen';
import { UNKNOWN, type GraphNode, type TypeData, type Value } from '@appling/model';
import { homeAt, homeFields } from './actors.js';
import { lastOf } from './elixir.js';
import { app, fieldsOf, pascal, patch, relationTarget, snake, typeModule } from './naming.js';
import { partitionOf, resources } from './tenants.js';

/** A value a test may give an attribute, as Elixir and as the simulator sees it (UNKNOWN when the test must not rely on it). */
export interface Sample {
    elixir: string;
    value: Value;
}

/**
 * What a generator function cannot be named: Elixir's reserved words and special forms, and the functions of one
 * argument or none that a test module already imports (Kernel, ExUnit, `Ash.Generator`, Ecto through the `DataCase`).
 */
const TAKEN = new Set(('true false nil when and or not in fn do end catch rescue after else alias case cond for import quote receive require super try '
    + 'unquote with abs binding ceil dbg exit floor hd inspect length node raise round self spawn struct throw tl trunc use '
    + 'test setup setup_all on_exit assert refute flunk doctest generate seed_generator '
    + 'change apply_changes constraints validations primary_key first last from subquery dynamic reverse_order').split(' '));

export function generatorModule(context: MapContext): string {
    return `${pascal(app(context))}.Generator`;
}

export function dataCase(context: MapContext): string {
    return `${pascal(app(context))}.DataCase`;
}

/** Every test module that uses the `DataCase` of the project imports the generators, as it imports the `DataCase`. */
export function generatorSetup(context: MapContext): Step[] {
    if (!resources(context).length) return [];
    const line = `import ${generatorModule(context)}`;
    return [patch('test/support/data_case.ex', existing => existing.includes(line) ? existing
        : existing.replace(new RegExp(`\\n([ \\t]*)import ${dataCase(context).replace('.', '\\.')}\\n`), `$&$1${line}\n`))];
}

/**
 * The generator of a resource in `test/support/generator.ex`: `generate(order(status: :placed))` seeds a row past
 * the actions with a sample for every required attribute without a default, changed by the values a test gives.
 * It is written once every resource exists, since it names their structs.
 */
export function generatorStep(resource: GraphNode, context: MapContext): Step {
    const home = homeAt(resource, context);
    const fields = home?.resource ? homeFields(home, context) : fieldsOf(resource, context);
    const partition = home?.resource ? undefined : partitionOf(resource, context);
    const data = {
        module: generatorModule(context), name: generatorName(resource, context), resource: typeModule(resource, context),
        defaults: fields.flatMap(f => {
            const value = generated(f, context);
            return value ? [{ name: lastOf(f.qn), value }] : [];
        }),
        tenant: partition && `${partition}_id`
    };
    return {
        kind: 'template', file: 'test/support/generator.ex', phase: 2, write: existing => existing
            ? existing.replace(/end\n?$/, `\n${context.render('tests/generator-function.ex.njk', data)}\nend\n`)
            : `${context.render('tests/generator.ex.njk', data)}\n`
    };
}

/** `order(status: :placed)`: the call of a resource's generator with the values a test gives. */
export function generatorCall(resource: GraphNode, values: [string, string][], context: MapContext): string {
    return `${generatorName(resource, context)}(${values.map(([name, value]) => `${name}: ${value}`).join(', ')})`;
}

/** The snake case name of the resource, with its module when several resources share the name. */
function generatorName(resource: GraphNode, context: MapContext): string {
    const name = snake(lastOf(resource.qn));
    const shared = resources(context).some(n => n !== resource && snake(lastOf(n.qn)) === name);
    if (shared) return `${resource.module.split('.').map(snake).join('_')}_${name}`;
    return TAKEN.has(name) ? `${name}_row` : name;
}

/** What the generator gives a stored attribute: nothing when Ash sets it (a default, nil) or a test has to (a relationship, a type without a sample). */
function generated(field: GraphNode, context: MapContext): string | undefined {
    const type = field.data.type as TypeData;
    if (field.data.derived || field.data.default || relationTarget(field, context)) return undefined;
    if (type.many) return '[]';
    if (type.optional) return undefined;
    const name = lastOf(field.qn);
    if (varies(field)) {
        const unique = 'System.unique_integer([:positive])';
        return `StreamData.repeatedly(fn -> ${type.primitive === 'Int' ? unique : `"${name}-#{${unique}}"`} end)`;
    }
    return sampleOf(name, type, context)?.elixir;
}

/** Whether the generator gives every row another value: a unique text or number. A test that relies on the value gives its own. */
export function varies(field: GraphNode): boolean {
    const type = field.data.type as TypeData;
    return ((field.data.modifiers ?? []) as string[]).includes('unique') && !type.many && ['String', 'Text', 'Int'].includes(type.primitive ?? '');
}

/** A sample value of a required attribute; a map of samples for a value type. */
export function sampleOf(name: string, type: TypeData, context: MapContext): Sample | undefined {
    const decl = type.decl ? context.node(type.decl) : undefined;
    if (decl?.kind !== 'ValueType') return sample(name, type, context);
    const pairs: string[] = [];
    for (const field of fieldsOf(decl, context).filter(f => !f.data.derived)) {
        const fieldType = field.data.type as TypeData;
        if (fieldType.optional) continue;
        const value = fieldType.many ? { elixir: '[]' } : sampleOf(lastOf(field.qn), fieldType, context);
        if (!value) return undefined;
        pairs.push(`${lastOf(field.qn)}: ${value.elixir}`);
    }
    return { elixir: `%{${pairs.join(', ')}}`, value: UNKNOWN };
}

/** A sample value of a required attribute of a primitive or enum type; undefined when there is none, such as for a file. */
export function sample(name: string, type: TypeData, context: MapContext): Sample | undefined {
    if (type.decl) {
        const decl = context.node(type.decl)!;
        const first = decl.kind === 'Enum' ? context.children(decl.qn)[0] : undefined;
        return first && { elixir: `:${lastOf(first.qn)}`, value: lastOf(first.qn) };
    }
    switch (type.primitive) {
        case 'String':
        case 'Text': return { elixir: JSON.stringify(`${name}-1`), value: UNKNOWN };
        case 'Int': return { elixir: '1', value: 1 };
        case 'Decimal':
        case 'Money': return { elixir: 'Decimal.new("1")', value: 1 };
        case 'Bool': return { elixir: 'false', value: false };
        case 'Date': return { elixir: 'Date.utc_today()', value: UNKNOWN };
        case 'DateTime': return { elixir: 'DateTime.utc_now()', value: UNKNOWN };
        case 'Duration': return { elixir: 'Duration.new!(hour: 1)', value: 3_600_000 };
        case 'Uuid': return { elixir: 'Ash.UUID.generate()', value: UNKNOWN };
    }
    return undefined;
}
