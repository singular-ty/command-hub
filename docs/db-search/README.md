# DB Search Suite

Marketplace module `db-search` · route `/intelligence/db-search`.

**Credit:** Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

## What it is

- **JSON searcher** — upload local JSON documents; query with JSONPath (`$.a.b[*]`, `..key`, `[?(@.x==1)]`) or text search.
- **SQL console** — read-only parameterized queries against a user-provided Postgres/Supabase (`DB_SEARCH_DATABASE_URL` / `DATABASE_URL`) or SQLite (`DB_SEARCH_SQLITE_PATH`).
- **Shared query API** — `POST /api/db-search/query` is the integration point for terminals, command prompts, WhisperMesh, and SignalFrame collab windows. Optional `publish: true` posts a short summary (not raw rows) to the team bus.

## Honest states

| State | Meaning |
| --- | --- |
| `no_db_configured` | No Postgres URL and no SQLite path set (or SQLite file missing). |
| `mutating_sql_blocked` | Query contained a write verb. |
| `not_found` | JSON doc id does not exist. |
| `unauthorized` / `forbidden_secure_mode` | Hub token missing/wrong. |

Nothing in this module returns canned sample rows.

## Env

```
DB_SEARCH_DATABASE_URL=postgresql://…   # preferred
DATABASE_URL=…                          # fallback
NEON_DATABASE_URL=…                     # fallback
SUPABASE_DB_URL=…                       # fallback (direct Postgres URL, not REST)
DB_SEARCH_SQLITE_PATH=/path/to/file.db
SQLITE_DATABASE_PATH=…                  # fallback
DB_SEARCH_MAX_ROWS=500
DB_SEARCH_MAX_JSON_MATCHES=500
DB_SEARCH_STATEMENT_TIMEOUT_MS=8000
```

## Terminal

```
dbsearch help
dbsearch status
dbsearch sql SELECT 1
dbsearch json <docId> $.users[*].email
```

These call `/api/db-search/*` with the hub token from `localStorage.hubApiToken` (same key the page uses) or `window.__HUB_API_TOKEN__`.
