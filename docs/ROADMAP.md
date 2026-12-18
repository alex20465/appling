---
title: Roadmap
description: The phases, tracks and decisions that built Appling, what has shipped and what comes later.
---

The goal: an Appling IDE that visualizes the application model, edits it visually, in text and through AI, records migrations once a release exists, and generates a draft project for a target framework through installable extensions.

Every one of these tools reads the same resolved semantic graph and changes it through the same edit operations. That graph is built first; everything else depends on it.

## Decisions

- **Code generation** produces a draft project once. A task registry records what was generated and what is still open. No placeholders inside the code. Regeneration (Appling Sync) builds on the registry later.
- **AI** is provider agnostic. `@appling/ai` is an MCP server usable by any MCP client, plus a model adapter inside the IDE, based on an existing multi provider library (candidate: Vercel AI SDK).
- **Order:** foundation first, then the IDE track and the code generation track in parallel.
- **Releases** are graph snapshots written by `appling release <version>` into `.appling/releases/`.
- **Identity** of unnamed elements (invariants, policies, transitions, endpoints, effects) is a key derived from their content, see `concept.md` section 4.
- **Expressions** are fully typed in Phase 1. An unresolved name is an error. Actors declare typed fields so `actor.account` has a type.
- **Tests** use vitest from Phase 1 on.
- **IDE stack:** React, React Flow with ELK layout, Monaco.
- **L5 code generation** is out of scope for now. L5 nodes get registry tasks only, so coverage stays complete.
- **Target libraries** (Django API layer, job runner, value type storage, policies) are chosen when B2 and B3 start.

## Phase 1: Foundation

`@appling/lang`, `@appling/model`

- [x] Test harness: vitest, a helper that loads several sources into one workspace, `examples/` check and `fmt` idempotency, one negative fixture per validation rule.
- [x] Semantic graph: plain, serializable nodes (qualified name, kind, layer, module, props) and typed edges. Zoom aggregation, such as module to module dependencies, is computed. `appling graph` dumps it.
- [x] Edit operations: add, rename, retype, remove, set attribute. Each becomes a minimal text edit through the printer and is rejected if the result fails validation.
- [x] Releases: `appling release <version>` writes a graph snapshot. Edits to L1 elements that exist in the latest snapshot append migration steps automatically, to one migration block per module named after the release they follow (`since_v1_0_0`).
- [x] LSP: `@appling/lang/lsp` export with Langium's LSP services.
- [x] Expression typing: resolve every name and type inside expressions, including the implicit `this`, `actor` and `now` and the builtin functions. Needs typed fields on actor declarations. Implementing derived logic and complex preconditions stays a registry task during code generation.

Done when `pnpm test` passes, the CLI can dump the graph of `examples/`, `examples/` type clean, and an edit operation survives `fmt` idempotently.

## Track A: IDE

`@appling/inspect` (formerly `@appling/ide`), `@appling/ai`

Appling Desktop (`@appling/desktop`, epic #15) replaced the browser IDE, and the built in chat was removed in favour of agent sessions (decision 7C). Desktop was removed again later. The IDE then became `@appling/inspect` (`appling inspect`), a read only inspector next to an AI coding tool: canvas, floating inspector, task board and live marks, without editor, edits, requests, proposals or generation.

- [x] A1 Read only IDE: `npx @appling/ide` starts a local server on the workspace. Browser UI (React, React Flow, Monaco) with a text editor backed by the LSP, the zoomable graph at the three levels of `concept.md` section 4, and selection synced between text and graph. Layout lives in `.appling/layout.json`, outside the model.
- [x] A2 Editing: edit elements and attributes in the graph through the edit operations. Migration entries appear when a release exists.
- [x] A3 AI: MCP server exposing check, graph query, edit operations and the registry. Provider adapter and chat panel in the IDE. AI changes pass validation and are shown as reviewable diffs.

## Track B: Code generation

`@appling/codegen`, `@appling/codegen-django`, `@appling/codegen-ash`

An extension is a map, not a generator. For every node kind it declares one or more steps:

| Step | Does | Django | Ash |
|---|---|---|---|
| `command` | runs the framework's own CLI | `django-admin startproject`, `manage.py startapp` | `mix igniter.new --install ash`, `mix ash.gen.resource` |
| `template` | writes or patches a file where no command exists | invariants as `Meta.constraints`, django-fsm transitions | policies, `ash_state_machine` (Igniter patching) |
| `task` | adds a registry entry for the AI or a human | derived logic, complex preconditions, test bodies | same |

Steps chain per node, for example `entity`: command for the base, template for invariants, task for the rest.

The core reads the graph, asks the map for the steps of every node, orders them by dependency (modules, then entities, then actions), checks the toolchain prerequisites the extension declares, runs the steps and writes the registry. `appling generate --plan` prints the plan without running it.

The registry (`.appling/tasks.json` in the generated project) holds one entry per qualified name: status (`generated`, `partial`, `todo`, `done`), the steps and files that produced it, and what is missing with its model context (expression source, preconditions, errors, related nodes). Every graph node must have an entry, so the registry is also the coverage report and the AI work queue. L5 nodes get `todo` entries without generation steps for now.

Extensions are configured in `appling.config.json` by package name. Third party extensions are named `appling-codegen-*` or `@scope/appling-codegen-*`, have a peer dependency on `@appling/codegen` and depend only on `@appling/model` types, never on the Langium AST.

- [x] B1 Core: plan, step runner, map contract, registry, prerequisite checks, `appling generate`.
- [x] B2 Django and Ash maps for L1: entities, enums, value types, invariants, policies.
- [x] B3 Django and Ash maps for L2 to L4: actions, state machines, events, jobs, queries, projections, use cases, interfaces.
- [x] B4 Tests: test skeletons for invariants, preconditions, transitions and policies; test bodies are registry tasks.
- [x] B5 Registry skill in `@appling/ai`: picks open entries, implements them, runs the related tests, marks them done.
- [x] B6 Migrations through `makemigrations` and `mix ash.codegen`, fed with Appling `rename` and `retype` steps so they are not guessed as remove plus add.

## Track C: AI visual window

`@appling/viz`, `@appling/ai`

The floating window was removed with decision 7C of #15: the same views, bubbles and proposals now draw on the repo's canvas in the inspector for agent sessions.

- [x] C1 Show one node: `visualize` draws the element that was asked for and unfolds it in place, so the AI can guide through the model one node at a time instead of drawing a whole view.
- [x] C2 Flowcharts: the machine and use case views draw a flowchart, with states and steps as nodes and transitions and step order as edges, instead of a list of cards or steps.
- [x] C3 Note bubbles: the AI places a bubble on an element or one of its members, such as a field, to say what happens there.
- [x] C4 Code bubbles: the AI places a bubble with a code example that hints how an element is implemented, with its file and line.
- [x] C5 Code references: a file and line in the window is a link that opens the file at that line.

## Order

1. Phase 1
2. A1 in parallel with B1 and B2
3. A2 and A3 in parallel with B3 and B4
4. B5 and B6

## Packages

| Package | Status | Depends on | Contents |
|---|---|---|---|
| `@appling/lang` | exists | langium | grammar, scoping, validation, printer, expression typing, `/lsp` export |
| `@appling/model` | new | lang | semantic graph, edit operations, release snapshots, migration steps |
| `@appling/cli` | exists | lang, model, codegen, inspect | `check`, `fmt`, `release`, `generate`, `inspect` |
| `@appling/inspect` | private | lang, model, ai, viz | the read only inspector, `appling inspect` and the landing demo |
| `@appling/ai` | new | model, viz | MCP server, agent sessions, skills |
| `@appling/codegen` | new | model | plan, step runner, map contract, registry |
| `@appling/codegen-django` | new | codegen | Django map and templates |
| `@appling/codegen-ash` | new | codegen | Ash map and templates |

## Later

- [x] VS Code extension on top of `@appling/lang/lsp`
- [x] Appling Sync: regenerate code from the model using the registry
- [x] Reverse engineering: AI skill in `@appling/ai` that derives an Appling model from an existing application
- [x] More targets (Go, Rust) as extensions
- [x] Simulator (`concept.md` section 5): evaluate expressions, preconditions, effects and transitions against sample data and actors
- [x] L5 code generation
- [ ] Concept library: prebuilt, open source modules in `library/<module>/<version>/` (auth, crm, shop, tickets, todo), served by the registry at https://appling.tools/library (a Rust service in the landing site repository: index of the GitHub folder, `github:` files by path, MCP), `appling init --with`, `appling add` and the `library_*` MCP tools. Open: the `/library` page of the landing site
