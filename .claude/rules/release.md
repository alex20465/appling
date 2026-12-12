---
paths:
  - packages/*/package.json
  - packages/*/CHANGELOG.md
  - .changeset/**
  - pnpm-workspace.yaml
---

# Release

- Never change a package's `version` field by hand; versions change only through `corepack pnpm version -r`.
- Never edit `CHANGELOG.md` files or `.changeset/ledger.yaml`; pnpm writes them.
- Change intents are recorded when a task finishes (`change-intents.md`); at release, add intents only for changes that have none yet.
- Never publish to npm or push a release commit without the user's confirmation in this conversation.
- Before bumping versions or publishing, use the `release` skill.
- Never publish before the VS Code screenshots of the landing site (`public/vscode-canvas.webp`, `vscode-editor.webp` in the `www.appling.tools` repository) are retaken from the current build and committed there.
