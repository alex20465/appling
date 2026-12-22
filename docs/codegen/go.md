---
title: Go
description: Generate plain Go packages for the domain and behavior layers of a model, ready to put behind your own storage and HTTP code.
---

The `@appling/codegen-go` extension writes one Go package per module, without a framework. It covers what Go can express without choosing libraries for you: types, invariants, derived fields, actions with their state transitions, errors and events, and access: actors, roles, the tenant and the policies as pure checks. The rest becomes [registry](registry.md) tasks.

## Requirements

Go 1.22 or later on the `PATH`. Setup runs `go mod init <name>` and adds [shopspring/decimal](https://github.com/shopspring/decimal) v1.6.0, which decimal and money values use, with `go get`. Once every file is written, `go mod tidy` and a second `go get` settle the requirement in `go.mod`: direct when the code imports the decimal package, and marked `// indirect` as long as the model has no decimal or money value. The last step runs `gofmt -w .` over the project; `gofmt` ships with Go but is not checked before the run.

## Configuration

```json
{
  "generate": [
    { "extension": "@appling/codegen-go", "out": "build/shop" }
  ]
}
```

| Option | Meaning |
|---|---|
| `name` | The project name, which is the Go module path. Default: the name of the output folder. |
| `structure` | `"flat"` keeps one file per kind in each package, the paths of projects generated before the structure per entity (see [the flat structure](#the-flat-structure)). Default: one file per entity (see [project structure](#project-structure)). |

Each module becomes `internal/<module>`, so `sales` is imported as `shop/internal/sales`.

The code comes from the Nunjucks templates in `templates/` of `@appling/codegen-go`; to change it for your project, see [templates](templates.md).

## Project structure

Each module is one package, and each entity of it is one file that holds everything of the entity, with its tests beside it. For a model with the modules `crm` and `sales`:

```text
build/shop/
  go.mod, go.sum, AGENTS.md
  internal/
    access/access.go         actors, roles and the tenant
    sales/
      sales.go               the package comment and what belongs to no entity
      sales_test.go          the tests of what sales.go holds
      order.go               Order, NewOrder, Total, Validate, the enum OrderStatus and the value type Line that
                             only Order uses, its checks and policies, the event OrderPlaced, the actions
                             PlaceOrder and Cancel with their errors, the transitions of OrderFlow, its queries
      order_test.go          the tests of Order's invariants, policies, transitions and preconditions
      paymentreceived.go     the event PaymentReceived, which no action of sales emits
      scenarios_test.go      the scenarios of the module, in the package sales_test
    crm/
      crm.go, crm_test.go
      account.go, account_test.go
      lead.go, lead_test.go
  .appling/
    tasks.json               the task registry
```

A package only gets the files its module needs. The file of an element follows from the model:

| Element | File |
|---|---|
| `entity` with its fields, invariants and policies | `<entity>.go` |
| `action` on, `machine` on and `query` from an entity of the same module, with their errors, policies and checks | the file of that entity |
| `enum`, `value` | the file of the one entity or value type of the module whose fields use it; `<name>.go` when none or several use it |
| `event` | the file of the entity when the actions and transitions that emit it all belong to one entity of the module; `<name>.go` otherwise |
| an action without an entity, an action, machine or query on an entity of another module, the check and policies of a use case, the errors of an external system, `ErrInvalidTransition`, the package comment and the helper `ptr` | `<module>.go` |
| tests | `<file>_test.go` beside the file of the element they test, with the helper `valid<Entity>()` in `<entity>_test.go` |
| `scenario` | `scenarios_test.go`, one file per module |

A file name is the name in lower case without underscores: `OrderLine` is in `orderline.go`. Go reads the ending of a file name after an underscore, such as `_test` or `_linux`, as a test file or a build constraint, so the name keeps no underscore of its own. In a file the declarations stand in the order of the model's layers: the types, the constructor and the methods of the entity, then its checks and policies, its events and actions, its transitions and its queries. `ptr` ends the file of the module.

The scenarios of a module stay in one file. A scenario runs several actions over rows of several entities, also of other modules, so it belongs to no single entity. It is also the only file of the folder in the external test package `<module>_test`.

The file of an entity never moves when the model grows; a renamed entity gets a file of the new name. An enum, a value type or an event follows its owner: an enum or value type moves into a file of its own once a second entity uses it, and an event once the actions of a second entity emit it. [`appling generate --sync`](sync.md) merges per file path: it writes the new file and removes the old one when you did not change it; an old file you changed stays, so carry your changes over and delete it.

The structure follows what Go and its community practice:

| Practice | Source |
|---|---|
| The packages of a server in `internal/`, each split into several files of one directory | [Go: organizing a Go module](https://go.dev/doc/modules/layout) |
| No `pkg/` folder, which is no standard of Go | [Russ Cox on `golang-standards/project-layout`](https://github.com/golang-standards/project-layout/issues/117) |
| One package per area of the domain, named after what it provides; no package per layer such as `models`, `services` or `controllers`, and no package per entity | [Dave Cheney: Practical Go](https://dave.cheney.net/practical-go/presentations/qcon-china.html), [Ben Johnson: standard package layout](https://www.gobeyond.dev/standard-package-layout/) |
| No `util`, `common` or `helpers` package | [Google Go style: best practices](https://google.github.io/styleguide/go/best-practices), [Go code review comments](https://go.dev/wiki/CodeReviewComments) |
| Files focused enough that a maintainer can tell which file holds something, named after what they hold | [Google Go style: best practices](https://google.github.io/styleguide/go/best-practices) |
| In a file the types first, a constructor after its type, the methods grouped by receiver, and plain helper functions towards the end | [Uber Go style guide](https://github.com/uber-go/guide/blob/master/style.md) |
| The package comment directly above the package clause | [Google Go style: decisions](https://google.github.io/styleguide/go/decisions), [Go code review comments](https://go.dev/wiki/CodeReviewComments) |
| No interface without a consumer: an action takes its store functions as plain function parameters | [Go code review comments](https://go.dev/wiki/CodeReviewComments) |

### The flat structure

Projects generated before the structure per entity have one file per kind in each package. [`appling generate --sync`](sync.md) merges per file path, so such a project keeps its paths with the option `structure`:

```json
{ "extension": "@appling/codegen-go", "out": "build/shop", "options": { "structure": "flat" } }
```

The code is the same in both structures; only the files differ:

| Flat | Default |
|---|---|
| `doc.go` | the package comment in `<module>.go` |
| `support.go` | `ptr` in `<module>.go` |
| `types.go` | `<entity>.go`, or `<name>.go` for an enum or value type without one entity |
| `events.go` | `<entity>.go`, or `<name>.go` for an event without one entity |
| `errors.go` | `<entity>.go` with the action that declares the error; `ErrInvalidTransition` in `<module>.go` |
| `actions.go`, `machines.go`, `queries.go`, `policies.go` | `<entity>.go`, or `<module>.go` without an entity |
| `<module>_test.go` | `<entity>_test.go`, and `<module>_test.go` for the tests of what `<module>.go` holds |
| `scenarios_test.go` | `scenarios_test.go` |

To move a project to the default structure, generate it again without the option into a new folder and carry your changes over; sync cannot move code between files.

## Model to Go

| Model | Go |
|---|---|
| `enum` | a `string` type with one constant per value, such as `OrderStatusDraft` |
| `value`, `event` | a struct with JSON tags |
| `sensitive` field | a registry task left to the code: the target writes no storage, so the store your project adds encrypts the field |
| `entity` | a struct with an `ID int64`, `New<Entity>()` setting the defaults, one method per derived field, and `Validate() error` checking the invariants |
| field types | `string`, `int64`, `bool`, `decimal.Decimal`, `time.Time`, `time.Duration`; enums and value types by name, entities as `*Entity`, lists as slices, optional fields as pointers |
| `action` | a function `<Action>(entity, inputs...) ([]any, error)`: preconditions return the declared errors, the state transition returns an error wrapping `ErrInvalidTransition` when the state does not allow it, effects change the record, and emitted events are returned. Once the model has a policy, it takes the actor first and returns an error wrapping `access.ErrForbidden` unless the actor is `access.System()` or `Can<Action>` holds |
| `create` effect | the action builds the record with `New<Entity>()` and the given fields, checks `CanCreate<Entity>` once the model has a policy, and hands it to a `create<Entity> func(*Entity) error` parameter, which stores it |
| `emit` effect | an event struct with the given fields; an event whose required fields the effect does not give is a registry task |
| `create ... as name` | the same, with the record in the variable `name` for the effects after it |
| `for` effect | `for _, item := range order.Items { ... }` over the collection relationship |
| `update` effect | assigns the fields of the record the path leads to (`item.Product.Stock = ...`), checks `CanUpdate<Entity>` once the model has a policy, and hands it to an `update<Entity> func(*Entity) error` parameter; an optional path runs inside `if ... != nil` |
| `delete` effect | checks `CanDelete<Entity>` once the model has a policy and hands the record (`delete self`: the action's own) to a `delete<Entity> func(*Entity) error` parameter |
| `machine` | transitions on an event become `<Machine>On<Event>(event) ([]any, error)` |
| `errors` | `var Err<Name> = errors.New(...)` |
| `role`, `actor`, `tenant` | the `access` package, see [Access](#access) |
| `policy` | a function per policy and the `Can...` checks, see [Policies](#policies) |
| invariants | a test in `<entity>_test.go` per invariant that `Validate` checks: `valid<Entity>()` (`New<Entity>()` plus a sample value for every other required field) passes `Validate`, and the same record with one field set to a value the simulator proves to break the invariant fails with its label. Without such a value the violation case stays skipped as a registry task |
| transitions | unless a [scenario](#scenarios) calls the action, a test in `<entity>_test.go` per transition an action runs: `valid<Entity>()` in a `from` state goes to the `to` state through the action, and the action refuses a state no transition of it leaves with `ErrInvalidTransition`. Once the model has a policy, the test passes the first declared actor (`access.New<Actor>()`) the simulator proves the policies let run the action. The test stays skipped as a registry task when the simulator cannot prove that the preconditions and the guard hold for the record and the sample inputs, when an earlier transition of the action could take the record, when a policy involved has no Go translation, when no actor is proven allowed, or when the action, the entity and the machine are in different modules; so do transitions on an event |
| entity policies | a test in `<entity>_test.go` per policy on a whole entity whose condition reads the actor only through `actor.is(...)` of actors or of roles without a condition: `allows permitted actors` passes the first declared actor (`access.New<Actor>()`) the simulator proves the policy lets through, with `valid<Entity>()`, to `Can<Op><Entity>` and expects true for each operation the policy covers where every whole record policy of that operation reads the actor that way and lets the actor through; `denies other actors` expects false for every covered operation for the first actor the simulator proves the policy keeps out. A case without such an actor stays skipped as a registry task. Field policies, policies on actions, queries and use cases, conditions that read actor fields or the tenant, and entities without a valid record keep the test skipped |
| preconditions | skipped tests in the test file beside the action; an action a scenario calls gets none |
| `scenario` | a test in `scenarios_test.go`, see [Scenarios](#scenarios) |

Expressions are translated with their types: decimals use `Add`, `GreaterThanOrEqual` and friends, times use `Before`, `After` and `Add`, `sum(lines.map(l, l.amount))` becomes a loop, and `has(field)` checks the pointer.

This is the generated `Order` of the [example](../../examples/sales.appling):

```go
// Order is the entity sales.Order.
type Order struct {
	ID        int64        `json:"id"`
	Reference string       `json:"reference"`
	Customer  *crm.Account `json:"customer"`
	Lines     []Line       `json:"lines"`
	Status    OrderStatus  `json:"status"`
	CreatedAt time.Time    `json:"created_at"`
	PlacedAt  *time.Time   `json:"placed_at"`
	PaidAt    *time.Time   `json:"paid_at"`
}

// Total is the derived field sales.Order.total.
func (o *Order) Total() decimal.Decimal {
	return func() decimal.Decimal {
		total := decimal.Zero
		for _, l := range o.Lines {
			total = total.Add(l.Amount)
		}
		return total
	}()
}

// PlaceOrder is the action sales.PlaceOrder. It returns the events it emits.
func PlaceOrder(actor access.Actor, order *Order) ([]any, error) {
	var events []any
	if !actor.IsSystem() && !CanPlaceOrder(actor, order) {
		return nil, fmt.Errorf("%w: PlaceOrder", access.ErrForbidden)
	}
	if !(int64(len(order.Lines)) > 0) {
		return nil, ErrEmptyOrder
	}
	switch {
	case order.Status == OrderStatusDraft:
		events = append(events, OrderPlaced{Order: order})
		order.Status = OrderStatusPlaced
	default:
		return nil, fmt.Errorf("%w: PlaceOrder from %s", ErrInvalidTransition, order.Status)
	}
	order.PlacedAt = ptr(time.Now())
	return events, nil
}
```

## Access

[Roles, actors and the tenant](../language/access.md) become the package `internal/access` (`accessctl` when the model has a module named `access`). It imports none of the model's packages, so every module can import it without a cycle; that is why fields holding records hold their ID.

| Model | Go |
|---|---|
| `role` | a `Role` constant (`RoleClerk`) and `Is<Role>(actor Actor) bool`: the actor carries the role and the role's condition holds |
| `actor` | an `ActorType` constant (`ActorShopper`) and `New<Actor>()`, an `Actor` with the declared roles |
| a call the system makes | `System()`, an `Actor` whose calls the actions do not check (no policy, no tenant), for jobs, event handlers and scenarios without `as`; `IsSystem()` reports it, and the zero `Actor` is not the system |
| actor fields, fields of the `is` entity | fields of `Actor`, pointers that are nil for actors without them; records as `*int64` IDs |
| `tenant` | `Actor.Tenant`, the ID of the tenant's entity, the `Tenanted` interface and `InTenant(actor, record)`; every entity that reaches the tenant's entity through single references gets `TenantID() (int64, bool)` |

A role or actor name that is not unique across modules is prefixed with its module path (`RoleCrmClerk`). An actor without a tenant (`Tenant` nil) acts across tenants. Actor fields typed with an enum or a value type are not generated yet; each is a registry task.

## Policies

Each policy becomes an unexported function in the file of its element, such as `orderPolicyRead(actor, order)`, translated like any expression: `actor.is(Clerk)` calls `access.IsClerk(actor)`, `actor.account` reads `actor.Account`, and `customer == actor.account` compares IDs with `access.Same`. The exported checks combine them with `&&`:

| Element | Checks |
|---|---|
| `entity` | `Can<Op><Entity>(actor, record)` for `Read`, `Create`, `Update` and `Delete`, false for an operation no policy grants; `Can<Op><Entity><Field>` for the fields a field policy narrows. A record in the tenant also needs `InTenant` |
| `action` | `Can<Action>(actor, record, inputs...)`: the update check of its entity and the action's own policies, false when there is neither; the action calls it first. An action without an entity that creates records and has no policy of its own checks `CanCreate<Entity>` on each record instead |
| `query` | `Can<Query>(actor, record, inputs...)`: the read check of its entity and the query's own policies, for the storage layer to apply per record |
| `usecase` | `Can<UseCase>(actor, params...)` from its own policies; the actions it runs check themselves |

An action, query or use case whose check would have the name of an entity check of its module takes its kind after the name: beside the entity `Card`, the action `CreateCard` gets `CanCreateCardAction`, since `CanCreateCard` is the create check of `Card`.

Once the model has any policy, an operation that no policy covers is denied, the same rule as the [Django extension](django.md): an entity without policies gets checks that all return false, so its actions are forbidden too. A model without policies generates no checks, and its actions take no actor; only a [tenant](../language/access.md) then guards the actions on records in the tenant. Transitions on an event run without an actor and check nothing, and so does an action called with `access.System()`. A policy whose condition has no Go translation returns false, so it grants nothing until you write it; the registry lists it as a task.

```go
// CanPlaceOrder reports whether the actor may run sales.PlaceOrder, including the update check of sales.Order.
func CanPlaceOrder(actor access.Actor, order *Order) bool {
	return CanUpdateOrder(actor, order) && placeOrderPolicy(actor, order)
}

// placeOrderPolicy is the policy sales.PlaceOrder.policy[]: actor.is(Customer) && customer == actor.account
func placeOrderPolicy(actor access.Actor, order *Order) bool {
	return access.IsCustomer(actor) && access.Same(actor.Account, order.Customer.ID)
}
```

A policy on a whole entity that reads the actor only through `actor.is(...)` gets a test that calls `Can<Op><Entity>` with `access.New<Actor>()` of an actor the simulator proves allowed and of one it proves denied (see the table above). The tests of the other policies stay skipped, with writing their bodies as registry tasks.

## Scenarios

Each [scenario](../language/scenarios.md) becomes a test `TestScenario<Name>` in `internal/<module>/scenarios_test.go`. The file belongs to the external test package `<module>_test`, so it can import every package the scenario needs without an import cycle, and names from the module are qualified (`sales.NewOrder()`).

| Scenario | Go |
|---|---|
| `given` row | `New<Entity>()`, which sets the defaults, then `ID` set to the row's position (1, 2, ...) so records compare by identity, the given values, and a sample value for every other required field (`"<field>-1"`, `1`, the first enum value, `time.Now()`). References hold the row (`order.Customer = acme`), entity lists are slices (`[]*shop.Line{line}`). A row without a name is a variable `row<N>` |
| `as` | `access.New<Actor>()`, for a role the first declared actor carrying it, with the given actor fields (`actor.Account = ptr(acme.ID)`, records by ID). Without `as`, an action that takes an actor gets `access.System()`, which checks no policy, as the simulator does |
| `when` an action | one call with the record first, then the inputs in order (missing optional inputs are `nil`) and a `create<Entity>` function that stores nothing per entity the action creates. |
| `then { ... }` | the call must not fail; each expectation becomes `if !(...) { t.Error(...) }` over the rows, which the action changes in place (there is no storage to reload from) |
| `emitted E { ... }` | a search with `slices.ContainsFunc` through the events the action returns for an `E` with the given field values |
| `then fails E` | `errors.Is(err, Err<E>)`; `fails` alone asserts an error that is not `access.ErrForbidden` |
| `then refused` | `errors.Is(err, access.ErrForbidden)` |

A scenario of several steps becomes one test that creates the rows once and then runs the steps in order: a step with `as` assigns a new `access.New<Actor>()` to `actor`, a step without keeps the actor before it, and the messages of each step start with `Step <N>: `. A story, a scenario without `when`, becomes no test.

This is the test of `ClerkCancelsDraft` in the [example](../../examples/sales.appling):

```go
// TestScenarioClerkCancelsDraft runs the scenario sales.ClerkCancelsDraft: A clerk cancels a draft order
func TestScenarioClerkCancelsDraft(t *testing.T) {
	acme := crm.NewAccount()
	acme.ID = 1
	acme.Name = "Acme"
	acme.Email = "email-1"
	order := sales.NewOrder()
	order.ID = 2
	order.Reference = "A-1"
	order.Customer = acme
	order.CreatedAt = time.Now()
	actor := access.NewEmployee()
	_, err := sales.Cancel(actor, order, ptr("changed mind"))
	if err != nil {
		t.Fatalf("Cancel: %v", err)
	}
	if !(order.Status == sales.OrderStatusCancelled) {
		t.Error("order.status == cancelled is false")
	}
}
```

The scenario tests replace the guessed tests of what they cover: an action a scenario calls (directly or through an endpoint) gets no skipped precondition test, and its transitions get no transition test, so their registry entries carry no test task.

A scenario stays a skipped test with a registry task on its entry when the simulator does not pass it, when a step calls a use case (the extension generates none), when an action it calls leaves a registry task (a precondition, guard or effect without Go translation), when a policy the actor goes through or a role condition has no Go translation, when a default of a given row's entity is not set by `New<Entity>()`, or when a value, an expectation or an event field has no Go translation (lists and value types do not compare with `==`).

## Descriptions

A [`describe`](../language/descriptions.md) text and the annotation of the declaration's level (`holds`, `does`, `handles`) go into the generated code as documentation: each a paragraph of the Go doc comment, after its first sentence.

| Element | Becomes |
|---|---|
| Enum, value type, entity, event | The doc comment of the type |
| Action | The doc comment of its function |
| Machine | The doc comment of each `<Machine>On<Event>` function |
| Query | The doc comment of `In<Query>` |

Lines indented deeper than the rest of the text become a preformatted block, the way `gofmt` reads doc comments. An annotation is also a [registry task](registry.md#status), on every element that has one; a `describe` text is not.

## What becomes a task

Queries, projections, interfaces, pages, navigations, flows, messages, use cases, external systems and jobs: they need storage, HTTP and scheduling decisions that the model leaves open. Queries and use cases still get their `Can...` check, and a query whose filter translates gets `In<Query>(record, inputs...) bool`, which says whether a record belongs to its results, so the storage layer can apply it. Also derived fields, defaults, preconditions, guards, policies and effects that have no Go translation, such as `actor` outside a policy or a role, a `create`, `update` or `delete` effect that runs in a transition on an event, a `create` effect that leaves a required field without default unset, and an `emit` effect that leaves a required field of its event unset. The settings and secrets of an external system are not generated: each is a `todo` entry with the task `@appling/codegen-go does not generate ExternalKey yet`. The extension stays at the domain and behavior layers on purpose: generating the layers above means picking a storage, HTTP and scheduling stack, and that choice is deferred while Django and Ash catch up.

The extension maps no [migration steps](migrations.md): with pending steps, `appling generate --migrate` fails with `@appling/codegen-go does not generate migrations.`, and [`--sync`](sync.md) merges the new generation without migrating.

## Run the generated project

```sh
cd build/shop
go test ./...
```

`go test ./...` is also the command the registry stores for the [AI tools](../tools/ai.md).
