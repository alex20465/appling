# @appling/codegen-ash

## 0.1.13

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.3.1
  - @appling/model@0.3.0

## 0.1.12

### Patch Changes

- The generated AGENTS.md describes the UI stack of the target

- A scenario of several steps becomes one ExUnit test that runs its steps in order and switches the actor where a step names one; a story writes no test; file("name") becomes the file name.

- A `sensitive` field becomes an attribute of Ash's builtin `:encrypted` type, keyed by the environment variable `FIELD_ENCRYPTION_KEY`.

- Updated dependencies:
  - @appling/codegen@0.3.0
  - @appling/model@0.2.0

## 0.1.11

### Patch Changes

- Entity typed action inputs become :uuid arguments and a set of a relationship writes its <field>_id attribute, so the generated resource compiles.

- A set of a field that holds a list of entities becomes a registry task instead of a change on an attribute the resource does not have.

- Scenario tests pass the given rows' ids to action inputs that name an entity instead of staying skipped.

- Updated dependencies:
  - @appling/codegen@0.2.7
  - @appling/model@0.1.11

## 0.1.10

### Patch Changes

- Generate a page without components instead of failing.

- Add the layout construct: named areas with a WAI-ARIA role (banner, navigation, main, complementary, contentinfo, search), drawers, modals and tabs, areas in areas, an arrangement in rows, pages and components that open in an area, screen sizes, layouts in layouts and navigation icons, with a Layout view in the inspector and layout code for Django and Ash, which both read the classic frame of a layout.

- Updated dependencies:
  - @appling/codegen@0.2.6
  - @appling/model@0.1.10

## 0.1.9

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.5
  - @appling/model@0.1.9

## 0.1.8

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.4
  - @appling/model@0.1.8

## 0.1.7

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.3
  - @appling/model@0.1.7

## 0.1.6

### Patch Changes

- Describe and annotation texts are written into the generated code.

- Generated code is rendered from Nunjucks templates that a project can override or extend block by block.

- Updated dependencies:
  - @appling/codegen@0.2.2
  - @appling/model@0.1.6

## 0.1.5

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.1
  - @appling/model@0.1.5

## 0.1.4

### Patch Changes

- Generated documentation (docstrings, `help_text`, `@moduledoc`, attribute descriptions, scenario comments) comes from the `describe` text, followed by a `does` text.

- Updated dependencies:
  - @appling/codegen@0.2.0
  - @appling/model@0.1.4

## 0.1.3

### Patch Changes

- Read external settings and secrets from the environment, write .env.example and stop the app when a secret is missing.

- Generate tenants, actors, roles and policies with active test bodies for policies, transitions, invariants and preconditions.

- Add scenarios (given, when, then) that the simulator checks and generators turn into tests.

- Add query inputs with an input block, calls and REST GET parameters from path and query string.

- Add richer action effects: for, update, delete and create as.

- Updated dependencies:
  - @appling/codegen@0.1.3
  - @appling/model@0.1.3

## 0.1.2

### Patch Changes

- Each role becomes one SimpleCheck.

- Updated dependencies:
  - @appling/codegen@0.1.2
  - @appling/model@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.1.1
  - @appling/model@0.1.1
