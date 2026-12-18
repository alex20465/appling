---
"@appling/codegen-rust": patch
---

A `sensitive` field is stored as AES 256 GCM ciphertext, keyed by the environment variable `FIELD_ENCRYPTION_KEY`, without which the app stops at boot.
