---
paths:
  - packages/*/src/**
  - packages/*/README.md
  - packages/ai/skills/**
---

# Change intents

- When a task changes what users of a published `@appling/*` package see, record one change intent per change before reporting the task finished: `corepack pnpm change --bump <patch|minor|major> --summary "<one sentence for npm users>" <name>...`.
- Right after `pnpm change`, rename the file it printed (`Recorded change intent .changeset/<random-words>.md`) to `.changeset/<YYYY-MM-DD>-<package>-<what-changed>.md`, today's date and a few kebab case words, such as `2026-12-18-model-remove-dead-exports.md`. Never keep the random name.
- Pick the bump from the change: breaking is minor below 1.0.0 and major from 1.0.0, a feature is patch below 1.0.0 and minor from 1.0.0, a fix, perf or refactor is patch.
- Record no intent for docs, tests, chores or style, for private packages other than `appling-vscode`, or for dependents that follow through `workspace:` ranges.
- Name `appling-vscode` with the same bump in every intent for a package the extension bundles (`@appling/ai`, `cli`, `codegen`, `inspect`, `lang`, `model`, `viz`) and in an intent of its own for a change in `packages/vscode`. pnpm never bumps it by itself, and the Marketplace publish skips a version that is already published.
- Keep the intent file in the same commit as the change it describes.
