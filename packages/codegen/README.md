# @appling/codegen

The core of Appling code generation. It turns the semantic graph of a model into a draft project for a target framework through an extension, and records in a task registry what was generated and what is still open.

Generation runs once per project. Work the generator cannot do (derived logic, complex preconditions, test bodies) becomes a registry task for the AI or a human. Generated test skeletons skip with a pointer to their registry entry, so open work shows in the test run as well.

## Configuration

`appling.config.json` in the project root:

```json
{
  "generate": [
    { "extension": "@appling/codegen-django", "out": "build/shop", "options": { "name": "shop" } }
  ]
}
```

`appling generate --plan` prints the steps, `appling generate` runs them into each `out` folder, which must be empty or missing. `"codegen": { "enabled": false }` disables generation and keeps the targets; `"root": "app"` names the folder of the model files and the code, relative to the config file (default: its folder).

## Writing an extension

An extension is a map, not a generator: for every graph node it returns the steps that produce it. It depends only on the `@appling/model` graph types, never on the Langium AST.

```ts
import type { CodegenExtension } from '@appling/codegen';

const extension: CodegenExtension = {
  name: 'my-target',
  prerequisites: [{ name: 'python', command: ['python3', '--version'], expect: /Python 3\.1[2-9]/, hint: 'install Python 3.12 or later' }],
  steps(node, context) {
    switch (node.kind) {
      case 'Module': return [{ kind: 'command', run: ['tool', 'new', context.name] }];
      case 'Entity': return [{ kind: 'template', file: 'models.py', write: existing => (existing ?? '') + '...' }];
      case 'Field': return [];
      case 'Invariant': return [{ kind: 'task', what: 'translate the condition' }];
      default: return undefined;
    }
  }
};
export default extension;
```

| Step | Does |
|---|---|
| `command` | Runs the framework's own command line tool, `cwd` relative to the output folder |
| `template` | Writes or patches a file; `write` gets the current content |
| `task` | Records open work in the registry |

An extension may also implement `migrate(change, context, files)`, which turns one Appling migration step (`rename`, `retype`, `remove`, with the element's qualified name before and now) into steps for an already generated project; `files` reads the project, for example to continue its migration history.

Returning `undefined` marks the node kind as not supported (a `todo` entry); an empty list means a parent's steps already cover the node. Nodes are planned in dependency order: modules, then domain, cross cutting, behavior, application, interfaces, experience.

## Templates

An extension writes its code through Nunjucks templates in its package (`templates`, rendered with `context.render(path, data)`). A project overrides one by a file at the same path in `.appling/templates/<target>/` (or the folder of the target option `templates`); `original:<path>` names the extension's own template, so an override can extend it and replace single blocks. See [Templates](https://www.appling.tools/docs/codegen/templates/).

Third party extensions are named `appling-codegen-*` or `@scope/appling-codegen-*`, have a peer dependency on `@appling/codegen` and export the extension as default.

## Sync

`appling generate --sync` regenerates a project from the changed model and keeps the work done in it: generation stores its output in `.appling/baseline/`, and sync merges a fresh generation three ways (baseline, project, new generation) with `git merge-file`. Conflicting changes get conflict markers and a registry task. An extension lists the paths sync must not touch in `syncExclude`, such as migration history and dependencies.

## Registry

`.appling/tasks.json` in the generated project holds one entry per qualified name:

| Field | Meaning |
|---|---|
| `status` | `generated`, `partial` (generated with open tasks), `todo`, or `done` once the open work is finished |
| `steps`, `files` | What produced the element |
| `missing` | Open tasks with their model context: the element's properties and related elements |

Every graph node has an entry, so the registry is also the coverage report and the AI work queue. A declaration with an annotation (`holds`, `does`, `handles`, `serves`, `shows`) gets one task for it in every extension (`annotationTask(node)`): `implement what <Name> <keyword>: <text>`. A `describe` text is documentation only (`aboutOf(node)`: the `describe` text, then the annotation).

## Code references and the implementation state

`runPlan(plan, out, log)` collects what each step writes and, once every step ran, puts an `@appling <qn> <fingerprint>` marker comment above the largest declaration each element got, before it saves the baseline; the generate commands record a fingerprint per generated element in `.appling/generation.json` (`recordGeneration`). `workspaceReferences(root, graph)` reads the markers of the workspace's git work tree and its targets, and `workspaceImplementation(root, graph)` turns them, the registries and the fingerprints into a state per element (implemented, partial, unimplemented) and the elements new or changed since the last generation. `generateElements` generates a selection (what changed, some elements, everything) into every target.

## API

| Export | Purpose |
|---|---|
| `plan(graph, extension, name, options, root?)` | The ordered steps and registry entries; `root` holds the template overrides |
| `templateRenderer(root, extension, options)`, `overrideFolder(...)`, `ORIGINAL` | The Nunjucks renderer behind `context.render`, the project's override folder, and the `original:` prefix |
| `runPlan(plan, out, log)` | Runs the steps, marks the written code, writes the registry and the baseline (async) |
| `checkPrerequisites(prerequisites, graph?)` | Messages for missing tools; with a graph, only for the tools that model needs |
| `readConfig(root)`, `loadExtension(name, root)` | Configuration and extension loading |
| `projectRoot(root)`, `codeFolders(root)`, `codegenEnabled(config)`, `CODEGEN_DISABLED`, `layoutEnabled(config)`, `LAYOUT_DISABLED` | The configured project root, the folders searched for code references, whether code generation is enabled and the message when it is not, whether layout support is enabled and the error of the MCP tools when it is not |
| `STACKS`, `STACK_LABELS`, `STACK_LOCAL`, `addTarget(root, stack, name)`, `ignore(root, lines)` | The stacks and their packages (also `@appling/codegen/stacks`, browser safe), and adding a stack's target to `appling.config.json` |
| `describe(step)` | A one line description of a step |
| `coverage(entries)`, `coverageTable(coverage)` | Registry entries and tasks per node kind and status, and that count as the Markdown table `--plan` prints |
| `coverageReport(plans)`, `completion(row)`, `coverageMarkdown(report, base?)`, `formatChange(now, before)`, `coverageBadge(report)` | The coverage of several extensions over several inputs, its completion `(generated + partial / 2) / elements`, as Markdown with the change against a base report (`appling generate --coverage`, the CI report), and as a shields.io endpoint badge |
| `saveBaseline(out, exclude)`, `mergeGeneration(out, next, exclude)` | The generation baseline, and the three way merge of a fresh generation into a project |
| `pendingChanges(graph, applied, stamp)`, `planMigrations(...)`, `runMigrations(...)`, `readApplied(out)` | Migration steps not yet applied to a generated project, and carrying them into it |
| `generateElements(options)`, `GenerationEvent`, `GenerationSelection` | Generation of a selection into every target, with its events |
| `locateWritten(out, written)` | Where the written code is now |
| `workspaceReferences(root, graph?)` | The code references (markers) of a workspace, in its git work tree and every target |
| `workspaceImplementation(root, graph, references?)`, `readGenerations(root)`, `recordGeneration(...)` | The implementation state of a workspace (async) and the generation records |

## License

MIT
