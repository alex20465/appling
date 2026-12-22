---
"@appling/codegen-rust": patch
---

Generation ends with cargo fmt, so the project passes cargo fmt --check (rustfmt is now a prerequisite), and a module with a nested module keeps the tests of its file.
