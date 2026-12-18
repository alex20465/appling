---
title: Semantic graph
description: "The JSON that appling graph prints: nodes, edges and module dependencies, with every field, node kind and edge kind."
---

The semantic graph is the model as data. Every element becomes a node identified by its qualified name, every reference becomes an edge, and module dependencies are computed from the edges. The inspector draws it, the AI tools query it, code generation extensions read it and releases store it. `appling graph` prints it as JSON; in code, `buildGraph` from `@appling/model` builds it (see [API](api.md)).

## Example

This model has two modules, a cross module reference and an invariant:

```appling graph
module crm {
  export Account

  entity Account {
    name: String
  }
}

module sales {
  enum OrderStatus {
    draft
    placed
  }

  entity Order {
    customer: crm.Account
    status: OrderStatus state default draft
    total: Money

    invariant "total never negative" { total >= 0 }
  }
}
```

`appling graph` prints 12 nodes, 14 edges and one dependency. An excerpt:

```json
{
  "nodes": [
    {
      "qn": "sales",
      "kind": "Module",
      "layer": "cross",
      "level": "out",
      "module": "",
      "props": {},
      "data": {}
    },
    {
      "qn": "sales.Order",
      "kind": "Entity",
      "layer": "domain",
      "level": "medium",
      "module": "sales",
      "props": {},
      "data": {}
    },
    {
      "qn": "sales.Order.status",
      "kind": "Field",
      "layer": "domain",
      "level": "in",
      "module": "sales",
      "props": {
        "type": "OrderStatus",
        "modifiers": ["state"],
        "default": "draft"
      },
      "data": {
        "type": { "$type": "TypeRef", "decl": "sales.OrderStatus" },
        "modifiers": ["state"],
        "default": {
          "$type": "NameExpr",
          "name": "draft",
          "type": "OrderStatus",
          "target": "sales.OrderStatus.draft"
        }
      }
    },
    {
      "qn": "sales.Order.invariant[\"total never negative\"]",
      "kind": "Invariant",
      "layer": "domain",
      "level": "in",
      "module": "sales",
      "props": {
        "label": "total never negative",
        "condition": "total >= 0"
      },
      "data": {
        "label": "total never negative",
        "condition": {
          "$type": "BinaryExpr",
          "left": { "$type": "NameExpr", "name": "total", "type": "Money", "target": "sales.Order.total" },
          "op": ">=",
          "right": { "$type": "NumberExpr", "value": 0, "type": "Int" },
          "type": "Bool"
        }
      }
    }
  ],
  "edges": [
    { "from": "sales", "to": "sales.Order", "kind": "contains" },
    { "from": "sales.Order", "to": "sales.Order.status", "kind": "contains" },
    { "from": "sales.Order.customer", "to": "crm.Account", "kind": "type" },
    { "from": "sales.Order.status", "to": "sales.OrderStatus", "kind": "type" },
    { "from": "sales.Order.status", "to": "sales.OrderStatus.draft", "kind": "uses" },
    { "from": "sales.Order.invariant[\"total never negative\"]", "to": "sales.Order.total", "kind": "uses" }
  ],
  "dependencies": [
    { "from": "sales", "to": "crm", "count": 1 }
  ]
}
```

## Top level

| Key | Content |
|---|---|
| `nodes` | Every element, in document order (files in the order they were loaded, each element before its members) |
| `edges` | For each element in node order its `contains` edges and references, then all `uses` edges; each edge appears once |
| `anchors` | The [sub-anchors](#sub-anchors) of declaring lines that are no elements, in document order; absent when the model has none |
| `dependencies` | Module to module dependencies. Only `appling graph` adds this key; releases and `buildGraph` hold `nodes` and `edges` only |

## Sub-anchors

Some lines declare something without being an element: the steps of a use case and their error handlers, the `requires` of an action, the components of a page, navigation items and messages. They fold into their element's `props`, so they are no nodes, but each has a stable address in `anchors`, so it can carry a [code reference](../tools/references.md), an implementation state and a gutter mark of its own:

| Line | Address |
|---|---|
| A use case step (`step` or `await`), counted from 1 | `sales.Checkout#step[2]` |
| The handler of a step for an error | `sales.Checkout#step[2].on[Declined]` |
| A `requires` of an action, counted from 1 | `sales.PlaceOrder#requires[1]` |
| A page component (`list`, `detail`, `form`), counted from 1 | `sales.Orders#component[1]` |
| A navigation item by its label; nested items by the path of labels | `sales.Main#item[Orders/Open]` |
| A message by its key | `sales.en#message[order.placed]` |

A second sibling with the same label or key gets `#2` after it. Each entry holds the `address`, its `owner` element and its `kind` (`step`, `on`, `requires`, `component`, `item` or `message`):

```json
"anchors": [
  { "address": "sales.Checkout#step[1]", "owner": "sales.Checkout", "kind": "step" }
]
```

Steps, `requires` and components are addressed by position, so inserting one above moves the addresses of the ones below; a reference recorded on a moved address then points at another line and shows as `orphaned` once the address is gone.

## Nodes

| Field | Meaning |
|---|---|
| `qn` | The qualified name: the module path, then the names down to the element, such as `sales.Order.status`. Nested modules give `a.b.X` |
| `kind` | The AST type, such as `Entity`, `Field` or `Transition` |
| `layer` | `cross`, `domain`, `behavior`, `application`, `interface` or `experience` |
| `level` | The zoom level the element belongs to: `out`, `medium` or `in` |
| `module` | The qualified name of the module that owns the element; for a module, its parent module, or `""` at the top |
| `props` | Properties for display |
| `data` | The same properties for tools |

### Layer

A module is `cross`. A top level declaration gets the layer of its keyword:

| Layer | Kinds |
|---|---|
| `cross` | `Module`, `Role`, `Actor`, `Tenant`, `Migration`, `Scenario`, `Layout` |
| `domain` | `Enum`, `ValueType`, `Entity` |
| `behavior` | `Event`, `Action`, `Machine`, `Job` |
| `application` | `Query`, `Projection`, `External`, `UseCase` |
| `interface` | `Interface` |
| `experience` | `Page`, `Navigation`, `Flow`, `Messages` |

A nested element takes the layer of the declaration that contains it: a field of an entity is `domain`, a parameter of an action is `behavior`.

### Level

| Level | Nodes |
|---|---|
| `out` | Modules and use cases |
| `medium` | Every other top level declaration |
| `in` | Nested elements, such as fields, enum values, transitions and endpoints |

### props and data

Both hold the element's own properties, without its name and without the elements nested in it (those are nodes of their own, linked by `contains`). Properties that are empty, `false` or missing are left out.

| | `props` | `data` |
|---|---|---|
| Purpose | Display, such as the inspector | Tools, such as code generation extensions and AI |
| Scalars (`label`, `modifiers`, `kind`, `verb`, `path`, the [`title`, `describe` and annotation](../language/descriptions.md) texts such as `does` or `holds`, and `link: true` on a [link entity](../language/domain.md#link-entities)) | As they are | As they are |
| Nested parts that are not elements (types, expressions, preconditions, steps, sorts) | Canonical source text, such as `"total >= 0"` | Objects with `$type` and their own properties |
| References | Left out, they become edges | The qualified name of the target, or `null` when it does not resolve |
| Expressions | Source text | [ExprData](#exprdata) with the computed `type` and, for names, the `target` |

An enum value named with its enum (`Scope.operator`) appears in `data` as the bare value would, `{ "$type": "NameExpr", "name": "operator", "type": "Scope", "target": "m.Scope.operator" }`, so tools handle both spellings alike.

The `data` of an `update` or `delete` effect also has `entity`, the qualified name of the entity of the record it changes, which its relationship path does not name: `{ "target": { "$type": "MemberExpr", ... }, "entity": "shop.Product" }`, and `{ "self": true, "entity": "shop.Cart" }` for `delete self`. A loop variable or an `as` name in an expression has no `target`.

So an action's precondition shows as `"requires { lines.size() > 0 } else EmptyOrder"` in `props` and as `{ "$type": "Precondition", "condition": { ... }, "error": "sales.PlaceOrder.EmptyOrder" }` in `data`.

## Node kinds

Only some AST types become nodes. All other AST nodes fold into the `props` and `data` of the nearest element that contains them, and their references become edges of that element.

Named elements:

| Kind | Declared by |
|---|---|
| `Module` | `module` |
| `Role`, `Actor`, `Tenant` | `role`, `actor`, `tenant` |
| `Enum`, `EnumLiteral` | `enum` and its values |
| `ValueType` | `value` |
| `Entity`, `Field` | `entity` and the fields of entities, value types, events and actors |
| `Event` | `event` |
| `Action`, `Param`, `ErrorDecl` | `action`, its inputs (and the inputs of queries, the parameters of use cases and external operations), and declared errors |
| `Machine`, `Job` | `machine`, `job` |
| `Query` | `query` |
| `Projection`, `ProjectionField` | `projection` and its fields |
| `External`, `ExternalKey`, `ExternalOperation` | `external`, its `setting` and `secret` keys (`props.kind` is `setting` or `secret`) and its `op` |
| `UseCase` | `usecase` |
| `Interface` | `interface` |
| `Page`, `Navigation`, `Flow`, `Messages` | `page`, `navigation`, `flow`, `messages` |
| `Migration` | `migration` |
| `Scenario` | [`scenario`](../language/scenarios.md); its given rows (`Fixture`), actor (`ScenarioActor`), call (`Call`) and checks (`Expectation`, `Emitted`) fold into its `data`, with `fails`, `error` and `refused` for the other forms of `then`; that is its first step, a journey's further steps (`ScenarioStep`) are in `steps`, in `data` and in `props` alike, each with the same keys |
| `Layout` | [`layout`](../language/layout.md); its areas (`Area` with `name`, `role`, `shown`, `edge`, `columns`, `icons`, `items`, the `areas` in it and their `arrangements`), its `arrangements` (`Arrangement` with `rows`, each a string of `cells`), placements (`Placement` with the `page` and its `parts`, each a `kind` and a `span` or an `area`), `shows` (`Show` with `pages` and the `area`) and sizes (`LayoutVariant` with `size`, `areas` and `arrangements`) fold into its `data`; edges `pages` and `page` lead to its pages, `navigation` to the navigations of its areas |

Unnamed elements, which get a key instead of a name:

| Kind | Key | Example |
|---|---|---|
| `Invariant` | `invariant[<label as JSON string>]` | `sales.Order.invariant["total never negative"]` |
| `Policy` | `policy[<operations> fields <fields>]`, each part only when present | `sales.Order.policy[read fields total]`, `sales.Order.policy[create,delete]`, `sales.PlaceOrder.policy[]` |
| `Transition` | `transition[<from states>-><to state>]` | `sales.OrderFlow.transition[draft,placed->cancelled]` |
| `Endpoint` | `endpoint[<verb> <path>]` | `sales.PublicApi.endpoint[GET /orders]` |
| `SetEffect` | `effect[set <field>]` | `sales.PlaceOrder.effect[set placed_at]` |
| `CreateEffect` | `effect[create <entity>]` | `sales.PlaceOrder.effect[create Invoice]` |
| `EmitEffect` | `effect[emit <event>]` | `sales.OrderFlow.transition[draft->placed].effect[emit OrderPlaced]` |
| `ForEffect` | `effect[for <variable>]` | `shop.Checkout.effect[for item]` |
| `UpdateEffect` | `effect[update <last name of the path>]` | `shop.Checkout.effect[for item].effect[update product]` |
| `DeleteEffect` | `effect[delete self]` or `effect[delete <last name of the path>]` | `shop.Checkout.effect[delete self]` |

The effects inside a `for` or an `update` are its children. Keys hold no dots, so `update item.product` is keyed by `product`. Lists keep their separators without spaces, and references in keys are written as in the source. When siblings share a key, the second gets `#2`, the third `#3`, and so on: `policy[read]#2`.

Everything else folds into its element, for example types (`TypeRef`), expressions, preconditions, assignments, sorts, use case steps and handlers, page components (`list`, `detail`, `form`), navigation items, messages and migration steps.

## Edges

| Kind | Meaning |
|---|---|
| `contains` | From an element to each element directly inside it, looking through parts that are not elements |
| `uses` | From an element to what a name in one of its expressions stands for: a field, an enum value, a parameter, a role and so on. A role's condition gives `uses` edges from the role, such as `ops.Operator` to `ops.User.active`. Each `@Name` of a [`describe` text or an annotation](../language/descriptions.md#naming-elements) is a `uses` edge too |
| any other | A reference, named after the referencing property |

The reference kinds, with the element the edge starts from:

| Kind | From | To |
|---|---|---|
| `type` | A field, a parameter, or an external operation (its return type) | The enum, value type or entity |
| `entity` | An action, query or tenant; an actor bound with `is`; a `create` effect; a scenario (its given rows) | The entity |
| `field` | A machine; a `set` effect; a query (its sort fields) | The field |
| `collection` | A `for` effect | The collection relationship it iterates |
| `fields` | A field policy | The fields it covers |
| `roles` | An actor | Its roles |
| `error` | An action (its preconditions); a use case (its error handlers); a scenario (`then fails`) | The error |
| `event` | A transition or job; an `emit` effect; a use case (its `await` steps); a scenario (its `emitted` checks) | The event |
| `action` | A transition or job | The action it runs |
| `actions` | A page (its `list` and `detail` components) | The actions offered |
| `target` | A use case (its calls); an endpoint; a scenario (its `when` call) | The action, query, use case or external operation |
| `persona` | A scenario (its `as`) | The actor or role |
| `source` | A projection; an interface (its `from`, such as the vendor of a webhook) | Its entity or query; the external system |
| `authBy` | An interface (`auth <scheme> from`) | The external system its authentication comes from |
| `projection` | An endpoint; a page (its components) | The projection |
| `picks` | An endpoint; a page (its components) | The picked projection fields |
| `query` | A page (its `list` components) | The query |
| `submits` | A page (its `form` components) | The action or use case |
| `page` | A navigation (its items) | The page |
| `pages` | A flow | Its pages |
| `usecase` | A flow | Its use case |

References made by parts that are not elements (preconditions, sorts, steps, components, navigation items) belong to the element that contains them. An edge appears once per element, target and kind, however often the reference repeats. The names in a module's `export` lines are references too, but they become no edges; they appear in the module's `data` as qualified names (`"exports": [{ "$type": "Export", "names": ["crm.Account"] }]`).

## Dependencies

`dependencies` aggregates every edge except `contains` whose ends lie in different modules:

| Field | Meaning |
|---|---|
| `from` | The module that references |
| `to` | The module it references |
| `count` | The number of edges behind the dependency |

## ExprData

An expression inside `data`:

| Field | Meaning |
|---|---|
| `$type` | `BinaryExpr`, `UnaryExpr`, `NameExpr`, `MemberExpr`, `IndexExpr`, `ListExpr`, `StringExpr`, `NumberExpr`, `BoolExpr` or `NullExpr` |
| `type` | The computed type, written as in Appling: `Bool`, `Money`, `OrderStatus`, `Line[]` |
| `target` | For names and members: the qualified name of the element it stands for, such as `sales.Order.total` |
| `op`, `left`, `right` | `BinaryExpr`: operator and operands |
| `op`, `operand` | `UnaryExpr`: `!` or `-` and its operand |
| `name`, `call`, `args` | `NameExpr`: the name; `call` and `args` for builtin calls such as `duration("1h")` |
| `receiver`, `member`, `call`, `args` | `MemberExpr`: `lines.size()` has the receiver `lines`, the member `size` and `call: true` |
| `receiver`, `index` | `IndexExpr` |
| `items` | `ListExpr` |
| `value` | `StringExpr`, `NumberExpr`, `BoolExpr` |

See [Expressions](../language/expressions.md) for the language itself.

## TypeData

A type inside `data`, such as a field's `type`:

| Field | Meaning |
|---|---|
| `$type` | `TypeRef` |
| `primitive` | A built in type: `String`, `Text`, `Int`, `Decimal`, `Bool`, `Date`, `DateTime`, `Duration`, `Money`, `File`, `Uuid` |
| `decl` | Instead of `primitive`: the qualified name of an enum, value type or entity |
| `many` | `true` for a list, `Line[]` |
| `optional` | `true` for an optional type, `DateTime?` |
