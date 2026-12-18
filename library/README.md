# Appling library

Prebuilt, open source Appling modules to start an application from. `appling init --with auth,crm` and `appling add crm` copy a module into a project, which owns it from then on; the `library_search`, `library_read` and `library_add` tools of `appling-mcp` do the same for a coding agent. The registry at https://appling.tools/library serves this folder from the `main` branch.

| Module | Contents |
|---|---|
| `auth` | Users who sign up or are invited, log in and can be suspended; the `Admin` and `Member` roles the other modules grant to |
| `crm` | Companies, contacts and leads in a sales pipeline |
| `shop` | A product catalog, carts and checkout into orders |
| `tickets` | Issues on a project board, worked in sprints (scrum) or with a limit on work in progress (kanban) |
| `todo` | Projects with tasks that members assign and complete |

## Layout

```
library/
  scores.json              estimated usage per module: appling init lists the modules by it
  catalog.json             category and tags per module: the registry filters and searches by them
  <module>/<version>/      one folder per released version, such as crm/0.1.0
    <module>.appling       the module: module <module> { ... }
```

- One entry is one module, its folder named like the module.
- A version folder is `<major>.<minor>.<patch>` and never changes once it is on `main`: a change is a new version folder.
- The `//` comment above `module` is the module's description in the registry, `appling init` and the MCP tools.
- Modules import each other through their exports, such as `auth.User`. A module is checked together with the newest version of every other module.

## Contributing

Open a pull request with a new module or a new version folder. Before you do:

```sh
pnpm build
node scripts/ci/library-check.mjs        # the layout and every version, validated with the newest other modules
node packages/cli/out/main.js fmt library  # canonical form; CI fails when it changes a file
```
