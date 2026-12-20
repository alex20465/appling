# @appling/viz

## 0.7.0

### Minor Changes

- The use case diagram matches what actors do: an actor is joined to the actions its pages offer it, a flow joins its use case to the actions of its pages, actors that reach nothing are left out, and the include lines run on trunks with labels that no longer overlap. The actors stand as a list, and the diagram draws only what the actor you click reaches (reachedBy, the actor and onActor props of UseCaseCanvas). The diagram zooms with the wheel and the zoom buttons and opens fitted into view. useCaseDiagram returns offers, layoutUseCases the offers and a label per line.

- Relevance is now called tier: the property of a declaration is `tier` (`props.tier` in the graph), `@appling/model/relevance` is `@appling/model/tier` with `tierScores`, `tierOf`, `TIERS` and `Tier`, the views take `ViewSettings.tier` with `scoreOf`, `byScore` and `inTier`, `.appling/view.json` and the filter action use the key `tier`, and the language reference page is `tier`.

- The levels of the canvas carry a noun phrase instead of a question (Data and rules, Actions and events, Use cases and queries, Pages and APIs, Roles and permissions); `LENSES` holds it as `about` instead of `question`.

### Patch Changes

- The Screens mockup keeps every navigation in its region on all pages: a sider or footer holds the navigations of every layout, and a page without a layout stands between them. The sub navigation of an entry in the sider stands beside the sider, above the page, not below the app bar.

- The inspector works on a phone: the header, the task board and the diagram drawer fit a narrow screen, the views are a tab bar at the bottom, the inspector is a sheet that keeps the canvas free above it, stacked inspectors are pages to swipe between and the canvas moves to the element of the page on screen, the canvas tools are one button that opens a drawer with the filter, the view settings and the legend, a tapped chip comes into the middle of the canvas at a readable size, and the canvas never zooms out further than its names can be read at.

- Updated dependencies:
  - @appling/model@0.3.0

## 0.6.0

### Minor Changes

- Removes viewFor, the offered and factOf exports and the onSession prop of ModelCanvas, whose claim rings are no longer clickable

### Patch Changes

- Updated dependencies:
  - @appling/model@0.2.0

## 0.5.3

### Patch Changes

- Revealing an element on another entry level, from the search or a link, brings it into view instead of fitting the whole pyramid.

- Draw every relevance level by default; a workspace without saved view settings no longer starts at Core.

- Add "layout": { "enabled": false } to appling.config.json: the inspector then has no Layout view and draws screens without a layout, and the MCP server offers no layout page and refuses a model that adds a layout.

- The search matches every word in any order against the name, the qualified name and the kind, so "action order" finds the actions about orders.

- The canvas has a Follow updates checkbox: every declaration a model update adds or changes is selected and brought into view one after another, with a pause between them.

- Updated dependencies:
  - @appling/model@0.1.11

## 0.5.2

### Patch Changes

- Draw the Screens view as a plain wireframe with the page address above the window, and keep its actor when you visit another view.

- Add the layout construct: named areas with a WAI-ARIA role (banner, navigation, main, complementary, contentinfo, search), drawers, modals and tabs, areas in areas, an arrangement in rows, pages and components that open in an area, screen sizes, layouts in layouts and navigation icons, with a Layout view in the inspector and layout code for Django and Ash, which both read the classic frame of a layout.

- Updated dependencies:
  - @appling/model@0.1.10

## 0.5.1

### Patch Changes

- The level canvas and the inspector drawers stay fast on very large models: faster trace routing and tree growth, a canvas that draws only what is near the view, simplified chips when zoomed far out, no motion for large pyramids, and no blur or endless animation behind open drawers.

- Updated dependencies:
  - @appling/model@0.1.9

## 0.5.0

### Minor Changes

- ViewSettings drops linkEntities (link entities are drawn like every other entity) and the canvas loses its Link entities switch and Replant button; search returns Found entries and also finds declaring lines such as use case steps and messages by their sub-anchor address.

### Patch Changes

- The chips of the level canvas show one short fact such as 'on Order' or none, and a module only the number of its declarations.

- The use case diagram moves with a drag or the wheel, and memberParts gives a member's name, type and modifiers.

- Every named element takes a title clause, its name for people, which the canvas and the inspector show instead of the qualified name and generated code writes into its documentation.

- Updated dependencies:
  - @appling/model@0.1.8

## 0.4.0

### Minor Changes

- Add processView, layoutProcess and ProcessCanvas, which draw a use case as a BPMN process; ModelView no longer has states, the state diagram of a machine opens from the machine.

### Patch Changes

- The level canvas has a Filter menu in its toolbar that sets the relevance and leaves out kinds of declarations (ViewSettings.hidden), saved with the view settings.

- Every node shows the icon of its kind until another is set, a chip's level buttons fill its lower part with their level, and the Filter button stands out while a filter is applied.

- The dropdown, tooltips, toolbar panels, switches, toggles and the mockup's menu are Base UI parts now (new dependency @base-ui/react) and Tip is exported; their popups stand in portals on the document body.

- Add StoryCanvas and the stories export, which draw one angle of a view on one element; transition labels of state diagrams no longer cover states or other transitions; rounder chips and frames.

- Every chip of the model canvas has a grid of level buttons instead of the two tabs: one per level it leads to, each unfolded on its own, below an actor also the actions its pages offer it (reach, offered, levelId, TreeNode.choices).

- Add search and revealSettings to the views: find every element by its name and get the view settings that draw its declaration.

- Updated dependencies:
  - @appling/model@0.1.7

## 0.3.2

### Patch Changes

- The use case diagram joins actors to their use cases, the state diagram runs top down with rollbacks drawn as bundles, and screens nest pages under their route parent.

- Adds the use case, state and screen diagrams (useCaseDiagram, screenFlow, layoutUseCases, layoutStates, UseCaseCanvas, ScreenCanvas) and the Select dropdown of the canvases.

- Keeps the idle model canvas still and draws it faster, with larger unfold tabs.

- Adds pinch to zoom and a phone layout to the model canvas.

- Annotated chips on the model canvas carry a note badge.

- Updated dependencies:
  - @appling/model@0.1.6

## 0.3.1

### Patch Changes

- Updated dependencies:
  - @appling/model@0.1.5

## 0.3.0

### Minor Changes

- The model canvas is a pyramid of five level bands with an L1 to L5 rail that picks the entry level; every declaration unfolds upwards and downwards (`sideId`), with the new exports `linked`, `peers`, `levelOf` and `Glyph`.

### Patch Changes

- Updated dependencies:
  - @appling/model@0.1.4

## 0.2.0

### Minor Changes

- Replace the playbook and floating window with an upward growing tree layout, node icons, flow and card canvases (breaking).

### Patch Changes

- Updated dependencies:
  - @appling/model@0.1.3

## 0.1.1

### Patch Changes

- The visual window keeps the bubble being read when new bubbles arrive.

- Updated dependencies:
  - @appling/model@0.1.2

## 0.1.1

### Patch Changes

- Update electron to 44.9.1 to fix a high severity certificate advisory.

## 0.1.0

### Patch Changes

- Updated dependencies:
  - @appling/model@0.1.1
