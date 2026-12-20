# @appling/codegen

## 0.3.1

### Patch Changes

- Updated dependencies:
  - @appling/lang@0.6.0
  - @appling/model@0.3.0

## 0.3.0

### Minor Changes

- Removes generateElements and its types (appling generate covers generation), the scope parameter of mergeGeneration, and the exports formatChange, COVERAGE_MARKER and iconSvg

### Patch Changes

- Every generated project gets an AGENTS.md section with the model's layouts, shared UI rules and the target's stack; extensions can render core templates, and no code marker goes above a template's extends

- searchLibrary, readLibraryModule and writeLibraryModule fetch modules of the Appling library and copy them into a project

- Updated dependencies:
  - @appling/lang@0.5.4
  - @appling/model@0.2.0

## 0.2.7

### Patch Changes

- Generation marks whole declarations even when the code before them ends in the same line, writes no marker above a closing line, and skips empty modules.

- Add "layout": { "enabled": false } to appling.config.json: the inspector then has no Layout view and draws screens without a layout, and the MCP server offers no layout page and refuses a model that adds a layout.

- Updated dependencies:
  - @appling/lang@0.5.3
  - @appling/model@0.1.11

## 0.2.6

### Patch Changes

- Add the layout construct: named areas with a WAI-ARIA role (banner, navigation, main, complementary, contentinfo, search), drawers, modals and tabs, areas in areas, an arrangement in rows, pages and components that open in an area, screen sizes, layouts in layouts and navigation icons, with a Layout view in the inspector and layout code for Django and Ash, which both read the classic frame of a layout.

- Updated dependencies:
  - @appling/lang@0.5.2
  - @appling/model@0.1.10

## 0.2.5

### Patch Changes

- Updated dependencies:
  - @appling/model@0.1.9

## 0.2.4

### Patch Changes

- appling.config.json takes "codegen": { "enabled": false } to disable code generation and "root" to name the folder of the model files and the code; code references are searched in that root.

- Every named element takes a title clause, its name for people, which the canvas and the inspector show instead of the qualified name and generated code writes into its documentation.

- Updated dependencies:
  - @appling/lang@0.5.1
  - @appling/model@0.1.8

## 0.2.3

### Patch Changes

- Updated dependencies:
  - @appling/model@0.1.7

## 0.2.2

### Patch Changes

- Generated code is rendered from Nunjucks templates that a project can override or extend block by block.

- plan adds one left to code registry task per annotation.

- Updated dependencies:
  - @appling/lang@0.5.0
  - @appling/model@0.1.6

## 0.2.1

### Patch Changes

- Updated dependencies:
  - @appling/model@0.1.5

## 0.2.0

### Minor Changes

- Only a `does` text on an event, action, machine or job adds a registry task (`implement what <Name> does`); `describe` texts become documentation through the new `aboutOf(node)`.

### Patch Changes

- Updated dependencies:
  - @appling/model@0.1.4

## 0.1.3

### Patch Changes

- Track implementation markers and code references of every model line, and diff two graphs.

- Add scenarios (given, when, then) that the simulator checks and generators turn into tests.

- Updated dependencies:
  - @appling/model@0.1.3

## 0.1.2

### Patch Changes

- Updated dependencies:
  - @appling/model@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies:
  - @appling/model@0.1.1
