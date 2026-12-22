import type { MapContext, Step } from '@appling/codegen';
import type { GraphNode, TypeData } from '@appling/model';
import { modulePath, snake } from './rust.js';

/**
 * Storage in the Loco way: per entity a SeaORM migration, the entity in `src/models/_entities/` the way
 * `cargo loco db entities` writes it, and the Loco model file `src/models/<table>.rs` with `find_by_id`, `save`
 * and `delete` on the domain record. The generator writes the entities itself, so generation needs no database.
 */

/** How a stored field becomes a column: its migration helper, its type in the entity, and the conversions both ways. */
interface Column {
    /** The field of the domain record. */
    field: string;
    name: string;
    /** The `sea_orm_migration::schema` call that defines it. */
    def: string;
    /** The type in the entity's `Model`. */
    rust: string;
    attribute?: string;
    /** From the domain record `self` to the column value. */
    to: string;
    /** From the row `row` to the domain value; may await and use `?`. */
    from: string;
    reference?: { table: string, optional: boolean };
}

/** A list of records: a join table with the owner, the record and its position in the list. */
interface Join {
    table: string;
    field: string;
    target: GraphNode;
    targetTable: string;
}

interface Base {
    helper: string;
    rust: string;
    attribute?: string;
    copy?: boolean;
    to?: (v: string) => string;
    from?: (v: string) => string;
}

const BASES: { [primitive: string]: Base } = {
    String: { helper: 'string', rust: 'String' },
    File: { helper: 'string', rust: 'String' },
    Uuid: { helper: 'string', rust: 'String' },
    Text: { helper: 'text', rust: 'String', attribute: 'column_type = "Text"' },
    Int: { helper: 'big_integer', rust: 'i64', copy: true },
    Bool: { helper: 'boolean', rust: 'bool', copy: true },
    Decimal: { helper: 'decimal', rust: 'Decimal', copy: true },
    Money: { helper: 'decimal', rust: 'Decimal', copy: true },
    Date: { helper: 'date', rust: 'Date', copy: true },
    DateTime: { helper: 'timestamp_with_time_zone', rust: 'DateTimeWithTimeZone', copy: true, to: v => `${v}.into()`, from: v => `${v}.with_timezone(&chrono::Utc)` },
    Duration: { helper: 'big_integer', rust: 'i64', copy: true, to: v => `${v}.num_nanoseconds().unwrap_or(i64::MAX)`, from: v => `chrono::TimeDelta::nanoseconds(${v})` }
};

/** The table of an entity: its module and its plural name, such as `sales_orders`. */
export function tableOf(entity: GraphNode): string {
    return `${entity.module.replaceAll('.', '_')}_${plural(snake(last(entity.qn)))}`;
}

/** The migration of an entity's table, numbered by the order in which the tables can be created. */
function migrationName(entity: GraphNode, context: MapContext): string {
    return `m20260101_${String(creationOrder(context).indexOf(entity.qn) + 1).padStart(6, '0')}_${tableOf(entity)}`;
}

/** Entities ordered so that a table comes after the tables it references; a cycle keeps the model's order. */
function creationOrder(context: MapContext): string[] {
    const cached = orders.get(context.graph);
    if (cached) return cached;
    const entities = context.graph.nodes.filter(n => n.kind === 'Entity');
    const done: string[] = [];
    const visit = (entity: GraphNode, path: Set<string>) => {
        if (done.includes(entity.qn) || path.has(entity.qn)) return;
        for (const field of storedFields(entity, context)) {
            const type = field.data.type as TypeData;
            const target = type.decl ? context.node(type.decl) : undefined;
            if (target?.kind === 'Entity') visit(target, new Set([...path, entity.qn]));
        }
        done.push(entity.qn);
    };
    entities.forEach(e => visit(e, new Set()));
    orders.set(context.graph, done);
    return done;
}
const orders = new WeakMap<object, string[]>();

export function storeSteps(entity: GraphNode, context: MapContext): Step[] {
    const table = tableOf(entity);
    const record = modulePath(entity.module) + '::' + last(entity.qn);
    const columns: Column[] = [];
    const joins: Join[] = [];
    for (const field of storedFields(entity, context)) {
        const type = field.data.type as TypeData;
        const target = type.decl ? context.node(type.decl) : undefined;
        if (target?.kind === 'Entity' && type.many) joins.push({ table: `${table}_${snake(last(field.qn))}`, field: last(field.qn), target, targetTable: tableOf(target) });
        else columns.push(column(field, type, target));
    }
    const migration = migrationName(entity, context);
    const relations = columns.filter(c => c.reference).map(c => ({ name: pascal(c.name.replace(/_id$/, '')), column: pascal(c.name), table: c.reference!.table, optional: c.reference!.optional }));
    const related = relations.filter(r => relations.filter(o => o.table === r.table).length === 1 && r.table !== table);
    return [
        { kind: 'template', file: `migration/src/${migration}.rs`, write: () => `${context.render('store/migration.rs.njk', { table, columns, joins })}\n` },
        migrationList(migration),
        { kind: 'template', file: `src/models/_entities/${table}.rs`, write: () => `${context.render('store/entity.rs.njk', { table, columns, relations, related })}\n` },
        ...joins.map(join => ({ kind: 'template' as const, file: `src/models/_entities/${join.table}.rs`, write: () => `${context.render('store/join.rs.njk', { ...join, owner: table })}\n` })),
        ...[table, ...joins.map(j => j.table)].flatMap(entityDeclarations),
        declare('src/models/mod.rs', `pub mod ${table};`),
        ...storedHelpers(context),
        {
            kind: 'template', file: `src/models/${table}.rs`, write: () => `${context.render('store/model.rs.njk', {
                qn: entity.qn, table, type: pascal(table), record, columns, loads: joins.length > 0 || columns.some(c => c.reference),
                joins: joins.map(j => ({ ...j, record: `${modulePath(j.target.module)}::${last(j.target.qn)}` }))
            })}\n`
        }
    ];
}

/** Declares the SeaORM entity of a table in `_entities/mod.rs` and `prelude.rs`. */
export function entityDeclarations(table: string): Step[] {
    return [
        declare('src/models/_entities/mod.rs', `pub mod ${table};`, '//! `SeaORM` Entity, @generated by sea-orm-codegen 2.0\n\npub mod prelude;\n'),
        declare('src/models/_entities/prelude.rs', `pub use super::${table}::Entity as ${pascal(table)};`, '//! `SeaORM` Entity, @generated by sea-orm-codegen 2.0\n')
    ];
}

/** `src/models/stored.rs`: the JSON columns and the boxed loads the model files share. */
export function storedHelpers(context: MapContext): Step[] {
    return [
        declare('src/models/mod.rs', 'pub mod stored;'),
        { kind: 'template', file: 'src/models/stored.rs', write: () => `${context.render('store/stored.rs.njk', { sensitive: hasSensitive(context) })}\n` }
    ];
}

export function isSensitive(field: GraphNode): boolean {
    return ((field.data.modifiers ?? []) as string[]).includes('sensitive');
}

export function hasSensitive(context: MapContext): boolean {
    return context.graph.nodes.some(n => n.kind === 'Field' && isSensitive(n));
}

/**
 * What the sensitive fields need: the cipher crates, the key in `.env.example` and an app that stops at boot
 * without the key. Empty for a model without sensitive fields.
 */
export function encryptionSetup(context: MapContext): Step[] {
    if (!hasSensitive(context)) return [];
    const check = 'crate::models::stored::field_key().map_err(|error| loco_rs::Error::Message(error.to_string()))?;';
    return [
        { kind: 'command', run: ['cargo', 'add', 'aes-gcm@0.10', 'sha2@0.10', 'base64@0.22'] },
        { kind: 'template', file: '.env.example', write: () => context.render('store/env-example.njk', {}) },
        {
            kind: 'template', file: 'src/app.rs', phase: 1,
            write: existing => existing!.includes(check) ? existing! : existing!.replace(/( *)create_app::<Self, Migrator>/, (anchor, indent: string) => `${indent}${check}\n${anchor}`)
        }
    ];
}

function column(field: GraphNode, type: TypeData, target: GraphNode | undefined): Column {
    const own = last(field.qn);
    const name = snake(own);
    const unique = ((field.data.modifiers ?? []) as string[]).includes('unique');
    const optional = !!type.optional;
    const def = (helper: string) => `${helper}${optional ? '_null' : unique ? '_uniq' : ''}(Alias::new(${JSON.stringify(name)}))${optional && unique ? '.unique_key().take()' : ''}`;
    const attrs = (extra?: string) => [extra, unique && 'unique', optional && extra && 'nullable'].filter(Boolean).join(', ') || undefined;
    const wrap = (rust: string) => optional ? `Option<${rust}>` : rust;
    if (target?.kind === 'Entity') {
        const id = `${name}_id`;
        const load = (v: string) => `Box::new(${modulePath(target.module)}::${last(target.qn)}::find_by_id(db, ${v}).await?)`;
        return {
            field: own, name: id, def: def('big_integer').replace(JSON.stringify(name), JSON.stringify(id)), rust: wrap('i64'), attribute: attrs(),
            to: optional ? `self.${own}.as_ref().map(|record| record.id)` : `self.${own}.id`,
            from: optional ? `match row.${id} { Some(id) => Some(${load('id')}), None => None }` : load(`row.${id}`),
            reference: { table: tableOf(target), optional }
        };
    }
    if (target?.kind === 'Enum' && !type.many) {
        return {
            field: own, name, def: def('string'), rust: wrap('String'), attribute: attrs(),
            to: optional ? `self.${own}.map(|value| value.as_str().to_string())` : `self.${own}.as_str().to_string()`,
            from: optional ? `row.${name}.as_deref().map(stored::parse).transpose()?` : `stored::parse(&row.${name})?`
        };
    }
    if (type.many || target) {
        return {
            field: own, name, def: def('json'), rust: wrap('Json'), attribute: attrs(),
            to: optional ? `self.${own}.as_ref().map(stored::to_json).transpose()?` : `stored::to_json(&self.${own})?`,
            from: optional ? `row.${name}.map(stored::from_json).transpose()?` : `stored::from_json(row.${name})?`
        };
    }
    if (isSensitive(field)) {
        return {
            field: own, name, def: def('text'), rust: wrap('String'), attribute: attrs('column_type = "Text"'),
            to: optional ? `self.${own}.as_deref().map(stored::encrypt).transpose()?` : `stored::encrypt(&self.${own})?`,
            from: optional ? `row.${name}.as_deref().map(stored::decrypt).transpose()?` : `stored::decrypt(&row.${name})?`
        };
    }
    const base = BASES[type.primitive ?? 'String'];
    const to = base.to ?? (v => v);
    const from = base.from ?? (v => v);
    const read = base.copy ? `self.${own}` : `self.${own}.clone()`;
    return {
        field: own, name, def: def(base.helper), rust: wrap(base.rust), attribute: attrs(base.attribute),
        to: optional ? (base.to ? `${read}.map(|value| ${to('value')})` : read) : to(read),
        from: optional ? (base.from ? `row.${name}.map(|value| ${from('value')})` : `row.${name}`) : from(`row.${name}`)
    };
}

/** The fields an entity stores: everything but derived fields. */
function storedFields(entity: GraphNode, context: MapContext): GraphNode[] {
    return context.children(entity.qn).filter(c => c.kind === 'Field' && !c.data.derived);
}

/** Registers a migration with Loco's `Migrator`, at the anchors `cargo loco generate` uses. */
export function migrationList(migration: string): Step {
    return {
        kind: 'template', file: 'migration/src/lib.rs',
        write: existing => existing!.includes(`mod ${migration};`) ? existing! : existing!
            .replace('\npub struct Migrator', `\nmod ${migration};\npub struct Migrator`)
            .replace(/( *)\/\/ inject-above/, (anchor, indent: string) => `${indent}Box::new(${migration}::Migration),\n${anchor}`)
    };
}

/** Adds a line to a Rust file once; a file that does not exist yet starts with `head`. */
export function declare(file: string, line: string, head = ''): Step {
    return { kind: 'template', file, write: existing => existing?.includes(line) ? existing : `${(existing ?? head).trimEnd()}\n${line}\n`.replace(/^\n+/, '') };
}

/**
 * Adds a block to the file of a module in a folder of `src` that Loco names, such as `src/dtos/<module>.rs`, which
 * starts with `head`. The file and the files of the modules above it are declared on the way.
 */
export function moduleBlock(folder: string, module: string, head: string, block: string): Step[] {
    const parts = module.split('.');
    const file = (count: number) => `src/${folder}/${parts.slice(0, count).join('/')}.rs`;
    return [
        ...parts.map((part, i) => declare(i ? file(i) : `src/${folder}/mod.rs`, `pub mod ${part};`)),
        { kind: 'template', file: file(parts.length), write: existing => `${existing?.startsWith(head) ? existing.trimEnd() : `${head}\n${existing ?? ''}`.trimEnd()}\n\n${block}\n` }
    ];
}

/** English plurals the way `cruet` (Loco's inflector) forms the common ones. */
export function plural(word: string): string {
    if (/(s|x|z|ch|sh)$/.test(word)) return `${word}es`;
    if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
    return `${word}s`;
}

function pascal(name: string): string {
    return name.split('_').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('');
}

function last(qn: string): string {
    return qn.slice(qn.lastIndexOf('.') + 1);
}
