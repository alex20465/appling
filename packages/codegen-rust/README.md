# @appling/codegen-rust

Appling code generation extension for Rust. It creates a [Loco](https://loco.rs) 1.4 app (Axum, SeaORM, SQLite) and fills it from an Appling model: the domain and behavior layers as plain Rust with one module per Appling module and one file per entity (serde, [rust_decimal](https://crates.io/crates/rust_decimal), [chrono](https://crates.io/crates/chrono)), storage through Loco migrations and SeaORM, query finders, response types, REST controllers and server rendered pages with Tera. The project ends formatted by `cargo fmt`.

```json
{
  "generate": [
    { "extension": "@appling/codegen-rust", "out": "build/shop" }
  ]
}
```

Requires Rust 1.94 or later with rustfmt and the Loco CLI 1.4 (`cargo install loco --version 1.4.0 --locked`). The crate name is the project name in snake case; `loco new` creates the app in a folder of that name, so the last part of `out` must be the crate name and the folder must not exist yet.

## Project structure

```text
src/models/sales.rs               declares and exports the files of its entities; errors, events, enums, value types
src/models/sales/order.rs         the entity Order, the actions on it, its queries, policies and tests
src/models/sales_orders.rs        Loco's model file of the table
src/dtos/sales.rs                 the projections
src/controllers/sales.rs          routes() merging the files below
src/controllers/sales/public_api.rs   a REST interface
src/controllers/sales/orders.rs   the pages and form runners of Order
src/views/sales.rs                one function per page around its template
assets/views/sales/orders.html
```

The option `"structure": "flat"` keeps the paths of projects generated before this structure: everything of a module in `src/models/<module>.rs` and one controller per interface, page and form (`src/controllers/<module>_<name>.rs`). See [project structure](https://www.appling.tools/docs/codegen/rust/#project-structure).

## What it generates

| Model | Rust, in `src/models/<module>.rs` and `src/models/<module>/<entity>.rs` |
|---|---|
| `enum` | an enum with serde names for the values |
| `value`, `event` | a struct with serde derives; events are also variants of the module's `Event` enum |
| `entity` | a struct with an `id`, `new()` taking the fields without default, a method per derived field, and `validate()` returning the labels of failing invariants |
| optional fields, entity references, lists | `Option<T>`, `Box<Entity>`, `Vec<T>` |
| `action` | a function on `&mut` the entity returning `Result<Vec<Event>, Error>`: preconditions return the declared errors, the transition is a `match` on the state with guards, effects change the record, emitted events are returned; a `create` effect builds the record, checks it and hands it to a `create_<entity>` parameter that stores it; `for` loops over a collection relationship, and `update` and `delete` effects check the record and hand it to `update_<entity>` and `delete_<entity>` parameters |
| `Duration` fields | `chrono::TimeDelta`, serialized as nanoseconds through `crate::serde_duration` in `src/lib.rs`, since chrono has no serde support for it |
| `machine` | for transitions on an event, a function `<machine>_on_<event>(&mut event)` |
| `errors` | variants of the module's `Error` enum, next to `InvalidTransition` and `Forbidden` |
| `role`, `actor`, `tenant` | the module `src/models/access.rs`: `Actor` (type, roles, tenant, the actor fields, records by id), `is_<role>(actor)` checks, `Actor::<actor>()`, `Actor::named(name)`, and `in_tenant` with `Tenanted` on every entity that belongs to the tenant |
| `policy` | pure checks: `can_<op>_<entity>`, `can_<op>_<entity>_<field>`, `can_<action>` (called by the action, which then takes `&Actor` and returns `Error::Forbidden`), `can_<query>`, `can_<use case>`. Once the model has any policy, every entity, action and query gets its check, and what no policy covers is denied |
| invariants | a test in the `tests` of the entity's file: `valid_<entity>()` passes `validate()`, and one field set to a value the simulator proves to break the invariant fails with its label (without such a value that case stays a registry task) |
| transitions | a test in the `tests` of the entity's file per transition an action runs: `valid_<entity>()` in a `from` state reaches the `to` state, a state the action does not leave fails with `Error::InvalidTransition`; with policies it passes an actor the simulator proves allowed. `#[ignore]`d as a registry task when the simulator cannot prove the preconditions, the guard or the actor |
| entity policies | tests in the `tests` of the entity's file per policy on a whole entity that reads the actor only through `actor.is(...)`: `can_<op>_<entity>` on `valid_<entity>()` holds for an actor the simulator proves allowed and fails for one it proves denied. Other policies, and a case without such an actor, stay `#[ignore]`d as registry tasks |
| preconditions | `#[ignore]`d tests in the `tests` of the action's file; writing their bodies is a registry task |
| `scenario` | a test `scenario_<name>`: the given rows through `new` with their own ids, then per step the actor in effect, one call of the action, and the `then` as asserts on the rows, the returned events or the error. A scenario replaces the guessed tests of the actions its steps call and of their transitions; a story (no `when`) writes no test. `#[ignore]`d as a registry task with the reason when Rust cannot run it as the simulator does, such as a call to a use case |

A `describe` text and the annotation of the level (`holds`, `does`, `handles`) become paragraphs of the `///` doc comment of the generated type or function; an annotation is also a registry task.

Around the domain it writes what Loco expects:

| Model | Loco |
|---|---|
| `entity` | a migration in `migration/src/`, the SeaORM entity in `src/models/_entities/` and the model file `src/models/<module>_<entities>.rs` with `find_by_id`, `save` and `delete` on the domain record; enums as text, value types and lists as JSON, records as `<field>_id` foreign keys, lists of records as join tables |
| `sensitive` field | a text column that holds only ciphertext, sealed with AES 256 GCM (`aes-gcm` crate) and keyed by the environment variable `FIELD_ENCRYPTION_KEY`; the app stops at boot without it |
| `query` | a finder on its entity, `Order::open_orders(db, actor, inputs..., page)`, that filters, checks, sorts and pages in memory, when its filter and sorts translate |
| `projection` | a struct with `From<&Entity>` in `src/dtos/<module>.rs` |
| `rest` interface | a controller under `/api` with one JSON handler per endpoint; fields a read policy narrows are left out for actors who may not read them; action errors answer 403, 409 or 422 |
| `layout` | a Tera view in `assets/views/layouts/` with the shell of the layout as CSS and a `look` block to restyle |
| `page`, `navigation`, `messages` | a handler, a Tera view and a view function in `src/views/<module>.rs` per page (lists through the finder, details with the read check, forms), one form runner per action the pages post, the navigation links, and the labels from the messages |
| actors | the table `actors` that maps a Loco user to an actor of the model, the task `cargo loco task actor email:<email> actor:<actor>`, and signing in for the pages at `/_session/sign-in` with the JWT in a cookie |

Use cases, external systems, jobs and flows become registry tasks, as do policies Rust cannot translate (their check returns `false` until written), queries whose filter does not translate, and components a page cannot serve. `cargo test` is the registry's test command. Loco's own `AGENTS.md` stays; the generator adds a section about the model, the shell of the layouts and the stack.

## Templates

The generated code comes from the Nunjucks templates in `templates/` of this package, one per element kind. Override one with a file at the same path in `.appling/templates/rust/` of your project; see [Templates](https://www.appling.tools/docs/codegen/templates/).

## License

MIT
