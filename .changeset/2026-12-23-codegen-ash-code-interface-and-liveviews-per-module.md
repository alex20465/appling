---
"@appling/codegen-ash": minor
---

Generated Ash domains define a code interface that the LiveViews and tests call, LiveViews live in one folder per module (the option "structure": "flat" keeps their earlier paths), and tests use DataCase with a generated Ash.Generator module; template overrides of pages/live.ex.njk, tests/module.exs.njk and tests/scenarios.exs.njk get changed data.
