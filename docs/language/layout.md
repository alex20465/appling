---
title: Layouts
description: "A layout arranges pages for people: the regions around them, the main grid their components stand on and what changes on smaller screens."
---

A layout says how pages are arranged: the regions around them, the grid of the main region, where the components of each page stand on it, and what changes per screen size. It is a module member outside the five layers. A layout names pages and navigations and nothing names a layout, so a model stays valid when you delete its layouts or keep them in a file of their own. Its keywords are `layout`, `header`, `sider`, `main`, `footer`, `grid`, `place`, `span`, `when` and `as drawer`.

```appling
layout Shell {
  header {
    navigation Main
  }
  sider {
    navigation Admin
  }
  main grid 12
  footer
  place Orders {
    list span 8
    detail span 4
  }
  when narrow {
    sider as drawer
    main grid 1
  }
}
```

## Pages of a layout

`layout Auth for Login, Register { ... }` arranges the pages after `for`. A layout without `for` arranges every page of its module that no other layout names. A page has at most one layout, and a module has at most one layout without `for`. A layout in another module names exported pages by their module path, such as `sales.Orders`.

## Regions

| Region | Form | Is |
|---|---|---|
| `header` | `header { navigation Main }` | The bar above the page |
| `sider` | `sider { navigation Admin }`, `sider as drawer` | The column beside the page; `as drawer` makes it slide in over the page on demand |
| `main` | `main grid 12` | Where the page stands, required; `grid` gives its columns, 12 without it |
| `footer` | `footer { navigation Legal }` | The bar below the page |

A region stands once per layout. `header`, `sider` and `footer` may hold navigations, one `navigation Name` per line.

## Placing components

`place Page { ... }` lists the components of a page in their order, each with its kind (`list`, `detail`, `form`) and the columns of the main grid it spans. Components side by side fill a row until the columns run out. A component without a place, and every component of a page without `place`, spans all columns.

## Screen sizes

`when narrow`, `when medium` and `when wide` say what changes on a screen of that size; each target sets the widths. A size restates the regions it changes: `sider as drawer`, `main grid 1`. A restated region keeps its navigations unless it lists its own. A component never spans more columns than the grid of the size has.

## Complete example

```appling check
module sales {
  entity Order {
    reference: String unique
    total: Money
  }

  query OpenOrders from Order {
  }

  projection OrderSummary from Order {
    reference
    total
  }

  page Orders route "/orders" {
    list OpenOrders as OrderSummary
    detail OrderSummary
  }

  page Login route "/login" {
  }

  navigation Main {
    "Orders" -> Orders
  }

  layout Shell {
    header
    sider {
      navigation Main
    }
    main grid 12
    footer
    place Orders {
      list span 8
      detail span 4
    }
    when narrow {
      sider as drawer
      main grid 1
    }
  }

  layout Bare for Login {
    main grid 4
  }
}
```

The inspector draws layouts in its [Layout view](../tools/inspect.md#diagrams) and arranges the [Screens](../tools/inspect.md#diagrams) by them. The code generators do not generate layouts yet: each target lists a layout as a registry task.
