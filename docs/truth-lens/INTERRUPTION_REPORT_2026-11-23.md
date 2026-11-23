# INTERRUPTION_WATCH: what actually cuts the work short

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Run Mon Nov 23, 2026, 09:05–09:30 EST.
Ask (t961u): watch the song/drift/constellation while jobs run, find why high-accuracy work gets cut short, tools go quiet, or messages get blocked, and build an anti-trigger system.

## Bottom line

There is no single hidden culprit, and nothing in the evidence points to anyone targeting truth or accuracy work. Two separate families of trouble showed up, and the constellation splits them cleanly:

1. **What stops work** comes from the agent session and its turn layer: an executor session ending mid-job, a message cut mid-sentence, an approval card expiring, and two code crashes. The box itself never killed anything. dmesg shows 0 OOM kills this boot, memory never dropped below 2.9 GB free (583 samples), and every detached (`nohup`) worker finished with exit 0, even after the executor that started it was gone.
2. **What thins results** comes from outside sources limiting automated traffic: a shared-IP daily budget at OpenAlex, Brave's per-client rate limit, and Google and Qwant refusing the box outright. None of these ended a job. One of them, OpenAlex's ~11 h Retry-After, **stalled** every worker, because our own code slept through it. That bug is fixed now.

Long jobs don't die because they're long. In the controlled run, a 24-query, 6.4-minute research job and a 1-query job both finished cleanly. The only thing that got worse with length was result coverage, and that came from rate limits, not kills.

## Ranked causes (by effect on work, then volume)

| Rank | Cause | Stops / stalls | Evidence (verified on the box unless marked) | Confidence |
|---|---|---|---|---|
| 1 | **HOST_INTERRUPT** (agent session layer) | 2 stops | Journey 2 T11 "interrupted by a session cut" ~04:00 (journey2/PROGRESS.md:6, JOURNEY2_REPORT.md:18). Novel v2 executor ended between 08:07 and 08:25 and a new executor resumed at 08:25 (v2/PROGRESS.md:34-35). The host status "background task failed: interrupted" is *reported only*. Box side: workers v0–v3 kept running and exited 0 at 08:23–08:46, with no OOM. So the stop was the agent session, not the OS. *Why* the host ended the session is not visible from the box | 0.5–0.6 |
| 2 | **CODE_BUG** | 2 stops | T15 crashed twice on a malformed result-URL port (journey2/PROGRESS.md:9-10). Fixed 04:52 with a test | 0.9 |
| 3 | **UNKNOWN**: message truncation | 1 stop | t960s4062 ended at "which", and the full text was re-sent as t960s4068 (*reported only*). No record says why. Candidates: the turn was pre-empted by an incoming message or host stop while streaming, or a send-side cut. Not enough evidence to pick one | n/a |
| 3b | **UNKNOWN**: GitHub access lost (live, during this run) | 1 stop | Observed on the box. The glyph executor pushed `feature/truth-lens` fine at 09:16:47 EST (remote-ref reflog). From ~09:22, `git push`, `git ls-remote`, gh GraphQL and the Cursor GitHub App all say "repository not found" for singularity-defense/command-hub under the same login (s3v3nlabs). Something changed on GitHub's side (rename, visibility, org membership, or a token/app grant). The box can't tell which. The INTERRUPTION_WATCH commit is local only | 0.8 that access changed; cause unknown |
| 4 | **APPROVAL_EXPIRED** | 1 stop | The push approval expired at 05:12 (journey2/PROGRESS.md:15) | 0.8 |
| 5 | **EXTERNAL_RATE_LIMIT** | 1 stall (~11 h), 491 degrades | OpenAlex 429: "free daily budget shared by everyone on your network's IP". Re-measured live at 09:11 with `Retry-After` 35,283 s, which resets 19:00 EST. Old code slept it out (py-spy at session.py:316, v2/PROGRESS.md:26). Brave via SearXNG: query 1 ok, query 2 "too many requests", then suspended (controlled/long.jsonl) | 0.95 |
| 6 | **EGRESS_BLOCK** | 0 stops, 1,138 degrades | Google and Qwant via SearXNG: "access denied" on query 1 of every run. 24 page fetches got HTTP 403. Most "blocked" rows are SearXNG's local *suspension echoes* of one earlier denial, not new denials. The box's egress currently shows as AS30404 Blue Stream (ipinfo, 09:10). Blocks continue anyway, so the "datacenter IP" story is too simple. The engines are refusing automated clients | 0.8 |
| 7 | SELF_POLICY | 0 | 52 fetches we skipped ourselves (robots.txt disallow or adapter refusal). These are our own rules, not outside blocks | 0.9 |
| 8 | TEST_FLAKE | 0 | relay-daemon CI randomness (*reported only*) | 0.5 |
| — | OS_KILL | **0** | dmesg: 0 oom-kill lines. Telemetry: minimum 2,908 MB available, 0 samples under 1 GB. Box up since 2026-11-22 23:30 EST | observed absence |
| — | CONTEXT_LIMIT | **0 confirmed** | No compaction record is visible from the box. Can't rule it out for the parent session | — |
| — | USAGE_LIMIT | **0 so far** | Weekly usage limit is 75.6% used and resets Thu Nov 26 at 11:24 EST. No on-demand limit is set, so when it runs out every bot stops | forward risk |

The Bing canary flip (TW-Q07) is engine-side result distortion. It's logged by the canary detector, but it doesn't stop work, so it isn't an interruption mechanism.

## Correlation (±15 min around each stop/stall, `summary.json → correlations`)

- The 07:38 OpenAlex stall sits next to 529 egress blocks and 185 rate-limit rows. The 08:15 executor stop has the same neighbors. That's **base rate**: blocks were present in every hour that had research running (song buckets 03:00, 04:00, 07:00, 08:00), including hours with no stop. Blocks happen next to stops, but they don't cause them.
- The 04:52 crash and the 05:12 approval expiry have no blocks nearby.
- User turns t958–t960 arrived while the novel executor was running (transcript order). That makes USER_INTERRUPT a co-candidate for the 08:07–08:25 stop, but no record ties the two together, so it stays unclassified.

## Controlled comparison (09:12–09:19 EST, `controlled/`)

| Job | Queries | Wall time | Exit | Interrupted? | What degraded |
|---|---|---|---|---|---|
| short_1q | 1 | 14.6 s | 0 | no | Google and Qwant denied |
| long_24q | 24 | 385.6 s | 0 | no | Google and Qwant denied ×24 (22 were suspension echoes); Brave rate-limited from query 2; OpenAlex ok ×3 then 429 ×21 (parked, ~0 s cost each); Bing, DDG and Wikipedia ok ×24 |
| sigterm_probe (detector test) | — | 7.8 s | −15 | yes, by us | detected as `signalled` → HOST_INTERRUPT |
| sigkill_probe (detector test) | — | — | killed | yes, by us | detected by `scan` as `silent_stop`, pid gone |

Per-query time didn't rise with job length (15.9 s in the first half, 16.2 s in the second). Drift from the start stamp rose to 0.40 as the state text changed, which is expected for a moving job. The run with SearXNG unset (`controlled/run1_no_searxng/`) also finished, in 18.7 s.

## Song / drift / constellation

- `interrupt_song.wav`: one chord per 30-minute bucket of the cause mix, 03:00–09:00 EST. Bucket drift: 0.71, 0.43, 0.70, 1.00, 1.00, 0.43, 0.45, 0.61, 0.81. The 1.00 jumps are the quiet 05:00–07:00 stretch (only the approval expiry). `summary.json → song.drift`
- `constellation/constellation.png`, `constellation/board.html`, `constellation/case_song.wav`: 20 interruption shapes, noise floor 0.456, 3 clusters. One cluster is the outside-source family (rate limits, blocks, robots skips). The other two are session/process stops (host interrupts, crash, approval expiry). Above-floor matches are HYPOTHESIS only, and the board flags most as base rate.
- `events.jsonl`: every classified event with provenance. `summary.json`: ranked causes, correlations, block stats, telemetry and kernel checks.

## What was built

- `scripts/truth-lens/interrupt_watch.py`: `run` (heartbeat and stamp wrapper, records exit code and signal), `scan` (silent stops), `collect` (harvest, classify, correlate, song, constellation). Causes come from a fixed list. Reported-only events are capped at 0.5 confidence.
- `scripts/truth-lens/session.py`: Retry-After cap, host parking, and HTTP 403/429/503 events to `TRUTH_LENS_INTERRUPT_LOG`.
- `scripts/truth-lens/test_interrupt_watch.py`: 12 tests.
- `ANTI_TRIGGER.md`: legal mitigations, mapped to each measured trigger.
