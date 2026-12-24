---
title: VS Code
description: Work with Appling models in VS Code, with the read only inspector in a tab per project, and jumps between the model, its code and the canvas.
---

The Appling extension for VS Code brings the read only [inspector](inspect.md) into VS Code, next to your AI coding tool. It finds the Appling projects of your workspace, runs one inspector server per project and opens each project's inspector in a tab of its own, with the Changes panel as a read only view in the Appling sidebar. The text stays in VS Code's own editors, with the [language server](editors.md#vs-code). Agents you start in any terminal work on the model through the Appling MCP server that `appling init` wires into their configuration.

## Install

Install **Appling** from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=Appling.appling-vscode): search for `Appling` in the Extensions view, or run:

```sh
code --install-extension Appling.appling-vscode
```

To work on the extension itself, build it from the repository and install the file it writes:

```sh
pnpm --filter "appling-vscode..." build
code --install-extension packages/vscode/out/appling.vsix
```

For end to end testing, link the package into your editors instead. Each rebuild then runs after **Developer: Reload Window**:

```sh
pnpm --filter appling-vscode host:link     # VS Code, Insiders and VSCodium, those that exist
pnpm --filter appling-vscode host:unlink
node packages/vscode/scripts/link.mjs ~/.vscode/extensions   # one extensions folder
```

`host:link` replaces an installed copy of the extension with a symlink to `packages/vscode` and registers it in the editor's `extensions.json`. `host:unlink` removes the link, so install the vsix again afterwards to keep the extension.

The extension starts when the workspace contains a `.appling` file or an `appling.config.json`, when you open a `.appling` file, or when you open its view.

## The Appling view

The Appling icon in the activity bar opens the Appling sidebar: **Projects**, and while an inspector tab is open the [Changes panel](#the-changes-panel) and the [Filter panel](#the-filter-panel) of the project shown.

**Projects** lists every Appling project of the workspace. Under a project stand the four views of its model, **Levels**, **Use cases**, **Screens** and **Layout**, then its modules. A project is a folder with an `appling.config.json`, or a workspace folder with `.appling` files outside such a folder. The description shows the project's folder, the number of errors in its model, `starting` while its inspector server starts, or `not running` when it failed (the reason is in its tooltip). Click a project, or run **Appling: Open the inspector** from the command palette, to open its inspector tab. Click a view to show it in the tab; the tab has no view rail of its own in VS Code. A module unfolds into its levels, L1 Domain to L5 Access, each with its declarations, and a declaration into its members, down to every element. Click a module, a declaration or a member to show it on the canvas with the inspector open on it. The view follows new and removed model files; the refresh button in its title, or **Appling: Find the projects again** from the command palette, finds the projects again.

### Initialize Appling

A project without `appling.config.json` is not set up yet: the Projects view marks it **not set up** with an **Initialize** button, and the extension suggests initializing it once per session (**Don't ask again** stops that for the project). In a workspace without an Appling model, the Projects view offers **Initialize Appling**. It runs [`appling init`](../getting-started/new-project.md) in the workspace folder, in a terminal: it asks for the project name, the coding agents to connect and the stack, then writes the starter module when there is none, `appling.config.json` with the stack's generate target, the agents' configuration (such as `.mcp.json` for Claude Code) and the `.gitignore` entries, and installs the packages. The extension brings its own `appling` command line for this. Once the folder holds the model, its inspector tab opens. With several workspace folders you pick one first.

## The inspector tab

Each project's tab shows the [inspector](inspect.md) as the browser does: the canvas, the task board, and the inspector of a selected element in the drawer at the right of the canvas. The tab keeps its state while it is in the background. Everything that opens a file opens it in VS Code: where it is already open, its tab comes to the front at the element; otherwise it opens in the editor group beside the tab. Selecting an element on the canvas changes nothing in your editors: you open its source or its code when you ask for it. Nothing in the tab or the panel changes the model; you edit the text in VS Code's editors or through your agent.

### The Filter panel

While an inspector tab is open, the sidebar shows the **Filter** panel of the tab you used last: every filter of the views as a property with its values under it. **Tier** has one checkbox per level, from Core to Everything, the same choice as **Show** in the header of the tab. Each level, L1 Domain to L5 Access, has one checkbox per kind with the number of its declarations: clear one to leave that kind out of the level canvas. The tab follows every tick, and the panel follows the filter of the canvas.

### The Changes panel

While an inspector tab is open, the sidebar shows the **Changes** panel of the tab you used last, as a read only VS Code tree. It lists every model file changed since the last commit (outside git or before the first commit, since the server started) with the session that wrote it and its changed elements; the badge counts the files. A click on a file opens VS Code's diff against the last commit, a click on an element selects it on the canvas. Nothing accepts or reverts a change.

| In the tab or the panel | Opens in VS Code |
|---|---|
| **Open source** | The element's declaration in its `.appling` file |
| A text diff in the inspector | VS Code's diff editor between the last commit and the working tree |
| A changed file in Changes | VS Code's diff editor between the last commit and the file now |

To find an element from the inspector tab, press Ctrl+F (Cmd+F on a Mac): the cursor goes into [**Search the model**](inspect.md) in its header, which finds every element. From anywhere else, use VS Code's **Go to Symbol in Workspace** (Ctrl+T): the language server lists every element by its qualified name, `sales.Order.status`. VS Code's search finds the text.

Changed elements and files carry Source Control's letters and colours (A added, M modified, D deleted) in the panel.

### Generating

The inspector does not generate. Run [`appling generate`](cli.md#generate) in a terminal, or let your agent do it; the canvas marks and the task board follow.

### Theme

The tab follows VS Code's theme: the inspector takes its light or dark palette from the theme's kind and VS Code's colours and fonts for its surfaces, lines, text and code, and changes with the theme. In a dark theme the accent and layer colours are the theme's chart colours (`charts.green`, `charts.yellow`, `charts.orange` and `charts.blue`) and the canvas is tinted from its background; in a light theme they stay Appling's. See [Theme](inspect.md#theme).

## From the editor into the inspector

A `.appling` file shows the Appling icon in the editor's title bar, **Appling: Show in the inspector**. It opens the file's project tab with the element at the cursor selected.

The editor also shows the [implementation state](implementation.md) of every project:

- a gutter mark on each model line that declares an element: implemented, partial or unimplemented, with the element in its hover,
- **Go to Implementation** (Ctrl+F12) on an element in a `.appling` file, or on a name that stands for one, opens the code its [`@appling` markers](references.md#the-marker) mark (the code of its members when it has none of its own),
- **Go to Definition** (F12) on the name in an `@appling` marker in code opens the element in its `.appling` file,
- a CodeLens **Appling: sales.Order** above each marked declaration; it selects the element in its project's tab,
- a CodeLens **Open code** on model lines whose element has code, and the command **Appling: Open the code of this element** for the element at the cursor.

Each inspector server sends the marks after every change of the model or of a marker in the code.

## Remote windows

In a Remote SSH, WSL or dev container window the extension runs where the files are. VS Code forwards each inspector server's port to your machine, and the extension tells the server to trust the forwarded address, so the tab works the same. VS Code in the browser is not supported: its tabs reach forwarded ports over HTTPS, which the inspector server does not accept.

## How it works

The extension starts the inspector server of `@appling/inspect` (bundled into the extension) once per project, on VS Code's own Node. The tab is a webview with the server's page in an iframe opened with `?host=frame`. The page sends its requests and the panel's state to the extension with `postMessage` and takes the selection, the jumps, the panel's actions and VS Code's theme the same way; the extension checks every path it receives against the project's folder (code may also sit next to it) before it opens a file. The server only lets VS Code's webviews embed its page (`Content-Security-Policy: frame-ancestors`). See [Security](inspect.md#security).
