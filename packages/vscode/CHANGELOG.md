# appling-vscode

## 0.2.3

### Patch Changes

- The appling skill follows a default flow after a design or a change, proposing generation, the registry tasks, a UI stack per target and a browser test, unless the project defines its own flow.

- Markers accept invariant names with quoted labels and HTML templates, edit adds an error to an action and sets a role condition, and empty modules get no implementation state.

- Revealing an element on another entry level, from the search or a link, brings it into view instead of fitting the whole pyramid.

- Draw every relevance level by default; a workspace without saved view settings no longer starts at Core.

- Go to Definition on a marker follows invariant names with quoted labels.

- Generation marks whole declarations even when the code before them ends in the same line, writes no marker above a closing line, and skips empty modules.

- Add "layout": { "enabled": false } to appling.config.json: the inspector then has no Layout view and draws screens without a layout, and the MCP server offers no layout page and refuses a model that adds a layout.

- Two declarations of a module may no longer share a name; check reports the clash and asks to rename one.

- The search matches every word in any order against the name, the qualified name and the kind, so "action order" finds the actions about orders.

- The canvas has a Follow updates checkbox: every declaration a model update adds or changes is selected and brought into view one after another, with a pause between them.

## 0.2.2

### Patch Changes

- Teach the appling and appling-reverse skills to frame pages with a layout.

- Fix the inspector ignoring its selection when its address has a query, such as ?host=frame in VS Code or a cache buster

- Draw the Screens view as a plain wireframe with the page address above the window, and keep its actor when you visit another view.

- Add the layout construct: named areas with a WAI-ARIA role (banner, navigation, main, complementary, contentinfo, search), drawers, modals and tabs, areas in areas, an arrangement in rows, pages and components that open in an area, screen sizes, layouts in layouts and navigation icons, with a Layout view in the inspector and layout code for Django and Ash, which both read the classic frame of a layout.

## 0.2.1

### Patch Changes

- The level canvas and the inspector drawers stay fast on very large models: faster trace routing and tree growth, a canvas that draws only what is near the view, simplified chips when zoomed far out, no motion for large pyramids, and no blur or endless animation behind open drawers.

- An inspector embedded in a frame no longer scrolls the page around it when a diagram opens.

- The appling skill proposes entities, fields and relations aligned on schema.org types when the person does not specify them.

## 0.2.0

### Minor Changes

- A host with the panels hook no longer replaces the inspector's drawer; PanelState drops playbooks, PanelAction drops step, and the frame host no longer sends focusSession.

- ViewSettings drops linkEntities (link entities are drawn like every other entity) and the canvas loses its Link entities switch and Replant button; search returns Found entries and also finds declaring lines such as use case steps and messages by their sub-anchor address.

- The inspector lists an element's members first, with name, type and modifiers highlighted; Ctrl+F focuses the search; PanelState carries the view settings and the view on screen, PanelAction gains reveal, show, filter and search, and a host with the panels hook gets no view rail.

- The Agent Sessions view and the agent terminals are gone; the Projects view lists each project's views and modules, and the inspector tab keeps its own drawer.

### Patch Changes

- The inspector reads the model, its baseline and the model at a commit from the project root of appling.config.json.

- The reverse engineering skill judges core from the whole application instead of its landing page or SPEC, marks actors core unless they reflect nothing of the business, and declares a level on every module, entity and actor.

- The chips of the level canvas show one short fact such as 'on Order' or none, and a module only the number of its declarations.

- appling.config.json takes "codegen": { "enabled": false } to disable code generation and "root" to name the folder of the model files and the code; code references are searched in that root.

- The use case diagram moves with a drag or the wheel, and memberParts gives a member's name, type and modifiers.

- Every named element takes a title clause, its name for people, which the canvas and the inspector show instead of the qualified name and generated code writes into its documentation.

- The MCP server reads the model from the project root of appling.config.json and write_model_file writes only inside it.

- The design and reverse engineering skills give modules, pages, navigations, use cases, entities and actors a title, and the reverse engineering skill asks about unclear readings and gaps before writing the module they affect.

- appling init asks whether to generate code and takes --no-codegen; generate refuses while code generation is disabled; commands without paths read the model from the configured project root.
