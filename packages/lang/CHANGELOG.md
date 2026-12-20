# @appling/lang

## 0.6.0

### Minor Changes

- Relevance is now called tier: the property of a declaration is `tier` (`props.tier` in the graph), `@appling/model/relevance` is `@appling/model/tier` with `tierScores`, `tierOf`, `TIERS` and `Tier`, the views take `ViewSettings.tier` with `scoreOf`, `byScore` and `inTier`, `.appling/view.json` and the filter action use the key `tier`, and the language reference page is `tier`.

## 0.5.4

### Patch Changes

- auth is a valid name, so a module named auth and references such as auth.User parse

- Scenarios take further steps, each with its own as, when and then (journeys); a scenario without when is a story the model does not cover yet; file("name") gives a File value.

- Add the field modifier `sensitive`: a stored String or Text field of an entity that generators store encrypted, needs a `policy read fields` of its own and is read by no expression or sort.

## 0.5.3

### Patch Changes

- Two declarations of a module may no longer share a name; check reports the clash and asks to rename one.

## 0.5.2

### Patch Changes

- Add the layout construct: named areas with a WAI-ARIA role (banner, navigation, main, complementary, contentinfo, search), drawers, modals and tabs, areas in areas, an arrangement in rows, pages and components that open in an area, screen sizes, layouts in layouts and navigation icons, with a Layout view in the inspector and layout code for Django and Ash, which both read the classic frame of a layout.

## 0.5.1

### Patch Changes

- Every named element takes a title clause, its name for people, which the canvas and the inspector show instead of the qualified name and generated code writes into its documentation.

## 0.5.0

### Minor Changes

- A use case must name who starts it with `by`, which is also its permission; the actor kind `service` is now `thirdparty`, a model declares at most one system actor, steps can be plain text and `internal` is a fourth relevance level.

### Patch Changes

- Every level now has its own annotation for the work left to the code: holds (L1), does (L2), handles (L3), serves (L4) and shows (L5), with @Name references that resolve and follow renames.

## 0.4.1

### Patch Changes

- A field whose type is missing after a syntax error no longer crashes type checking, the graph and the inspector snapshot; the syntax error is reported instead.

## 0.4.0

### Minor Changes

- The `does` clause is renamed `describe` on every named element; `does` remains only on `event`, `action`, `machine` and `job` for the work their code has to do and is a syntax error elsewhere.

## 0.3.0

### Minor Changes

- Remove the playbook construct from the language (breaking).

### Patch Changes

- Export the layer map and fix typing of actor fields declared with different types and machine ownership validation speed.

- Declare the settings and secrets of an external, name vendors from interfaces and describe any element with a does clause.

- Add scenarios (given, when, then) that the simulator checks and generators turn into tests.

- Add query inputs with an input block, calls and REST GET parameters from path and query string.

- Add richer action effects: for, update, delete and create as.

## 0.2.2

### Patch Changes

- Keywords used as names lex as names: default, limit, messages, migration and is are valid names, and enum values can be qualified.

- Names in export lists are references, so rename, go to definition and find references cover them.

- Roles hold a condition on the actor, and actors bind to their entity with `is`.

- The language server keeps one document per real file across symlinked workspace paths.

## 0.2.1

### Patch Changes

- `entity link` marks a secondary entity such as a join record.

- Modules and declarations take a relevance level, core, supporting or peripheral, before their opening brace; a module passes its level to its members.

## 0.2.0

### Minor Changes

- Stable #id markers are removed from the language; elements are identified by their qualified name only, and the formatter no longer assigns ids.

### Patch Changes

- printRange prints the canonical text of a single element.

- A TextMate grammar is generated for editor integrations.

- A language server with canonical formatting and hover is available from @appling/lang/lsp and as the appling-language-server binary.

- Expressions are type checked, and actors have fields usable in expressions.
