---
title: Configuration
description: The appling.config.json file and every file Appling writes into .appling folders, with their exact shapes.
---

Appling keeps the model in `.appling` files and everything else out of them. Project settings live in `appling.config.json`. Tools write their own state into hidden `.appling` folders: one in your workspace (view settings and releases) and one in each generated project (task registry, applied migrations and the sync baseline). Hidden folders are never searched for model files.

## appling.config.json

One JSON file in the project folder, every key optional:

```json
{
  "root": "app",
  "codegen": { "enabled": true },
  "layout": { "enabled": true },
  "generate": [
    { "extension": "@appling/codegen-django", "out": "build/shop", "options": { "name": "shop" } },
    { "extension": "@appling/codegen-ash", "out": "build/shop_ash" }
  ]
}
```

Each tool looks for the file in a specific place:

| Tool | Reads | From |
|---|---|---|
| `appling check`, `fmt`, `graph`, `release`, `simulate` and `refs` without paths | `root` | `./appling.config.json` in the current folder |
| `appling generate` | `root`, `codegen`, `generate` | `./appling.config.json` in the current folder |
| The MCP server | `root`, `layout`, `generate` | `appling.config.json` in the server's workspace folder |
| The [inspector](../tools/inspect.md#the-task-board), for the model, the implementation marks and the task board | `root`, `codegen`, `layout`, `generate` | `appling.config.json` in the repo's workspace folder |

Keep the file in the folder you run the CLI from and open in your editor, so all tools agree.

### root

The folder that holds the model files and the application code, relative to the folder of `appling.config.json`. Default: that folder. Use it in an existing project whose code lives in a subfolder, or to keep the config in a repository root above the project:

```json
{
  "root": "backend",
  "codegen": { "enabled": false }
}
```

With `root` set:

- the model is every `.appling` file below the root, for the CLI without paths, the MCP server and the inspector; the MCP tool `write_model_file` writes only inside it,
- [code references](../tools/references.md#where-they-are-looked-for) are searched in the root instead of the git work tree, plus every `generate` target.

Everything else stays relative to the folder of `appling.config.json`: the `.appling` folder with the view, the releases and the generation records, and the `out` and `templates` folders of the targets.

### codegen

| Key | Type | Meaning |
|---|---|---|
| `enabled` | boolean, optional | `false` disables code generation. Default: `true` |

With code generation disabled, `appling generate` in every mode refuses with exit code 1 and no element counts as outstanding for a generation. The `generate` targets stay in the file, so you can enable it again; registries and code references of targets generated before still count. `appling init --no-codegen` writes `"codegen": { "enabled": false }`.

### layout

| Key | Type | Meaning |
|---|---|---|
| `enabled` | boolean, optional | `false` disables layout support. Default: `true` |

With layout support disabled:

- the [inspector](../tools/inspect.md) has no **Layout** view, in its rail and in the Projects view of VS Code, and its **Screens** view draws every page without a layout,
- the [MCP server](../tools/ai.md) tells the assistant in its instructions to write no layouts, `language_reference` lists and serves no `layout` page, and `write_model_file` and `edit` refuse a model that would hold more layouts than it has: `Layouts are disabled: "layout": { "enabled": false } in appling.config.json. Leave the layout declarations out.`

Layouts the model already holds stay valid: `appling check` and the code generators read them as before.

### generate

A list of targets. `appling generate` produces one project per target, in order, and stops at the first one that fails.

| Key | Type | Meaning |
|---|---|---|
| `extension` | string, required | The package of the code generation extension, such as `@appling/codegen-django`. It is resolved like a Node import from the folder of `appling.config.json`, so install it in the project. The package exports the extension as default |
| `out` | string, required | The output folder, relative to the current folder for the CLI and to the workspace folder for the MCP server. It must be missing or empty for `appling generate` |
| `options` | object, optional | Passed to the extension as `context.options` |

The built in extensions read three options:

| Option | Extensions | Meaning |
|---|---|---|
| `name` | all (read by the code generation core) | The project name, available to the extension as `context.name`. Default: the name of the `out` folder |
| `templates` | all (read by the code generation core) | The folder of [template overrides](../codegen/templates.md), relative to the folder of `appling.config.json`. Default: `.appling/templates/<target>`, such as `.appling/templates/django` |
| `structure` | all | `"flat"` keeps the file paths of a project generated before the structure per entity, so [`--sync`](../codegen/sync.md) still finds its files. Default: one file per entity. Each extension's page shows both: [Django](../codegen/django.md#project-structure), [Ash](../codegen/ash.md#project-structure), [Go](../codegen/go.md#project-structure), [Rust](../codegen/rust.md#project-structure) |

| Extension | Notes |
|---|---|
| `@appling/codegen-django` | The name becomes the uv project name (`uv init --bare --name <name>`). Needs `uv` |
| `@appling/codegen-ash` | The project is created with `mix igniter.new <name>` next to the output folder, so the name must equal the `out` folder's name; leave `name` out. Needs Elixir 1.17 or later and the `igniter_new` archive, plus the `phx_new` archive when the model has pages |
| `@appling/codegen-go` | The name becomes the Go module path (`go mod init <name>`). Needs Go 1.22 or later |
| `@appling/codegen-rust` | The name, lowercased and with every character other than a letter, a digit or `_` replaced by `_`, becomes the crate name (`loco new`), and the last part of `out` must equal it. Needs Rust 1.94 or later with rustfmt and the Loco CLI 1.4 |

What each extension generates is described in [Django](../codegen/django.md), [Ash](../codegen/ash.md), [Go](../codegen/go.md) and [Rust](../codegen/rust.md). Third party extensions may read more options; see [Writing extensions](../codegen/extensions.md).

## The workspace .appling folder

Next to your models, in the workspace folder:

```
.appling/
  view.json
  generation.json
  releases/
    1.0.0.json
```

`generation.json` holds the fingerprints of each target's last generation, which decide what is [outstanding](../tools/implementation.md#generation-records).

### View

`.appling/view.json` holds the entry level and the filters of the inspector's [model canvas](../tools/inspect.md#the-model-canvas), and under `icons` the [Lucide](https://lucide.dev/icons) icon of its nodes: a name per qualified name of a module or a declaration, or per kind. The inspector writes it whenever you change the entry level or a filter, and the [`set_icons`](../tools/ai.md#view-tools) tool of the MCP server writes the icons; it is the only file the inspector writes. It never affects the model. Missing keys take their default.

```json
{
  "lens": "domain",
  "tier": "core"
}
```

| Key | Default | Meaning |
|---|---|---|
| `lens` | `domain` | The entry level the pyramid starts from: `domain` (L1), `behavior` (L2), `application` (L3), `interfaces` (L4) or `access` (L5) |
| `tier` | `core` | How far down the views draw by [tier](../language/tier.md): `core`, `supporting`, `peripheral` or `internal` (everything) |
| `hidden` | none | The kinds of declarations the model canvas leaves out, such as `["Enum", "Role"]` |

### Releases

`appling release <version>` writes `.appling/releases/<version>.json`. A release is never overwritten.

```json
{
  "version": "1.0.0",
  "created": "2026-10-23T10:15:00.000Z",
  "graph": {
    "nodes": [
      { "qn": "sales.Order", "kind": "Entity", "layer": "domain", "level": "medium", "module": "sales", "props": {}, "data": {} }
    ],
    "edges": [
      { "from": "sales", "to": "sales.Order", "kind": "contains" }
    ]
  }
}
```

| Key | Meaning |
|---|---|
| `version` | `major.minor.patch`, such as `1.0.0` |
| `created` | When the release was written, as an ISO timestamp |
| `graph` | The [semantic graph](graph.md) at that point: `nodes` and `edges`, without `dependencies` |

The inspector and the MCP server use the release with the highest version. When you rename, retype or remove a domain element that exists in it, the edit appends a migration step to the module's `since_v<version>` block. See [Edit operations](edit-operations.md#release-aware-edits).

Commit the releases folder: it is the record of what your generated projects and databases were built from.

## The generated project's .appling folder

`appling generate` creates an `.appling` folder inside each output folder. `appling generate --migrate` and `--sync` read and update it:

```
build/shop/
  .appling/
    tasks.json
    migrations.json
    baseline/
    baseline-tasks.json
```

### tasks.json

The task registry: one entry per graph node, with what was generated and what is still open. `appling generate` writes it; `appling generate --migrate` adds tasks to it; the MCP tool `registry_update` records progress in it.

```json
{
  "extension": "@appling/codegen-django",
  "test": ["uv", "run", "python", "manage.py", "test"],
  "entries": {
    "sales.Order.invariant[\"total never negative\"]": {
      "qn": "sales.Order.invariant[\"total never negative\"]",
      "kind": "Invariant",
      "layer": "domain",
      "status": "partial",
      "steps": [
        "template: sales/tests/__init__.py",
        "template: sales/tests/test_order.py",
        "task: write the test bodies of OrderTotalNeverNegativeTest in sales/tests/test_order.py"
      ],
      "files": ["sales/tests/__init__.py", "sales/tests/test_order.py"],
      "missing": [
        {
          "what": "write the test bodies of OrderTotalNeverNegativeTest in sales/tests/test_order.py",
          "context": {
            "props": { "label": "total never negative", "condition": "total >= 0" },
            "related": [{ "qn": "sales.Order.total", "kind": "Field", "edge": "uses" }]
          }
        }
      ],
      "attempts": 1,
      "notes": ["the test for a negative total needs a way to create lines"]
    }
  }
}
```

| Key | Meaning |
|---|---|
| `extension` | The extension's name |
| `test` | The command that runs the project's tests, from the project root |
| `entries` | A map from qualified name to entry |

Each entry:

| Key | Meaning |
|---|---|
| `qn`, `kind`, `layer` | The graph node |
| `status` | `generated`, `partial` (generated with open tasks), `todo` (nothing generated) or `done` (open work finished) |
| `steps` | One line per step that produced the element, as `appling generate --plan` prints them |
| `files` | The files those steps wrote or created |
| `missing` | The open tasks: `what` to do, `leftToCode` when the model leaves the work to the code by design, and the `context` with the element's `props` and its `related` elements; `edge` is the reference kind, with ` by` appended for incoming references |
| `attempts` | How often someone tried to finish the open work (set by `registry_update`) |
| `notes` | Notes left by those attempts |

How the registry drives the remaining work is described in [Task registry](../codegen/registry.md).

### migrations.json

The migration steps already carried into the project by `appling generate --migrate`, as a list of ids:

```json
[
  "sales.since_v1_0_0#0",
  "sales.since_v1_0_0#1"
]
```

An id is the qualified name of the migration block, `#`, and the step's position in it, counting from 0. Steps listed here are never applied again, so do not reorder or remove steps in a block after you migrated a project from it. See [Migrations in generated projects](../codegen/migrations.md).

### baseline

`.appling/baseline/` holds a copy of the project as generation left it, and `.appling/baseline-tasks.json` the registry it wrote. They are the base of the three way merge of [`appling generate --sync`](../codegen/sync.md): the baseline, the project as it is, and a fresh generation of the changed model. Every generation and every sync replaces them. The copy leaves out `.appling`, `.git`, `node_modules` and the paths the extension excludes from sync, such as migration history, dependencies and build output. Do not edit these files.
