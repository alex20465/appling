---
"@appling/cli": patch
"appling-vscode": patch
---

appling init asks whether to generate code and takes --no-codegen; generate refuses while code generation is disabled; commands without paths read the model from the configured project root.
