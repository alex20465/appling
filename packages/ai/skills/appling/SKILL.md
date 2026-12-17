---
name: appling
description: Design, build and change an application through its Appling model with the appling MCP server. Use for every request about what the application does or should do, such as designing a new app ("I want a todo app"), adding a feature, a change request, a bug in behavior, or explaining how a part works, and before generating or changing code in an Appling project.
---

# Building an application with Appling

An Appling project describes the application in `.appling` files: five layers (domain, behavior, application, interfaces, experience) plus modules, roles, actors and tenants. The model is the specification and the code follows it. You work on the model through the appling MCP server and on the code through `appling generate`, the task registry and your normal tools.

## 1. Orient yourself

Before you answer or change anything, find out where the project stands:

| Look at | Tells you |
|---|---|
| `check` | Whether the model is valid. Fix errors before anything else |
| `graph_query` with `kind: "Module"` | The modules that exist; an empty starter module means a new application |
| `appling.config.json` | The stack: each `generate` target names an extension (`@appling/codegen-django`, `-ash`, `-go`, `-rust`) and an `out` folder |
| `<out>/.appling/tasks.json` | The application was generated: model and code now change together |
| `@appling <qn> <fingerprint>` comments, `code_references` | Code that implements model elements: the declaration each marker belongs to |
| Application code without a model | Derive the model first with the `appling-reverse` skill |

## 2. Learn the language

Appling is a new language, so never write it from memory. Call `language_reference` without a page for the list, read `overview` first, then the page of each layer before you write it (`domain`, `behavior`, `application`, `interfaces`, `experience`, `layout`, `access`, `expressions`, `modules`, `relevance`, `descriptions`).

## 3. Design a new application

A request such as "I want to design a todo app" is a modeling task. The draft is the model, not code.

1. When the visual tools are there (an Appling agent session), report the start with `visual_status`, such as "Designing the todo app", and each following step the same way, with done and total when you know them.
2. Ask the person only what the business decides: who uses the application, what they need to do, which rules must always hold. Decide the modeling yourself.
   - When the person does not specify an entity's fields or relations, propose them aligned on the matching [schema.org](https://schema.org/) types by default: take the type's name, its properties as fields and its references to other types as relations, such as `Person` with `givenName`, `familyName` and `email`, or `Order` with `orderDate`, `orderStatus` and a `customer`. Keep only what the application needs, and let what the person does specify take precedence.
3. Split the application into modules by bounded context, such as `tasks` and `accounts`.
4. Write each module with `write_model_file`, in layer order: enums, value types and entities; then actions, state machines, events and jobs; then queries, projections and use cases; then interfaces and pages. Frame the pages with a `layout` (page `layout`): one layout for every page of the application, with its navigations in an area such as the menu beside the page, so the frame stays the same from page to page; a child layout (`in`) only where some pages need tabs, a drawer or a modal of their own. Give a navigation item an `icon` when its area shows only icons. Add roles, actors and policies for every action and query someone runs. Give every module, page, navigation, use case, entity and actor a `title` in the words of the business, such as "Issue an invoice". Add a `describe` text only where the structure leaves something unclear, such as the vendor call behind an external operation or the format of a value; never restate what names, types and effects already say. Add `does` only to an event, action, machine or job, for work its code has to do that the model cannot state.
5. Call `check` after each file and fix every error before you go on.
6. Show each module as you finish it. The canvas already marks every declaration you add; draw a machine with the `machine` view of `visualize` and explain the decisions with `visual_bubble`.
7. Verify the behavior with `simulate`: every state reachable (`reach`), the right actors allowed (`actors`), no invariant at risk (`risks`), and an action on a sample record (`run`).
8. Mark what the business runs on as `core` (page `relevance`).

While only the model exists, apply model changes directly, without asking first.

## 4. Generate the application

When the model covers what the person wants, there is no generated project yet and the person agreed (see the flow in section 6):

1. Make sure `appling.config.json` has a `generate` target for the stack. Install the extension (`@appling/codegen-<stack>`) if it is missing.
2. Run `npx appling generate --plan` and read which elements become `todo` or `partial`.
3. Run `npx appling generate`, then `npx appling release 0.1.0`, so later renames, type changes and removals become migration steps.
4. Finish the open work with the `appling-registry` skill: one registry task at a time until the tests pass, each reported with `visual_status` (`done` and `total` from the registry).

## 5. Change an existing application

Every feature, change request or behavior bug starts in the model:

1. Find the elements involved with `graph_query`, `read_source` and `code_references`.
2. Change the model with `edit` (`add`, `rename`, `retype`, `remove`, `set`), one operation at a time. A rejected edit comes back with the errors to fix. Use `write_model_file` only for a new module.
3. Check the change with `check` and `simulate`. The canvas marks the changed declarations and lists the change with its text differences; show related views with `visualize`.
4. Once the person agreed, carry the change into the code (section 6):
   - When code generation covers it, run `npx appling generate --migrate` for renames, type changes and removals, or `npx appling generate --sync` for everything else, then work through the new registry tasks with the `appling-registry` skill.
   - When it does not (code that was not generated, or a target without that element), change the code by hand and mark its declarations with `record_code_references`.
5. Run the tests.

The direction also runs the other way: when you or the person change behavior in the code, change the model to match, so the model never says something the code does not do.

## 6. The flow after a design or a change

Unless the person or the project's agent instructions (`CLAUDE.md`, `AGENTS.md` and the like) define their own flow for Appling, follow this one after you design a new application or change one. Do the first step directly; propose each later step and go on only when the person agrees. Sections 3 to 5 say how each step is done.

1. Apply the change to the model and `check` it.
2. Propose to generate it: `npx appling generate` for a new application, `--migrate` or `--sync` for a change.
3. Propose to work through the new registry tasks with the `appling-registry` skill.
4. Propose the UI: fine tune the generated UI, or set up a UI stack (below).
5. Test the result: run the generated tests, then open the application in a browser tool you have (a Playwright or Chrome MCP server, or the stack's own browser tests) and walk the pages of the change as the actors who use them. Report what fails. Without a browser tool, say so and list what to check by hand.

### The UI stack

The model's layouts fix the shell: its areas, which navigation stands where, the main grid, drawers, modals and what changes per screen size. The UI styles that shell and never invents another structure. When the person wants a different shell, change the layout in the model first and generate again.

Once the generated code is finished and its tests pass, ask whether to continue with the UI. Offer the default of the target's stack, its alternatives, or a UI stack the person specifies:

| Stack | Default | Alternatives |
|---|---|---|
| Django | Tailwind v4 and daisyUI through django-tailwind-cli, django-cotton components, django-htmx | Oat, which needs no build; crispy forms with Bootstrap 5 for applications full of forms |
| Phoenix (Ash) | The Tailwind and daisyUI that Phoenix ships, with daisyUI's drawer, modal and tabs | Petal Components; SaladUI |
| Go | The standard library mux, templ, shadcn-templ, htmx | `html/template` with Oat and htmx; gomponents |
| Rust (Loco) | The Tera views Loco renders, htmx and daisyUI loaded from `assets/static/` | Oat, which needs no build; MiniJinja |

For Go the pages are registry tasks, so the UI stack is how you implement them. Before you install anything, research the chosen libraries on the web: the current version, whether they are maintained, the license and how they install without a Node build. Prefer light, minimal libraries that are easy to theme, and tell the person what you found. Then apply them to the generated templates (the base and layout templates, the page template, the markup of lists, details and forms), keep the generated structure and its `@appling` markers, and keep the tests passing.

## 7. Explain how something works

Answer from the model, not from the code: find the elements with `graph_query`, read them with `read_source`, ask `simulate` about behavior. Show them with `visualize`, or walk through a workflow with a `visual_playbook` of its steps. Read the code only for how something is implemented, and say so when code and model disagree.
