---
title: Rust
description: Generate a Loco web app in Rust from a model, with the domain and behavior layers as plain Rust, SeaORM storage, REST controllers and server rendered pages.
---

The `@appling/codegen-rust` extension creates a [Loco](https://loco.rs) app (Rails style, on Axum and SeaORM) and fills it from the model. The domain and behavior layers are plain Rust with one module per Appling module: types, invariants, derived fields, actions with their state transitions, errors and events, and access (actors, roles, the tenant and the policies as pure checks). Around them it writes what Loco expects: migrations, SeaORM entities and model files that load and save the domain records, query finders, REST controllers, and pages as Tera views with their controllers. What it cannot translate becomes a [registry](registry.md) task.

## Requirements

Rust 1.94 or later with Cargo, and the Loco CLI 1.4 (`cargo install loco --version 1.4.0 --locked`). Setup runs `loco new` with SQLite, the async background queue and server side assets, then adds `chrono` and `rust_decimal` with `cargo add`. `loco new` needs no network; the first `cargo` build fetches the crates.

## Configuration

```json
{
  "generate": [
    { "extension": "@appling/codegen-rust", "out": "build/shop" }
  ]
}
```

The crate name is the project name in snake case, and `loco new` creates the app in a folder of that name, so the last part of `out` must be the crate name (`build/shop` for the project `shop`), and the folder must not exist yet. The module `sales` is `src/models/sales.rs`, declared in `src/models/mod.rs`; nested modules `a.b` become `src/models/a/b.rs`, declared in `src/models/a.rs`.

Loco's own [AGENTS.md](overview.md#agentsmd) and its skills for coding agents stay; the generator adds its section about the model, the shell of the layouts and the stack.

The code comes from the Nunjucks templates in `templates/` of `@appling/codegen-rust`; to change it for your project, see [templates](templates.md).

## Model to Rust

| Model | Rust |
|---|---|
| `enum` | an enum deriving `Copy`, `PartialEq` and serde, with the Appling value names as serde names |
| `value`, `event` | a struct deriving `Clone`, `PartialEq` and serde; every event is also a variant of the module's `Event` enum |
| `entity` | a struct with `id: i64`, `new()` taking the fields that have no default and are neither optional nor lists, one method per derived field, and `validate()` returning the labels of the invariants that fail |
| field types | `String`, `i64`, `bool`, `rust_decimal::Decimal`, `chrono::DateTime<chrono::Utc>`, `chrono::NaiveDate`, `chrono::TimeDelta`; entities as `Box<Entity>`, lists as `Vec<T>`, optional fields as `Option<T>` |
| `Duration` fields | `chrono::TimeDelta` has no serde support, so these fields go through `crate::serde_duration` (written into `src/lib.rs`), which encodes a duration as whole nanoseconds, the way Go encodes a `time.Duration` |
| `action` | a function taking `&mut` the entity and the inputs, returning `Result<Vec<Event>, Error>`: preconditions return the declared error (`Error::Precondition` when none is declared), the transition is a `match` on the state with guards as match guards and `Error::InvalidTransition` otherwise, effects change the record, emitted events are returned. Once the model has a policy, it takes `&Actor` first and returns `Error::Forbidden` unless `can_<action>` holds |
| `create` effect | the action builds the record with `<Entity>::new` and the given fields, checks `can_create_<entity>` once the model has a policy, and hands it to a `create_<entity>: &mut dyn FnMut(Entity) -> Result<(), Error>` parameter, which stores it |
| `emit` effect | an event with the given fields, `None` or an empty `Vec` for the optional ones it leaves out; an event whose required fields the effect does not give is a registry task |
| `create ... as name` | the same, with the record in `let mut name` for the effects after it; the create function gets a clone |
| `for` effect | `for item in order.items.iter() { ... }`, `iter_mut()` when an `update` changes a record the loop variable leads to |
| `update` effect | assigns the fields of the record the path leads to, checks `can_update_<entity>` once the model has a policy, and hands it to an `update_<entity>: &mut dyn FnMut(&Entity) -> Result<(), Error>` parameter; an optional record at the end of the path is changed through `if let Some(record) = ... .as_deref_mut()` |
| `delete` effect | checks `can_delete_<entity>` once the model has a policy and hands the record (`delete self`: the action's own) to a `delete_<entity>: &mut dyn FnMut(&Entity) -> Result<(), Error>` parameter |
| `machine` | transitions on an event become `<machine>_on_<event>(&mut event)` |
| `errors` | variants of the module's `Error` enum, next to `InvalidTransition` and `Forbidden` |
| `role`, `actor`, `tenant` | the module `src/models/access.rs`, see [Access](#access) |
| `policy` | a function per policy and the `can_...` checks, see [Policies](#policies) |
| invariants | a test in the module's `tests` per invariant that `validate()` checks: `valid_<entity>()` (`<Entity>::new` with a sample for every argument, records through their own `new`, value types field by field) passes `validate()`, and the same record with one field set to a value the simulator proves to break the invariant fails with its label. Without such a value the violation case is a registry task; without a sample for every argument the test stays `#[ignore]`d |
| transitions | a test in the module's `tests` per transition an action runs: `valid_<entity>()` in a `from` state goes to the `to` state through the action, and the action refuses a state no transition of it leaves with `Error::InvalidTransition`. Once the model has a policy, the test passes the first declared actor (`Actor::<actor>()`) the simulator proves the policies let run the action; records the action creates go to create functions that store nothing. The test stays `#[ignore]`d as a registry task when the simulator cannot prove that the preconditions and the guard hold for the record and the sample inputs, when an earlier transition of the action could take the record, when a policy involved has no Rust translation, when no actor is proven allowed, or when the action, the entity and the machine are in different modules; so do transitions on an event |
| entity policies | two tests in the module's `tests` per policy on a whole entity whose condition reads the actor only through `actor.is(...)` of actors or of roles without a condition: `<test>_allows_permitted_actors` passes the first declared actor (`Actor::<actor>()`) the simulator proves the policy lets through, with `valid_<entity>()`, to `can_<op>_<entity>` and asserts true for each operation the policy covers where every whole record policy of that operation reads the actor that way and lets the actor through; `<test>_denies_other_actors` asserts false for every covered operation for the first actor the simulator proves the policy keeps out. A case without such an actor stays `#[ignore]`d as a registry task. Field policies, policies on actions, queries and use cases, conditions that read actor fields or the tenant, and entities without a valid record keep the test ignored |
| preconditions | `#[ignore]`d tests in the module's `tests` |
| `scenario` | a test `scenario_<name>` in the module's `tests` that builds the given rows, then per step calls the action and checks the `then`, see [Scenarios](#scenarios) |

This is the generated `place_order` of the [example](../../examples/sales.appling):

```rust
/// The action sales.PlaceOrder. It returns the events it emits.
pub fn place_order(actor: &crate::models::access::Actor, order: &mut Order) -> Result<Vec<Event>, Error> {
    let mut events = Vec::new();
    if !can_place_order(actor, order) {
        return Err(Error::Forbidden { action: "PlaceOrder" });
    }
    if !((order.lines.len() as i64) > 0) {
        return Err(Error::EmptyOrder);
    }
    match order.status {
        OrderStatus::Draft => {
            events.push(Event::OrderPlaced(OrderPlaced { order: Box::new((*order).clone()) }));
            order.status = OrderStatus::Placed;
        }
        _ => return Err(Error::InvalidTransition { action: "PlaceOrder", from: format!("{:?}", order.status) }),
    }
    order.placed_at = Some(chrono::Utc::now());
    Ok(events)
}
```

## Access

[Roles, actors and the tenant](../language/access.md) become the module `src/models/access.rs` (`access_control` when the model has a module named `access`), in the same shape as the [Go extension's](go.md#access) access package: fields holding records hold their id.

| Model | Rust |
|---|---|
| `role` | a variant of `Role` (`Role::Clerk`) and `is_<role>(actor: &Actor) -> bool`: the actor carries the role and the role's condition holds |
| `actor` | a variant of `ActorType`, `Actor::<actor>()`, an `Actor` with the declared roles, and `Actor::named(name)`, which finds one by its qualified name or, when that is unique, its name |
| actor fields, fields of the `is` entity | fields of `Actor`, `Option`s that are `None` for actors without them; records as `Option<i64>` ids |
| `tenant` | `Actor::tenant`, the id of the tenant's entity, the `Tenanted` trait and `in_tenant(actor, record)`; every entity that reaches the tenant's entity through single references implements `Tenanted` |

A role or actor name that is not unique across modules is prefixed with its module path (`Role::CrmClerk`). An actor without a tenant acts across tenants. Actor fields typed with an enum or a value type are not generated yet; each is a registry task.

## Policies

Each policy becomes a private function in its module, such as `order_policy_read(actor, order)`: `actor.is(Clerk)` calls `crate::models::access::is_clerk(actor)`, `actor.account` reads `actor.account`, and `customer == actor.account` becomes `actor.account == Some(order.customer.id)`. The public checks combine them with `&&`:

| Element | Checks |
|---|---|
| `entity` | `can_<op>_<entity>(actor, record)` for `read`, `create`, `update` and `delete`, false for an operation no policy grants; `can_<op>_<entity>_<field>` for the fields a field policy narrows. A record in the tenant also needs `in_tenant` |
| `action` | `can_<action>(actor, record, inputs...)`: the update check of its entity and the action's own policies, false when there is neither; the action calls it first. An action without an entity that creates records and has no policy of its own checks `can_create_<entity>` on each record instead |
| `query` | `can_<query>(actor, record, inputs...)`: the read check of its entity and the query's own policies |
| `usecase` | `can_<use case>(actor, params...)` from its own policies; the actions it runs check themselves |

Once the model has any policy, an operation that no policy covers is denied, the same rule as the [Django extension](django.md): an entity without policies gets checks that all return `false`, so its actions are forbidden too. A model without policies generates no checks, and its actions take no actor; only a [tenant](../language/access.md) then guards the actions on records in the tenant. Transitions on an event run without an actor and check nothing.

Checks borrow single required records and take every other input by value. A policy whose condition has no Rust translation returns `false` until you write it; the registry lists it as a task. A policy on a whole entity that reads the actor only through `actor.is(...)` gets tests that call `can_<op>_<entity>` with `Actor::<actor>()` of an actor the simulator proves allowed and of one it proves denied (see the table above). The tests of the other policies stay ignored, with their bodies as registry tasks.

## Scenarios

Each [scenario](../language/scenarios.md) becomes one test, `scenario_<name>`, in the `tests` module of the scenario's module. It reproduces the run of the [simulator](../tools/simulator.md), which has to pass the scenario first.

| Scenario | Rust |
|---|---|
| `given` row | `let mut <name> = <Entity>::new(...)` with the given values and a sample for every required field the scenario does not give, then the other given fields; each row gets its own `id` (1, 2, ...) in order, so records compare by id as the simulator compares rows. A record field holds `Box::new(<row>.clone())`, a list of records `vec![<row>.clone(), ...]`. A row without a name is `_given_<n>` |
| `as` | `Actor::<actor>()` (a role stands for the first actor holding it) with the given fields set: records as `Some(<row>.id)`, other values in `Some` |
| no `as` | the call goes without an actor when the action takes none. Once the model has a policy every action checks an actor, so the test uses the first declared actor the simulator also passes the scenario as |
| `when` an action | one call of the action's function: `&mut` the row, the inputs in order (`None` or `Vec::new()` for optional inputs left out), and create functions that store nothing |
| `then` checks | `assert!` per expression over the rows, which the call changed in place; optional fields are read through a clone |
| `emitted E { f = v }` | `assert!` that the returned events hold an `Event::E` with those field values, records by id |
| `then fails E` | `assert!(matches!(outcome, Err(Error::E)))` |
| `then fails` | an error other than `Error::Forbidden` |
| `then refused` | `Error::Forbidden` |
| `file("name")` | the file name as a `String`, which a `File` field holds |

A scenario of several steps stays one test: the given rows once, then each step under a `// Step <n>:` comment with its call and its own `then`, on the same rows. A step without `as` keeps the actor before it; a step that names another actor declares a new `actor`. A story, a scenario without `when`, writes no test.

A scenario test replaces the guessed tests of what it covers: every action a `when` of it runs gets no ignored test of its own, and the transitions that action triggers get no transition test, so their registry entries have no test task.

This is the test of `EmptyOrderIsRefused` in the [example](../../examples/sales.appling), which calls `POST /orders/{id}/place` of `PublicApi`:

```rust
#[test]
fn scenario_empty_order_is_refused() {
    let mut acme = crate::models::crm::Account::new("Acme".to_string(), "email-1".to_string());
    acme.id = 1;
    let mut order = Order::new("A-2".to_string(), Box::new(acme.clone()), chrono::Utc::now());
    order.id = 2;
    let mut actor = crate::models::access::Actor::shopper();
    actor.account = Some(acme.id);
    let outcome = place_order(&actor, &mut order);
    assert!(matches!(outcome, Err(Error::EmptyOrder)), "place_order fails with EmptyOrder: {outcome:?}");
}
```

The test stays `#[ignore]`d, with the reason as the Scenario entry's registry task, when Rust cannot run the scenario the way the simulator does: the `when` runs a use case (use cases have no generated function), the simulator does not pass the scenario, the action has registry tasks of its own, a policy or role condition the call checks has no Rust translation, no declared actor fits a call without `as`, a given value, actor field or check has no Rust translation, a check compares two records (Rust holds them as clones), a check reads the called row through another record (that record holds a clone from before the call), or, for `then fails E`, the simulator cannot prove that `E` is the first error the action returns. A step of several adds two reasons, named in the task by its step: the row it calls or passes holds a clone of a row an earlier step changed, or the call changes a given row other than the one it is called on (Rust changes only the clone the called row holds).

## Descriptions

A [`describe`](../language/descriptions.md) text and the annotation of the declaration's level (`holds`, `does`, `handles`) go into the generated code as documentation: each a paragraph of the `///` doc comment, after its first sentence.

| Element | Becomes |
|---|---|
| Enum, value type, entity, event | The doc comment of the type |
| Action | The doc comment of its function |
| Machine | The doc comment of each `<machine>_on_<event>` function |
| Query | The doc comment of `in_<query>` |

Every line is trimmed, so an indented line does not turn into a code block that `cargo test` runs as a doctest. An annotation is also a [registry task](registry.md#status), on every element that has one; a `describe` text is not.

## Storage

Every entity gets a table in SQLite through Loco's migrations and SeaORM, written the way `cargo loco generate model` writes them, so the app needs no database at generation time.

| Model | Loco |
|---|---|
| `entity` | a table `<module>_<entities>` (`sales_orders`), a migration in `migration/src/` listed in `Migrator` in the order references need, the SeaORM entity in `src/models/_entities/`, and the model file `src/models/<table>.rs` |
| field types | text, integer, boolean, decimal, date and time columns; an enum as its value in a text column; value types and lists as JSON; a `Duration` as nanoseconds |
| record field | a `<field>_id` column with a foreign key |
| list of records | a join table `<table>_<field>` with the position of each record |
| `unique`, optional | a unique index, a nullable column |
| `sensitive` | a text column that holds only ciphertext: `stored::encrypt` and `stored::decrypt` in `src/models/stored.rs` seal the value with AES 256 GCM of the `aes-gcm` crate (SeaORM and Loco have no encrypted column type), keyed by the environment variable `FIELD_ENCRYPTION_KEY`, which `.env.example` lists. Without it the app stops at boot. A unit test in `stored.rs` checks the round trip |

The model file adds to the domain record `find_by_id(db, id)`, which loads it with the records it references, `save(db)`, which inserts a new record (`id` 0) or updates it and rewrites its join rows, and `delete(db)`. The helpers they share are in `src/models/stored.rs`.

A query whose filter and sorts translate becomes a finder on its entity, `Order::open_orders(db, actor, inputs..., page)`: it loads the records, keeps those that `in_<query>` and the query's check let through, sorts them and returns the page. Records are filtered in memory, so a large table needs a database side query; that is your code to write.

## Projections

A projection becomes a struct with `serde::Serialize` and `From<&Entity>` in its module: a field of the entity is copied (a record as its id), a derived field calls its method, and a computed field translates its expression. A field Rust cannot say is a registry task.

## Signed in actors

Controllers find the actor of the signed in user in the table `actors`: one row per Loco user, holding the actor as JSON. Grant a user an actor with the generated task:

```sh
cargo loco task actor email:user@example.com actor:sales.Shopper
```

`crate::models::actors::current(db, &auth)` answers 401 for a user without an actor. The table and the task come with the first controller that checks an actor.

## REST interfaces

A `rest` interface becomes a Loco controller, `src/controllers/<module>_<interface>.rs`, under `/api`, registered in `src/app.rs`. Each endpoint is one handler:

| Endpoint | Handler |
|---|---|
| path segments | `Path` values; `{id}` is the record the action runs on, every other segment names an input |
| other inputs | the query string for a query, `GET` and `DELETE`, else the JSON body; records by their id, and 404 when no record has it |
| query | calls the finder and answers JSON, the projection with only the picked fields. A field that a read policy narrows is left out for an actor who may not read it |
| action | loads the record, calls the action with the actor, saves the record and the records it creates, updates or deletes, and answers the record as JSON. The action's errors answer 403 (`Forbidden`), 409 (`InvalidTransition`) or 422 |
| `auth` | the handler takes Loco's `auth::JWT` |

An endpoint that calls a use case, a query without a finder, or an action whose input is a list of records, and a rate limit, are a registry task of the interface. A `webhook` interface is a task.

## Pages

Pages are server rendered with Tera, Loco's view engine, and need no JavaScript.

| Model | Loco |
|---|---|
| `layout` | the view `assets/views/layouts/<module>_<layout>.html` with the shell of the model's layout: regions, links, drawer, main grid and screen sizes as CSS, then a `look` block with plain CSS to restyle |
| `page` | a controller `src/controllers/<module>_<page>_page.rs` at the page's route, and the view `assets/views/<module>/<page>.html`, which extends its layout (`appling/base.html` without one) and includes `appling/components.html` |
| `list` | calls the query's finder, with the inputs from the route (`{id}` is the query's only input of a record) and the query string, and pages through `?page=` |
| `detail` | loads the record of `{id}` and checks `can_read_<entity>` |
| row and detail actions, `form` | post to a runner `src/controllers/<module>_<action>_form.rs` at `/<module>/<action>`, which runs the action and goes back to the page with the outcome as a notice |
| `navigation` | the links of `appling/base.html` and of the layouts that hold it |
| `messages` | the labels of columns, fields and inputs, in English if the module has it; another language is a task |

Pages that check an actor redirect to `/sign-in` when nobody is signed in. A page whose route answers a path the generated code serves as well (`/sign-in`, `/sign-out` or a runner) gets a task to move its route. Signing in sets Loco's JWT in the cookie `auth_token`, which the generated config reads besides the bearer header. A form asks only for text, numbers, dates, choices and record ids; an action with another input, an action with required inputs as a button, and a component Rust cannot serve are a task of the page. Flows are tasks.

## What becomes a task

Use cases, external systems and jobs (use cases still get their `can_...` check, and a query whose filter does not translate keeps only its check), and derived fields, defaults, preconditions, guards, policies and effects without a Rust translation, such as `actor` outside a policy or a role, string matching with `matches`, a `create`, `update` or `delete` effect that runs in a transition on an event, a `create` effect that leaves a required field without default unset, an `update` or `delete` whose path goes through an optional record before its end, a loop that changes its records while calling a method of the action's record, and an `emit` effect that leaves a required field of its event unset. The settings and secrets of an external system are not generated: each is a `todo` entry with the task `@appling/codegen-rust does not generate ExternalKey yet`.

The extension maps no [migration steps](migrations.md): with pending steps, `appling generate --migrate` fails with `@appling/codegen-rust does not generate migrations.`, and [`--sync`](sync.md) merges the new generation without migrating.

## Run the generated project

```sh
cd build/shop
cargo test
cargo loco start
```

`cargo loco start` migrates the SQLite database and serves the app on port 5150. Register a user through Loco's `/api/auth/register`, grant it an actor with `cargo loco task actor`, and sign in at `/sign-in`.
