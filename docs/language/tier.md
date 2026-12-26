---
title: Tier
description: How much a declaration matters to what the application does, declared as a tier and refined by the graph.
---

Not every declaration matters equally. In a quoting application the `Quote` entity and its `Accept` action are what the business runs on, while an audit log or an enum used by one field only support it. The tier records that difference, so tools can show the important parts first: the [inspector](../tools/inspect.md#the-model-canvas) orders the declarations of each level by their score, stands each in the column of its tier, outlines `core` declarations stronger and fades `peripheral` ones.

Every module and every top level declaration has a score from 0 to 1. The graph computes it; a declared tier puts it into a range.

## Tiers

| Tier | Score range | For |
|---|---|---|
| `core` | 0.7 to 1 | What the business runs on: its main records, the actions and use cases that carry its process |
| `supporting` | 0.35 to 0.7 | What the core needs: settings, lookups, integrations, logs and history |
| `peripheral` | 0.15 to 0.35 | Housekeeping: imports, tools around the application |
| `internal` | 0 to 0.15 | What no domain expert names: API keys, job state, internal tokens |

## Declaring a tier

Write the tier after the name and its clauses, before the opening brace, or at the end of a declaration without a body:

```appling check
module quotes {
  enum QuoteState {
    draft
    sent
    accepted
  }

  entity Quote core {
    state: QuoteState state default draft
  }

  action Send on Quote core {
  }

  action Accept on Quote core {
  }

  machine QuoteLifecycle on Quote.state core {
    transition draft -> sent via Send
    transition sent -> accepted via Accept
  }

  job Reminder every "0 9 * * *" run Send peripheral
}

module observability supporting {
  entity Event {
    name: String
  }
}
```

`module`, `role`, `actor`, `tenant`, `enum`, `value`, `entity`, `event`, `action`, `machine`, `job`, `query`, `projection`, `external`, `usecase`, `interface`, `page`, `navigation`, `flow`, `messages` and `scenario` take a tier, as does a field (`token: String internal`). A module's tier applies to its declarations and its nested modules, unless they declare their own: `observability.Event` above is `supporting`.

Without a tier of its own, an `actor` is `core` and a `role` is `supporting`, whatever their module declares.

`core`, `supporting`, `peripheral` and `internal` stay valid as names.

## The computed score

Without a tier, the score comes from the graph alone. Each declaration counts the other declarations that use it and the ones it uses, both lifted to their top level declaration, on a log scale against the busiest declaration of the workspace. Scenarios and layouts do not count. An entity that many actions, queries and pages use scores high; an enum one field uses, or a value type nobody else reads, scores low.

A declared tier maps that score into its range, so two `core` declarations still differ by how connected they are, and a `peripheral` declaration never outranks a `supporting` one. A module scores as its highest scoring declaration.

Declare a tier where the graph is wrong about the business: an action few things call but that is the reason the application exists, or a module of busy infrastructure that is not the point of it. `tierScores(graph)` in [`@appling/model`](../reference/api.md#graph-and-edits-applingmodel) returns the scores.
