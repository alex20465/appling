---
"@appling/codegen-django": patch
---

A `sensitive` field becomes an `EncryptedTextField` of django-fernet-encrypted-fields, keyed by `SECRET_KEY` and the secret `SALT_KEY` from the environment, with a test that it is stored as ciphertext.
