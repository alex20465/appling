# @appling/model

## 0.3.0

### Minor Changes

- Relevance is now called tier: the property of a declaration is `tier` (`props.tier` in the graph), `@appling/model/relevance` is `@appling/model/tier` with `tierScores`, `tierOf`, `TIERS` and `Tier`, the views take `ViewSettings.tier` with `scoreOf`, `byScore` and `inTier`, `.appling/view.json` and the filter action use the key `tier`, and the language reference page is `tier`.

### Patch Changes

- Updated dependencies:
  - @appling/lang@0.6.0

## 0.2.0

### Minor Changes

- Removes IMPLEMENTATION_STATES and the runScenarios export; checkScenarios runs every scenario

### Patch Changes

- The simulator runs every step of a journey on the same rows and names the failing step; scenarioSteps(node) lists the steps; a story passes; coveredByScenarios counts every step's call.

- Updated dependencies:
  - @appling/lang@0.5.4

## 0.1.11

### Patch Changes

- Markers accept invariant names with quoted labels and HTML templates, edit adds an error to an action and sets a role condition, and empty modules get no implementation state.

- Updated dependencies:
  - @appling/lang@0.5.3

## 0.1.10

### Patch Changes

- Add the layout construct: named areas with a WAI-ARIA role (banner, navigation, main, complementary, contentinfo, search), drawers, modals and tabs, areas in areas, an arrangement in rows, pages and components that open in an area, screen sizes, layouts in layouts and navigation icons, with a Layout view in the inspector and layout code for Django and Ash, which both read the classic frame of a layout.

- Updated dependencies:
  - @appling/lang@0.5.2

## 0.1.9

### Patch Changes

- The level canvas and the inspector drawers stay fast on very large models: faster trace routing and tree growth, a canvas that draws only what is near the view, simplified chips when zoomed far out, no motion for large pyramids, and no blur or endless animation behind open drawers.

## 0.1.8

### Patch Changes

- Updated dependencies:
  - @appling/lang@0.5.1

## 0.1.7

### Patch Changes

- An actor without a declared relevance level is core and a role supporting, and the busiest declaration of a level no longer reaches the level above.

## 0.1.6

### Patch Changes

- A use case's `by` actors become its policy in the graph, and relevance knows the internal level.

- Annotation texts appear in graph props and data and can be set through applyEdit.

- Updated dependencies:
  - @appling/lang@0.5.0

## 0.1.5

### Patch Changes

- Updated dependencies:
  - @appling/lang@0.4.1

## 0.1.4

### Patch Changes

- Updated dependencies:
  - @appling/lang@0.4.0

## 0.1.3

### Patch Changes

- Track implementation markers and code references of every model line, and diff two graphs.

- Declare the settings and secrets of an external, name vendors from interfaces and describe any element with a does clause.

- Add scenarios (given, when, then) that the simulator checks and generators turn into tests.

- Add query inputs with an input block, calls and REST GET parameters from path and query string.

- Add richer action effects: for, update, delete and create as.

- Updated dependencies:
  - @appling/lang@0.3.0

## 0.1.2

### Patch Changes

- Simulator reach starts from created states.

- The graph carries role conditions, and rename updates export lists.

- Updated dependencies:
  - @appling/lang@0.2.2

## 0.1.1

### Patch Changes

- Make the edit operations usable in the browser for the IDE demo.

## 0.1.1

### Patch Changes

- Code references map model elements to file line ranges in `.appling/references.json`: `recordReferences`, `readReferences` and `resolveReferences`, which follows moved code by its anchor line.

- `Simulator.access(actor)` lists what one actor may do, with the deciding policies.

- `relevance(graph)` scores every module and top level declaration from 0 to 1, from its dependents and dependencies within its declared level; also exported from `@appling/model/relevance` for browsers.

- Updated dependencies:
  - @appling/lang@0.2.1

## 0.1.0

### Patch Changes

- Updated dependencies:
  - @appling/lang@0.2.0
