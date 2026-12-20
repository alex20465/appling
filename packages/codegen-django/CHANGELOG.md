# @appling/codegen-django

## 0.1.13

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.3.1
  - @appling/model@0.3.0

## 0.1.12

### Patch Changes

- The generated AGENTS.md describes the UI stack of the target

- A scenario of several steps becomes one test that runs its steps in order and switches the actor where a step names one; a story writes no test; file("name") becomes the file name.

- A `sensitive` field becomes an `EncryptedTextField` of django-fernet-encrypted-fields, keyed by `SECRET_KEY` and the secret `SALT_KEY` from the environment, with a test that it is stored as ciphertext.

- Updated dependencies:
  - @appling/codegen@0.3.0
  - @appling/model@0.2.0

## 0.1.11

### Patch Changes

- A visitor actor beside signed in users matches anyone, a role over bound actors holds by its condition alone, and actor fields read safely for anonymous users.

- Use case policy tests pass optional inputs as None, so the generated test calls the use case with every input.

- Errors of the same name share one class, each invariant writes and marks its own check constraint, and an annotated action keeps its allowed policy test as a task.

- Generated Django code keeps false literals as False and gives an optional value type field null instead of an empty dict.

- Pages pass route parameters to query inputs, type their form inputs, filter queries through references and move the Django admin away from an /admin page.

- Updated dependencies:
  - @appling/codegen@0.2.7
  - @appling/model@0.1.11

## 0.1.10

### Patch Changes

- Write errors.py with InvalidTransition for a module that has a machine but declares no error.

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

- Plain text use case steps become comments in the generated use case.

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

- Roles become django-rules predicates and the actor entity becomes the user model.

- Updated dependencies:
  - @appling/codegen@0.1.2
  - @appling/model@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.1.1
  - @appling/model@0.1.1
