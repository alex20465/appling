# @appling/codegen-go

## 0.2.1

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.3.1
  - @appling/model@0.3.0

## 0.2.0

### Minor Changes

- A scenario of several steps becomes one Go test that runs its steps in order and switches the actor where a step names one; a story writes no test; file("name") becomes the file name. An override of tests/scenario.go.njk now reads the actor, when and then of each entry of steps.

### Patch Changes

- The generated AGENTS.md describes the UI stack of the target

- A `sensitive` field adds a registry task left to the code: the store the project adds encrypts it.

- Updated dependencies:
  - @appling/codegen@0.3.0
  - @appling/model@0.2.0

## 0.1.11

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.7
  - @appling/model@0.1.11

## 0.1.10

### Patch Changes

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

- Generate tenants, actors, roles and policies with active test bodies for policies, transitions, invariants and preconditions.

- Add scenarios (given, when, then) that the simulator checks and generators turn into tests.

- Add query inputs with an input block, calls and REST GET parameters from path and query string.

- Add richer action effects: for, update, delete and create as.

- Updated dependencies:
  - @appling/codegen@0.1.3
  - @appling/model@0.1.3

## 0.1.2

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.1.2
  - @appling/model@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.1.1
  - @appling/model@0.1.1
