# @appling/cli

## 0.3.10

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.3.1
  - @appling/inspect@0.4.0
  - @appling/lang@0.6.0
  - @appling/model@0.3.0

## 0.3.9

### Patch Changes

- appling add and appling init --with copy modules of the Appling library into the project and check it; init without --with asks which modules to start with

- appling init from a checkout of the Appling repository links its @appling/cli, @appling/ai and stack extension instead of installing them from the registry

- Updated dependencies:
  - @appling/codegen@0.3.0
  - @appling/inspect@0.3.0
  - @appling/lang@0.5.4
  - @appling/model@0.2.0

## 0.3.8

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.7
  - @appling/inspect@0.2.3
  - @appling/lang@0.5.3
  - @appling/model@0.1.11

## 0.3.7

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.6
  - @appling/inspect@0.2.2
  - @appling/lang@0.5.2
  - @appling/model@0.1.10

## 0.3.6

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.5
  - @appling/inspect@0.2.1
  - @appling/model@0.1.9

## 0.3.5

### Patch Changes

- appling init asks whether to generate code and takes --no-codegen; generate refuses while code generation is disabled; commands without paths read the model from the configured project root.

- Updated dependencies:
  - @appling/codegen@0.2.4
  - @appling/inspect@0.2.0
  - @appling/lang@0.5.1
  - @appling/model@0.1.8

## 0.3.4

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.3
  - @appling/inspect@0.1.7
  - @appling/model@0.1.7

## 0.3.3

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.2
  - @appling/inspect@0.1.6
  - @appling/lang@0.5.0
  - @appling/model@0.1.6

## 0.3.2

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.1
  - @appling/inspect@0.1.5
  - @appling/lang@0.4.1
  - @appling/model@0.1.5

## 0.3.1

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.2.0
  - @appling/inspect@0.1.4
  - @appling/lang@0.4.0
  - @appling/model@0.1.4

## 0.3.0

### Minor Changes

- Replace the ide command with appling inspect (breaking), add appling init and report scenario failures in check.

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.1.3
  - @appling/lang@0.3.0
  - @appling/model@0.1.3

## 0.2.2

### Patch Changes

- Updated dependencies:
  - @appling/codegen@0.1.2
  - @appling/lang@0.2.2
  - @appling/model@0.1.2

## 0.2.1

### Patch Changes

- `appling graph` writes its whole output when piped into another program instead of stopping at 128 KB.

- `appling refs <qualified name>` prints an element's code references, and `appling refs --check` reports shifted, broken and orphaned ones with exit code 1.

- Updated dependencies:
  - @appling/codegen@0.1.1
  - @appling/lang@0.2.1
  - @appling/model@0.1.1

## 0.2.0

### Minor Changes

- Stable #id markers are removed from the language; elements are identified by their qualified name only, and the formatter no longer assigns ids.

### Patch Changes

- New simulate command answers reach, actors and risks questions about the behavior model.

- New graph command prints the validated semantic graph as JSON.

- New release command saves a graph snapshot, and later edits record migration steps for released elements.

- New generate command creates projects for the configured targets, carries migration steps into them and keeps them in sync with the model.

- Updated dependencies:
  - @appling/lang@0.2.0
