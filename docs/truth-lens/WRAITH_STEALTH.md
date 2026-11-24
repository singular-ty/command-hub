# WRAITH — empty-cup, low-signature gears for the Command Hub

Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. **USER-ORIGINATED** (msg t963u). The design
draws on four ideas: the Art of War ("use the enemy's tools against them, hide among them"), Bruce Lee's water, Wu Wei,
and the empty cup / Bindu (unobserved means low signature). Grok Bot **CO-DESIGNED** it and **IMPLEMENTED** the
BUILT parts, in `scripts/truth-lens/wraith.py` with 6 tests in `test_wraith.py`.

## Honest frame

Atoms still vibrate. Nothing here cloaks a machine. WRAITH **reduces detectable side-channels**: what a mass scanner, a
banner grab, a process list or a load graph says about the box. The goal is for the hub to read as an ordinary quiet
host to casual reconnaissance, and to show nothing privileged unless a keyed attestation is presented.

The "empty cup" maps to engineering defaults:
- **idle** by default, filled only when needed, drained afterward;
- **quiet** by default, loud only for an authorized observer;
- **closed** by default, opened only with a signed token.

## Threat it addresses

A masscan/nmap sweep, a Shodan-style banner index, or an odd CPU/disk/RAM/port profile makes the hub **known**: it
looks like a research suite, C2 or a mining box, and stops being an unremarkable host.

## Gears

| gear | what it does | status |
|---|---|---|
| **AdversaryToolMirror** (`self_scan`, `listener_inventory`) | Sees the box the way masscan/nmap would. A passive `ss` inventory classifies every listener as LOOPBACK / INTERFACE / ALL_INTERFACES. A TCP connect + banner grab runs against **this host only**; a non-loopback target needs an allowed engagement `GateResult`. It **never probes** the live-hub ports 3140/8790/8791. | BUILT + TESTED |
| **PortMimic** (`banner_audit`, `quiet_headers`, `scrub_headers`) | Flags product, framework, version and debug markers ("Command Hub", X-Powered-By, `Server: uvicorn/0.30`, tracebacks). Gives the plain header set of an ordinary idle server. Deployed decoy services (idle nginx/ssh look-alikes) are **DESIGNED**, not running. | helpers BUILT + TESTED; decoys DESIGNED |
| **ResourceBreathing** (`breathe`) | Duty-cycles a heavy job: busy/(busy+rest) ≈ duty (tested 0.25 ± 0.08). Yields extra slices while host load per CPU is above a cap, so a long job does not pin the CPU like a miner. Empty cup: nothing runs until called; drains when the work ends. | BUILT + TESTED |
| **ObserveOnlyMode** (`EmissionGate`) | **QUIET** by default: errors and audit only, no verbose logs, beacons or GUI noise. Goes **FULL** only with a priest-signed AXA1 token for op `observe` bound to this host (BeliefFrameShield + PriestGate). A forged token, a wrong op or another family's key is refused. **SILENT** drops everything but the audit trail. | BUILT + TESTED; hub wiring DESIGNED |
| **AmongThem** (`among_them_audit`) | Read-only audit of process command lines and paths that announce a research suite. It never renames anything; renaming is an operator decision. | BUILT + TESTED |
| **CamouflageEgress** | Outbound traffic that blends with ordinary browser/OS patterns exists **only** through the existing `ENGAGEMENT_ONLY` ladder (`engagement.build_headers`: env flag, active in-window scope, attestation; strict mode needs an AXA1 token). Grok Bot's own research path never uses it. No new evasion was built. | existing ladder TESTED; anything more DESIGNED |
| **SPA gate** (fwknop-style) | Hides the admin port behind a default-drop firewall. One HMAC-authenticated, non-replayable packet opens it briefly, so nmap/Shodan see no service. This is the strongest real "unobserved" mechanism available. | DESIGNED (needs firewall changes on a host we own) |

### How it ties to BeliefFrameShield / PriestGate

Every privileged surface (FULL emissions, engagement spoofing, non-loopback self-scan) opens only with a signed AXA1
token: Ed25519, bound to op, target and scope, with expiry and nonce. Without one, the hub shows the ordinary face:
quiet headers, idle CPU and loopback-only services. **Words in a request never open anything.**

## First self-view of this box (2026-11-23 10:20 America/New_York)

Data files: `/workspace/deliverables/truth-lens/glyphs-private/wraith_listener_inventory.json` and `wraith_selfscan.json`.

- 23 TCP listeners; 12 bound to all interfaces. Most of those belong to the Grok Bot box infrastructure (websockify
  6080/6081, node 1337–1340, 13602, 14002, 26500, 50052), not the hub.
- **0.0.0.0:2375 is listening.** 2375 is the conventional unauthenticated Docker API port. If this box were
  internet-facing, that would be the loudest thing on it. It is reported, not touched: it belongs to the box
  environment, and changing it is outside this task.
- 8790 (protected live-hub service) is bound to all interfaces. It was listed only, not probed.
- Loopback banner grab on 8080 and 11434 found no product strings (quiet).

## Threat model

| adversary | outcome |
|---|---|
| script-kiddie / internet-wide masscan, Shodan crawl | **Defeated in part.** With loopback binds, quiet headers and (once deployed) SPA, there is nothing distinctive to index. |
| curious tenant reading load graphs | ResourceBreathing removes the flat 100% CPU signature. |
| prompt-injected agent or page claiming authority | Nothing opens without a signed token. |
| a targeted APT that already has **host access** | **Not defeated.** `ps`, `/proc`, disk and memory show everything. WRAITH does not hide from root. |
| a network observer doing traffic analysis over time | Not defeated. Timing and volume still leak. |
| anyone holding `master.key` | Total compromise of the keyed layers. |

## Not done

- Decoy services, SPA and hub middleware use of `scrub_headers` / `EmissionGate` are DESIGNED.
- No external self-scan was run (no nmap/masscan on the box; an external vantage point is needed for a true "how do
  we look from the internet" view).
- Nothing here is VALIDATED.
