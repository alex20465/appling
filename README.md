[![Appling: know what you have, feel in control](assets/readme_banner.png)](https://appling.tools)

[![CI](https://github.com/alex20465/appling/actions/workflows/ci.yml/badge.svg)](https://github.com/alex20465/appling/actions/workflows/ci.yml) [![codegen coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Falex20465%2Fappling%2Fbadges%2Fcodegen-coverage.json)](docs/contributing/development.md#codegen-coverage-report) [![npm](https://img.shields.io/npm/v/@appling/cli?label=%40appling%2Fcli)](https://www.npmjs.com/package/@appling/cli)

AI agents ship features and you lose the overview. Appling gives you the map back: one blueprint of your application that you and your agents share.

Appling is a declarative language for business applications. You write `.appling` files that describe what exists, what can happen, how capabilities are organized, how programs reach them and how people use them. Appling parses and links those files into one validated model, and every tool works on that model: the CLI, the inspector with its model canvas and task board, the AI assistants and the code generators.

The text is the single source of truth. The graph you inspect, the edits the AI makes and the project the generator writes all come from it and go back to it.

[Documentation](https://appling.tools/docs/) · [Live demo](https://appling.tools/inspect/) · [Library](https://appling.tools/library) · [VS Code extension](https://marketplace.visualstudio.com/items?itemName=Appling.appling-vscode)

## Start a project

One command sets up a project and connects your coding agent to the model. You need Node.js 24 or later.

```sh
npx @appling/cli init todo
```

`init` asks for the project name, the coding agents to connect (Claude Code, Codex, OpenCode, Gemini CLI or Antigravity CLI), the library modules to start with and the stack. It writes a starter module and wires every agent to the Appling MCP server. Then describe what you want to your agent: it writes the model first and the code from it.

See [Start a new project](docs/getting-started/new-project.md), or [Start from an existing project](docs/getting-started/existing-project.md) to derive a model from an application you already have.

## A model

```
module sales {
  export Order

  enum OrderStatus {
    draft
    placed
  }

  entity Order {
    reference: String unique
    status: OrderStatus state default draft
  }

  action PlaceOrder on Order {
    requires { reference != "" }
  }

  machine OrderFlow on Order.status {
    transition draft -> placed via PlaceOrder
  }
}
```

| Layer | Describes | Declarations |
|---|---|---|
| Cross cutting | Modules, identity and access, evolution | `module`, `role`, `actor`, `tenant`, `migration` |
| L1 Domain | Data and rules | `enum`, `value`, `entity`, `invariant`, `policy` |
| L2 Behavior | Actions and events | `event`, `action`, `machine`, `job` |
| L3 Application | Use cases and queries | `query`, `projection`, `external`, `usecase` |
| L4 Interfaces | APIs | `interface` |
| L5 Experience | Pages and navigation | `page`, `navigation`, `flow`, `messages` |

Each concept is defined once in the layer that owns it. References only point down the layers, interfaces and pages reach data only through projections, and modules only see what other modules export. Every element is identified by its qualified name, such as `sales.Order.status`, and renames are recorded as `migration` steps.

Two declarations sit outside the layers: a `scenario` is an example of behavior that `appling check` runs and the generators write as a test, and a `layout` arranges pages and navigations for people.

The language is documented in [docs/language](docs/language/overview.md); the full design is in [concept.md](docs/concept.md).

## What you can do with it

- **Validate** the whole model on every build: references, types, layer rules, exports, migrations and scenarios. See [the CLI](docs/tools/cli.md).
- **Inspect** it next to your AI coding tool with [the inspector](docs/tools/inspect.md), in [VS Code](docs/tools/vscode.md) or the browser: the model canvas of the five levels, the use case, screen and layout views, an inspector for the selected element, live marks of every change and the task board of the agent's work.
- **Work with AI** through [the MCP server](docs/tools/ai.md), from any agent or as agent sessions that show their work on the canvas. AI edits are validated before they land.
- **Start from the library**: prebuilt, open source modules such as `auth`, `crm`, `shop`, `tickets` and `todo`, copied into your project with `appling init --with` or `appling add`. See [the library](docs/tools/library.md).
- **Generate** a draft [Django](docs/codegen/django.md), [Ash](docs/codegen/ash.md) or [Loco](docs/codegen/rust.md) project in Rust, or the domain and behavior layers as [Go](docs/codegen/go.md) packages. What the generator cannot write becomes a task in a [registry](docs/codegen/registry.md) for you or an AI.
- **Evolve** it safely: once you cut a [release](docs/language/migrations.md), renames and type changes of stored data are recorded as migration steps and [carried into generated projects](docs/codegen/migrations.md).

## The CLI

```sh
npx @appling/cli init todo     # set up a project and connect your coding agents
npx appling add crm            # copy a library module into the project
npx appling inspect            # open the read only inspector in the browser
npx appling check              # validate every .appling file of the project
npx appling fmt                # rewrite the files into canonical form
npx appling graph              # print the semantic graph as JSON
npx appling release 1.0.0      # record a release; later edits get migration steps
npx appling generate --plan    # print what code generation would do
npx appling simulate reach sales.OrderFlow paid   # ask the simulator
npx appling refs sales.Order   # find the code that implements an element
```

Every command and flag is in [the CLI reference](docs/tools/cli.md).

## Packages

| Package | Purpose |
|---|---|
| [`@appling/cli`](packages/cli) | The `appling` command: `init`, `add`, `inspect`, `check`, `fmt`, `graph`, `release`, `generate`, `simulate`, `refs` |
| [`@appling/lang`](packages/lang) | The language: grammar, scoping, validation, expression typing, canonical printer and language server, built on [Langium](https://langium.org) |
| [`@appling/model`](packages/model) | The semantic graph, edit operations, graph diffs, the simulator and releases with automatic migration steps |
| [`@appling/inspect`](packages/inspect) | The read only inspector you run next to an AI coding tool: the model canvas, the inspector drawers, the task board of the agent's registry tasks and live change marks, updated as the files change |
| [`@appling/viz`](packages/viz) | The view logic, layouts and SVG canvases the inspector draws |
| [`@appling/ai`](packages/ai) | MCP server, agent sessions and the skills, among them the one that works through a generated project's task registry |
| [`@appling/codegen`](packages/codegen) | Code generation core: plan, step runner, extension contract, templates, task registry, migrations |
| [`@appling/codegen-django`](packages/codegen-django) | Django extension |
| [`@appling/codegen-ash`](packages/codegen-ash) | Ash extension |
| [`@appling/codegen-go`](packages/codegen-go) | Go extension |
| [`@appling/codegen-rust`](packages/codegen-rust) | Rust extension (Loco) |
| [`appling-vscode`](packages/vscode) | The VS Code extension: language support, the inspector in a tab per project and implementation marks |

## Development

Developed with Node.js 24. pnpm is pinned through `packageManager` in `package.json`. Run `corepack enable` once so `pnpm` uses the pinned version.

```sh
pnpm install
pnpm build            # generates the parser, then compiles every package
pnpm test             # vitest over every package
pnpm check examples   # validates the sample models
pnpm fmt examples     # canonical formatting
```

`check` and `fmt` run the built CLI, so rebuild after changing the grammar or sources. See [Development setup](docs/contributing/development.md) and [Architecture](docs/contributing/architecture.md).

```
packages/lang      grammar (src/appling.langium), scoping, validator, expression typing, printer, language server
packages/model     semantic graph, edit operations, diffs, simulator, releases
packages/inspect   the read only inspector (server and React client) VS Code and `appling inspect` run per repo, and the landing demo
packages/viz       model views and SVG canvases
packages/ai        MCP server, agent sessions, skills
packages/codegen*  code generation core and the Django, Ash, Go and Rust extensions
packages/vscode    the VS Code extension
packages/cli       the appling command
library            prebuilt modules, served at appling.tools/library
examples           sample models that reference each other across modules
docs               user documentation, rendered at appling.tools/docs
docs/concept.md    language design and rules
docs/ROADMAP.md    planned packages and phases
```

## Roadmap

What is done and what comes later is in [ROADMAP.md](docs/ROADMAP.md).

## License

MIT
