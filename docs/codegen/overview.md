---
title: Code generation
description: How appling generate turns a validated model into a draft project for a target framework or language, once, and records the open work in a task registry.
---

Code generation turns your model into a draft project for a target framework or language, such as Django, Ash, Go or Rust. It runs once per project: it creates a new project in an empty folder and never overwrites one. Everything the generator cannot translate becomes a task in the project's [task registry](registry.md), so the draft never hides open work behind placeholders.

Generation goes through installable extensions. Each extension is a map from model elements to steps; the core plans the steps, runs them and writes the registry. Four extensions ship with Appling:

| Extension | Target |
|---|---|
| [`@appling/codegen-django`](django.md) | Django 6.1 with uv, REST framework for interfaces |
| [`@appling/codegen-ash`](ash.md) | Ash 3 on Elixir with AshPostgres, created through Igniter |
| [`@appling/codegen-go`](go.md) | Plain Go packages for the domain and behavior layers |
| [`@appling/codegen-rust`](rust.md) | Loco 1.4 on Rust with SeaORM and SQLite, Tera views for pages |

You can write your own; see [writing an extension](extensions.md).

## How it works

```mermaid
flowchart LR
  model[".appling files"] --> semantic["semantic graph"]
  semantic --> map["extension: steps per node"]
  map --> plan["plan: ordered steps and registry entries"]
  plan --> run["run commands and templates"]
  run --> project["draft project"]
  plan --> registry[".appling/tasks.json"]
```

1. The CLI loads every `.appling` file as one workspace and validates it. A model with errors is not generated.
2. It builds the [semantic graph](../reference/graph.md): one node per element, identified by its qualified name.
3. For every node, the extension returns the steps that produce it.
4. The plan orders the steps by layer (modules first, [scenarios](../language/scenarios.md) last, as their tests call what the layers generate) and records one registry entry per node.
5. The runner executes the steps into the output folder, marks the code each element got with an `@appling <qn> <fingerprint>` comment (its [code reference](../tools/references.md)) and writes the registry.

Every extension writes one test per [scenario](../language/scenarios.md), with the scenario's rows, actor, call and expected outcome. Where a scenario covers an action or a use case, its tests replace the tests the extension would otherwise guess from the model for that element and the transitions it triggers.

## Configure targets

Targets live in `appling.config.json` in the folder where you run the CLI, under `generate`. Each target names an extension package and an output folder:

```json
{
  "generate": [
    { "extension": "@appling/codegen-django", "out": "build/shop", "options": { "name": "shop" } }
  ]
}
```

| Key | Meaning |
|---|---|
| `extension` | The extension package, resolved from the folder of `appling.config.json`. Install it there with your package manager. |
| `out` | The output folder, relative to that folder. It must be empty or missing. |
| `options` | Options for the extension. `name` sets the project name; without it, the project is named after the output folder. `templates` names the folder of [template overrides](templates.md). |

You can list several targets; they run in order, and the first one that fails stops the run. See [configuration](../reference/configuration.md) for the whole file.

`appling init --stack <django|ash|go|rust>` writes the target for you: it adds the stack's extension with the output folder `build/<name>` to `appling.config.json`, unless a target of that extension exists, adds the target's local files (such as `.venv/` or `_build/`) to `.gitignore` and installs the extension package. See [start a new project](../getting-started/new-project.md).

## Preview the plan

`appling generate --plan` prints every step without running anything. It does not check prerequisites and does not touch the output folder, so it is safe to run at any time. This is an excerpt of the plan for the [example models](../../examples/sales.appling) with the Django target:

```sh
$ appling generate --plan examples
@appling/codegen-django -> build/shop
  (project): command: uv init --bare --name shop
  (project): command: uv add django~=6.1.0 djangorestframework~=3.16 rules~=3.5
  (project): command: uv run django-admin startproject config .
  (project): template: config/settings.py
  crm: template: crm/__init__.py
  crm: template: crm/apps.py
  crm: template: crm/migrations/__init__.py
  crm: template: config/settings.py
  ...
  crm.Account: template: crm/models/__init__.py
  crm.Account: template: crm/models/account.py
  crm.Account: template: crm/policies/__init__.py
  crm.Account: template: crm/policies/account.py
  crm.Account.policy[read]: template: crm/tests/__init__.py
  crm.Account.policy[read]: template: crm/tests/test_account.py
  sales.OrderStatus: template: sales/enums.py
  sales.Line: template: sales/values.py
  sales.Order: template: sales/models/__init__.py
  sales.Order: template: sales/models/order.py
  sales.Order: template: sales/policies/__init__.py
  sales.Order: template: sales/policies/order.py
  ...
  crm.Clerk: template: crm/roles.py
  crm.Clerk: template: crm/groups.py
  crm.Clerk: template: crm/apps.py
  crm.Employee: template: crm/actors.py
  ...
  crm.Company: template: crm/tenants.py
  crm.Company: template: config/settings.py
  ...
  sales.PublicApi: template: sales/api/__init__.py
  sales.PublicApi: template: sales/api/public_api.py
  sales.PublicApi: template: sales/api_urls.py
  sales.PublicApi: template: config/urls.py
  sales.Orders: template: sales/messages.py
  sales.Orders: template: sales/helpers.py
  sales.Orders: template: sales/views/__init__.py
  sales.Orders: template: sales/views/orders.py
  ...
  sales.OnlyOwnOrders: template: sales/tests/__init__.py
  sales.OnlyOwnOrders: template: sales/tests/test_only_own_orders.py
  (project): command: uv run python manage.py makemigrations

| kind | generated | partial | todo | tasks | left to code |
|---|---|---|---|---|---|
| Action | 2 | 0 | 0 | 0 | 1 |
| Actor | 2 | 0 | 0 | 0 | 0 |
...
| Flow | 0 | 0 | 1 | 1 | 0 |
...
| Job | 1 | 0 | 0 | 0 | 1 |
...
| Page | 2 | 0 | 0 | 0 | 1 |
| Policy | 0 | 7 | 0 | 7 | 0 |
...
| Tenant | 1 | 0 | 0 | 0 | 0 |
...
| **total** | 68 (86%) | 10 | 1 | 12 | 7 |

79 element(s): 63 generated, 15 partial, 1 todo
```

Each line names the node that produced the step; `(project)` marks setup steps that run once. The table counts the registry entries per element kind by status and the registry tasks they leave, so you see where the extension still leaves work. The last line counts the registry entries by status.

Each extension in this repository has a coverage test over a fixture that uses every construct of the language (`packages/lang/test/fixtures/constructs`). It compares this table with the committed `test/coverage.json` of the extension and fails when a kind generates less or leaves more tasks; after a gain, `pnpm vitest run -u` raises the baseline. CI reports the coverage of every extension over that fixture and the examples on each pull request, with the change against `main` (see [Development setup](../contributing/development.md#continuous-integration)).

## Generate

```sh
appling generate [files or folders...]
```

For each target, `appling generate`:

1. Checks the extension's prerequisites, such as `uv` or Elixir, and prints a hint for each missing tool.
2. Refuses to run when the output folder exists and is not empty.
3. Runs the steps in order, printing one line per step.
4. Writes the registry to `.appling/tasks.json` in the output folder and prints the summary.

The exit code is 0 when every target succeeded and 1 otherwise. See the [CLI reference](../tools/cli.md#generate).

> [!WARNING]
> The first command that fails stops the run, before the registry is written. The output folder then holds a half built project, and the next `appling generate` refuses to write into it. Delete the folder, fix the cause (usually a missing tool or no network), and run again.

To carry later model changes into a generated project, use `appling generate --migrate`; see [migrations](migrations.md).

## Step kinds

An extension answers every node with a list of steps of three kinds:

| Step | Does |
|---|---|
| `command` | Runs the framework's own command line tool, such as `django-admin startproject` or `mix ash.gen.resource`. It runs without a shell, in a folder relative to the output folder that is created when missing. |
| `template` | Writes or patches one file relative to the output folder. It receives the current content, so many steps can add to the same file. |
| `task` | Records work the generator cannot do. It never runs; it becomes an open task in the registry entry of its node. |

Extensions prefer the framework's own generators and patch their output, so the draft looks like a project a developer of that framework would create.

## Order and phases

Steps run in a fixed order:

1. Setup steps of the extension, which create the project.
2. The steps of every node, by layer: modules first, then domain, cross cutting (roles, actors, tenants), behavior, application, interfaces and experience. Within a layer, nodes keep their order in the model.

A step can carry a `phase`. All steps of phase 0 run first, then phase 1, and so on; within a phase the order above holds. Later phases are for work that needs every element of an earlier one: Ash adds relationships in phase 1, once every resource exists, and the Django and Ash extensions create the initial database migrations in the last phase, after every model file is complete.

## AGENTS.md

Every target ends with an `AGENTS.md` in the output folder, the instructions file that coding agents such as Claude Code, Codex or opencode read. It says:

- that the model is the source of truth for business logic, how to carry a model change into the code (`--sync`, `--migrate`), to keep the generated markers, where the task registry is and which command runs the tests;
- how the UI is built: the shell classes every layout uses (`shell`, `shell-header`, `shell-sider`, `shell-main` and the rest), the screen sizes, each layout of the model with its regions and pages, and one set of rules for a consistent UI (design tokens, one markup per kind of content, labels from the messages, empty, loading and error states, Lucide icons, WCAG AA);
- the stack of the target: where its pages, layouts and styles live and which UI library to use, written by the extension.

The section stands between `<!-- appling:agents -->` and `<!-- /appling:agents -->`. A later run replaces only that section, and a file that has none, such as the `AGENTS.md` that `loco new` writes, keeps its text with the section added at the end. The text comes from the template `agents/AGENTS.md.njk`; override it like any other [template](templates.md), for example to fill the `stack` block with your own UI library.

## Project structure

A generated project is meant to grow, so no extension collects a kind of code in one file. All four follow the same practice:

| Rule | Why |
|---|---|
| One file per entity, always, not once a file gets long | The code of an entity is found by its name, and a file never has to be split later, which would move code you changed |
| The folders and file names the framework itself uses | The project reads like one written by hand, and the framework's own tools and guides fit it |
| What belongs to an entity lives with it: its actions, queries, policies and tests | A change to one entity touches the files of that entity |
| What belongs to no entity stays in the file of its module | Short declarations such as enums, errors and events do not need a file each |
| Import paths do not follow the files | A package or module exports what its files define, so code that uses an element does not change when the element's file does |
| A file moves only when its entity is renamed | [`--sync`](sync.md) merges per file path, so stable paths keep your changes |

For the entity `Order` of the module `sales`:

| Target | The code of `Order` | Its tests |
|---|---|---|
| [Django](django.md#project-structure) | `sales/models/order.py`, `sales/actions/order.py`, `sales/queries/order.py`, `sales/policies/order.py`, `sales/serializers/order.py` | `sales/tests/test_order.py` |
| [Ash](ash.md#project-structure) | `lib/shop/sales/order.ex`, in the domain `lib/shop/sales.ex` | `test/shop/sales/order_test.exs` |
| [Go](go.md#project-structure) | `internal/sales/order.go` | `internal/sales/order_test.go` |
| [Rust](rust.md#project-structure) | `src/models/sales/order.rs`, exported by `src/models/sales.rs` | in the same file, as Rust unit tests are |

Each page shows the whole tree, the rule that places every element, and the sources of the practice in the framework's own documentation.

A project generated before this structure has one file per kind or per module. Give its target the option `"structure": "flat"` to keep those paths, so `--sync` still finds its files:

```json
{ "extension": "@appling/codegen-django", "out": "build/shop", "options": { "structure": "flat" } }
```

## What each element becomes

The registry has one entry per graph node, with a status:

| Status | Meaning |
|---|---|
| `generated` | The extension produced the element completely, or a parent's steps cover it. |
| `partial` | The element was generated, with open tasks. |
| `todo` | Nothing was generated; the entry holds only tasks. |

An extension returns no steps at all for a kind it does not handle. That node becomes a `todo` entry with the task `<extension> does not generate <Kind> yet`: the registry carries it as open work with its model context. Every extension does this for `migration` blocks, whose steps [`--migrate`](migrations.md) carries into a generated project, and the Go and Rust extensions for the settings and secrets of external systems.

## Access

All four extensions generate [roles, actors, tenants and policies](../language/access.md):

| Extension | Roles and actors | Tenant | Policies |
|---|---|---|---|
| [Django](django.md#roles) | django-rules predicates and Django groups; actor fields on the user model | a context variable set by a middleware | `can_<operation>_<entity>` functions, called by actions, queries and views |
| [Ash](ash.md#actors) | policy check modules; actors as resources or structs with a private `roles` attribute | attribute multitenancy | `Ash.Policy.Authorizer` policies on the resources |
| [Go](go.md#access) | an `access` package with `Role` and `ActorType` constants and `Is<Role>` checks | `Actor.Tenant` and `InTenant` | `Can...` checks; actions call them first |
| [Rust](rust.md#access) | an `access` module with `Role` and `ActorType` enums and `is_<role>` checks | `Actor::tenant` and `in_tenant` | `can_...` checks; actions call them first |

They share one rule: once a model has any policy, every operation that no policy covers is denied, because nothing is open by default. A model without any policy generates no checks. Each target page describes what its policies become and which conditions stay registry tasks.

Read [the registry](registry.md) for the entry format and how to work through it.
