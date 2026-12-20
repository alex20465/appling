# appling-vscode

## 0.4.0

### Minor Changes

- The use case diagram matches what actors do: an actor is joined to the actions its pages offer it, a flow joins its use case to the actions of its pages, actors that reach nothing are left out, and the include lines run on trunks with labels that no longer overlap. The actors stand as a list, and the diagram draws only what the actor you click reaches (reachedBy, the actor and onActor props of UseCaseCanvas). The diagram zooms with the wheel and the zoom buttons and opens fitted into view. useCaseDiagram returns offers, layoutUseCases the offers and a label per line.

- Relevance is now called tier: the property of a declaration is `tier` (`props.tier` in the graph), `@appling/model/relevance` is `@appling/model/tier` with `tierScores`, `tierOf`, `TIERS` and `Tier`, the views take `ViewSettings.tier` with `scoreOf`, `byScore` and `inTier`, `.appling/view.json` and the filter action use the key `tier`, and the language reference page is `tier`.

- The levels of the canvas carry a noun phrase instead of a question (Data and rules, Actions and events, Use cases and queries, Pages and APIs, Roles and permissions); `LENSES` holds it as `about` instead of `question`.

### Patch Changes

- The Screens mockup keeps every navigation in its region on all pages: a sider or footer holds the navigations of every layout, and a page without a layout stands between them. The sub navigation of an entry in the sider stands beside the sider, above the page, not below the app bar.

- The inspector works on a phone: the header, the task board and the diagram drawer fit a narrow screen, the views are a tab bar at the bottom, the inspector is a sheet that keeps the canvas free above it, stacked inspectors are pages to swipe between and the canvas moves to the element of the page on screen, the canvas tools are one button that opens a drawer with the filter, the view settings and the legend, a tapped chip comes into the middle of the canvas at a readable size, and the canvas never zooms out further than its names can be read at.

- Removes the sponsored by Techthos.net footer of the inspector.

## 0.3.0

### Minor Changes

- Removes the @appling/ai/agents subpath (agent presets, gateway and status from the removed desktop app), the session store and app host over IPC (serveSessionStore, RemoteSessionStore, ipcChannel, AppHost, serveAppHost, remoteAppHost) and the ide_act action focus

- Removes generateElements and its types (appling generate covers generation), the scope parameter of mergeGeneration, and the exports formatChange, COVERAGE_MARKER and iconSvg

- startInspect and startInspectProcess no longer take a shared session store or an app host, the inspector server drops --shared-sessions, and @appling/inspect/host-requests drops openMessage

- Removes IMPLEMENTATION_STATES and the runScenarios export; checkScenarios runs every scenario

- Removes viewFor, the offered and factOf exports and the onSession prop of ModelCanvas, whose claim rings are no longer clickable

### Patch Changes

- The appling skill names Loco's Tera views as the Rust UI stack

- Every generated project gets an AGENTS.md section with the model's layouts, shared UI rules and the target's stack; extensions can render core templates, and no code marker goes above a template's extends

- The MCP tools library_search, library_read and library_add find and add modules of the Appling library, and the instructions propose one before modeling an area from scratch

- The appling skill splits navigations and layouts by module: the modules in the main navigation of one shell, each module's own navigation beside the page

- appling add and appling init --with copy modules of the Appling library into the project and check it; init without --with asks which modules to start with

- appling init from a checkout of the Appling repository links its @appling/cli, @appling/ai and stack extension instead of installing them from the registry

- searchLibrary, readLibraryModule and writeLibraryModule fetch modules of the Appling library and copy them into a project

- auth is a valid name, so a module named auth and references such as auth.User parse

- Scenarios take further steps, each with its own as, when and then (journeys); a scenario without when is a story the model does not cover yet; file("name") gives a File value.

- Add the field modifier `sensitive`: a stored String or Text field of an entity that generators store encrypted, needs a `policy read fields` of its own and is read by no expression or sort.

- The simulator runs every step of a journey on the same rows and names the failing step; scenarioSteps(node) lists the steps; a story passes; coveredByScenarios counts every step's call.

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
