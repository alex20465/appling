# @appling/cli

Command line tool to set up, check, format and inspect Appling models (`.appling` files) and open them in the read only inspector.

Appling is a declarative language that describes a business or web application in five layers: domain, behavior, application, interfaces and experience. The language itself lives in [`@appling/lang`](https://www.npmjs.com/package/@appling/lang).

## Install

Set up a project and connect your coding agents in one step:

```sh
npx @appling/cli init
```

Or add the CLI by hand:

```sh
npm install --save-dev @appling/cli
```

Or run it without installing:

```sh
npx @appling/cli check models
```

## Usage

```sh
appling init [folder] [--name <name>] [--agents <agents>] [--stack <stack> | --no-codegen] [--with <modules>]
appling add <module[@version]>...
appling inspect [folder]
appling check [files or folders...]
appling fmt   [files or folders...]
appling graph [files or folders...]
appling release <version> [files or folders...]
appling generate [--plan | --coverage [--json] | --migrate | --sync] [files or folders...]
appling simulate reach <machine> <state> [files or folders...]
appling simulate actors <action> [files or folders...]
appling simulate risks <action> [files or folders...]
appling refs <qualified name | --check> [files or folders...]
```

Folders are searched recursively for `.appling` files. Hidden folders and `node_modules` are skipped. Without a path, the current folder is used.

All files are loaded as one workspace, so references between modules resolve across files.

### init

Sets up a new project: writes `package.json` if missing, installs `@appling/cli`, `@appling/ai` and the stack's extension, writes a starter module, the generate target (an empty `appling.config.json` with `--stack none`) and the missing `.gitignore` lines (`node_modules/`, `.appling/view.json`, the stack's local files), and connects the chosen coding agents (`claude`, `codex`, `opencode`, `gemini`, `antigravity`) to the Appling MCP server, the `appling` skill and its rules, all referenced from `node_modules`. It asks for what the flags leave open; `--stack` takes `django`, `ash`, `go`, `rust` or `none`, and `--no-codegen` instead disables code generation (`"codegen": { "enabled": false }` in `appling.config.json`). `--with auth,crm` starts with modules of the [Appling library](https://appling.tools/docs/tools/library/); without it, `init` lists them and asks.

```sh
npx @appling/cli init todo --name todo --agents claude,codex --stack django
```

### add

Copies modules of the [Appling library](https://appling.tools/docs/tools/library/) into the `models` folder of the project, which owns them from then on, then checks the model. `crm` is the latest version, `crm@1.2` the newest `1.2.x`, `github:owner/repo/path/crm.appling` a file of a GitHub repository at its newest tag. It never replaces a file. A combination that does not validate, such as `crm` without the `auth` module it imports, stays written and exits with 1. `APPLING_LIBRARY` points to another registry.

```sh
npx appling add auth crm
```

### inspect

Opens the read only inspector of a folder (the current folder by default) in your browser: the model canvas and the inspector sidebar of the selected element, to debug and inspect the model. It starts the server of `@appling/inspect` on a free port of `127.0.0.1`, prints its address, opens it in the default browser and runs until Ctrl+C.

```sh
npx appling inspect models
```

### check

Parses, links and validates every file and prints one line per problem:

```
models/sales.appling:13:23 error A machine must govern an entity field marked "state" with an enum type.
2 file(s), 1 error(s)
```

Once there are no errors, it runs every `scenario` in the simulator and reports each one whose `then` does not hold as an error at its name, such as `Scenario ClerkCancelsDraft fails: order.status == placed is false.`

### fmt

Rewrites every file into its canonical form:

- Normalizes whitespace, indentation and line breaks. Comments are kept.
- Running it twice changes nothing.

Files with syntax errors are left untouched and reported.

### graph

Prints the semantic graph of the model as JSON: every element as a node with its qualified name, kind, layer, zoom level, module and properties, every reference as an edge, and the module to module dependencies. Unnamed elements such as policies or transitions get a key derived from their content, for example `sales.Order.policy[read fields total]`.

```json
{
  "nodes": [{ "qn": "sales.Order.status", "kind": "Field", "layer": "domain", "level": "in", "module": "sales", "props": { "type": "OrderStatus", "modifiers": ["state"], "default": "draft" } }],
  "edges": [{ "from": "sales.Order.status", "to": "sales.OrderStatus", "kind": "type" }],
  "dependencies": [{ "from": "sales", "to": "crm", "count": 1 }]
}
```

When the model has errors, they are printed to stderr instead and nothing is written to stdout.

### release

Writes a snapshot of the semantic graph to `.appling/releases/<version>.json` in the current folder. The version looks like `1.2.3`. A model with errors is not released, and an existing version is never overwritten.

Once a release exists, tools that edit the model (the AI) record renames, type changes and removals of released domain elements as migration steps, in one block per module named after the release, such as `migration since_v1_0_0`.

### generate

Generates a draft project for every target in `appling.config.json` through its code generation extension, and writes the task registry `.appling/tasks.json` into it. See [`@appling/codegen`](https://www.npmjs.com/package/@appling/codegen) for the configuration. With `--plan`, it prints the steps without running them. With `--coverage`, it plans every target and prints only the coverage as Markdown: the share of generated, partial and todo elements per extension, the completion (`(generated + partial / 2) / elements`), the registry tasks and the same per element kind; `--coverage --json` prints it as JSON.

Generation checks the tools the extension needs first and refuses to write into a folder that is not empty.

With `--migrate`, it carries the model's migration steps that a generated project has not applied yet into it: renames, type changes and removals become framework migrations that keep the data (a rename stays a rename, not a drop and an add), the generated model code changes with them, and updating the rest of the code becomes registry tasks. Applied steps are recorded in the project's `.appling/migrations.json`.

### simulate

Asks the simulator about behavior: whether a state of a machine is reachable and by which transitions, which actors may trigger an action (yes, no, or depending on the data), and which invariants an action puts at risk through the fields it changes.

```
$ appling simulate reach sales.OrderFlow paid models
paid is reachable from draft:
  PlaceOrder -> placed
  PaymentReceived -> paid
```

### refs

Prints the code references of the workspace in the current folder: the `@appling <qualified name> <fingerprint>` markers in the code of its git work tree and its generated targets, with the lines of the declaration each marks. With `--check`, it lists every reference whose element changed since the code was written or was renamed by a migration step (`stale`) or that the model no longer has (`orphaned`), and exits with 1 when there is one.

```
$ appling refs --check
../shop/sales/models.py:9-9 sales.Order.status: stale, the element changed since the code was written
2 reference(s), 1 stale, 0 orphaned
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | No errors |
| 1 | `init` was cancelled or the installation failed, `inspect` got a folder that does not exist or its server failed, `check`, `graph`, `release`, `generate` or `refs` found errors, `refs --check` found a reference that is not current, `release` found an invalid or existing version, `generate` failed or code generation is disabled, or `fmt` skipped a file with syntax errors |
| 2 | Unknown command, `init` with an invalid flag or without a terminal and not every flag given, `release` without a version, or `refs` without a qualified name or `--check` |

## License

MIT
