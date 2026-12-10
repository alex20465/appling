# appling-vscode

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
