# Appling for VS Code

Language support for [Appling](https://github.com/alex20465/appling) models (`.appling` files), backed by the Appling language server, and the read only Appling inspector in a tab per project:

- Syntax highlighting
- Diagnostics: syntax, references across modules, layer rules, expression types, migrations
- Completion, go to definition, find references, rename, document symbols
- Hover with an element's kind, qualified name and layer
- Formatting into the canonical form (Format Document, or format on save)

All `.appling` files in the workspace are loaded together, so references between modules resolve across files.

## Projects and the inspector tab

The extension also brings the Appling inspector in (`src/workbench.ts`):

- **Projects** in the Appling activity bar view: every folder with `appling.config.json`, and every workspace folder with `.appling` files outside one, with the views of its model (Levels, Use cases, Screens, Layout) and its modules, which unfold by level down to every member (`src/projects.ts`, `projectTree` of `src/panel-trees.ts`). A click opens the project's inspector tab, on a view with that view shown, on a module, a declaration or a member with it shown on the canvas. Without a model the view offers **Initialize Appling**, which runs the bundled `appling init` in a terminal.
- **The inspector tab**: one inspector server of `@appling/inspect` per project (`startInspectProcess` of `@appling/inspect/process`, on VS Code's Node), its client in a webview iframe opened with `?host=frame` (`src/frame.ts`). The tab draws the canvas, the task board and the inspector's drawer itself. The tab has no view rail: the views stand in Projects. Its Changes panel, the changed model files since the last commit, and its Filter panel, the relevance and the kinds the views draw as checkboxes, are native trees in the Appling sidebar (`src/panel-trees.ts`, `src/panels.ts`), shown while an inspector tab is open (context key `appling.inspect`). Ctrl+F in the tab puts the cursor into the inspector's search (**Appling: Search the model**); Go to Symbol in Workspace from the language server finds elements from anywhere. Nothing there changes the model or generates, and nothing accepts or reverts a change; **Open source** and text diffs open in VS Code after the paths are checked (`panelAction`, with `diffMessage` and `openMessage` of `@appling/inspect/host-requests`).
- **Appling: Show in the inspector**, the Appling icon in the title bar of a `.appling` editor, opens the project's tab with the element at the cursor selected.
- **Implementation marks**: the gutter marks and CodeLenses below, from every project's server.

## Implementation marks

The extension shows how far each model line is implemented (a gutter mark per element: implemented, partial or unimplemented), opens the marked code of an element with **Go to Implementation** and the element of an `@appling` marker with **Go to Definition**, puts a CodeLens **Appling: sales.Order** on code that implements an element (it selects the element on the canvas) and an **Open code** CodeLens on model lines with code; the command **Appling: Open the code of this element** opens it for the element at the cursor (`src/implementation.ts`, `src/implementation-view.ts`).

## Development

```sh
pnpm --filter "appling-vscode..." build   # the upstream packages, then scripts/bundle.mjs into out/ and out/appling.vsix
code --install-extension out/appling.vsix
pnpm host:link     # end to end testing: symlinks this folder into VS Code, Insiders and VSCodium (reload the window after a rebuild)
pnpm host:unlink   # removes the link again
```

`scripts/bundle.mjs` bundles the extension and the language server (CommonJS), the inspector server with its client and the AI package's skills (`out/inspect/`), the `appling` command line (`out/cli/`) and the icon.

## License

MIT
