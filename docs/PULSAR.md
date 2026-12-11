# Pulsar

Status: RUNNABLE

Pulsar is the EchoNexus Prime 42 scheduler. It is not one of the 12 layers. `lib/echonexus/layers.ts` lists it under layer 01. Naming stays the one in `docs/ECHONEXUS_PRIME42.md`: Pulsar = scheduler.

Code: `lib/pulsar`. API: `/api/pulsar`. Tests: `tests/pulsar.test.ts`, `tests/pulsar-route.test.ts`.

## What a run means

A run with status `dispatched` and reason `enqueued` means `submitFabricJob` wrote a compute-fabric job with status `queued`. Pulsar does not call a model, does not mark that job complete, and does not invent a result. The fabric job id is stored on the run. Prompt text is not accepted (`prompt_not_accepted`); pass an existing artifact id in `work.inputs` if the job needs bytes.

## Schedules

Three kinds, all in UTC:

- `cron` — five numeric fields (`minute hour day-of-month month day-of-week`). No names and no macros. Day-of-week `7` is Sunday. When both day-of-month and day-of-week are restricted, a day matches if either field matches. The first fire is the next matching minute strictly after creation. `nextCron` searches eight years and returns null when nothing matches (31 February).
- `interval` — integer milliseconds from 1000 through 366 days. The anchor is `createdAt`. Fires at `anchor + n * intervalMs` for `n >= 1`.
- `once` — fires at `runAt` (a missed `runAt` still fires once on the next tick). After a terminal dispatch, denial, or failure, the schedule is disabled.

`run-now` enqueues one immediate run and does not move `nextRunAt`. A paused schedule does not tick and `run-now` returns `schedule_paused`.

## Missed runs

On `tick(now)`, each enabled schedule walks due instants from `nextRunAt` through `now`.

- One due instant is dispatched (subject to overlap, concurrency, and bridge policy).
- More than one: earlier instants become a single run with reason `missed_coalesced`, `skippedCount` = how many were not dispatched, and `skippedThrough` = the last of those. Only the latest due instant is dispatched. The same tick does not repeat them.
- Cron walks are capped (`catchupLimit`, default 400000). If the cap is hit while instants remain due, nothing is dispatched. One run is recorded with reason `catchup_horizon_exceeded` and `skippedCount` equal to how many instants were walked. `nextRunAt` becomes the first match strictly after `now`.

A second tick at the same `now` does not dispatch again.

A `running` row whose dispatch is not in this process is marked `failed` / `interrupted` (`dispatch_did_not_finish`) before the tick claims anything. The cursor is not rewound, so a claim that was already committed is not dispatched twice.

## Overlap and concurrency

The overlap lock is the dispatch call, not fabric-job completion. A schedule may have at most `maxConcurrent` dispatches in flight (default 1). While one is in flight, a newer due instant is `skipped` / `overlap` and the cursor advances. Across schedules, at most `PULSAR_MAX_CONCURRENT` dispatches start in one tick (default 4, clamped 1–32). The rest are `skipped` / `concurrency_limit`. Schedules are considered in `createdAt` then `id` order.

A queued fabric job does not hold the lock. Pulsar's lock releases when `submitFabricJob` returns. Waiting for the fabric job to finish would stall this version, because nothing here completes those jobs.

## Bridge policy

`checkBridge` from `lib/echonexus/bridge-policy.ts` runs before enqueue when the schedule crosses a bridge. Subject is `pulsar`. Args are the stored bridge args, or, when omitted, `{ scheduleId, type, privacy, capability, model }`.

- No `bridge` and `privacy: local-only`: no policy call. The enqueue stays inside the hub.
- `bridge` + `action`: that crossing is checked. Unknown bridge or action follows the policy default, which is deny.
- `privacy: remote-ok`: also checks `model` / `call_remote` (approval required in `config/echonexus/MCP_POLICY.yaml`), unless the explicit bridge is already that pair.
- `denied`: one run, status `denied`, reason `bridge_denied`, no fabric job. The schedule cursor advances. A later tick does not retry that instant.
- `approval_required`: one run, the approval id is stored, and the schedule holds that instant. Later ticks recheck `checkBridge` with the same id. They do not append another run while the approval is still pending. After the operator approves (the existing EchoNexus approval path), the next tick consumes the single-use approval and enqueues. `run-now` records the approval but does not capture the cadence hold.

`system` / `arbitrary_execution` stays denied. Pulsar never runs a shell.

## Persistence and the loop

State is one JSON file, version 1: `<PULSAR_DATA_DIR or local-data/pulsar>/state.json`, mode 600. Schedules and runs commit in the same rename, so a crash either keeps the previous cursor or the new claim. Runs are capped at 1000, and `running` rows are kept. Events are append-only `events.jsonl` (trimmed to the last 1000 after 2000 lines).

Each lifecycle event is posted to the SignalFrame system bus (`postTeamMessage`, channel `system`, from `pulsar`) as `{ type: "pulsar-event", ... }` with no bridge args. `busPosted` on the jsonl row is whether that post was accepted. The jsonl row is written either way.

`startPulsarLoop` calls `tick` on an interval (default 15000 ms, `PULSAR_TICK_MS`, clamped 1000–3600000). It does not start on import. `/api/pulsar` starts it only when `PULSAR_AUTOSTART=1`, on the first authenticated request of the process.

## API

Hub auth matches the other routes: `requireHubAuth` with `requireInSecureMode`. No token configured is 403. A wrong or missing token when one is configured is 401.

- `GET /api/pulsar` — schedules, the latest runs, the latest events. `?id=` returns one schedule and its runs.
- `POST` `{ "action": "create", "name", "kind", "cron"|"intervalMs"|"runAt", "work": { "type", "capability?", "privacy?", "modelPreference?", "inputs?" }, "bridge?": { "bridge", "action", "args?" }, "maxConcurrent?" }`
- `POST` `{ "action": "pause"|"resume"|"delete"|"run-now"|"tick", "id?" }`

`run-now` / tick results: `dispatched` is 200, `approval_required` is 202, `denied` is 403, `skipped` and `schedule_paused` are 409, dispatch failure is 502. `ok: true` only when a fabric job was queued.

## Not built

Multi-node scheduling, a calendar UI, model execution, and completion of fabric jobs. Those are not claimed here.
