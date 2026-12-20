# @appling/lang

The Appling language: grammar, parser, scoping, validation and canonical printer, built on [Langium](https://langium.org).

Appling describes a business or web application as one validated model. The text is the canonical form, every element is identified by its qualified name, and each concept is defined once in the layer that owns it.

For the command line tool, see [`@appling/cli`](https://www.npmjs.com/package/@appling/cli).

The full language documentation lives at [appling.tools/docs](https://www.appling.tools/docs/language/overview/), from [`docs/language`](https://github.com/alex20465/appling/tree/main/docs/language) of the [repository](https://github.com/alex20465/appling).

## Example

```
module sales {
  export Order, OrderSummary

  role Clerk

  enum OrderStatus {
    draft
    placed
  }

  entity Order {
    reference: String unique
    status: OrderStatus state default draft
    policy read { actor.is(Clerk) }
  }

  action PlaceOrder on Order {
    requires { reference != "" } else MissingReference
    errors MissingReference
  }

  machine OrderFlow on Order.status {
    transition draft -> placed via PlaceOrder
  }

  projection OrderSummary from Order {
    reference
    status
  }
}
```

## Language overview

| Layer | Declarations |
|---|---|
| Cross cutting | `module`, `export`, `role`, `actor`, `tenant`, `migration` |
| L1 Domain | `enum`, `value`, `entity` (or `entity link` for a secondary entity such as a join record) with fields, `invariant`, `policy` |
| L2 Behavior | `event`, `action`, `machine`, `job` |
| L3 Application | `query`, `projection`, `external` (with `op`, `setting` and `secret` keys), `usecase` |
| L4 Interfaces | `interface <protocol>` with endpoints; `auth <scheme> from <External>` and `interface webhook <Name> from <External>` name the vendor |
| L5 Experience | `page` with `list`, `detail`, `form`; `navigation`, `flow`, `messages` |
| Outside the layers | `scenario` with `given`, `as`, `when`, `then`: an example of behavior that may reference anything its module sees |
| Outside the layers | `layout` with `area` (a role, `drawer`, `modal` or `tabs`, `grid`), `arrange`, `show`, `place` and `when narrow`, `medium` or `wide`: how pages are arranged, named by nothing |

A scenario gives rows, an actor and one call to an action or a use case, and says how it ends:

```
scenario ClerkCancelsDraft {
  given {
    acme = create crm.Account { name = "Acme" }
    order = create Order { reference = "A-1", customer = acme }
  }
  as crm.Clerk
  when Cancel(order, "changed mind")
  then {
    order.status == cancelled
  }
}
```

`then fails <Error>` expects a declared error, `then fails` any error, `then refused` a refusal by a policy; checks are Bool expressions over the rows and `emitted <Event> { field = value }`. `appling check` runs the scenarios in the simulator of `@appling/model`.

A module or declaration may state its tier, how much it matters to the business, before its opening brace: `core`, `supporting`, `peripheral` or `internal` (`entity Quote core { ... }`, `module observability peripheral { ... }`). A module's tier applies to its members unless they state their own.

Every named element may carry a `title`, its name for people, before `describe`: `page Integrations route "/integrations" title "Integrations" { ... }`; the canvas and the inspector show it instead of the qualified name. Where the structure leaves something unclear, an element may add a plain text note with the optional `describe` clause, like a doc block in code, after its head and before its body, or at the end without one: `entity Account describe "Mirrors the Clerk user" { ... }`, `op BanUser (id: String) describe "..."`. A top level declaration may also say with the annotation of its level, after `describe`, what its code has to do beyond the model: `holds` on `enum`, `value`, `entity`; `does` on `event`, `action`, `machine`, `job`; `handles` on `query`, `projection`, `external`, `usecase`; `serves` on `interface`; `shows` on `page`, `navigation`, `flow`, `messages`: `action Ban on Account does "Signs the user out of every device" { ... }`. An annotation on another kind is a syntax error. A text block `"""..."""` spans lines; its common indentation is stripped and `fmt` re indents it with its block. `@Name` inside the text names an element like a qualified name.

Expressions inside `{ ... }` use a subset of [CEL](https://cel.dev): `&&`, `||`, `!`, comparisons, `in`, arithmetic, member access, calls and list literals.

Expressions are typed. Names resolve against their position: the fields of the entity (and `this`) in invariants, entity policies, defaults and derived fields, plus the inputs inside actions, the machine's entity in guards, the query entity and the query's inputs in `where`, the source in projections, the parameters in use cases. Everywhere, `actor` is the current actor, `now` is the current DateTime and `tenant` is the entity of the single declared tenant. A bare enum value such as `draft` takes its type from the other side of a comparison or from the field it is assigned to, and wins over a field of the same name there; `Status.draft` names it with its enum.

| Builtin | Type |
|---|---|
| `duration(String)` | Duration |
| `sum(list)`, `min(list)`, `max(list)` | the item type, numbers or Duration |
| `size(x)`, `x.size()` | Int, for lists and strings |
| `has(x)` | Bool |
| `list.map(x, expr)` | a list of the expression type |
| `list.filter(x, cond)`, `list.exists(x, cond)`, `list.all(x, cond)` | the list, Bool, Bool |
| `s.contains(t)`, `s.startsWith(t)`, `s.endsWith(t)`, `s.matches(t)` | Bool |
| `actor.is(Role or Actor)` | Bool; true when the actor carries the role and the role's condition holds |

Actors declare the fields that expressions read from `actor`, or bind to the entity that stores them with `is`. A role may hold a condition that reads only `actor`, `tenant` and `now`:

```
role Operator { actor.active }
actor human Employee is User roles Operator
actor human Shopper roles Customer {
  account: crm.Account
}
```

`actor.account` is valid when at least one actor declares `account`, itself or through its entity; it is optional when some actors do not. When actors declare it with different types, it has their union (`Customer | Vendor`), which fits wherever one of the types does.

### Rules

- The keyword decides the layer. References follow the layer order: lower layers never reference higher ones, and interfaces and pages never reference each other.
- Interfaces and pages reach entity data only through projections.
- A query's `input { ... }` names may not hide fields of its entity. A query endpoint takes the inputs from the request: every `{name}` in its path names an input, and the inputs have types a URL can carry (no value types, no `File`).
- The declarations of a module have distinct names, whatever their kinds, since an element is identified by its qualified name.
- Other modules can only reference what a module lists in `export`, by its module path such as `crm.Account`. Export names are references to the module's members, so rename and find references cover them.
- Only a `machine` changes a `state` field, and each state field has at most one machine.
- A `sensitive` field is a stored `String` or `Text` field of an entity without `unique` or `state`. It needs a `policy read fields` of its own, and no expression or sort reads it, since generators store it encrypted.
- Action effects `set` fields, `create` records (`as name` for later effects), `emit` events, loop with `for x in <collection relationship>`, change a related record with `update <path> { set ... }` and delete with `delete self` or `delete <path>`; a path starts at a field, a loop variable or an `as` name and leads to one record.
- A use case names who starts it with `by <actor or role>`, which is also its permission; a workspace has at most one `system` actor.
- Expressions must type check: conditions are Bool, values fit the field they are assigned to, `null` only fits optional fields, and calls in use cases pass the right number and types of arguments (an action on an entity takes the entity first, then its inputs; a query takes its inputs).
- `migration` steps target elements by their path inside the module, as it was before the step: `rename Order.code -> reference`, `retype Order.total: Decimal -> Money`, `remove Order.legacy`. Renamed and retyped elements must exist, removed ones must not.
- `@Name` in a `describe` text or an annotation must name a visible element and follow the layer order, except in a module's own description.
- A layout names each area once and has one `main` area, changes each screen size once and only areas it has, arranges the areas beside each other in rows of equal length with every area a rectangle and no drawer or modal among them, shares no page with another layout, shows a page in one area, and places the components of its own pages in their order and kind on 1 to the columns of their area or in an area.
- A scenario binds each given name once, names an actor or a role some actor holds after `as` (actor fields only after an actor), calls an action or a use case (directly or through an endpoint of the interface, with the target's arguments), and `fails` only with an error of what it calls.

## API

```ts
import { URI } from 'langium';
import { NodeFileSystem } from 'langium/node';
import { createApplingServices, print, type Model } from '@appling/lang';

const { shared } = createApplingServices(NodeFileSystem);
const document = await shared.workspace.LangiumDocuments.getOrCreateDocument(URI.file('/path/to/sales.appling'));
await shared.workspace.DocumentBuilder.build([document], { validation: true });

console.log(document.diagnostics);
const model = document.parseResult.value as Model;
const canonical = print(model);
```

| Export | Purpose |
|---|---|
| `createApplingServices(context)` | Creates the Langium services with Appling scoping and validation |
| `print(root)` | Prints a parsed model in canonical form |
| `printRange(node)` | The canonical text of one node in its document, with the gaps around it: `{ start, end, text }` |
| `buildSources(sources)` | Builds in memory sources keyed by URI as one validated workspace |
| `errorsOf(workspace)` | The error messages of a built workspace |
| `modulePath(module)` | The dotted path of a module, such as `a.b` |
| `LAYER_OF` | The layer of every top level declaration type |
| `mayReference(from, to)` | Whether a declaration of kind `from` may reference one of kind `to`; also at `@appling/lang/layers`, without langium |
| `ANNOTATIONS`, `annotationOf(node)` | The annotation keyword of each layer, and a graph node's annotation (`{ keyword, text }`) from its `layer` and `props`; also at `@appling/lang/layers` |
| `scenarioTarget(step)`, `scenarioErrors(step)`, `scenarioPersona(step)`, `scenarioActor(step, actors)` | For a scenario (its first step) or a `ScenarioStep`: what its `when` runs, the errors it may fail with, and the actor or role and the actor it runs as (its own `as`, else the step's before it) |
| `layoutPages(layout)`, `LayoutAreas`, `DEFAULT_COLUMNS` | The pages a layout arranges by its `for` or its module, how a layout (and one of its sizes) reads its areas with the ones of the layouts it is in (`role`, `shown`, `floats`, `columns`, `main`, `parent`, `arrangement`), and the columns of an area without `grid` |
| `ExpressionTyper` | Types expressions (`checkModel(model)`) and records `types`, `targets` (the element each name in an expression stands for) and `problems` |
| `show(type)`, `typeOfRef(ref)` | The display name of a type, and the type a `TypeRef` declares |
| `ApplingScopeProvider` | The scope provider; `lookup(container, type, name)` resolves a dotted name as a reference would, `lookupElement(container, name)` an element of any kind |
| `doesNames(node)`, `doesTargets(node, services)` | The `@Name` occurrences of a node's `describe` and annotation texts with the text they stand in (`property`) and their document offsets, and with the element each names |
| `textBlockValue(raw)`, `printTextBlock(raw, indent, outer)` | The value of a `"""` text block, and its canonical spelling |
| AST types and guards | `Model`, `Entity`, `isEntity` and the rest of the generated AST |

When you use the API directly, also install `langium` for `URI` and `NodeFileSystem`.

## Language server

`appling-language-server --stdio` starts a language server for any LSP client: diagnostics, completion, go to definition, references, rename, document symbols, workspace symbols (every element by qualified name), hover (kind, qualified name, layer and doc comment) and formatting into the canonical form.

To embed it, for example over a websocket:

```ts
import { startLanguageServer } from 'langium/lsp';
import { NodeFileSystem } from 'langium/node';
import { createApplingLspServices } from '@appling/lang/lsp';

startLanguageServer(createApplingLspServices({ connection, ...NodeFileSystem }).shared);
```

| Export of `@appling/lang/lsp` | Purpose |
|---|---|
| `createApplingLspServices(context)` | The Appling services with Langium's LSP services; `realPath` in the context keeps one document per file across symlinked paths |
| `ApplingFormatter`, `ApplingHoverProvider`, `ApplingWorkspaceSymbolProvider`, `ApplingLspModule`, `ApplingDocumentUpdateHandler` | The Appling specific LSP services |

## License

MIT
