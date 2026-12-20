# @appling/ai

## 0.4.0

### Minor Changes

- Relevance is now called tier: the property of a declaration is `tier` (`props.tier` in the graph), `@appling/model/relevance` is `@appling/model/tier` with `tierScores`, `tierOf`, `TIERS` and `Tier`, the views take `ViewSettings.tier` with `scoreOf`, `byScore` and `inTier`, `.appling/view.json` and the filter action use the key `tier`, and the language reference page is `tier`.

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.3.1
  - @appling/lang@0.6.0
  - @appling/model@0.3.0
  - @appling/viz@0.7.0

## 0.3.0

### Minor Changes

- Removes the @appling/ai/agents subpath (agent presets, gateway and status from the removed desktop app), the session store and app host over IPC (serveSessionStore, RemoteSessionStore, ipcChannel, AppHost, serveAppHost, remoteAppHost) and the ide_act action focus

### Patch Changes

- The appling skill names Loco's Tera views as the Rust UI stack

- The MCP tools library_search, library_read and library_add find and add modules of the Appling library, and the instructions propose one before modeling an area from scratch

- The appling skill splits navigations and layouts by module: the modules in the main navigation of one shell, each module's own navigation beside the page

- Updated dependencies:
  - @appling/codegen@0.3.0
  - @appling/lang@0.5.4
  - @appling/model@0.2.0
  - @appling/viz@0.6.0

## 0.2.8

### Patch Changes

- The appling skill follows a default flow after a design or a change, proposing generation, the registry tasks, a UI stack per target and a browser test, unless the project defines its own flow.

- Add "layout": { "enabled": false } to appling.config.json: the inspector then has no Layout view and draws screens without a layout, and the MCP server offers no layout page and refuses a model that adds a layout.

- Updated dependencies:
  - @appling/codegen@0.2.7
  - @appling/lang@0.5.3
  - @appling/model@0.1.11
  - @appling/viz@0.5.3

## 0.2.7

### Patch Changes

- Teach the appling and appling-reverse skills to frame pages with a layout.

- Updated dependencies:
  - @appling/codegen@0.2.6
  - @appling/lang@0.5.2
  - @appling/model@0.1.10
  - @appling/viz@0.5.2

## 0.2.6

### Patch Changes

- The appling skill proposes entities, fields and relations aligned on schema.org types when the person does not specify them.

- Updated dependencies:
  - @appling/codegen@0.2.5
  - @appling/model@0.1.9
  - @appling/viz@0.5.1

## 0.2.5

### Patch Changes

- The reverse engineering skill judges core from the whole application instead of its landing page or SPEC, marks actors core unless they reflect nothing of the business, and declares a level on every module, entity and actor.

- The MCP server reads the model from the project root of appling.config.json and write_model_file writes only inside it.

- The design and reverse engineering skills give modules, pages, navigations, use cases, entities and actors a title, and the reverse engineering skill asks about unclear readings and gaps before writing the module they affect.

- Updated dependencies:
  - @appling/codegen@0.2.4
  - @appling/lang@0.5.1
  - @appling/model@0.1.8
  - @appling/viz@0.5.0

## 0.2.4

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.3
  - @appling/model@0.1.7
  - @appling/viz@0.4.0

## 0.2.3

### Patch Changes

- The reverse engineering skill writes use cases with `by`, the new actor kinds and the internal level.

- Updated dependencies:
  - @appling/codegen@0.2.2
  - @appling/lang@0.5.0
  - @appling/model@0.1.6
  - @appling/viz@0.3.2

## 0.2.2

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.1
  - @appling/lang@0.4.1
  - @appling/model@0.1.5
  - @appling/viz@0.3.1

## 0.2.1

### Patch Changes

- The bundled skills use `describe` for notes and `does` only on event, action, machine and job.

- Updated dependencies:
  - @appling/codegen@0.2.0
  - @appling/lang@0.4.0
  - @appling/model@0.1.4
  - @appling/viz@0.3.0

## 0.2.0

### Minor Changes

- Replace the IDE oriented tools with the read only inspector: proposals, requests and the playbook are removed (breaking); add agent sessions, visual tools and set_icons.

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.1.3
  - @appling/lang@0.3.0
  - @appling/model@0.1.3
  - @appling/viz@0.2.0

## 0.1.3

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.1.2
  - @appling/lang@0.2.2
  - @appling/model@0.1.2

## 0.1.3

### Patch Changes

- Updated dependencies:
  - @appling/viz@0.1.1

## 0.1.2

### Patch Changes

- Add tools to guide through the model with node trails, flowcharts and bubbles in the visualizer window.

## 0.1.2

### Patch Changes

- The `code_references` and `record_code_references` tools; the registry and reverse engineering skills record where each element is implemented and use relevance levels.

- Over stdio the MCP server opens a visualization window next to the session: `visualize`, `visual_selection`, `visual_reply` and `propose_edits`, which waits for the decision in the window.

- Updated dependencies:
  - @appling/codegen@0.1.1
  - @appling/lang@0.2.1
  - @appling/model@0.1.1

## 0.1.1

### Patch Changes

- New MCP tool language_reference serves the complete Appling language documentation, so assistants can learn the syntax before writing a model; the reverse engineering skill reads it first.

## 0.1.0

### Patch Changes

- Updated dependencies:
  - @appling/lang@0.2.0
