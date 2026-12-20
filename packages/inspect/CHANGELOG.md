# @appling/ide

## 0.4.0

### Minor Changes

- Relevance is now called tier: the property of a declaration is `tier` (`props.tier` in the graph), `@appling/model/relevance` is `@appling/model/tier` with `tierScores`, `tierOf`, `TIERS` and `Tier`, the views take `ViewSettings.tier` with `scoreOf`, `byScore` and `inTier`, `.appling/view.json` and the filter action use the key `tier`, and the language reference page is `tier`.

### Patch Changes

- The inspector works on a phone: the header, the task board and the diagram drawer fit a narrow screen, the views are a tab bar at the bottom, the inspector is a sheet that keeps the canvas free above it, stacked inspectors are pages to swipe between and the canvas moves to the element of the page on screen, the canvas tools are one button that opens a drawer with the filter, the view settings and the legend, a tapped chip comes into the middle of the canvas at a readable size, and the canvas never zooms out further than its names can be read at.

- Removes the sponsored by Techthos.net footer of the inspector.

- Updated dependencies:
  - @appling/ai@0.4.0
  - @appling/codegen@0.3.1
  - @appling/lang@0.6.0
  - @appling/model@0.3.0
  - @appling/viz@0.7.0

## 0.3.0

### Minor Changes

- startInspect and startInspectProcess no longer take a shared session store or an app host, the inspector server drops --shared-sessions, and @appling/inspect/host-requests drops openMessage

### Patch Changes

- Updated dependencies:
  - @appling/ai@0.3.0
  - @appling/codegen@0.3.0
  - @appling/lang@0.5.4
  - @appling/model@0.2.0
  - @appling/viz@0.6.0

## 0.2.3

### Patch Changes

- Add "layout": { "enabled": false } to appling.config.json: the inspector then has no Layout view and draws screens without a layout, and the MCP server offers no layout page and refuses a model that adds a layout.

- Updated dependencies:
  - @appling/ai@0.2.8
  - @appling/codegen@0.2.7
  - @appling/lang@0.5.3
  - @appling/model@0.1.11
  - @appling/viz@0.5.3

## 0.2.2

### Patch Changes

- Fix the inspector ignoring its selection when its address has a query, such as ?host=frame in VS Code or a cache buster

- Draw the Screens view as a plain wireframe with the page address above the window, and keep its actor when you visit another view.

- Add the layout construct: named areas with a WAI-ARIA role (banner, navigation, main, complementary, contentinfo, search), drawers, modals and tabs, areas in areas, an arrangement in rows, pages and components that open in an area, screen sizes, layouts in layouts and navigation icons, with a Layout view in the inspector and layout code for Django and Ash, which both read the classic frame of a layout.

- Updated dependencies:
  - @appling/ai@0.2.7
  - @appling/codegen@0.2.6
  - @appling/lang@0.5.2
  - @appling/model@0.1.10
  - @appling/viz@0.5.2

## 0.2.1

### Patch Changes

- The level canvas and the inspector drawers stay fast on very large models: faster trace routing and tree growth, a canvas that draws only what is near the view, simplified chips when zoomed far out, no motion for large pyramids, and no blur or endless animation behind open drawers.

- An inspector embedded in a frame no longer scrolls the page around it when a diagram opens.

- Updated dependencies:
  - @appling/ai@0.2.6
  - @appling/codegen@0.2.5
  - @appling/model@0.1.9
  - @appling/viz@0.5.1

## 0.2.0

### Minor Changes

- A host with the panels hook no longer replaces the inspector's drawer; PanelState drops playbooks, PanelAction drops step, and the frame host no longer sends focusSession.

- The inspector lists an element's members first, with name, type and modifiers highlighted; Ctrl+F focuses the search; PanelState carries the view settings and the view on screen, PanelAction gains reveal, show, filter and search, and a host with the panels hook gets no view rail.

### Patch Changes

- The inspector reads the model, its baseline and the model at a commit from the project root of appling.config.json.

- Every named element takes a title clause, its name for people, which the canvas and the inspector show instead of the qualified name and generated code writes into its documentation.

- Updated dependencies:
  - @appling/ai@0.2.5
  - @appling/codegen@0.2.4
  - @appling/lang@0.5.1
  - @appling/model@0.1.8
  - @appling/viz@0.5.0

## 0.1.7

### Patch Changes

- The drawers are a row that scrolls sideways: a link in an inspector opens the next inspector beside it and stays lit, and each use case or machine inspector has a tab that opens its diagram; drawers grow in and shrink out so the ones beside them glide aside, and drawers that crowd the view out stand over a backdrop that closes all but the first.

- The client has hash routes per view (#/levels, #/usecases, #/screens) that keep the selection and the open diagram in the address, and the inspector sidebar, the task board, the search and the view rail are Base UI parts.

- The header is higher.

- A selected use case or machine has a tab at the sidebar's right edge that opens its BPMN process or state diagram in a drawer; States is no longer a view on the rail.

- The inspector has a search over every element of the model in its header; picking one selects it and unfolds the level canvas to its declaration.

- The inspector sidebar has a back arrow that returns to the element a link led away from.

- A link in the inspector sidebar makes the level of the element it names the entry level of the canvas and unfolds to it.

- Updated dependencies:
  - @appling/ai@0.2.4
  - @appling/codegen@0.2.3
  - @appling/model@0.1.7
  - @appling/viz@0.4.0

## 0.1.6

### Patch Changes

- The canvas shows only core declarations by default, with a Show selector for the wider levels.

- A view rail switches between Levels, Use cases, States and Screens and keeps the chosen view in .appling/view.json.

- Lays the inspector out for phones.

- The Inspector sidebar shows the describe and annotation texts, and annotated chips carry a note badge.

- Adds a Techthos.net sponsor link to the header.

- Updated dependencies:
  - @appling/ai@0.2.3
  - @appling/codegen@0.2.2
  - @appling/lang@0.5.0
  - @appling/model@0.1.6
  - @appling/viz@0.3.2

## 0.1.5

### Patch Changes

- Updated dependencies:
  - @appling/ai@0.2.2
  - @appling/codegen@0.2.1
  - @appling/lang@0.4.1
  - @appling/model@0.1.5
  - @appling/viz@0.3.1

## 0.1.4

### Patch Changes

- The canvas draws the five level pyramid, and the header shows the model state as an icon with the first errors in a tooltip.

- Updated dependencies:
  - @appling/ai@0.2.1
  - @appling/codegen@0.2.0
  - @appling/lang@0.4.0
  - @appling/model@0.1.4
  - @appling/viz@0.3.0

## 0.1.3

### Patch Changes

- Updated dependencies:
  - @appling/ai@0.2.0
  - @appling/codegen@0.1.3
  - @appling/lang@0.3.0
  - @appling/model@0.1.3
  - @appling/viz@0.2.0

## 0.1.3

### Patch Changes

- No false diagnostics when the workspace is reached through a symlink.

- Updated dependencies:
  - @appling/lang@0.2.2
  - @appling/model@0.1.2

## 0.1.3

### Patch Changes

- Updated dependencies:
  - @appling/ai@0.1.3
  - @appling/viz@0.1.1

## 0.1.2

### Patch Changes

- Add a browser only demo of the IDE that runs the language server in a worker.

## 0.1.2

### Patch Changes

- The model canvas is an SVG tree that unfolds by dependency from modules to what uses each declaration, with circles sized and ordered by relevance.

- The inspector shows the code references of an element under Code, and lists only what an actor may do.

- Updated dependencies:
  - @appling/ai@0.1.2
  - @appling/lang@0.2.1
  - @appling/model@0.1.1

## 0.1.1

### Patch Changes

- Updated dependencies:
  - @appling/ai@0.1.1

## 0.1.0

### Patch Changes

- Updated dependencies:
  - @appling/lang@0.2.0
