---
title: Layouts
description: A layout arranges pages for people in named areas.
---

A layout says how pages are arranged: its areas, where they stand, what opens in which area, and what changes per screen size. Nothing names a layout, so a model stays valid without its layouts.

```appling check
module sales {
  entity Order {
    reference: String
  }

  projection OrderSummary from Order {
    reference
  }

  action Cancel on Order {
  }

  page OrderDetail route "/orders/{id}" {
    detail OrderSummary
    form Cancel
  }

  navigation Main {
    "Order" -> OrderDetail
  }

  layout Shell {
    area top as banner
    area menu as navigation {
      navigation Main
    }
    area page as main grid 12
    area panel as drawer right {
      area sure as modal
    }
    arrange {
      "top  top"
      "menu page"
    }
    show OrderDetail in panel
    place OrderDetail {
      detail span 12
      form in sure
    }
    when narrow {
      area menu as drawer
      arrange {
        "top"
        "page"
      }
    }
  }
}
```

## Pages of a layout

`layout Auth for Login, Register { ... }` arranges the pages after `for`; without `for`, every page of its module that no other layout names. `layout Detail for OrderDetail in Shell { ... }` has the areas, arrangement and sizes of `Shell` and restates what differs.

## Areas

`area <name> as <role> <shown>` names a part of the screen; all after the name is optional.

| Part | Values | Says |
|---|---|---|
| role | `banner`, `navigation`, `main`, `complementary`, `contentinfo`, `search` | Its WAI-ARIA landmark. One area is `main`, where pages stand |
| shown | `drawer`, `modal`, `tabs` | A drawer (`left`, `right`, `top` or `bottom`) or modal floats above the other areas; tabs show its navigations or areas one at a time |
| `grid <n>` | columns, 12 without it | The grid its components stand on |
| `icons` | | Its navigations show only icons |

An area's block holds `navigation Name` lines and areas, which stand inside it; a drawer or modal in another opens above it. An area named like an existing one restates it, in a size or a layout `in` another: it keeps role, grid, navigations and areas unless it gives its own; shown and `icons` hold only where written.

## Arrangement

`arrange { ... }` holds one string per row with the names of its areas, `.` for an empty cell. An area in several cells spans them as a rectangle. It names the areas beside it, never a drawer or modal. Without it the areas stand below each other.

## Show and place

`show A, B in <area>` opens those pages in that area, not in main. `place Page { ... }` lists a page's components in their order, each with its kind (`list`, `detail`, `form`) and `span <n>`, its columns on the grid of the page's area, or `in <area>`. Without a place a component spans all columns.

## Screen sizes

`when narrow`, `medium` or `wide` restates areas and the arrangement for that screen size.
