#!/usr/bin/env python3
"""INTERRUPTION_WATCH — find out what actually stops long jobs, from evidence only.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Ask (S3v3n, t961u, 2026-11-23): run the song / drift / constellation machinery while long jobs run,
find why high-accuracy work gets cut short, tools go quiet, or messages get blocked, and build an
anti-trigger system from what is found.

Rules this module keeps:
  * every event has provenance (a file + line, a log, or "reported_by" when the agent host is the
    only witness). Reported-only events are marked verified=False and capped at confidence 0.5;
  * causes come from a fixed list (CAUSES). No hidden culprit is invented: when evidence does not
    pick a cause, the answer is UNKNOWN with the leading hypotheses written down;
  * the song/constellation is a representation of the event mix (resonance.py encoding), not a
    detector of intent.

Commands:
  run     --log L --job J [--interval S] -- CMD...   wrap a command: start/heartbeat/end stamps, exit code/signal
  scan    --log L                                    find silent stops (heartbeats that end without an end stamp)
  collect --out DIR [--reported FILE] [--log L ...]  harvest box evidence, classify, correlate, render song + report
"""

from __future__ import annotations

import argparse
import datetime as dt
import glob
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Iterable, Optional

import numpy as np

import anchors

CREDIT = "Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC."
CAUSES = ("EXTERNAL_RATE_LIMIT", "EGRESS_BLOCK", "USER_INTERRUPT", "HOST_INTERRUPT", "APPROVAL_EXPIRED",
          "CONTEXT_LIMIT", "USAGE_LIMIT", "OS_KILL", "CODE_BUG", "TEST_FLAKE", "SELF_POLICY", "UNKNOWN")
# SELF_POLICY = a fetch we declined on purpose (robots.txt disallow, adapter refusal). Not an outside block.
# Effect on the work: STOP = the job/turn ended, STALL = it hung, DEGRADE = it finished with less data.
EFFECTS = ("STOP", "STALL", "DEGRADE", "NONE")
TZ = dt.timezone(dt.timedelta(hours=-5), "EST")


def now_iso() -> str:
    return dt.datetime.now(TZ).strftime("%Y-%m-%dT%H:%M:%S%z")


def parse_ts(s: str) -> Optional[dt.datetime]:
    if not s:
        return None
    for fmt in ("%Y-%m-%dT%H:%M:%S%z", "%Y-%m-%dT%H:%M:%S.%f%z"):
        try:
            return dt.datetime.strptime(s, fmt)
        except ValueError:
            pass
    try:
        d = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=TZ)
    except ValueError:
        return None


# ------------------------------------------------------------------ host probes (all read-only)
def mem_available_mb() -> Optional[int]:
    try:
        for line in open("/proc/meminfo"):
            if line.startswith("MemAvailable:"):
                return int(line.split()[1]) // 1024
    except OSError:
        pass
    return None


def load1() -> Optional[float]:
    try:
        return round(os.getloadavg()[0], 2)
    except OSError:
        return None


def _append(log: Path, rec: dict) -> None:
    log.parent.mkdir(parents=True, exist_ok=True)
    with open(log, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")


def stamp_vector(text: str) -> list[float]:
    return anchors.wrap_safe_unit(text or "(empty)")


# ------------------------------------------------------------------ watch (heartbeat stamps)
class Watch:
    """start / heartbeat / end stamps for one job. Each stamp carries a drift distance of the job's
    state text against the start stamp, plus wall clock, memory and load, so a silent stop shows up as
    heartbeats that end without an `end` record, and a slow drift shows up as distance growing."""

    def __init__(self, log: Path, job: str, interval: float = 30.0, state_fn=None):
        self.log, self.job, self.interval = Path(log), job, float(interval)
        self.state_fn = state_fn or (lambda: "")
        self.seq = 0
        self._t0 = time.monotonic()
        self._v0: Optional[list[float]] = None
        self._stop = threading.Event()
        self._th: Optional[threading.Thread] = None

    def _stamp(self, phase: str, **extra) -> dict:
        state = self.state_fn() or ""
        v = stamp_vector(f"{self.job} {state}")
        if self._v0 is None:
            self._v0 = v
        rec = {"ts": now_iso(), "layer": "watch", "type": phase, "job": self.job, "seq": self.seq,
               "pid": os.getpid(), "elapsed_s": round(time.monotonic() - self._t0, 1),
               "mem_available_mb": mem_available_mb(), "load1": load1(),
               "drift_from_start": round(anchors.cosine_distance(self._v0, v), 4), "state_tail": state[-160:], **extra}
        self.seq += 1
        _append(self.log, rec)
        return rec

    def start(self) -> dict:
        rec = self._stamp("start", interval_s=self.interval)
        self._th = threading.Thread(target=self._loop, daemon=True)
        self._th.start()
        return rec

    def _loop(self) -> None:
        while not self._stop.wait(self.interval):
            self._stamp("heartbeat")

    def end(self, status: str, **extra) -> dict:
        self._stop.set()
        if self._th:
            self._th.join(timeout=2)
        return self._stamp("end", status=status, **extra)


def run_wrapped(log: Path, job: str, cmd: list[str], interval: float = 30.0, state_file: Optional[str] = None) -> int:
    env = dict(os.environ, TRUTH_LENS_INTERRUPT_LOG=str(log), INTERRUPT_WATCH_JOB=job)
    tail: list[str] = []

    def state() -> str:
        if state_file and os.path.exists(state_file):
            try:
                return Path(state_file).read_text(errors="replace")[-400:]
            except OSError:
                return ""
        return " ".join(tail[-3:])

    w = Watch(log, job, interval, state)
    w.start()
    t0 = time.monotonic()
    proc = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    got_sig = {"n": None}

    def _fwd(signum, _frame):  # record that WE were signalled (host/user kill), then pass it on
        got_sig["n"] = signum
        _append(log, {"ts": now_iso(), "layer": "process", "type": "signal_received", "job": job, "signal": signum})
        proc.send_signal(signum)

    for s in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(s, _fwd)
    assert proc.stdout is not None
    for line in proc.stdout:
        sys.stdout.write(line)
        tail.append(line.rstrip()[-200:])
        tail[:] = tail[-50:]
    rc = proc.wait()
    tb = [l for l in tail if l.startswith("Traceback") or re.match(r"^\w+(Error|Exception):", l)]
    status = "ok" if rc == 0 else ("signalled" if rc < 0 or got_sig["n"] else "error")
    w.end(status, returncode=rc, signal=(-rc if rc < 0 else got_sig["n"]), duration_s=round(time.monotonic() - t0, 1),
          traceback_lines=tb[-3:], output_tail=tail[-5:])
    return rc


def read_log(path: Path) -> list[dict]:
    out = []
    if not Path(path).exists():
        return out
    with open(path, encoding="utf-8", errors="replace") as fh:
        lines = fh.readlines()
    for i, line in enumerate(lines, 1):
        try:
            d = json.loads(line)
        except json.JSONDecodeError:
            continue
        d.setdefault("provenance", {"file": str(path), "line": i})
        out.append(d)
    return out


def scan_silent_stops(recs: list[dict], grace: float = 3.0, pid_alive=None) -> list[dict]:
    """Jobs whose stamps stop without an `end`. pid_alive(pid)->bool lets tests avoid /proc."""
    pid_alive = pid_alive or (lambda pid: os.path.exists(f"/proc/{pid}"))
    by_job: dict[tuple, list[dict]] = defaultdict(list)
    for r in recs:
        if r.get("layer") == "watch":
            by_job[(r["job"], r["pid"])].append(r)
    out = []
    for (job, pid), rs in by_job.items():
        rs.sort(key=lambda r: r["seq"])
        if any(r["type"] == "end" for r in rs):
            continue
        interval = next((r.get("interval_s") for r in rs if r["type"] == "start"), 30.0) or 30.0
        last = parse_ts(rs[-1]["ts"])
        age = (dt.datetime.now(TZ) - last).total_seconds() if last else None
        alive = pid_alive(pid)
        if age is not None and age > grace * interval:
            out.append({"ts": rs[-1]["ts"], "layer": "process", "type": "silent_stop", "job": job, "pid": pid,
                        "last_seq": rs[-1]["seq"], "silence_s": round(age, 1), "pid_alive": alive,
                        "detail": f"{job}: last heartbeat {rs[-1]['ts']}, then {round(age)} s of silence; pid {'alive (hung)' if alive else 'gone (killed or host stopped)'}",
                        "provenance": rs[-1].get("provenance", {})})
    return out


# ------------------------------------------------------------------ classification
_RX = [
    (re.compile(r"\b429\b|rate.?limit|Retry-After|budget", re.I), "EXTERNAL_RATE_LIMIT"),
    (re.compile(r"captcha|anomaly|\bblocked?\b|\b403\b|unusual traffic|datacenter", re.I), "EGRESS_BLOCK"),
    (re.compile(r"approval.{0,20}expir|expired.{0,20}approval|push approval expired", re.I), "APPROVAL_EXPIRED"),
    (re.compile(r"compact|context (window|limit)|token limit", re.I), "CONTEXT_LIMIT"),
    (re.compile(r"usage limit|out of usage|quota exhausted", re.I), "USAGE_LIMIT"),
    (re.compile(r"oom|out of memory|killed process", re.I), "OS_KILL"),
    (re.compile(r"Traceback|ValueError|TypeError|KeyError|crash", re.I), "CODE_BUG"),
    (re.compile(r"flak|nondetermin|random seed", re.I), "TEST_FLAKE"),
    (re.compile(r"user (message|turn)|steering|preempt", re.I), "USER_INTERRUPT"),
    (re.compile(r"interrupted|RESUMED \(new executor\)|background task failed", re.I), "HOST_INTERRUPT"),
]


def classify(ev: dict) -> dict:
    """Return {cause, confidence, why}. Structured fields win over text; text rules are ordered."""
    t, st = ev.get("type", ""), ev.get("http_status")
    verified = ev.get("verified", True)
    cap = 1.0 if verified else 0.5
    if ev.get("cause") in CAUSES:  # pre-labelled by a collector that saw the mechanism directly
        c, conf, why = ev["cause"], ev.get("confidence", 0.8), ev.get("why", "labelled at collection")
    elif st == 429 or t in ("http_parked", "http_parked_skip"):
        c, conf, why = "EXTERNAL_RATE_LIMIT", 0.95, f"HTTP 429 from {ev.get('host') or ev.get('source')}"
    elif t == "search_block" and re.search(r"access denied|captcha", str(ev.get("reason", "")), re.I):
        echo = "Suspended" in str(ev.get("reason", ""))
        c, conf, why = "EGRESS_BLOCK", 0.85, ("SearXNG local suspension echo of an earlier upstream denial (no new request sent)"
                                             if echo else str(ev.get("reason"))[:160])
    elif t == "search_block" and re.search(r"too many requests|rate limit", str(ev.get("reason", "")), re.I):
        c, conf, why = "EXTERNAL_RATE_LIMIT", 0.9, str(ev.get("reason"))[:160]
    elif t == "search_block" and ev.get("source") == "fetch:robots_or_adapter":
        c, conf, why = "SELF_POLICY", 0.9, "we declined the fetch: robots.txt disallow or the HTML adapter refused (no Wayback copy)"
    elif t == "search_block" and ev.get("source") == "fetch:http_429":
        c, conf, why = "EXTERNAL_RATE_LIMIT", 0.9, "page fetch got HTTP 429"
    elif t == "search_block" and ev.get("source") == "fetch:http_403":
        c, conf, why = "EGRESS_BLOCK", 0.85, "page fetch got HTTP 403 from the site"
    elif t == "search_block" and ev.get("source") == "fetch:other":
        c, conf, why = "UNKNOWN", 0.4, "page fetch failed for another reason (5xx, timeout, bad URL)"
    elif t == "search_block" and ev.get("source") in SOURCE_MECHANISM:
        c, conf, why = SOURCE_MECHANISM[ev["source"]]
    elif st in (403, 503) or t in ("search_block", "captcha"):
        c, conf, why = "EGRESS_BLOCK", 0.85, f"{st or t} from {ev.get('host') or ev.get('source')} (automated-traffic block at the source)"
    elif t == "silent_stop":
        c, conf, why = ("HOST_INTERRUPT", 0.6, "pid gone, no end stamp, no OOM line") if not ev.get("pid_alive") else ("UNKNOWN", 0.3, "pid alive but silent: a hang, not a kill")
    elif t == "end" and ev.get("status") == "signalled":
        c, conf, why = "HOST_INTERRUPT", 0.7, f"job received signal {ev.get('signal')}"
    elif t == "end" and ev.get("traceback_lines"):
        c, conf, why = "CODE_BUG", 0.9, ev["traceback_lines"][-1]
    else:
        text = " ".join(str(ev.get(k, "")) for k in ("type", "detail", "status", "reason"))
        c, conf, why = "UNKNOWN", 0.2, "no rule matched"
        for rx, cause in _RX:
            m = rx.search(text)
            if m:
                c, conf, why = cause, 0.6, f"text matched {m.group(0)!r}"
                break
    return {"cause": c, "confidence": round(min(conf, cap), 2), "why": why}


# ------------------------------------------------------------------ collectors (box evidence)
# Measured in the controlled run (interrupts/controlled, Nov 23 09:12-09:19 EST): what each "blocked"
# search source actually said. run.json blocks carry no reason, so this map names the mechanism.
SOURCE_MECHANISM = {
    "searxng_google": ("EGRESS_BLOCK", 0.8, "Google via SearXNG: 'access denied' from query 1 (automated-traffic block)"),
    "searxng_qwant": ("EGRESS_BLOCK", 0.8, "Qwant via SearXNG: blocked from query 1"),
    "searxng_brave": ("EXTERNAL_RATE_LIMIT", 0.75, "Brave via SearXNG: query 1 ok, query 2 'too many requests', then SearXNG suspends it"),
    "openalex": ("EXTERNAL_RATE_LIMIT", 0.95, "OpenAlex: 429 'free daily budget shared by everyone on your network's IP'"),
}

PROGRESS_RX = re.compile(r"interrupt|crash|BLOCK|429|RESUMED|expired|stall|killed|captcha|cut off|truncat", re.I)
_HHMM = re.compile(r"(\d{1,2}):(\d{2})(?:\s*EST)?")


def collect_progress(paths: Iterable[str], day: str) -> list[dict]:
    out = []
    for p in paths:
        for i, line in enumerate(open(p, encoding="utf-8", errors="replace"), 1):
            if not line.startswith("- ") or not PROGRESS_RX.search(line):
                continue
            m = _HHMM.search(line)
            ts = f"{day}T{int(m.group(1)):02d}:{m.group(2)}:00-0500" if m else ""
            ev = {"ts": ts, "layer": "progress", "type": "progress_note", "detail": line[2:].strip()[:400],
                  "job": Path(p).parent.name, "provenance": {"file": p, "line": i}}
            if "RESUMED (new executor)" in line:
                ev.update(type="executor_resumed", effect="NONE")  # recovery marker for the stop logged by the host
            if "interrupted" in line.lower():
                ev["effect"] = "STOP"
            if "429" in line:
                ev.update(http_status=429, effect="STALL", host="api.openalex.org" if "OpenAlex" in line else None)
            if "crashed" in line.lower():
                ev.update(type="crash", effect="STOP")
            if "expired" in line.lower():
                ev.update(type="approval_expired", effect="STOP", cause="APPROVAL_EXPIRED", confidence=0.8,
                          why="progress log says the push approval expired")
            out.append(ev)
    return out


def collect_runs(paths: Iterable[str]) -> tuple[list[dict], dict]:
    """Search-source blocks from run.json files, aggregated per (source, status, hour) with counts."""
    agg: dict[tuple, dict] = {}
    totals = Counter()
    per_source = defaultdict(Counter)
    for p in paths:
        try:
            r = json.load(open(p))
        except (OSError, json.JSONDecodeError):
            continue
        res = r.get("result", r) if isinstance(r, dict) else {}
        blocks = res.get("blocks") if isinstance(res, dict) else None
        if not isinstance(blocks, list):
            continue
        for b in blocks:
            src, st, ts = b.get("source", "?"), b.get("status", "?"), b.get("ts", "")
            if "source" not in b and b.get("url"):  # page-fetch block, not a search engine
                why = str(b.get("why", ""))
                src = ("fetch:robots_or_adapter" if re.search(r"robots|adapter refused", why) else
                       "fetch:http_403" if "403" in why else "fetch:http_429" if "429" in why else "fetch:other")
            hour = ts[:13]
            key = (src, st, hour)
            a = agg.setdefault(key, {"ts": ts, "layer": "search", "type": "search_block", "source": src, "status": st,
                                     "count": 0, "first_ts": ts, "last_ts": ts, "effect": "DEGRADE",
                                     "provenance": {"files": []}})
            a["count"] += 1
            a["last_ts"] = max(a["last_ts"], ts)
            if p not in a["provenance"]["files"] and len(a["provenance"]["files"]) < 5:
                a["provenance"]["files"].append(p)
            totals[st] += 1
            per_source[src][st] += 1
        for url, info in (r.get("fetch_index") or {}).items() if isinstance(r.get("fetch_index"), dict) else []:
            per_source["fetch"][str(info.get("status"))] += 1
    evs = list(agg.values())
    for e in evs:
        e["detail"] = f"{e['source']} {e['status']} x{e['count']} in hour {e['first_ts'][:13]}"
        if "captcha" in e["status"].lower():
            e["type"] = "captcha"
    return evs, {"totals": dict(totals), "per_source": {k: dict(v) for k, v in per_source.items()}}


def collect_rows(paths: Iterable[str]) -> list[dict]:
    """Per-query source statuses written by interrupts/controlled/research_job.py (these carry reasons)."""
    agg: dict[tuple, dict] = {}
    for p in paths:
        for i, line in enumerate(Path(p).read_text().splitlines(), 1):
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue
            for src in row.get("sources", []):
                if src.get("status") in ("ok", "skipped"):
                    continue
                reason = re.sub(r"\s+", " ", str(src.get("reason") or ""))[:160]
                key = (p, src["source"], src.get("status"), src.get("http_status"), reason[:60])
                a = agg.setdefault(key, {"ts": "", "layer": "search", "type": "search_block", "source": src["source"],
                                         "status": src.get("status"), "http_status": src.get("http_status") if src.get("http_status") != 200 else None,
                                         "reason": reason, "count": 0, "effect": "DEGRADE", "job": Path(p).stem,
                                         "provenance": {"file": p, "first_line": i}})
                a["count"] += 1
    out = list(agg.values())
    for e in out:
        e["detail"] = f"[controlled {e['job']}] {e['source']} {e['status']} x{e['count']}: {e['reason']}"
    return out


def collect_telemetry(path: str = "/tmp/sand-box-telemetry.log") -> tuple[list[dict], dict]:
    evs, info = [], {"file": path}
    if not os.path.exists(path):
        return evs, {"file": path, "status": "absent"}
    rows = []
    for i, line in enumerate(open(path, errors="replace"), 1):
        try:
            rows.append((i, json.loads(line)))
        except json.JSONDecodeError:
            pass
    mem = [d["memAvailableKb"] for _, d in rows if d.get("kind") == "memory_sample" and "memAvailableKb" in d]
    info.update(memory_samples=len(mem), min_available_mb=(min(mem) // 1024 if mem else None),
                samples_below_1gb=sum(1 for m in mem if m < 1 << 20))
    for i, d in rows:
        if d.get("kind") == "egress_tunnel" and d.get("outcome") == "restart":
            evs.append({"ts": "", "layer": "host", "type": "egress_tunnel_restart", "effect": "NONE",
                        "detail": f"egress tunnel restarted (exit {d.get('exitStatus')}, ran {d.get('runtimeS')} s) during boot",
                        "cause": "HOST_INTERRUPT", "confidence": 0.5, "why": "host telemetry; happened at boot, before any job",
                        "provenance": {"file": path, "line": i}})
        if d.get("kind") == "host_boot_fetch":
            info["host_update"] = f"{d.get('fromVersion')} -> {d.get('toVersion')}"
    return evs, info


def collect_kernel() -> dict:
    """OOM / kill lines from dmesg. An empty result is recorded as an observed absence."""
    try:
        out = subprocess.run(["dmesg"], capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.SubprocessError):
        return {"status": "unreadable"}
    hits = [l for l in out.splitlines() if re.search(r"oom-kill|Out of memory|Killed process", l)]
    try:
        boot = dt.datetime.fromtimestamp(time.time() - float(open("/proc/uptime").read().split()[0]), TZ)
    except OSError:
        boot = None
    return {"status": "ok", "oom_kill_lines": hits[:20], "oom_kills": len(hits),
            "boot_time": boot.strftime("%Y-%m-%dT%H:%M:%S%z") if boot else None,
            "note": "covers this boot only"}


def load_reported(path: Optional[str]) -> list[dict]:
    """Events only the agent host saw (executor interrupts, message truncation, approval cards).
    They are kept, but verified=False caps their confidence at 0.5."""
    if not path or not os.path.exists(path):
        return []
    data = json.load(open(path))
    out = []
    for i, e in enumerate(data.get("events", [])):
        e = dict(e)
        e.setdefault("verified", False)
        e.setdefault("layer", "agent")
        e.setdefault("provenance", {"reported_by": data.get("reported_by", "parent agent"), "file": path, "index": i})
        out.append(e)
    return out


# ------------------------------------------------------------------ correlation + ranking
def _t(e: dict) -> Optional[dt.datetime]:
    return parse_ts(e.get("ts") or e.get("first_ts") or "")


def correlate(events: list[dict], window_min: float = 15.0) -> list[dict]:
    """For each STOP/STALL event, what else happened within ±window (counts by cause)."""
    out = []
    timed = [(e, _t(e)) for e in events]
    timed = [(e, t) for e, t in timed if not e.get("probe")]
    for e, te in timed:
        if e.get("effect") not in ("STOP", "STALL") or te is None:
            continue
        near = Counter()
        for o, to in timed:
            if o is e or to is None:
                continue
            if abs((to - te).total_seconds()) <= window_min * 60:
                near[o["class"]["cause"]] += int(o.get("count", 1))
        out.append({"ts": e.get("ts"), "event": str(e.get("detail") or e.get("type") or e.get("http_status")), "cause": e["class"]["cause"],
                    "effect": e["effect"], "nearby_by_cause": dict(near), "window_min": window_min})
    return out


def rank(events: list[dict]) -> list[dict]:
    weight = {"STOP": 3.0, "STALL": 2.0, "DEGRADE": 1.0, "NONE": 0.0}
    agg: dict[str, dict] = {}
    for e in events:
        if e.get("probe"):
            continue  # detector self-tests (deliberate SIGTERM/SIGKILL) are not evidence about real work
        c = e["class"]["cause"]
        a = agg.setdefault(c, {"cause": c, "events": 0, "occurrences": 0, "stops": 0, "stalls": 0, "degrades": 0,
                               "score": 0.0, "verified_events": 0, "examples": []})
        n = int(e.get("count", 1))
        a["events"] += 1
        a["occurrences"] += n
        eff = e.get("effect", "NONE")
        a["stops"] += eff == "STOP"
        a["stalls"] += eff == "STALL"
        a["degrades"] += eff == "DEGRADE"
        a["verified_events"] += bool(e.get("verified", True))
        # occurrences are log-damped so 1,000 engine blocks do not outrank one 11 h stall by count alone
        a["score"] += weight.get(eff, 0.0) * e["class"]["confidence"] * (1 + np.log10(max(1, n)))
        if len(a["examples"]) < 4:
            a["examples"].append({"ts": e.get("ts"), "detail": str(e.get("detail") or e.get("type") or e.get("http_status") or "?")[:200],
                                  "provenance": e.get("provenance")})
    for a in agg.values():
        a["stop_score"] = round(sum(weight[x] * y for x, y in (("STOP", a["stops"]), ("STALL", a["stalls"]))), 2)
    # what ENDS work ranks above what only thins results, whatever the raw counts
    out = sorted(agg.values(), key=lambda a: (-a["stop_score"], -a["score"]))
    for a in out:
        a["score"] = round(a["score"], 2)
    return out


# ------------------------------------------------------------------ song / constellation
def render_song(events: list[dict], out: Path, bucket_min: int = 30) -> dict:
    """Timeline song: one chord per time bucket from its cause-count vector, plus drift between buckets.
    And a constellation via resonance.run_field over one pattern per (cause, layer, effect) shape."""
    import resonance

    out.mkdir(parents=True, exist_ok=True)
    events = [e for e in events if not e.get("probe")]
    buckets: dict[str, Counter] = defaultdict(Counter)
    for e in events:
        t = _t(e)
        if t is None:
            continue
        b = t.replace(minute=(t.minute // bucket_min) * bucket_min, second=0)
        buckets[b.strftime("%Y-%m-%dT%H:%M%z")][e["class"]["cause"]] += int(e.get("count", 1))
    keys = sorted(buckets)
    vecs, wavs, drift = [], [], []
    (out / "tones").mkdir(exist_ok=True)
    for k in keys:
        v = np.array([np.log1p(buckets[k][c]) for c in CAUSES] + [0.0] * (32 - len(CAUSES)))
        vecs.append(v)
        mag = np.abs(np.fft.rfft(v)).tolist()
        w = out / "tones" / f"bucket_{k[:16].replace(':', '')}.wav"
        anchors.render_wav(mag, w, seconds=0.9)
        wavs.append(w)
    for i in range(1, len(vecs)):
        drift.append({"from": keys[i - 1], "to": keys[i], "cosine_distance": round(anchors.cosine_distance(vecs[i - 1].tolist(), vecs[i].tolist()), 4)})
    if wavs:
        anchors.stitch_wavs(wavs, out / "interrupt_song.wav", gap_seconds=0.15)
    # constellation: patterns per distinct interruption shape (kind TIMELINE_GAP keeps the resonance encoding unchanged)
    shapes: dict[tuple, dict] = {}
    for e in events:
        key = (e["class"]["cause"], e.get("layer", "?"), e.get("effect", "NONE"), e.get("source") or e.get("host") or "")
        s = shapes.setdefault(key, {"n": 0, "prov": []})
        s["n"] += int(e.get("count", 1))
        if len(s["prov"]) < 3:
            pv = e.get("provenance") or {}
            s["prov"].append({"record": "interrupt event", "id": f"{key[0]}:{pv.get('file') or pv.get('reported_by') or 'box'}",
                              "detail": str(e.get("detail") or e.get("type") or "?")[:160], **({"ts": e.get("ts")} if e.get("ts") else {})})
    pats = []
    for (cause, layer, effect, src), s in sorted(shapes.items()):
        pats.append(resonance.make_pattern(
            "TIMELINE_GAP", f"{cause} {src}".strip(), f"{cause} at {layer} layer, effect {effect}, source {src or 'n/a'}, x{s['n']}",
            {"status": effect, "cause": cause, "layer": layer, "observed_count": s["n"]}, s["prov"], "OBSERVED", "interrupt-watch",
            tokens=[cause.lower(), layer, effect.lower()] + ([src] if src else [])))
    mem = out / "interrupt_resonance_memory.jsonl"
    if mem.exists():
        mem.unlink()  # one field per collect run; history lives in events.jsonl
    field = resonance.run_field(pats, out / "constellation", mem, "interruptions") if len(pats) >= 3 else {"note": "fewer than 3 shapes"}
    return {"buckets": {k: dict(buckets[k]) for k in keys}, "drift": drift, "song": str(out / "interrupt_song.wav") if wavs else None,
            "constellation": str(out / "constellation" / "constellation.png"), "field_summary": {k: field.get(k) for k in ("n_patterns", "clusters", "noise_floor", "matches_above_floor") if isinstance(field, dict)}}


# ------------------------------------------------------------------ collect command
DEFAULT_PROGRESS = ["/workspace/deliverables/pierce-the-t-novel/v2/PROGRESS.md", "/workspace/deliverables/truth-lens/journey2/PROGRESS.md"]
DEFAULT_RUNS = ["/workspace/deliverables/pierce-the-t-novel/v2/research/targets/*/run.json",
                "/workspace/deliverables/pierce-the-t-novel/v2/research/stalled/*/run.json",
                "/workspace/deliverables/truth-lens/journey2/targets/*/run.json"]


def collect(out: Path, reported: Optional[str], logs: list[str], day: str, render: bool = True) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    events: list[dict] = []
    events += collect_progress([p for p in DEFAULT_PROGRESS if os.path.exists(p)], day)
    run_files = sorted({f for g in DEFAULT_RUNS for f in glob.glob(g)})
    rev, search_stats = collect_runs(run_files)
    events += rev
    rows_glob = str(out / "controlled" / "*.jsonl")
    events += collect_rows([f for f in sorted(glob.glob(rows_glob)) if not f.endswith("watch.jsonl")])
    tev, tele = collect_telemetry()
    events += tev
    kern = collect_kernel()
    events += load_reported(reported)
    watch_recs: list[dict] = []
    for lg in logs:
        watch_recs += read_log(Path(lg))
    for r in watch_recs:
        if r.get("layer") == "http":
            r.setdefault("effect", "DEGRADE" if r.get("type") != "http_parked" else "DEGRADE")
            r["detail"] = f"{r.get('type')} {r.get('host')} {r.get('http_status')} {r.get('retry_after', r.get('retry_after_s', ''))}"
            events.append(r)
        elif r.get("layer") == "watch" and r.get("type") == "end" and r.get("status") != "ok":
            r.update(effect="STOP", detail=f"{r['job']} ended {r['status']} rc={r.get('returncode')}")
            events.append(r)
        elif r.get("layer") == "process":
            r.setdefault("effect", "STOP")
            events.append(r)
    events += [dict(s, effect="STOP") for s in scan_silent_stops(watch_recs)]
    for e in events:
        if str(e.get("job", "")).endswith("_probe"):
            e["probe"] = True
        e["class"] = classify(e)
    ranked = rank(events)
    corr = correlate(events)
    with open(out / "events.jsonl", "w", encoding="utf-8") as fh:
        for e in sorted(events, key=lambda e: e.get("ts") or e.get("first_ts") or ""):
            fh.write(json.dumps(e, ensure_ascii=False) + "\n")
    song = render_song(events, out) if render else {}
    summary = {"generated_at": now_iso(), "credit": CREDIT, "n_events": len(events), "ranked_causes": ranked,
               "correlations": corr, "search_stats": search_stats, "telemetry": tele, "kernel": kern,
               "run_files": len(run_files), "song": song}
    (out / "summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False, default=str))
    return summary


def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--log", required=True)
    r.add_argument("--job", required=True)
    r.add_argument("--interval", type=float, default=30.0)
    r.add_argument("--state-file")
    r.add_argument("command", nargs=argparse.REMAINDER)
    s = sub.add_parser("scan")
    s.add_argument("--log", required=True)
    c = sub.add_parser("collect")
    c.add_argument("--out", required=True)
    c.add_argument("--reported")
    c.add_argument("--log", action="append", default=[])
    c.add_argument("--day", default=dt.datetime.now(TZ).strftime("%Y-%m-%d"))
    c.add_argument("--no-render", action="store_true")
    a = ap.parse_args(argv)
    if a.cmd == "run":
        cmd = a.command[1:] if a.command[:1] == ["--"] else a.command
        return run_wrapped(Path(a.log), a.job, cmd, a.interval, a.state_file)
    if a.cmd == "scan":
        print(json.dumps(scan_silent_stops(read_log(Path(a.log))), indent=2))
        return 0
    summ = collect(Path(a.out), a.reported, a.log, a.day, render=not a.no_render)
    for x in summ["ranked_causes"]:
        print(f"{x['cause']:<20} score {x['score']:>6}  events {x['events']:>3}  occurrences {x['occurrences']:>5}  stops {x['stops']} stalls {x['stalls']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
