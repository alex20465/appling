# @appling/codegen-go

Appling code generation extension for Go. It turns the domain and behavior layers of an Appling model into plain Go packages, one per module, with no framework, so you can put them behind the storage and HTTP libraries you choose.

```json
{
  "generate": [
    { "extension": "@appling/codegen-go", "out": "build/shop" }
  ]
}
```

Requires Go 1.22 or later. Money and decimals use [shopspring/decimal](https://github.com/shopspring/decimal).

## What it generates

| Model | Go, in `internal/<module>/` |
|---|---|
| `module` | a package, with its package comment in `<module>.go` |
| `enum` | a string type with one constant per value (`OrderStatusDraft`) |
| `value`, `event` | a struct with JSON tags |
| `entity` | a struct with an `ID`, `New<Entity>()` with the defaults, a method per derived field, and `Validate()` that checks the invariants |
| `sensitive` field | a registry task left to the code: the store your project adds encrypts the field |
| optional fields, entity references, lists | pointers, `*Entity`, slices |
| `action` | a function on the entity that checks the preconditions (returning the declared errors), takes the state transition (`ErrInvalidTransition` otherwise), applies the effects and returns the emitted events; a `create` effect builds the record, checks it and hands it to a `create<Entity>` parameter that stores it; `for` loops over a collection relationship, and `update` and `delete` effects check the record and hand it to `update<Entity>` and `delete<Entity>` parameters |
| `machine` | for transitions on an event, a function `<Machine>On<Event>(event)` |
| `errors` | `Err<Name>` variables |
| `role`, `actor`, `tenant` | the package `internal/access`: `Actor` (type, roles, tenant, the actor fields, records by ID), `Is<Role>(actor)` checks, `New<Actor>()`, `System()` (a call the system makes, which the actions do not check), and `InTenant` with `TenantID()` on every entity that belongs to the tenant |
| `policy` | pure checks: `Can<Op><Entity>`, `Can<Op><Entity><Field>`, `Can<Action>` (called by the action, which then takes the actor and returns `access.ErrForbidden`), `Can<Query>`, `Can<UseCase>`. Once the model has any policy, every entity, action and query gets its check, and what no policy covers is denied |
| invariants | a test in `<entity>_test.go`: `valid<Entity>()` passes `Validate`, and one field set to a value the simulator proves to break the invariant fails with its label (without such a value that case stays a registry task) |
| transitions | a test in `<entity>_test.go` per transition an action runs: `valid<Entity>()` in a `from` state reaches the `to` state, a state the action does not leave fails with `ErrInvalidTransition`; with policies it passes an actor the simulator proves allowed. Skipped as a registry task when the simulator cannot prove the preconditions, the guard or the actor |
| entity policies | a test in `<entity>_test.go` per policy on a whole entity that reads the actor only through `actor.is(...)`: `Can<Op><Entity>` on `valid<Entity>()` holds for an actor the simulator proves allowed and fails for one it proves denied. Other policies, and a case without such an actor, stay skipped as registry tasks |
| preconditions | skipped tests in the test file beside the action; writing their bodies is a registry task |
| `describe`, `holds`, `does`, `handles` | paragraphs of the doc comment of the generated type or function |
| `scenario` | a test `TestScenario<Name>` in `scenarios_test.go` (package `<module>_test`): the given rows with an ID each, then per step the actor (`access.System()` before any `as`, a step without `as` keeps the one before it), one call of the action, and the assertions of its `then`. It replaces the transition and precondition tests of the action it calls. A story (no `when`) becomes no test. A scenario with a step that calls a use case, or an action or policy Go does not fully translate, stays a skipped test with a registry task |

Queries, projections, interfaces, pages, use cases, external systems and jobs become registry tasks (a query whose filter translates still gets `In<Query>(record, inputs...)`, which says whether a record belongs to its results), as do policies Go cannot translate (their check returns false until written): they need storage, HTTP and scheduling choices the model does not make. The project ends with `go mod tidy`, which makes the decimal package a direct requirement where the code imports it, and `gofmt -w .`, and `go test ./...` is the registry's test command. The extension stays at the domain and behavior layers on purpose: generating the layers above means picking a storage, HTTP and scheduling stack, and that choice is deferred while Django and Ash catch up.

## Structure

Each module is one package and each entity one file: `internal/sales/order.go` holds `Order` with the enums, value types and events only it uses, its actions, transitions, queries, checks and policies, and `order_test.go` its tests. What belongs to no entity is in `<module>.go`, an enum, value type or event of several entities in a file of its own name, and the scenarios in `scenarios_test.go`. The option `"structure": "flat"` keeps one file per kind (`types.go`, `actions.go`, `policies.go`, `<module>_test.go`), the paths of projects generated before, so `appling generate --sync` still finds their files. See [Project structure](https://www.appling.tools/docs/codegen/go/#project-structure).

## Templates

The generated code comes from the Nunjucks templates in `templates/` of this package, one per element kind. Override one with a file at the same path in `.appling/templates/go/` of your project; see [Templates](https://www.appling.tools/docs/codegen/templates/).

## License

MIT
