# ANTI_TRIGGER — keep long jobs moving (legal mitigations only)

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Built from INTERRUPTION_WATCH evidence, Mon Nov 23, 2026.

Each rule below names the measured trigger it answers (see `INTERRUPTION_REPORT.md`). None of them changes who we are on the wire: no UA or UUID spoofing in the Grok Bot research path, no captcha solving, no rotating IPs to dodge a block. The engagement-only spoof gate in `engagement.py` stays as it is, off by default, for authorized pentest engagements, and this path never uses it.

| # | Trigger (measured) | Rule | Status |
|---|---|---|---|
| A1 | OpenAlex 429, `Retry-After` 35,283–39,600 s. Its free daily budget is shared by everyone on the box's egress IP, and it resets 19:00 EST (00:00 UTC). It stalled all 4 workers at 07:38 EST because `session.request` slept through it | **Cap Retry-After.** If the wait is over `TRUTH_LENS_MAX_RETRY_AFTER` (default 120 s), park the host until the server's own deadline, return the 429 at once, log a BLOCK, and keep going on the other sources. Parked hosts get no new requests (we still honor the server) | **Built** (`session.py`, 3 tests). Live: 24 queries in 386 s with OpenAlex parked, against an ~11 h stall before |
| A2 | Same budget, no key | Use an OpenAlex API key or polite-pool `mailto` if you have one. Run OpenAlex-heavy work after 19:00 EST, when the budget resets | Needs your key/email |
| A3 | Brave via SearXNG: query 1 ok, query 2 "too many requests", then SearXNG suspends Brave | **Brave Search API key** (official, `BRAVE_API_KEY`), already supported. Without one, space Brave queries out and give each worker its own target | Needs your key |
| A4 | Google and Qwant via SearXNG: "access denied" from the very first query in every run (Google + Qwant are 1,006 of the 1,629 block rows across the novel v2, stalled and Journey 2 runs, mostly SearXNG suspension echoes) | Use the official Google Programmable Search API (`GOOGLE_CSE_KEY` + `GOOGLE_CSE_CX`), which is already supported. Or route searches through **your own machine's connection** (a local SearXNG or the operator-capture path). Don't fight the block from the box | Needs your key or a local runner |
| A5 | Most "blocked" rows are SearXNG suspension echoes, not new denials | Count real upstream denials apart from echoes (`interrupt_watch` labels echoes). Don't restart SearXNG mid-run to clear a suspension | **Built** (classifier) |
| B1 | Agent session ends mid-job (novel executor ~08:07–08:25; Journey 2 T11 at ~04:00 "session cut"). Workers launched with `nohup`/`setsid` **survived** and exited 0; work running inside the session's own shell died | **Detach every long job**: `setsid nohup python3 interrupt_watch.py run --log … --job … -- CMD`. The job outlives the agent turn, and the next executor reads its results | **Built** (wrapper) |
| B2 | A new executor has to rebuild state | **Resume from PROGRESS.md.** Append a timestamped line after every unit of work, write outputs per target, and treat a done target as skip-on-rerun. The v2 novel resumed this way in under 1 minute | Practice (already used) |
| B3 | A silent stop is invisible | **Heartbeat stamps** every 20–30 s (`interrupt_watch run`). `interrupt_watch scan` reports any job whose stamps stop without an `end`, and whether the pid is gone (killed) or alive (hung) | **Built** (SIGTERM and SIGKILL probes both detected) |
| B4 | Big batches lose more when cut | **Smaller batches**: about 3 targets per worker segment, a stamp at each segment boundary, and nothing kept only in memory | Practice |
| C1 | Assistant message t960s4062 cut mid-sentence at "which" (no record of why) | **Dual-send** long results: (1) a short message with the outcome and the file path, then (2) the details. Keep each message under about 1,500 characters. Put long text in a file or Page, not in chat. After sending, re-read the sent message. If it's cut, re-send the rest under the same heading | Practice (parent agent) |
| C2 | Push approval card expired at 05:12 EST while nobody was around | Ask for approval only when you're likely there. Otherwise commit locally, log "awaiting approval" in PROGRESS, and re-ask on your next turn. One card at a time | Practice |
| D1 | Weekly usage limit: 75.6% used, resets Thu Nov 26 at 11:24 EST, no on-demand limit set. Not a cause yet, but when it runs out **every** bot stops | Keep a few big research runs back until after the reset, or turn on on-demand usage yourself in Settings | Your call |
| D2 | Engine crash (ValueError on a malformed port) killed T15 twice | Wrap each fetch in try/except, and log the error as a BLOCK and keep going (fixed in `topic.py` / `metrics.py` at 04:52) | Done earlier |
| D3 | CI flake (relay-daemon test randomness) | Seed the randomness in tests, and re-run once before treating a red as real | Open |

## How to run a long job from now on

```bash
cd /workspace/worktrees/hub-truth-lens/scripts/truth-lens
export SEARXNG_URL=http://127.0.0.1:8888 TRUTH_LENS_MAX_RETRY_AFTER=120
setsid nohup python3 interrupt_watch.py run --log /workspace/deliverables/truth-lens/interrupts/watch.jsonl \
  --job my_job --interval 30 --state-file /path/PROGRESS.md -- python3 hunt.py "target" --out /path/out > /path/my_job.out 2>&1 &
# later, from any executor:
python3 interrupt_watch.py scan --log /workspace/deliverables/truth-lens/interrupts/watch.jsonl
python3 interrupt_watch.py collect --out /workspace/deliverables/truth-lens/interrupts \
  --reported /workspace/deliverables/truth-lens/interrupts/reported_events.json --log /workspace/deliverables/truth-lens/interrupts/watch.jsonl
```
