---
"@appling/codegen": patch
"@appling/ai": patch
"@appling/inspect": patch
"@appling/viz": patch
"appling-vscode": patch
---

Add "layout": { "enabled": false } to appling.config.json: the inspector then has no Layout view and draws screens without a layout, and the MCP server offers no layout page and refuses a model that adds a layout.
