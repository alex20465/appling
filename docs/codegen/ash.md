---
title: Ash target
description: What @appling/codegen-ash generates from a model, how it uses Ash's own generators through Igniter, and how to run the generated Elixir project.
---

`@appling/codegen-ash` turns a model into a draft [Ash](https://ash-hq.org) 3 project on Elixir with AshPostgres. It creates the project and every domain, enum and resource with Ash's own generators through [Igniter](https://hexdocs.pm/igniter), then patches the generated modules with what the generators do not cover: defaults, identities, calculations, validations, actions, a code interface, state machines, background jobs, a JSON:API and, when the model has pages, Phoenix LiveViews.

## Requirements

| Tool | Notes |
|---|---|
| Elixir 1.17 or later | `appling generate` checks `mix --version`. |
| `igniter_new` | The Mix archive behind `mix igniter.new`. Install it with `mix archive.install hex igniter_new`; `appling generate` checks `mix help igniter.new`. |
| `phx_new` | Only for models with pages, which become a Phoenix application. Install it with `mix archive.install hex phx_new`; `appling generate` checks `mix help phx.new`. |
| Network | Igniter fetches the Hex packages. |
| PostgreSQL | Needed to run the generated project, not to generate it. |

## Configuration

```json
{
  "generate": [
    { "extension": "@appling/codegen-ash", "out": "build/shop" }
  ]
}
```

| Option | Meaning |
|---|---|
| `name` | The project name. Default: the name of the output folder. |
| `structure` | `"flat"` keeps every LiveView in one folder, as projects generated before the folders per module have them. Default: the [project structure](#project-structure) below. |

> [!IMPORTANT]
> `mix igniter.new <app>` runs in the parent of the output folder and creates the project in a folder named after the app there, so the app name must equal the output folder's name. The app name is the project name in lower case, with every character other than letters, digits and `_` replaced by `_`. Use an output folder whose name already has that form, such as `build/shop` or `build/shop_api`, and leave `name` unset.

The app name also sets the Elixir module prefix: `shop` becomes `Shop`, `shop_api` becomes `ShopApi`.

The code comes from the Nunjucks templates in `templates/` of `@appling/codegen-ash`; to change it for your project, see [templates](templates.md).

## Project setup

| Step | Command |
|---|---|
| Project | `mix igniter.new <app> --install ash,ash_postgres --yes --no-git`, adding `simple_sat` (the SAT solver Ash policies need, in pure Elixir) when the model has policies, `ash_state_machine` when it has machines and `ash_oban` when it has scheduled jobs |
| Phoenix | when the model has pages, `igniter.new` also gets `--with phx.new --with-args=--no-install` and installs `ash_phoenix`, plus `ash_json_api` when the model has a REST interface |
| JSON:API | `mix igniter.install ash_json_api,bandit --yes` when the model has a REST interface and no pages |
| Migrations | `mix ash.codegen initial_resources`, as the very last step |

Because the project ends with `ash.codegen`, its migrations and resource snapshots start with the generated resources. [`appling generate --migrate`](migrations.md#ash) continues from there.

## Project structure

A model module is an Ash domain with one file per resource in the folder beside it, and the pages of a module are LiveViews in a folder of that module. For a model with the modules `crm` and `sales`:

```text
build/shop/
  mix.exs, AGENTS.md, .env.example
  config/
    config.exs                    the Oban queues of scheduled jobs
    runtime.exs                   the settings and secrets of externals, the encryption key
  lib/shop/
    sales.ex                      the domain Shop.Sales: its resources, their code interface, the JSON:API routes
    sales/
      order.ex                    the entity Order: attributes, actions, policies, state machine, jobs
      order_status.ex             the enum OrderStatus
      line.ex                     the value type Line, an embedded resource
      shopper.ex                  the actor Shopper
      checks/customer.ex          the check of the role Customer
    crm.ex
    crm/
      ...
    keys.ex                       the keys of sensitive fields
    api_router.ex                 the JSON:API router of a project without pages
  lib/shop_web/                   only when the model has pages
    router.ex                     the routes of the pages
    ash_json_api_router.ex        the JSON:API router
    live/sales/orders_live.ex     the page Orders of the module sales
    live/crm/leads_live.ex        the page Leads of the module crm
    components/shell_layout.ex    the layout Shell
  test/
    support/data_case.ex          Shop.DataCase, which every generated test uses
    support/generator.ex          Shop.Generator: a generator of test data per resource
    shop/sales/order_test.exs     the tests of Order's rules, skipped where the model does not say enough
    shop/sales/scenarios_test.exs the scenarios of the module sales
  priv/repo/migrations/
  priv/resource_snapshots/
  .appling/
    tasks.json                    the task registry
```

A project only gets the files its model needs. Every module name follows its file path, which Elixir and Phoenix expect:

| Element | File | Module |
|---|---|---|
| module | `lib/<app>/<module>.ex` | `<App>.<Module>`, nested modules as `<App>.<A>.<B>` in `lib/<app>/<a>/<b>.ex` |
| entity, value type, enum, actor | `lib/<app>/<module>/<name>.ex` | `<App>.<Module>.<Name>` |
| role | `lib/<app>/<module>/checks/<role>.ex` | `<App>.<Module>.Checks.<Role>` |
| page | `lib/<app>_web/live/<module>/<page>_live.ex` | `<App>Web.<Module>.<Page>Live` |
| layout | `lib/<app>_web/components/<layout>_layout.ex` | `<App>Web.<Layout>Layout` |
| tests of an entity | `test/<app>/<module>/<entity>_test.exs` | `<App>.<Module>.<Entity>Test` |
| scenarios of a module | `test/<app>/<module>/scenarios_test.exs` | `<App>.<Module>.ScenariosTest` |

An entity is always one file: everything the model says about it (its fields, invariants, policies, actions, queries, state machine and jobs) is a section of its resource, however large it grows. The functions that call its actions are in its domain (see [code interface](#code-interface)). A page is one LiveView file, in the folder of the module that declares it; a nested module `a.b` has its pages in `live/a/b/`.

The structure follows what Ash and Phoenix and their community practice:

| Practice | Source |
|---|---|
| A domain module with its resources in the folder of its name, one file per resource | [Ash: project structure](https://hexdocs.pm/ash/project-structure.html) |
| Code interfaces defined on the domain, and no direct `Ash.get!` or `Ash.read!` in LiveViews | [Ash: code interfaces](https://hexdocs.pm/ash/code-interfaces.html), [Ash usage rules](https://github.com/ash-project/ash/blob/main/usage-rules/code_interfaces.md) |
| LiveViews in a folder per area, each module named after its path | [`mix phx.gen.live --web`](https://hexdocs.pm/phoenix/Mix.Tasks.Phx.Gen.Live.html), [Tunez](https://github.com/sevenseacat/tunez), the application of the book Ash Framework |
| Tests that call the code interface, create their data with one `Ash.Generator` module in `test/support/generator.ex` and ask `Ash.can?` about policies | [Ash: testing](https://hexdocs.pm/ash/testing.html), [`Ash.Generator`](https://hexdocs.pm/ash/Ash.Generator.html), [Ash usage rules](https://github.com/ash-project/ash/blob/main/usage-rules/testing.md), Tunez |

### The flat structure

Projects generated before the folders per module have every LiveView in `lib/<app>_web/live/`. [`appling generate --sync`](sync.md) merges per file path, so such a project keeps its paths with the option `structure`:

```json
{ "extension": "@appling/codegen-ash", "out": "build/shop", "options": { "structure": "flat" } }
```

The code is the same in both structures; only the file of a LiveView differs, and with it the module name, which follows the path:

| | Flat | Default |
|---|---|---|
| File | `lib/<app>_web/live/<page>_live.ex` | `lib/<app>_web/live/<module>/<page>_live.ex` |
| Module | `<App>Web.<Page>Live` | `<App>Web.<Module>.<Page>Live` |
| Route | `live "/orders", OrdersLive` | `live "/orders", Sales.OrdersLive` |

Every other file has the same path in both. To move a project to the default structure, generate it again without the option into a new folder and carry your changes over; sync cannot move code between files.

## Phases

Ash's generators work on modules that must already exist, so the extension spreads its steps over phases:

| Phase | Runs |
|---|---|
| 0 | Project setup, `ash.gen.domain`, `ash.gen.enum`, `ash.gen.resource`, embedded resources and test files |
| 1 | `belongs_to` relationships, once every resource exists |
| 2 | Every patch of a generated module, after the last `mix` command, so expressions may follow relationships; the code interface of a domain, which names actions that exist by then; the role and actor checks and the generators of test data, which name the resources' structs |
| 3 | `mix ash.codegen initial_resources` |

## Model to Ash

Modules are named `<App>.<Module>`, with nested modules as `<App>.<A>.<B>`; a type is `<App>.<Module>.<Name>`. The resource `Order` of the module `sales` lives in `lib/shop/sales/order.ex` (see [project structure](#project-structure)). Action names are the snake case form of the element name, such as `:place_order`.

| Model | Ash |
|---|---|
| `module` | `mix ash.gen.domain <App>.<Module>` |
| `enum` | `mix ash.gen.enum <App>.<Module>.<Enum> <values>` |
| `value` | an embedded resource (`data_layer: :embedded`) with public attributes |
| `entity` | `mix ash.gen.resource` with the domain, default actions `read,create,update,destroy`, a UUID primary key `id`, the stored fields as public attributes, the Postgres data layer and timestamps |
| field of an entity type | a `belongs_to` relationship, added in phase 1 |
| field of a list of entities | a task for a many to many relationship |
| `unique` | an identity `:unique_<field>` |
| `sensitive` | an attribute of Ash's builtin `:encrypted` type with `sensitive? true`, `filterable? false` and `sortable? false`, stored as a binary column. Its keys come from `<App>.Keys`, which `config/runtime.exs` fills from the environment variable `FIELD_ENCRYPTION_KEY` (32 random bytes as Base64, listed in `.env.example`); without it the app stops at startup |
| `?` | the attribute is not `required` |
| `default` | `default` on the attribute for constants and enum values; `now` becomes `&DateTime.utc_now/0` |
| derived field | a calculation `calculate :<field>, <type>, expr(...)` |
| `invariant` | a validation built from Ash's builtin validations (`compare`, `attribute_equals`, `attribute_does_not_equal`, `attribute_in`, `present`, `absent`, `all`, `any`, `negate`) with the label as message; a test |
| `policy` | an Ash policy or field policy (see [policies](#policies)); a test when it is on an entity |
| `action` on an entity | an update action (see [actions](#actions)) and a function of the domain (see [code interface](#code-interface)) |
| `action` without an entity | a task to write a generic action |
| `machine` | an AshStateMachine section (see [state machines](#state-machines)) |
| scheduled `job` | an AshOban trigger (see [jobs](#jobs)) |
| `query` | a read action with `filter`, `sort` and offset pagination, and a function of the domain; its inputs become `argument`s (`allow_nil?` for optional ones, the id for an entity) that the filter reads as `^arg(:name)`, and `since == null` becomes `is_nil(^arg(:since))`. A filter that does not translate becomes `filter expr(false)` plus a task, so the action reads nothing until the filter is written |
| computed projection field | a calculation on the source resource |
| `interface rest` | AshJsonApi routes and a router served by Bandit (see [JSON:API](#jsonapi)) |
| `actor` | the record that acts: the resource of its `is` entity, a resource of its own or a struct (see [actors](#actors)) |
| `role` | an `Ash.Policy.SimpleCheck` module `<App>.<Module>.Checks.<Role>` in `lib/<app>/<module>/checks/<role>.ex` (see [roles](#roles)) |
| `tenant` | attribute multitenancy on the resources that belong to the tenant's entity (see [tenants](#tenants)) |
| `event`, `external`, `usecase` | tasks: an Ash notifier, a client module or generic actions, a Reactor or generic action |
| `setting`, `secret` of an external | a `config` line in `config/runtime.exs` read from the environment and a line in `.env.example` (see [settings and secrets](#settings-and-secrets)) |
| `interface webhook` | tasks: register each endpoint at the vendor, receive it and verify its signature |
| `scenario` | an ExUnit test in `test/<app>/<module>/scenarios_test.exs` (see [scenarios](#scenarios)) |

### Types

| Appling type | Ash type |
|---|---|
| `String`, `Text`, `File` | `:string` |
| `Int` | `:integer` |
| `Decimal`, `Money` | `:decimal` |
| `Bool` | `:boolean` |
| `Date` | `:date` |
| `DateTime` | `:utc_datetime_usec` |
| `Duration` | `:duration` |
| `Uuid` | `:uuid` |
| an enum or value type | its module, such as `Shop.Sales.OrderStatus` |
| a list | `{:array, type}` |

### Actions

An action on an entity becomes an update action of its resource with `require_atomic? false`; one that deletes its own record (`delete self`) without a transition becomes a destroy action. Its inputs become `argument`s (the id for an entity, `{:array, :uuid}` for a list of them). Preconditions and guards become `validate` lines when they translate to builtin validations. `set` effects become `set_attribute` for constants and `now`, or `atomic_update` with an expression; a `set` of a relationship writes its `<field>_id` attribute with the id of the record (`set list = to` becomes `atomic_update(:list_id, expr(^arg(:to)))`). A `set` of a list of records stays a task, like the many to many relationship of its field. A transition of the state machine adds `change transition_state(:<state>)`.

### Code interface

Every action the generator writes is also a function of its domain, a [code interface](https://hexdocs.pm/ash/code-interfaces.html) defined in the `resources` section of the domain file. The generated LiveViews and tests call these functions and never `Ash.read!`, `Ash.get!`, `Ash.update` or `Ash.Changeset.for_update` themselves, and your code should do the same.

```elixir
defmodule Shop.Sales do
  use Ash.Domain,
    otp_app: :shop

  resources do
    resource Shop.Sales.Order do
      define :place_order
      define :cancel
      define :payment_received
      define :open_orders
      define :orders_of
      define :get_order_by_id, action: :read, get_by: [:id]
    end
    resource Shop.Sales.Line
    resource Shop.Sales.Shopper
  end
end
```

| Model | Function of the domain |
|---|---|
| `action` on an entity | `define :<action>`, named like the action |
| `query` | `define :<query>` |
| transitions on an event | `define :<event>`, for the update action named after the event |
| an entity a page shows, edits or runs an action on | `define :get_<entity>_by_id, action: :read, get_by: [:id]` |
| an entity whose invariant tests have bodies | `define :create_<entity>, action: :create`, for the default create action |

The functions of a domain share one module. When two resources of a domain have an action of the same name, or an action is named like the `get_` or `create_` function of a resource, the function carries the resource's name: `define :archive_invoice, action: :archive`.

A `define` gives the domain a family of functions. Inputs are a map, options a keyword list after it:

```elixir
Shop.Sales.cancel(order, %{reason: "changed mind"}, actor: actor)  # {:ok, order} or {:error, error}
Shop.Sales.cancel!(order, %{reason: "changed mind"}, actor: actor) # the order, or raises
Shop.Sales.can_cancel?(actor, order)                               # whether the policies let the actor
Shop.Sales.changeset_to_cancel(order, %{reason: "changed mind"})   # the changeset, without running it
Shop.Sales.open_orders!(page: [limit: 50])
Shop.Sales.get_order_by_id!(id, load: [:customer_name])
```

The default actions of a resource other than the two above get no function; add a `define` to the domain when your code calls one.

### State machines

A machine becomes an `AshStateMachine` section on the resource of its state field: `initial_states` and `default_initial_state` from the field's default (or the first enum value), `state_attribute`, and one `transition` per transition. Transitions on an event get an update action named after the event, and calling it when the event happens is a task.

### Jobs

A scheduled job becomes an `AshOban` trigger on the resource of its action: the action, a read action `<job>_targets` with keyset pagination that the scheduler pages through, the filter as `where`, the cron as `scheduler_cron`, a queue `<resource>_<job>` that is added to the Oban `queues` in `config/config.exs`, and explicit worker and scheduler module names. `now - duration("720h")` becomes `ago(720, :hour)`. When the model has policies, the resource's policies start with a bypass for AshOban, so the job runs as the system (see [policies](#policies)).

This is the `Order` resource of the [example](../../examples/sales.appling) after the patches (attributes, identities, policies, multitenancy and calculations omitted):

```elixir
defmodule Shop.Sales.Order do
  @moduledoc "The reference is ORD, the year and a running number, assigned when the order is created"

  use Ash.Resource, otp_app: :shop, domain: Shop.Sales, data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer],
    extensions: [AshJsonApi.Resource, AshOban, AshStateMachine]

  actions do
    defaults [:read, :destroy]

    update :place_order do
      require_atomic? false
      change set_attribute(:placed_at, &DateTime.utc_now/0)
      change transition_state(:placed)
    end

    update :cancel do
      require_atomic? false
      argument :reason, :string, allow_nil?: true
      validate negate(present(:paid_at)), message: "invalid transition"
      change transition_state(:cancelled)
    end

    update :payment_received do
      require_atomic? false
      change transition_state(:paid)
    end

    read :expire_drafts_targets do
      pagination keyset?: true, required?: false
    end

    read :open_orders do
      filter expr(status in [:placed, :paid])
      prepare build(sort: [placed_at: :desc])
      pagination offset?: true, default_limit: 50, required?: false
    end

    read :orders_of do
      argument :of, :uuid, allow_nil?: false
      argument :since, :utc_datetime_usec, allow_nil?: true
      filter expr((customer_id == ^arg(:of)) and (is_nil(^arg(:since)) or (placed_at >= ^arg(:since))))
      prepare build(sort: [placed_at: :desc])
    end
  end

  state_machine do
    initial_states [:draft]
    default_initial_state :draft
    state_attribute :status

    transitions do
      transition :place_order, from: [:draft], to: :placed
      transition :payment_received, from: [:placed], to: :paid
      transition :cancel, from: [:draft, :placed], to: :cancelled
    end
  end

  oban do
    triggers do
      trigger :expire_drafts do
        action :cancel
        read_action :expire_drafts_targets
        queue :order_expire_drafts
        where expr((status == :draft) and (created_at < ago(720, :hour)))
        scheduler_cron "0 3 * * *"
        worker_module_name Shop.Sales.Order.AshOban.Worker.ExpireDrafts
        scheduler_module_name Shop.Sales.Order.AshOban.Scheduler.ExpireDrafts
      end
    end
  end

  json_api do
    type "order"
  end
end
```

### Pages

When the model has pages, the project is a [Phoenix](https://phoenixframework.org) application and every page becomes a LiveView in `lib/<app>_web/live/<module>/<page>_live.ex`, named `<App>Web.<Module>.<Page>Live` and routed in `lib/<app>_web/router.ex` next to the home page. Route parameters such as `{id}` become `:id`. A LiveView holds no business logic: it reads and runs actions through the functions of the domain (see [code interface](#code-interface)).

| Component | LiveView |
|---|---|
| `list` | the function of the query, such as `Shop.Sales.open_orders!(page: [limit: 50])`, paginated when the query has a page size, in a `.table` with one column per projection field; the query's inputs come from the page's parameters as the function's input map |
| `detail` | `get_<entity>_by_id!` of the record in the route's `:id`, loading the calculations its fields need, in a `.list` |
| `form` | an `AshPhoenix.Form` for the action on the record in `:id`, with an input per action input |
| row and detail actions | a button per action without required inputs, running the function of the action on the record and reporting the outcome as a flash |

```elixir
def handle_event("run_cancel", %{"id" => id}, socket) do
  case Shop.Sales.cancel(Shop.Sales.get_order_by_id!(id)) do
    {:ok, _} -> {:noreply, socket |> put_flash(:info, "Cancel done.") |> load()}
    {:error, error} -> {:noreply, put_flash(socket, :error, "Cancel failed: " <> Exception.message(error))}
  end
end
```

Columns read stored attributes directly and load derived and computed fields through their calculations. Column titles come from the module's `messages` (`<Projection>.<field>`), otherwise from the field name. The module's navigation becomes links above every page of the module.

Flows, navigation items to pages that need an id, actions with required inputs offered on lists, and fields that do not translate become tasks.

### JSON:API

A REST interface becomes [AshJsonApi](https://hexdocs.pm/ash_json_api) routes. With pages it is served through Phoenix, otherwise through Bandit:

- Each resource with an endpoint gets the `AshJsonApi.Resource` extension and a `json_api` type.
- The domain gets the `AshJsonApi.Domain` extension and a `base_route "/"` per resource. `GET` on a query becomes an `index` route, with `default_fields` from `picks`; AshJsonApi passes the path parameters and the query string to the read action's arguments. `POST`, `PUT` or `PATCH` on an action of an entity, with `{id}` in the path, becomes a `patch` route; `POST` and `PUT` are served as `PATCH`, which a task notes.
- With pages, the domains are added to the `<App>Web.AshJsonApiRouter` that the AshJsonApi installer creates, which the Phoenix router forwards under `/api/json`, with Swagger UI at `/api/json/swaggerui`.
- Without pages, `lib/<app>/api_router.ex` defines `<App>.ApiRouter` with `use AshJsonApi.Router` over the domains and an OpenAPI document at `/open_api`, and the application starts `{Bandit, plug: <App>.ApiRouter, port: 4000}`.

Path parameters such as `{id}` become `:id`. Authentication, rate limits and CORS are tasks.

### Settings and secrets

Each `setting` and `secret` of an external becomes a `config` line in `config/runtime.exs` under the external's module, read from the environment variable `<EXTERNAL>_<KEY>` in upper snake case, so the code reads it with `Application.get_env(:shop, Shop.Sales.Clerk)[:secret_key]`:

```elixir
config :shop, Shop.Sales.Clerk, max_sessions: System.get_env("CLERK_MAX_SESSIONS") |> then(&(&1 && String.to_integer(&1)))
config :shop, Shop.Sales.Clerk, test_mode: System.get_env("CLERK_TEST_MODE") in ~w(1 true yes)
config :shop, Shop.Sales.Clerk, secret_key: System.fetch_env!("CLERK_SECRET_KEY")
```

A missing setting is `nil` (`false` for a `Bool`). A `secret` is required: `System.fetch_env!` stops the app at startup with `could not fetch environment variable "CLERK_SECRET_KEY" because it is not set`. `runtime.exs` runs on every start, `mix test` included, so fill `.env` from `.env.example` and load it into the environment. While generating, Appling runs its own `mix ash.codegen` with a placeholder for each secret.

`.env.example` lists every key with an empty value, under a comment with its kind, its external and its `describe` text. The setup on the vendor's side becomes [registry](registry.md) tasks: for every endpoint of an `interface webhook ... from <External>` one to register it at the vendor and one to receive it and verify its signature, and for `auth <scheme> from <External>` one to let the vendor issue the tokens, naming the model's roles for the role claim.

### Tests

Invariants, policies on entities, transitions and actions with preconditions get skipped ExUnit tests in the test module of their resource, `test/<app>/<module>/<resource>_test.exs`. Each test is tagged with a skip reason that names its registry entry, and writing the bodies is a task of that entry. See [test skeletons](registry.md#test-skeletons).

```elixir
@tag skip: "registry task: sales.OrderFlow.transition[draft->placed]"
test "transition draft -> placed moves from allowed states"
```

Every test module uses the project's `<App>.DataCase` (`test/support/data_case.ex`, written by Phoenix or, in a project without pages, by the AshPostgres installer), which checks out a database sandbox for each test, so `mix test` needs the PostgreSQL server of the repo configuration. The tests of a resource run `async: true`. They call the functions of the domain (see [code interface](#code-interface)) and create their rows with the generators below.

#### Generators

`test/support/generator.ex` holds `<App>.Generator`, a module of [`Ash.Generator`](https://hexdocs.pm/ash/Ash.Generator.html) with one function per entity and per human actor without `is`. The generator adds `import <App>.Generator` to the `DataCase`, so every test creates a row with `generate(order(status: :placed))`.

```elixir
defmodule Shop.Generator do
  @moduledoc "Test data: `generate(order(status: :placed))` seeds a row with sample values, changed by the given ones."

  use Ash.Generator

  def order(opts \\ []) do
    seed_generator(
      %Shop.Sales.Order{
        reference: StreamData.repeatedly(fn -> "reference-#{System.unique_integer([:positive])}" end),
        lines: [],
        created_at: DateTime.utc_now()
      },
      overrides: opts,
      tenant: opts[:customer_id]
    )
  end
end
```

A generator is a seed generator: it writes the row without actions, validations or policies, and Ash sets the attribute defaults. The values a test gives replace the samples.

| Attribute | Sample |
|---|---|
| required, without a default | `"<attribute>-1"` for strings, `1` for numbers, `false`, the current date or time, one hour, a new UUID, the first enum literal |
| `unique` string or number | another value on every row, so rows of other tests never collide |
| a value type | a map with a sample for each of its required fields |
| a list | `[]` |
| optional, with a default, a relationship, a file | none; a test gives a relationship as `customer_id: acme.id` |

A row of a resource [partitioned by a tenant](#tenants) takes its tenant from the relationship to the tenant's entity. The function is named after the resource in snake case, with its module in front when two resources share the name (`crm_customer`) and with `_row` at its end when Elixir or the test's imports take the name (`quote_row`).

#### Invariants, transitions and preconditions

An invariant that becomes a validation gets test bodies when the model says everything they need. Both tests build a changeset for the resource's `create` action with `changeset_to_create_<entity>(%{...}, authorize?: false)` of the domain, which runs the validations without writing a row. The input has a sample value for every required attribute without a default (`"<attribute>-1"` for strings, `1` for numbers, `false`, the current date or time, one hour, a new UUID, the first enum literal). `holds for valid records` asserts that this changeset is valid; `rejects violations` sets one attribute the condition compares to a value (`-1`, `0` or `1000000` for numbers, either boolean, each enum literal) and refutes it.

```elixir
test "invariant positive rejects violations" do
  changeset = Shop.Shop.changeset_to_create_item(%{code: "code-1", quantity: -1}, authorize?: false)
  refute changeset.valid?
end
```

A case only gets a body when the Appling simulator proves that the sample input satisfies every translated invariant (for `rejects violations`, also that the changed input breaks this invariant and no other, with every attribute the condition compares set, since the validations pass on nil). Resources with a required relationship, a required value type or file, a default that does not translate, and actor resources keep both tests skipped, as do invariants that stay a task.

A transition gets test bodies the same way. Both tests seed a row with the resource's generator in the state they start from, and build a changeset for the update action AshStateMachine runs the transition with, with `changeset_to_<action>(record, ..., authorize?: false)` of the domain and a sample value for every required argument. AshStateMachine checks the state when the changeset is built, so neither test runs the action. A unique number the simulator's proof reads is given to the generator as that sample (`order(number: 1, status: :placed)`). `moves from allowed states` starts from a state the transition leaves and asserts that the changeset is valid; `refuses other states` starts from a state no transition of that action leaves and asserts AshStateMachine's `NoMatchingTransition` error.

```elixir
test "transition draft -> placed refuses other states" do
  record = generate(order(status: :placed))
  changeset = Shop.Shop.changeset_to_place(record, authorize?: false)
  refute changeset.valid?
  assert Enum.any?(changeset.errors, &match?(%AshStateMachine.Errors.NoMatchingTransition{}, &1))
end
```

`moves from allowed states` only gets a body when the simulator proves the action's preconditions and guards true on that row, and the translated invariants true after the transition, with no effect setting a field they read. An action whose transitions lead to more than one state (picking the target is a task), an action on another entity, a required argument without a sample value (a record, a value type, a file) and a resource without a sample input keep both tests skipped; a state machine where every state leads on keeps `refuses other states` skipped.

An action's preconditions get one test each, `<n> is enforced`, on a row of the same generator, in the first state the action's transitions leave, with a changeset for the action's update action. The action validates its preconditions when the changeset is built, so the test refutes the changeset and asserts an error carrying the precondition's message (its error name, else its text).

```elixir
test "action cancel precondition 1 is enforced" do
  record = generate(order(status: :draft))
  changeset = Shop.Shop.changeset_to_cancel(record, authorize?: false)
  refute changeset.valid?
  assert Enum.any?(changeset.errors, &(Map.get(&1, :message) == "requires { has(note) }"))
end
```

A precondition only gets a body when it becomes a validation and the simulator proves the earlier preconditions true and this one false on that row, with every attribute the condition compares set. A precondition the sample row satisfies, one over the action's inputs, a required argument without a sample value and a resource without a sample input keep the test skipped.

#### Policies

A policy on a whole entity gets test bodies that ask its authorizer with `Ash.can?` for the resource's default action of each operation it covers other than reads (`create`, `update`, `destroy`), with `maybe_is: false`. Reads are left out: Ash allows a read and filters its records, so `Ash.can?` without records answers true for every actor, and a policy on reads only keeps its tests skipped. The actor is a struct: a record of the actor's resource with the actor's own roles, or the struct of a system or service actor. This reads no row as long as the checks that decide are `actor.is(...)` checks, which are `Ash.Policy.SimpleCheck`s. The generator walks the policy's checks in Ash's order (`authorize_if` stops when its check holds, `forbid_unless` stops when it fails), and an actor is tested only when the walk ends before an `expr` check or a role with a condition, and the simulator gives the same verdict. `allows permitted actors` asserts every operation that this policy and every other policy of the entity on that operation let the actor do. `denies other actors` refutes every operation of the policy for an actor it keeps out.

```elixir
test "policy[create,delete] allows permitted actors" do
  actor = %Shop.Crm.Employee{roles: [:clerk]}
  assert Ash.can?({Shop.Sales.Order, :create}, actor, maybe_is: false)
  assert Ash.can?({Shop.Sales.Order, :destroy}, actor, maybe_is: false)
end
```

A case without such an actor stays skipped. So do field policies and the policies of resources partitioned by a tenant.

### Scenarios

Each [scenario](../language/scenarios.md) becomes one test in the module's scenario test file, `test/<app>/<module>/scenarios_test.exs`. The module is `<App>.<Module>.ScenariosTest`. It uses the `DataCase` like the [tests](#tests) of a resource but is not async: the rows of a scenario carry the values the model gives them, and two tests that write the same unique value at the same time wait for each other.

| Scenario | Test |
|---|---|
| `given` row | `generate(<resource>(...))` with the given values; the resource's [generator](#generators) adds a sample for every required attribute the scenario does not give, sets the tenant of a partitioned resource, and Ash sets the defaults. A relationship is the related row's id (`customer_id: acme.id`), so it names an earlier row. A unique number the scenario does not give is the row number, and a given `null` on a field with a default is `Ash.Seed.keep_nil()` |
| binding name | a variable holding the seeded row |
| `as` | the actor: a role means the first actor that holds it. A resource actor is a row of its generator with its field values and its declared `roles`; a struct actor is `%<Module>{...}` with its roles |
| `when` | the function of the action on the domain, `<Domain>.<action>(row, %{inputs}, actor: actor)`, with the row's tenant; without `as`, `authorize?: false`, as a system calls it. An input that names an entity takes the given row's id (`to: done.id`), a list of them the ids. A `file("avatar.png")` value is the file name, which the `:string` attribute of a `File` stores |
| `then { ... }` | the raising function, `<Domain>.<action>!(...)`; then every row the checks read is read back with `Ash.reload!` (loading the calculations they name), and each check becomes an `assert`: attributes, relationships compared by id, enum values as atoms, decimals through `Decimal.compare` |
| `then fails E` | `assert {:error, error} = <Domain>.<action>(...)` and that the error message contains the name of `E`, the message of the precondition's validation |
| `then fails` | `assert {:error, _} = <Domain>.<action>(...)` |
| `then refused` | `refute <Domain>.can_<action>?(actor, row)`, which asks the policies whether the actor may make the call, without making it |

```elixir
# A clerk cancels a draft order
test "scenario ClerkCancelsDraft" do
  acme = generate(account(name: "Acme"))
  order = generate(order(reference: "A-1", customer_id: acme.id))
  actor = generate(employee(roles: [:clerk]))
  Shop.Sales.cancel!(order, %{reason: "changed mind"}, actor: actor, tenant: acme.id)
  order = Ash.reload!(order, authorize?: false)
  assert order.status == :cancelled
end
```

A scenario of several steps is one test too: the given rows are seeded once, then each step runs in order with its own outcome and checks. A step with `as` puts its actor into `actor`, a step without one keeps the actor before it, and a row that an earlier call changed is read again with `Ash.reload!` before the next call, since Ash validates against the record it gets. A scenario without `when` (a story) writes no test.

A scenario only gets a body when the generated project does what the model says, which the extension checks with the Appling simulator: the precondition and guard validations of the action and the state check of AshStateMachine must pass on the given rows (fail, for `then fails`, where the precondition of `E` must translate and be false), the translated invariants must hold after the call without reading a field the action sets, and for a call with an actor every policy that guards it must translate, as must the role checks it names. For `then { ... }`, every `set` of the action must translate too. A refused scenario also needs the validations to pass, so that the policies alone decide. Every other scenario stays a skipped test, and writing it is a task of its registry entry that says why, for example a call to a use case or an action without an entity, a given row with a list of entities, a required relationship the scenario does not give, an `emitted` check (events are tasks), or a check that does not translate. For a scenario of several steps every step must meet these conditions on the rows as the steps before it left them, and the task names the step that does not.

Scenario tests replace the guessed tests of what they cover: an action that the `when` of any step of a scenario runs gets no precondition tests, and the transitions it triggers get no transition tests, so their registry entries gain no task for them.


## Actors

An actor is the record Ash gets as `actor:`. Where it lives depends on the declaration:

| Actor | Record |
|---|---|
| bound with `is Entity` | the entity's resource; the actor's fields become its attributes and relationships |
| `human` without `is` | a resource of its own, `<App>.<Module>.<Actor>`, with its fields, a UUID primary key and the Postgres data layer |
| `system` or `service` without `is` | a struct `%<App>.<Module>.<Actor>{}` with its fields (relationships as `<field>_id`) and `roles` set to the roles it declares |

Every actor resource gets a private `roles` attribute (`{:array, :atom}`, not public, so nobody assigns roles to themselves through the API), empty by default and limited to the roles its actors carry with `constraints items: [one_of: [...]]`.

`actor.is(Actor)` becomes a check `<App>.<Module>.Checks.<Actor>` that matches the actor's record. When several actors are bound to the same entity, their records look the same, and telling them apart is a task.

## Roles

Each role becomes a check with one `match?` clause per actor record that carries the role. The clause holds when the record has the role in `roles`, the roles the condition names with `actor.is` hold (their checks are called), and the rest of the condition holds, which becomes a calculation `:<role>?` on the actor resource:

```appling check
module ops {
  entity User {
    disabled: Bool default false
    active: Bool = !disabled
  }
  role Operator { actor.active }
  actor human Employee is User roles Operator

  entity Order {
    note: String?
    policy read { actor.is(Operator) }
  }

  action Cancel on Order {
    policy { actor.is(Operator) }
  }
}
```

```elixir
# lib/shop/ops/checks/operator.ex
defmodule Shop.Ops.Checks.Operator do
  use Ash.Policy.SimpleCheck

  @impl true
  def describe(_opts), do: "actor is Operator"

  @impl true
  def match?(%Shop.Ops.User{} = actor, context, _opts) do
    actor = Ash.load!(actor, :operator?, authorize?: false, tenant: context.subject.tenant)
    :operator in (actor.roles || []) and actor.operator?
  end

  def match?(_actor, _context, _opts), do: false
end
```

A record that cannot carry a role the condition names, or lacks a field it reads, gets no clause, so the check is false for it. A role that no actor carries is a check that is always false. Role conditions that do not translate, and conditions with more than `actor.is` on a struct actor, are tasks.

## Tenants

A tenant becomes Ash [attribute multitenancy](https://hexdocs.pm/ash/multitenancy.html). Every resource with a relationship to the tenant's entity is partitioned by that relationship:

```elixir
multitenancy do
  strategy :attribute
  attribute :customer_id
end
```

Pass the id of the tenant record as `tenant:` to every query and change. Actor resources also get `global? true`, so an actor can be looked up before its tenant is known. In expressions, `tenant` becomes `^tenant()`. Resources that reach the tenant only through other relationships, such as an order line through its order, and resources with several relationships to tenant entities are tasks.

## Policies

Policies become `Ash.Policy.Authorizer` policies on the resource, which then lists the authorizer:

| Policy on | Ash |
|---|---|
| an entity, with operations | `policy action_type(:read)`, a list for several, `delete` becomes `:destroy` |
| an entity, without operations | `policy always()` |
| an entity, with `fields` | `field_policy :discount` or `field_policy [:discount, :note]` in `field_policies`, plus one `field_policy :*` that allows every other field |
| an action on an entity | `policy action(:<action>)` on the entity's resource |
| a query | `policy action(:<query>)` on the read action of the query |

Each `||` branch of the condition grants: a branch with one check becomes `authorize_if`, a branch with `&&` becomes `forbid_unless` for each check but the last and `authorize_if` for the last, after every single check branch. `actor.is(X)` is the check module of `X`; any other condition is an `expr` check. In those, `actor.<field>` becomes `^actor(:<field>)`, and records compare by id: `customer == actor.account` becomes `customer_id == ^actor(:account_id)`, `this` becomes `id`.

This is the `Order` resource of the [example](../../examples/sales.appling):

```elixir
policies do
  policy action_type(:read) do
    authorize_if Shop.Crm.Checks.Clerk
    forbid_unless Shop.Sales.Checks.Customer
    authorize_if expr(customer_id == ^actor(:account_id))
  end

  policy action_type([:create, :destroy]) do
    authorize_if Shop.Crm.Checks.Clerk
  end

  policy action_type(:update) do
    authorize_if Shop.Crm.Checks.Clerk
    forbid_unless Shop.Sales.Checks.Customer
    forbid_unless expr(customer_id == ^actor(:account_id))
    authorize_if expr(status == :draft)
  end

  policy action(:place_order) do
    forbid_unless Shop.Sales.Checks.Customer
    authorize_if expr(customer_id == ^actor(:account_id))
  end

  policy action(:cancel) do
    authorize_if Shop.Crm.Checks.Clerk
  end
end
```

Its `policy read fields total` generates no field policy yet: `total` sums a list, so it has no calculation, and Ash field policies name only fields the resource has. The task of the field, `add the calculation total = ..., public?: true, and add it to the field policy of sales.Order.policy[read fields total]: ...`, carries the condition.

Ash forbids an action that no policy applies to on a resource with the authorizer, and requires every policy that applies to an action to pass. The effective policy is the conjunction of the policies along the path, so an action needs both the entity's `update` policy and its own.

Once the model has any policy, nothing is open by default, as in [Django](django.md#access):

- Every resource lists the authorizer, also resources without policies and the resources of human actors. A resource that no policy applies to gets one policy that forbids every action, so the default `read`, `create`, `update` and `destroy` actions that `ash.gen.resource` creates are closed:

  ```elixir
  policies do
    policy always() do
      forbid_if always()
    end
  end
  ```

- On a resource with policies, the default actions that no policy covers, such as `:destroy` when only `read` and `update` have policies, are forbidden by Ash.
- A policy whose condition does not translate becomes its policy with `forbid_if always()` in place of the checks, and a task to write them, so it denies until the task is done.
- A resource with a [job](#jobs) starts its policies with a bypass, so the AshOban scheduler and worker run as the system, as jobs do in the model:

  ```elixir
  bypass AshOban.Checks.AshObanInteraction do
    authorize_if always()
  end
  ```

A model without any policy generates no authorizer, and every action stays open.

Callers pass the actor: the JSON:API takes it from the connection (`Ash.PlugHelpers.set_actor/2`), the generated LiveViews pass none, so their reads and actions on closed resources are forbidden until a signed in actor is passed with `actor:`.

Ash field policies guard reads only: a field policy that also names `create`, `update` or `delete`, or names no operation, guards reads and leaves the writes a task. They name public attributes and calculations only: the calculation of a derived field that a field policy names is `public?: true`, a derived field without a calculation is left out until its calculation is written (its task names the policy), and a relationship is a task. A field policy that follows a relationship (Ash field policies cannot) does not translate, so it forbids. Field policies on other operations only, policies of queries whose filter does not translate, of use cases and of actions without an entity stay tasks without a policy. The policy tests get bodies where `actor.is(...)` checks decide them (see [tests](#tests)); writing the others is a task.

## Descriptions

A [`describe`](../language/descriptions.md) text and the annotation of the declaration's level (`holds`, `does`, `handles`, `serves`, `shows`) go into the generated code as documentation, the annotation as a paragraph after the `describe` text:

| Element | Becomes |
|---|---|
| Enum | `@moduledoc` of the enum module |
| Entity | `@moduledoc` of the resource |
| Value type | `@moduledoc` of the embedded resource |
| Entity field | `description` of the attribute (`describe` only) |
| Query | `description` of the read action |
| REST interface | `description` of each of its JSON:API routes, which overrides the read or update action's own in the OpenAPI document |
| Page | `@moduledoc` of the LiveView |

An annotation is also a [registry task](registry.md#status), on every element that has one; a `describe` text is not. The annotations of actions, machines, jobs, events, projections, external systems, use cases, webhook interfaces, navigations, flows and messages, which get no module or action of their own, are only that task.

## What becomes a task

Whatever cannot be translated is listed in the [registry](registry.md):

- many to many relationships, and derived or default fields of value types
- calculations over lists, and derived fields or defaults that do not translate
- invariants, preconditions and guards over calculations, relationships or other resources, and guards when an action has several transitions
- effects that create rows or emit events, loops (`for`), updates and deletes of related records, `delete self` in an action with a transition, and actions with several target states
- actions with `consistency eventual`, and actions without an entity
- policies that do not translate, which deny until written, and writes of field policies (see [policies](#policies)), role conditions that do not translate, telling apart actors bound to the same entity, resources that reach the tenant only through relationships, events, externals and use cases
- jobs on events, and jobs whose filter does not translate
- authentication, rate limits and CORS of interfaces, and endpoints that do not fit the route patterns
- flows, and interfaces with a protocol other than `rest`
- scenarios whose test the generated project cannot pass yet (see [scenarios](#scenarios))

## Run the generated project

```sh
cd build/shop
mix ash.setup
iex -S mix
mix test
```

`mix ash.setup` creates the database and runs the migrations; it needs a PostgreSQL server that matches the repo configuration in `config/`. Without pages, starting the application starts Bandit, so the JSON:API answers on `http://localhost:4000`, for example `GET /orders`. With pages, run `mix phx.server` instead: the pages answer on `http://localhost:4000`, for example `/orders`, and the JSON:API under `/api/json`. `mix test` is also the command the registry stores, so the AI tools run it after each task.
