---
title: Library
description: Prebuilt, open source Appling modules such as auth, crm, shop, tickets and todo to start an application from, added with appling init, appling add or the MCP tools.
---

The library is a collection of prebuilt, open source Appling modules for the parts most applications model again and again: users and log in, customers and leads, a shop, tickets, tasks. You pick modules, they are copied into your project and validated with the rest of the model, and from then on they are yours: there is no link back to the library, you change them like any other module. Adding a module writes the model only; code comes from `appling generate` as usual.

| Module | Contents |
|---|---|
| `auth` | Users who sign up or are invited, log in and can be suspended; the `Admin` and `Member` roles the other modules grant to |
| `crm` | Companies, contacts and leads in a sales pipeline |
| `shop` | A product catalog, carts and checkout into orders |
| `tickets` | Issues on a project board, worked in sprints (scrum) or with a limit on work in progress (kanban) |
| `todo` | Projects with tasks that members assign and complete |

The modules meet in `auth`: the others reference its exports, such as `auth.User` and `auth.Member`, so add `auth` with them.

## Adding modules

Start a new project with modules:

```sh
appling init shop --with auth,shop
```

Without `--with`, [init](cli.md#init) lists the modules, the most used first, and asks which to start with. Add a module to an existing project with [add](cli.md#add):

```sh
appling add crm
appling add crm@0.1
```

A module lands in the `models` folder of the project root, and the model is checked with it. You pick the modules: nothing adds the modules a module imports, and a module that clashes with your own declarations still lands. The check then reports the errors, which you or your agent resolve.

In a coding agent, the MCP server's [library tools](ai.md#library-tools) do the same: the agent searches the library before it models a common area from scratch, proposes the module that fits and adds it once you agree.

## Versions

Every module is versioned. `crm` names the latest version, `crm@1.2` the newest `1.2.x` and `crm@1.2.0` exactly that one.

## Modules from GitHub

Any `.appling` file of a public GitHub repository is a module too, named by its path:

```sh
appling add github:owner/repo/models/billing.appling
appling add github:owner/repo/models/billing.appling@v1.0.0
```

Its versions are the repository's git tags: without one, the newest semantic version tag, else the default branch.

## The registry

The registry at `https://appling.tools/library` serves the library from the [`library` folder](https://github.com/alex20465/appling/tree/main/library) of the Appling repository and the GitHub files by their path. It answers:

| Request | Answer |
|---|---|
| `GET /library/api/modules?q=<text>` | `{ modules }`: every module with `name`, `description`, `score`, `latest` and `versions`, the most used first; with `q` only those whose name or description contains it |
| `GET /library/api/modules/<name>?version=<version>` | `{ name, version, description, files }`, each file with `path` and `content`; `<name>` is a module or `github:owner/repo/path.appling` |
| `/library/mcp` | An MCP server over Streamable HTTP with the tools `search_modules` and `read_module`, for MCP clients outside a project |

`APPLING_LIBRARY` points the CLI and the MCP server to another registry. Without it, a CLI that runs from a checkout of the Appling repository first looks for the library service running locally at `http://127.0.0.1:8080/library` and uses it when it answers.

## Contributing a module

A module is one folder in `library/` of the Appling repository, with one folder per version:

```
library/
  scores.json            the estimated usage per module, which orders the list
  crm/
    0.1.0/
      crm.appling        module crm { ... }
```

- The folder has the module's name, and the file declares that module.
- A version folder is `<major>.<minor>.<patch>` and never changes once it is released: a change is a new version folder.
- The `//` comment above `module` is the module's description.
- Every version must validate together with the newest version of every other module, and be in canonical form (`appling fmt`).

Open a pull request; the registry picks the module up once it is on `main`. The [library README](https://github.com/alex20465/appling/tree/main/library) lists the commands that check a module before you open it.
