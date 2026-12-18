---
title: AI tools
description: Give AI assistants validated access to your model through the MCP server, run them as agent sessions that show their work on the canvas, and finish generated projects with the registry skill.
---

`@appling/ai` connects AI assistants to an Appling workspace. It has these parts:

- an [MCP server](#mcp-server), `appling-mcp`, with tools to query the model, edit it through validated operations and work through a generated project's task registry,
- the [appling skill and rules](#appling-skill-and-rules), which make a coding agent design and change the application through the model,
- the [registry skill](#registry-skill), instructions for an agent that finishes a generated project one task at a time,
- the [visual tools](#visual-tools), with which an agent in an agent session shows you parts of the model on the [inspector](inspect.md)'s canvas,
- [agent sessions](#agent-sessions), which let several agents work side by side.

Appling has no built in chat: AI work runs through coding agents such as Claude Code, in a terminal of VS Code or anywhere else, connected to the MCP server.

An assistant never edits `.appling` text directly. It changes the model with [edit operations](../reference/edit-operations.md), and every operation is validated: an edit that does not parse or adds an error is rejected with the reasons, so the model stays valid.

## MCP server

```sh
npm install --save-dev @appling/ai
```

```sh
appling-mcp [folder]                  # stdio
appling-mcp [folder] --http [port]    # Streamable HTTP on http://127.0.0.1:<port>/mcp
```

| Argument | Default | Meaning |
|---|---|---|
| `folder` | the current folder | The workspace: every `.appling` file below it, plus `appling.config.json` and `.appling/releases/` in it |
| `--http [port]` | off; port `4411` | Serve Streamable HTTP instead of stdio. Put the folder before `--http`, since the argument after it is read as the port |

Over stdio, the server serves one client on stdin and stdout. Over HTTP, it listens on `127.0.0.1` only, answers on the path `/mcp`, accepts only the `Host` headers `127.0.0.1:<port>` and `localhost:<port>` (DNS rebinding protection), and handles every request statelessly.

The server sends Claude instructions that the model is the source of truth for business logic: questions about rules, states, actions, permissions and flows go to `graph_query`, `read_source` and `simulate` first, and the application code only for how something is implemented or what the model does not cover.

The server reads the files on every tool call, so it always sees the current text, including changes from your editor. Edits it makes are written to the files at once.

### Claude Code

[`appling init`](../getting-started/new-project.md) adds the server to the project's `.mcp.json` and approves it in `.claude/settings.json`. To add it by hand (stdio):

```sh
claude mcp add appling -- npx appling-mcp .
```

Or start it over HTTP and point Claude Code at the address:

```sh
npx appling-mcp . --http 4411
claude mcp add --transport http appling http://127.0.0.1:4411/mcp
```

### Other MCP clients

Clients that start servers from a JSON configuration (such as Claude Desktop) take the command and its arguments. With `npx -p`, the package does not need to be installed:

```json
{
  "mcpServers": {
    "appling": {
      "command": "npx",
      "args": ["-p", "@appling/ai", "appling-mcp", "/path/to/your/project"]
    }
  }
}
```

Use an absolute folder here, since the client decides the working directory.

## Tools

The server registers fourteen tools: five model tools, two authoring tools, one view tool, three registry tools and three reference tools. Over the inspector server's `/mcp`, an agent session also gets six [visual tools](#visual-tools) and nine [session tools](#session-tools). Each returns its result as JSON text.

### Model tools

These five tools read and check the model.

| Tool | Input | Returns |
|---|---|---|
| `check` | none | `{ errors }`: one `file:line:column message` per error; once there are none, one per failing [scenario](../language/scenarios.md), as `appling check` reports it; an empty list means the model is valid |
| `graph_query` | `qn?`, `kind?`, `module?`, `search?` (all strings) | With `qn`: that [graph node](../reference/graph.md) with `contains`, `refersTo` and `referredBy`. Without: `{ count, elements }`, the nodes filtered by `kind` (such as `Entity`), `module` and a `search` text in the qualified name (case insensitive), at most 200 of them, each with `qn`, `kind` and `layer` |
| `read_source` | `qn` (string) | `{ source }`: the file name and the element's source text |
| `edit` | `operation` (object), `dryRun?` (boolean) | `{ ok: true, changed }` with the changed files, or `{ ok: false, errors }`. With `dryRun`, it validates without writing |
| `simulate` | `question`: `reach`, `actors`, `risks` or `run`; `machine?`, `state?`, `action?`, `record?`, `actor?`, `actorFields?`, `inputs?` | The [simulator](simulator.md)'s answer, with values it could not know as `"unknown"`; `{ error }` for an unknown element |

The `operation` of `edit` is one of the five [edit operations](../reference/edit-operations.md), chosen by `op`:

| `op` | Fields |
|---|---|
| `add` | `parent`: qualified name of the element to add to, such as `sales.Order`; `source`: Appling source of the new member, such as `note: Text?`, or an error of an action (`errors Closed`), which joins its errors |
| `rename` | `target`, `name` |
| `retype` | `target`: a field or parameter; `type`: Appling type, such as `Money` or `crm.Account[]` |
| `remove` | `target` |
| `set` | `target`; `property`: a property name as `graph_query` shows it, such as `default`, `condition` or `modifiers`; `value`: Appling source of the value, empty to remove the property |

An example call of `edit`:

```json
{ "operation": { "op": "rename", "target": "sales.Order.total", "name": "amount" } }
```

Edits are release aware: once the workspace has a release, renaming, retyping or removing a released domain element also appends a migration step. See [Edit operations](../reference/edit-operations.md#release-aware-edits).

### Authoring tools

| Tool | Input | Returns |
|---|---|---|
| `language_reference` | `page?` (string) | Without `page`: `{ pages }`, each with `page`, `title` and `description`. With `page`: `{ page, markdown }`, the full text of that page of the [language documentation](../language/overview.md); `{ error }` with the page names for an unknown page |
| `write_model_file` | `path`: a `.appling` path relative to the workspace; `source`: the complete file | `{ ok: true, written }`, or `{ ok: false, errors }` with the errors the file would add. A file is written only when the whole workspace still validates with it, and only inside the project root (the workspace, or its [`root`](../reference/configuration.md#root)) |

In a project that [disables layout support](../reference/configuration.md#layout), `language_reference` has no `layout` page, and `write_model_file` and `edit` refuse a model that adds a layout. `language_reference` serves the pages of this documentation's language section, shipped inside the package, so an assistant that has never seen Appling can learn the syntax before it writes any. `write_model_file` creates new modules, which the edit operations cannot, for example when [deriving a model](#reverse-engineering-skill) from an existing application.

### Library tools

| Tool | Input | Returns |
|---|---|---|
| `library_search` | `query?` (string) | `{ modules }`: the [library](library.md)'s modules, the most used first, each with `name`, `description`, `score`, `latest` and `versions`; with a query only those whose name or description contains it |
| `library_read` | `name` (string: a library module such as `crm`, or `github:owner/repo/path/crm.appling`), `version?` (string: such as `1.2` for the newest `1.2.x`, or a git tag) | `{ name, version, description, files }`, each file with `path` and `content` |
| `library_add` | `name`, `version?` | `{ ok: true, changed, errors }`: the files written into the `models` folder of the project root and the errors of the workspace with them, as `check` reports them. The project owns the files from then on. `{ error }` when the module cannot be fetched or a file exists already |

The server's instructions tell the assistant to search the library before it models a common area from scratch, such as users and log in, a shop or tasks, to propose the module that fits and to add it once you agree. Unlike `write_model_file`, `library_add` writes a module that does not validate yet, such as `crm` without the `auth` module it imports, and returns the errors to resolve with you.

### View tools

| Tool | Input | Returns |
|---|---|---|
| `set_icons` | `icons`: per target the name of a [Lucide](https://lucide.dev/icons) icon, such as `{ "Entity": "database", "sales.Order": "shopping-cart", "~": "cpu" }`. A target is the qualified name of a module or a declaration, a kind (its group and every declaration of that kind without an icon of its own) or `~` for the seed; an empty name removes the icon | `{ icons }`: all icons now set, or `{ error }` naming the unknown targets or icon names |

`set_icons` gives the nodes of the inspector's [model canvas](inspect.md#the-model-canvas) icons. It never changes the model: the icons are kept under `icons` in `.appling/view.json`, and an open inspector shows them the moment the file changes. Every server has the tool, the stdio one too, so it works without a running inspector.

### Registry tools

These three tools work on the [task registry](../codegen/registry.md) (`.appling/tasks.json`) of projects made by `appling generate`. The targets come from the `generate` section of `appling.config.json`, with each `out` folder taken relative to the workspace folder; targets without a registry are ignored.

| Tool | Input | Returns |
|---|---|---|
| `registry_next` | `target?`: output folder of a generate target, default the first one | `{ out, entry }`: the first entry in dependency order whose status is `todo` or `partial`, that has missing work and fewer than three attempts; or `{ done: "No open tasks." }` |
| `registry_update` | `qn` (string), `status` (`done`, `partial` or `todo`), `note?` (string), `target?` | The updated entry. It counts one attempt; `done` clears the missing work; the note is appended; an entry still open after its third attempt gets the note `stopped after 3 attempts` |
| `run_tests` | `target?` | `{ out, passed, output }`: runs the test command the extension recorded in the registry (for example `uv run python manage.py test`) in the project, with the last 4000 characters of its output |

In an [agent session](#agent-sessions), `registry_next` passes over the entries whose element another session of the workspace claimed (or a parent or member of it), claims the element of the entry it returns for the session and adds `claimed: "<qn>"`; the inspector's [task board](inspect.md#the-task-board) shows the task in progress with the session. With nothing left it returns `{ done: "No open tasks that other sessions have not claimed." }`. `registry_update` releases the claim when the entry is `done` or out of attempts.

The entry from `registry_next` carries everything an agent needs: the element's qualified name, kind and layer, the steps and files that produced it, and for each missing task its description with the element's properties and related elements.

### Reference tools

These tools read and write the [code references](references.md) of the workspace, the `@appling <qn> <fingerprint>` markers on the declarations that implement each element, and tell how far the model is implemented.

| Tool | Input | Returns |
|---|---|---|
| `code_references` | `qn?` (string) | `{ references }`. With `qn`: the references of that element and its members. Without: every reference that is not `current`. Each has `qn`, `file`, `start` and `end` (the declaration), `line` (the marker), `fingerprint` and `status` (`current`, `stale` or `orphaned`); a stale one renamed by a migration step has `marked`, the name in its marker |
| `record_code_references` | `qn` (string: an element, or the [sub-anchor](../reference/graph.md#sub-anchors) of a line that is no element, such as `sales.Checkout#step[2]`), `places`: a list of `{ file, line }`, with `file` absolute or relative to the workspace folder and `line` the line a declaration starts on, from 1 | The element's references afterwards. It writes the marker with the element's fingerprint above each declaration, renews a marker the element has there and removes its markers elsewhere; an empty list removes them all. `{ error }` for an unknown element, a missing file, a file outside the git work tree of the workspace and the generated targets, an empty line or a line that starts no declaration |
| `implementation_status` | `module?`: a module or element to narrow to | `{ counts, outstanding, elements }`: the number of elements per [implementation state](implementation.md#implementation-states), how many are new or changed since the last generation, and every element (up to 200) that is not implemented or is outstanding, with `state`, `tasks` and `outstanding` |

### The implement_next_task prompt

The server also registers the MCP prompt `implement_next_task`. It carries the text of the registry skill below, so a client that supports prompts can start the workflow without installing the skill.

## Appling skill and rules

The package ships the instructions that make a coding agent work model first:

| File | Loaded | Says |
|---|---|---|
| `rules/appling.md` | Always, from the agent's instructions | The model is the source of truth; every requirement goes through the model first; a design is a model, not code; the model changes only through the MCP tools; while only the model exists, changes apply without asking; once the code exists, model and code change together in both directions, carried into the code after proposing it, through `appling generate --migrate` or `--sync` where generation covers the change and by hand otherwise; in an agent session the work shows on the canvas |
| `skills/appling/SKILL.md` | When a request is about what the application does | How to find out where the project stands, learn the language with `language_reference`, design a new application layer by layer (proposing entities, fields and relations after the matching schema.org types when the person does not specify them), verify it with `simulate`, generate and release it, carry a change through model and code, explain the application from the model, and the flow it follows after a design or a change unless the project defines its own: apply the change, then propose to generate it, to work through the registry tasks, to fine tune the UI or set up a UI stack for the target (a default and alternatives per stack, researched before installing, styling the shell the model's layouts fix), and to test the result in a browser tool |

Skills load only when the agent decides a request needs them; the rules are always in context and tell the agent to load the skill. [`appling init`](../getting-started/new-project.md) wires both into Claude Code, Codex, OpenCode, Gemini CLI and Antigravity CLI by reference into `node_modules/@appling/ai`, so updating the package updates them. To wire them by hand in Claude Code, import the rules in `CLAUDE.md` and link the skill:

```sh
echo '@node_modules/@appling/ai/rules/appling.md' >> CLAUDE.md
mkdir -p .claude/skills
ln -s ../../node_modules/@appling/ai/skills/appling .claude/skills/appling
```

## Reverse engineering skill

`skills/appling-reverse/SKILL.md` guides an agent from an existing application to an Appling model: learn the language through `language_reference`; survey the application from the outside (who uses it, what they can start, the data model, rules, reads and pages); decide what belongs by how a domain expert would put it: actors are who acts (one per kind of person or organization, one per outside system that calls in, one `System` for everything the application does on its own, never one per session, API key or worker), a use case is one thing an actor starts that decides something for the business, what only supports a decision is folded into its effects or left out, and all persisted data stays; map each to its Appling construct, with rules for access (every policy grants by actor with conditions, nested writes); write one module per file with `write_model_file`, checking after each; mark relevance on everything: `core` for what a domain expert names in a sentence or two, `supporting` for link tables, logs and history, `internal` for what they would never name, such as API keys and job state (see [relevance](../language/relevance.md)); record the code each element describes with `record_code_references`; compare the model's behavior with the code through `simulate`; and report what the model cannot say exactly, with comments that name the source files. The MCP prompt `derive_model` carries the same instructions. Install it like the registry skill, next to the MCP server pointed at the folder for the new model. [Start from an existing project](../getting-started/existing-project.md) walks through it step by step.

## Registry skill

The registry skill lives in the package at `skills/appling-registry/SKILL.md`. It tells an agent to repeat, until `registry_next` reports no open tasks:

1. Call `registry_next` for the next entry.
2. Read the generated files listed in it, `read_source` for the element and `graph_query` for related elements. The model is the specification; the agent does not change it to make the code easier.
3. Implement what is missing in the style of the code around it. For a test body, write the test and remove the skip that points at the entry.
4. Call `run_tests` and fix failures until the related tests pass.
5. Call `record_code_references` with the first line of every declaration that implements the element, so each gets its marker, and now and then check and mark again what `code_references` reports as stale.
6. Call `registry_update` with `done`, or `partial` with a note on what is left and why.

Entries that need a decision only a person can make (credentials, an external system's real behavior, product choices) end as `partial` with the question in the note. Effort follows the [relevance](../language/relevance.md) of the element: `core` declarations are implemented completely with tests for their rules, `peripheral` ones get the simplest correct implementation.

[`appling init`](../getting-started/new-project.md) links it into the skills folder of every agent it connects, together with the other skills of the package. Without `init`, copy the folder into your project's skills folder for Claude Code, next to the MCP server:

```sh
mkdir -p .claude/skills
cp -r node_modules/@appling/ai/skills/appling-registry .claude/skills/
```

Then ask Claude Code to finish the generated project; the skill's description makes it load for requests about the task registry.

## Visual tools

An agent in an [agent session](#agent-sessions) shows you the model on the [inspector](inspect.md)'s canvas while you talk to it in the terminal. Ask for it in words, such as "show me the order lifecycle" or "draw what PlaceOrder does", or ask how a part of the application works, such as "how does observability work": the agent finds the elements with the model tools, calls `visualize` and explains them with `visual_bubble`. The stdio and HTTP servers of `appling-mcp` have no visual tools; they exist only over the inspector server's `/mcp`, where the canvas is.

The canvas never moves on its own: a session's view waits as a chip at the top right of the canvas, under the session's name and colour, until you open it. Then it follows each new view and bubble of that session; **Back to the model** returns to your own pyramid. See [Agent views](inspect.md#agent-views).

### Views

| View | Draws | `focus` takes |
|---|---|---|
| `node` | The [model pyramid](inspect.md#the-model-canvas) with only the focused declarations or modules: the trail through the module to each one, unfolded upwards and downwards. Its level blocks switch the entry level | Any declaration or module |
| `machine` | A flowchart: the states of the machine's field type as boxes, the initial one highlighted and the final ones double framed. The transitions stay hidden until you click a state; then its arrows show where it can go, one per transition, labelled with the action or event that drives it, its guard and the jobs that run it. Click the state again to hide them | Machines |
| `action` | One card: the states it moves between, whether each actor may run it (`yes`, `no` or `depends` on the data, from the [simulator](simulator.md)), its inputs, preconditions, changes, errors and the declarations that use it | Actions |
| `usecase` | A flowchart: the use case with its inputs, then its steps in order, with each error handler and timeout branching off its step to the call it makes | Use cases |
| `event` | One card: the fields, the actions that emit it, the transitions it triggers and the use cases that await it | Events |

Arrows run in straight segments with right angle corners. Click a node, an arrow label, a card title or a row to select the element behind it; the inspector shows it. The view follows the files: an edit from the agent or your editor redraws it.

### One node at a time

The `node` view lets the agent walk you through the model. Each `visualize` with the `node` view adds to the pyramid on screen instead of replacing it: a declaration the pyramid already shows, or one that the drawn ones lead to one step up or down, unfolds where it is; any other one of the entry level gets its own trail through its module. A declaration the pyramid on screen cannot draw switches the entry level to the level of its kind. Another view replaces the pyramid.

### Bubbles

The agent explains what happens at an element with `visual_bubble`. A bubble points at the element, or at one of its members such as a field; when the view draws only the element, the bubble names the member. A code bubble carries a few lines of code that hint how the element is implemented, with the file and line they come from, such as a [code reference](references.md). A bubble whose element the view does not draw shows in the bottom left corner.

The canvas shows one bubble at a time, so none covers another. It grows as large as its text and code need and shows the code in full. Its pointer leads to the element it is about, and that element is selected: highlighted in the view and shown in the inspector. In the pyramid the camera glides to the element only when it or the room for the bubble below it is out of view; in a flowchart or on cards the view scrolls smoothly to it. Back and Next at the bottom of the bubble step through the explanation in the agent's order, with the step number between them. A row of numbered steps above the canvas lists every bubble of the view, named after its title or the element or member it points at, so you can also jump to one. In the pyramid, a bubble whose element belongs to another level switches the entry level to the level of its kind. The first bubble of the session is shown; later ones join the tabs and the step count without moving you away from the bubble you are reading, and Next reaches them. Bubbles stay while the view stays, and through every `node` view that adds to the pyramid; another view clears them.

### Playbooks

To explain how a workflow or a part of the application works, the agent writes a playbook with `visual_playbook`: a title and the ordered steps, each with its own title, a description and the element or member it is about. Ask for it in words, such as "walk me through how an order is placed".

A playbook waits as a chip like every view. Once you open it, the first step plays: its element is selected in the model pyramid with the level of its kind as the entry level, and its description shows in a bubble. The pyramid grows with each step, and the camera moves only when the step's element is out of view. Nothing moves on a timer: read the step, then go on with Next, go back with Back, or pick any step from the list. The list is the row of steps above the canvas. A new playbook replaces the session's view and bubbles.

### Talk about what you see

When you say "this" or "the selected one" in the terminal, the agent reads your selection with `visual_selection`: the element selected in the inspector and, while you look at it, the session's view. To ask a session something about what it shows, open its view and type the question in the field under the view's bar. The question reaches the session's inbox as a message from User; the agent sees that a message waits in the result of its next tool call, reads it with `session_inbox` and answers with `visual_reply`, which shows the answer with the session's view. An agent that waits at its prompt makes no tool call, so tell it in its terminal to read its inbox, or ask it there.

### Progress and changes

- **Progress.** The agent reports each step of a longer task with `visual_status`, such as "Modeling the tasks module" or "Implementing registry task 3 of 12", with its progress when the step has a count. The step shows with the session's view.
- **Changes.** The agent changes the model with `edit`. Every model change, by an agent or anything else that writes the files, is marked live on the canvas against git `HEAD` (followed after each commit, checkout or reset; outside git or before the first commit, against the files on disk at server start) with the session that wrote it. See [Live changes](inspect.md#live-changes).

### Visual tool reference

| Tool | Input | Returns |
|---|---|---|
| `visualize` | `view`: `node`, `machine`, `action`, `usecase` or `event`; `focus`: qualified names; `title?`, `note?` | `{ shown: true }`, or `{ error }` naming the elements the view cannot draw |
| `visual_bubble` | `target`: an element or member; `text`; `code?`; `file?` (relative to the model folder) and `line?` | `{ placed: true }`, or `{ placed: false, reason }` for an unknown element, a missing file, a line without its file or no open inspector |
| `visual_playbook` | `title`; `steps`: each with `title`, `description` and `target` (an element or member) | `{ shown: true, steps }`, or `{ error }` naming the unknown elements |
| `visual_selection` | none | `{ open, qn?, view? }`: whether an inspector is open, the selected element and the session's view while the person looks at it |
| `visual_reply` | `text` | `{ sent: true }`, or `{ sent: false, reason }` when no inspector is open |
| `visual_status` | `text`: the current step; `done?`, `total?`: the progress | `{ shown: true }` |

## Agent sessions

Several coding agents can work on one repo, or on the repos of one workspace, at the same time. Each one runs in an agent session: a terminal with an identity that its MCP connection carries. Through the session tools an agent labels its session with what it is about, keeps its status current, claims the elements and files it works on, sees the other sessions with their claims and messages them. An edit that touches another session's claim still goes through but comes back with a warning.

### Connect an agent

The inspector server of every repo (see [Inspect](inspect.md)) serves the repo's MCP server over Streamable HTTP at `http://127.0.0.1:<port>/mcp`. Every request needs the bearer token of a session; a request without a known token gets `401`. `POST /api/sessions` on that server opens one for an agent you start yourself:

```sh
curl -s -X POST http://127.0.0.1:<port>/api/sessions -d '{"name": "Claude Code"}'
# { "session": { "id": "...", "name": "Claude Code", "status": "working", ... }, "token": "...", "mcp": "http://127.0.0.1:<port>/mcp" }
claude mcp add --transport http appling http://127.0.0.1:<port>/mcp --header "Authorization: Bearer <token>"
```

`DELETE /api/sessions/<id>` ends a session, and its claims and token end with it. `PATCH /api/sessions/<id>` with `{ "label" }` renames it as the user. Every tool call of the connection is attributed to its session: the session records the last tool and when it ran.

The server instructions tell the agent to set the label after reading the first prompt, keep the status current, check the claims of the other sessions before it changes anything, claim what it works on, and settle conflicts by message.

### Session tools

| Tool | Input | Returns |
|---|---|---|
| `session_set_label` | `label`: a few words, such as `Invoice entity and its payment flow` | The session. The tab shows the agent's name until the label is set; the label stays until the agent or the user changes it |
| `session_set_status` | `status`: `working`, `blocked`, `needs-input`, `done` or `failed`; `note?` | The session |
| `session_claim` | `elements?`: qualified names; `files?`: paths, absolute or relative to the repo | `{ claims }`, with `conflicts` and a `warning` when other sessions claimed something that overlaps |
| `session_release` | `elements?`, `files?`; neither releases every claim | `{ claims }` |
| `sessions_list` | none | `{ self, others }`: the sessions of the workspace with label, status, note, repo, claims and last tool call |
| `session_message` | `to`: a session id or label; `text` | `{ sent: true, to }`, or `{ error }` for an unknown or ambiguous session |
| `session_inbox` | none | `{ messages }`: the unread messages of other sessions and of the person (`fromLabel` User: questions typed in the session's view), each with `from`, `fromLabel`, `text` and `at`; reading marks them read |
| `ide_context` | none | What the inspector shows: the session's `tab`, the `repo`, the `activeRepo` and `workspace`, the open `tabs`, the canvas `view`, the `selection` and the agent view it shows (`watching`) |
| `ide_act` | `action`: `focus`, `open`, `highlight` or `reveal`; `elements?`; `file?`, `line?` | `{ ok: true }`, or `{ ok: false, reason }`. `focus` shows the session's terminal (VS Code only), `open` and `reveal` select a node on the canvas (or open a file in the host's editor), `highlight` marks elements on the canvas in the session's colour (an empty list clears them) |

A claim of an element covers its members, and a claim of a member touches its element: `sales.Order` and `sales.Order.status` overlap, `sales.Order` and `sales.OrderFlow` do not. Element claims count within one repo, file claims across the workspace.

When another session claimed what a tool call touches, `edit` and `write_model_file` return `conflicts` (`session`, `label`, `claimed`, `touched`) and a `warning`. The edit target, the parent of an `add`, and every file the edit changed count. Every tool result also carries `messages` while messages wait unread.

### Visual tools on the canvas

Over the inspector server's `/mcp`, every session also gets the [visual tools](#visual-tools), which draw on the repo's canvas.

Every file a session's tool call writes is attributed to the session in the inspector's [live changes](inspect.md#live-changes), which mark every change to the model, by a session or by anything else that writes the files.

### Where sessions live

The sessions sit in a session store that the inspector servers of a workspace share. An app that starts the servers (`startInspectProcess` with `sessions`) holds one store and serves it to every project's inspector server child over the child's IPC channel (`--shared-sessions`), so sessions of different projects see each other and keep their claims while a server restarts. A session belongs to a workspace and works in one repo; it sees the sessions of its workspace, or of its repo when it has none. An inspector server started on its own, as by the VS Code extension, keeps a store of its own.

The inspector server pushes every change of the sessions over its `/events` websocket as `{ type: "sessions", sessions }`, and every `ide_act` except `focus` as `{ type: "act", session, color, action, ... }`. The inspector client reports what it shows (`{ type: "context", selection, view, watching }`) on the same socket, which `ide_context` returns, and draws the claimed and highlighted elements of its repo's sessions with a ring in the session's colour.

