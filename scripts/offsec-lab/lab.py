#!/usr/bin/env python3
"""Honeypot + DPI lab orchestrator. Every mode passes the engagement ladder first.

  selftest  Full pipeline inside a fresh isolated netns (unshare -rn): ladder -> capture ->
            bait services -> scripted lab visitor -> DPI -> sealed evidence bundle -> verify.
            Uses a throwaway lab scope in a temp root unless --root is given.
  analyze   DPI an existing pcap you are authorized to hold (ladder-gated) -> JSON + Markdown.
  verify    Re-verify an evidence bundle (no gate: read-only integrity check).
  serve     Run bait services on the HOST loopback for an active scope (session logs only;
            packet capture needs the netns or CAP_NET_RAW). Ctrl-C to stop.

Nothing here connects to, scans, or answers back to any outside host.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import dpi  # noqa: E402
import evidence  # noqa: E402
import honeypot  # noqa: E402
import ladder  # noqa: E402

LAB_PORTS = {"ssh": 2222, "http": 8081, "redis": 6379, "docker": 2375, "telnet": 2323, "raw": 3333, "tls": 8443}
CAPABILITY = "offsec.honeypot_dpi"


def _gate(args, target: str, action: str) -> ladder.LadderCheck:
    c = ladder.enforce(capability=f"{CAPABILITY}.{action}", scope_id=args.scope, target=target,
                       attestation=args.attest, operator=args.operator, root=args.root)
    if not c.allowed:
        print(json.dumps({"blocked": True, "stage": c.stage, "reason": c.reason}), file=sys.stderr)
        sys.exit(3)
    return c


def _lab_scope(root: Path, operator: str) -> dict:
    now = datetime.now(timezone.utc)
    return ladder.create_scope(
        name="LAB selftest — isolated netns loopback", client="singularity-defense (internal)",
        authorization_ref="LAB-SELFTEST: own isolated network namespace; no third-party hosts",
        authorized_targets=["127.0.0.1", "lab-netns"], operator_identity=operator,
        starts_at=(now - timedelta(minutes=1)).isoformat().replace("+00:00", "Z"),
        ends_at=(now + timedelta(minutes=30)).isoformat().replace("+00:00", "Z"),
        active=True, root=root)


async def _run_lab(work: Path, tarpit_ms: int) -> tuple[Path, Path, dict]:
    import pcapio
    import lab_visitor
    pcap = work / "lab-capture.pcap"
    log = work / "honeypot-sessions.jsonl"
    sniffer = pcapio.Sniffer("lo", pcap).start()
    specs = [honeypot.ServiceSpec(n, p, "127.0.0.1", tarpit_ms if n == "ssh" else 0) for n, p in LAB_PORTS.items()]
    hp = await honeypot.Honeypot(specs, log).start()
    t0 = time.time()
    visited = await asyncio.get_running_loop().run_in_executor(None, lab_visitor.playbook, "127.0.0.1", LAB_PORTS)
    await asyncio.sleep(0.3)
    await hp.stop()
    n = sniffer.stop()
    return pcap, log, {"frames_captured": n, "visitor_bytes_back": visited, "lab_seconds": round(time.time() - t0, 2),
                       "sessions": hp.stats["sessions"]}


def cmd_selftest(args):
    if not honeypot.in_isolated_netns():
        if os.environ.get("_OFFSEC_IN_NETNS") == "1":
            sys.exit("netns setup failed: more than loopback visible")
        # re-exec inside a brand-new user+network namespace: only `lo`, no route anywhere
        env = {**os.environ, "_OFFSEC_IN_NETNS": "1"}
        return subprocess.call(["unshare", "-rn", sys.executable, *sys.argv], env=env)
    subprocess.run(["ip", "link", "set", "lo", "up"], check=True)
    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    root = Path(args.root) if args.root else Path(tempfile.mkdtemp(prefix="offsec-lab-root-"))
    args.root = root
    os.environ[ladder.STAGE1_ENV] = "1"  # lab selftest only; real runs need the operator to set it
    scope = _lab_scope(root, args.operator) if not args.scope else next(
        s for s in ladder.list_scopes(root) if s["id"] == args.scope)
    args.scope = scope["id"]
    args.attest = args.attest or f"authorized under scope {scope['id']}"
    _gate(args, "127.0.0.1", "selftest")
    work = Path(tempfile.mkdtemp(prefix="offsec-lab-run-"))
    pcap, log, run = asyncio.run(_run_lab(work, args.tarpit_ms))
    _gate(args, "lab-netns", "analyze")
    report = dpi.analyze(pcap)
    md = dpi.render_markdown(report)
    bundle = evidence.build_bundle(out, artifacts=[pcap, log],
                                   analysis={"dpi-report.json": json.dumps(report, indent=2), "dpi-report.md": md},
                                   scope_id=scope["id"], operator=args.operator, case_ref="LAB-SELFTEST",
                                   notes="Synthetic lab traffic from lab_visitor.py against our own honeypot inside an isolated netns.")
    ver = evidence.record_verification(bundle, args.operator)
    ok_chain = ladder.verify_audit_chain(root)
    summary = {"bundle": str(bundle), "verify": ver, "audit_chain": ok_chain, "run": run,
               "findings": [(f["rule"], f["severity"], f["title"]) for f in report["findings"]],
               "severity_counts": report["severity_counts"], "flows": len(report["flows"])}
    print(json.dumps(summary, indent=2))
    return 0 if ver["ok"] and ok_chain[0] else 1


def cmd_analyze(args):
    _gate(args, args.target, "analyze")
    report = dpi.analyze(args.pcap)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    stem = Path(args.pcap).stem
    (out / f"{stem}.dpi.json").write_text(json.dumps(report, indent=2))
    (out / f"{stem}.dpi.md").write_text(dpi.render_markdown(report))
    if args.bundle:
        b = evidence.build_bundle(out, artifacts=[args.pcap], analysis={"dpi-report.json": json.dumps(report, indent=2),
                                  "dpi-report.md": dpi.render_markdown(report)}, scope_id=args.scope,
                                  operator=args.operator, case_ref=args.case_ref or "")
        print(json.dumps(evidence.record_verification(b, args.operator)))
    print(json.dumps(report["severity_counts"]))


def cmd_verify(args):
    res = evidence.verify_bundle(args.bundle)
    print(json.dumps(res, indent=2))
    return 0 if res["ok"] else 1


def cmd_serve(args):
    _gate(args, args.host, "serve")
    specs = [honeypot.ServiceSpec(n, p, args.host, args.tarpit_ms if n == "ssh" else 0)
             for n, p in LAB_PORTS.items() if honeypot.bind_allowed(args.host, p)[0]]

    async def main():
        hp = await honeypot.Honeypot(specs, args.log).start()
        print(f"serving {[ (s.name, s.port) for s in specs ]} on {args.host}; log -> {args.log}")
        try:
            await asyncio.Event().wait()
        finally:
            await hp.stop()
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--root", help="hub root holding data/offsec/scopes.json (default: $OFFSEC_ROOT or cwd)")
    ap.add_argument("--scope", help="engagement scope id")
    ap.add_argument("--attest", help='attestation, e.g. "authorized under scope <id>"')
    ap.add_argument("--operator", default=os.environ.get("USER", "operator"))
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("selftest"); s.add_argument("--out", required=True); s.add_argument("--tarpit-ms", type=int, default=0)
    a = sub.add_parser("analyze"); a.add_argument("pcap"); a.add_argument("--out", required=True)
    a.add_argument("--target", required=True, help="scope target this capture belongs to")
    a.add_argument("--bundle", action="store_true"); a.add_argument("--case-ref")
    v = sub.add_parser("verify"); v.add_argument("bundle")
    sv = sub.add_parser("serve"); sv.add_argument("--host", default="127.0.0.1")
    sv.add_argument("--log", default="local-data/honeypot/sessions.jsonl"); sv.add_argument("--tarpit-ms", type=int, default=0)
    args = ap.parse_args(argv)
    return {"selftest": cmd_selftest, "analyze": cmd_analyze, "verify": cmd_verify, "serve": cmd_serve}[args.cmd](args)


if __name__ == "__main__":
    sys.exit(main() or 0)
