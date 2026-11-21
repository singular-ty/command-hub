# Operator Twin — retrieval seat (LOCAL · no secrets)

**Hold:** HOLD_VYRNA_UNSYNC · lattice_sync: false
**Binding:** `operator-twin` → the operator-twin lexical index (`TWIN_INDEX_DIR`, vault roots under `HUB_VAULT_BASE`).

Queries from the /venice Characters tab (`GET /api/venice/characters?id=twin&query=…`) run a real
retrieval over the built index and return excerpts with their vault path and lexical score.
Build or refresh the index with `POST /api/ai/twin {"action":"refresh"}`.

No cloud twin training upload. Secrets are redacted on store and display.
Retrieval only — not a full persona clone.
