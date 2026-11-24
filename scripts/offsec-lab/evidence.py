"""Evidence bundle with hashes + chain of custody, built so a report survives scrutiny.

Bundle layout (one directory per bundle):
  original/        byte-exact copies of acquired artifacts (pcap, session log) -- never edited
  analysis/        derived outputs (DPI JSON/Markdown) -- produced from copies, re-derivable
  manifest.json    bundle id, scope id, operator, host facts, every file's sha256 + size
  custody.jsonl    hash-chained custody events (acquired, hashed, analyzed, sealed, verified)
  SEAL             sha256 of canonical manifest (+ HMAC-SHA256 if OFFSEC_EVIDENCE_KEY is set)

What this gives you: integrity (any byte change is detected), provenance (who/when/which
scope/what tool version), and an ordered custody trail. What it does NOT give you by itself:
legal admissibility. That still needs a human custodian who can testify to collection, and
counsel's review. HMAC proves integrity to key holders; it is not a third-party signature or
trusted timestamp (RFC 3161 TSA stamping is DESIGNED, not built).

Maturity: BUILT + TESTED. Provenance: CO-DESIGNED.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import platform
import shutil
import socket
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

TOOL_VERSION = "offsec-lab/honeypot-dpi 0.1.0"


def sha256_file(p: str | Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _utc(ts: float | None = None) -> str:
    return datetime.fromtimestamp(ts or time.time(), timezone.utc).isoformat(timespec="milliseconds")


def _canon(obj) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


class Custody:
    def __init__(self, path: Path):
        self.path = path
        self.prev = "genesis"
        if path.exists():
            lines = [l for l in path.read_text("utf8").splitlines() if l.strip()]
            if lines:
                self.prev = json.loads(lines[-1])["hash"]

    def log(self, action: str, actor: str, **detail):
        base = {"ts": _utc(), "action": action, "actor": actor, "detail": detail, "prevHash": self.prev}
        h = hashlib.sha256(self.prev.encode() + _canon(base)).hexdigest()
        with open(self.path, "a", encoding="utf8") as fh:
            fh.write(json.dumps({**base, "hash": h}, separators=(",", ":")) + "\n")
        self.prev = h
        return h


def _files(bundle: Path) -> list[dict]:
    rows = []
    for sub in ("original", "analysis"):
        for p in sorted((bundle / sub).rglob("*")):
            if p.is_file():
                rows.append({"path": str(p.relative_to(bundle)), "sha256": sha256_file(p), "bytes": p.stat().st_size})
    return rows


def _seal(manifest: dict) -> dict:
    digest = hashlib.sha256(_canon(manifest)).hexdigest()
    seal = {"manifest_sha256": digest, "hmac_sha256": None}
    key = os.environ.get("OFFSEC_EVIDENCE_KEY")
    if key:
        seal["hmac_sha256"] = hmac.new(key.encode(), _canon(manifest), hashlib.sha256).hexdigest()
    return seal


def build_bundle(out_dir: str | Path, *, artifacts: list[str | Path], analysis: dict[str, str | bytes],
                 scope_id: str | None, operator: str, case_ref: str = "", notes: str = "") -> Path:
    bundle = Path(out_dir) / f"EVB-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}-{uuid.uuid4().hex[:6]}"
    (bundle / "original").mkdir(parents=True)
    (bundle / "analysis").mkdir()
    cust = Custody(bundle / "custody.jsonl")
    for a in artifacts:
        a = Path(a)
        src_hash = sha256_file(a)
        dst = bundle / "original" / a.name
        shutil.copy2(a, dst)
        if sha256_file(dst) != src_hash:
            raise IOError(f"copy of {a} does not match source hash")
        cust.log("acquired", operator, source=str(a), sha256=src_hash, bytes=a.stat().st_size,
                 source_mtime_utc=_utc(a.stat().st_mtime))
    for name, content in analysis.items():
        data = content.encode() if isinstance(content, str) else content
        (bundle / "analysis" / name).write_bytes(data)
        cust.log("analyzed", TOOL_VERSION, output=f"analysis/{name}", sha256=hashlib.sha256(data).hexdigest(),
                 derived_from="original/* (copies; originals untouched)")
    manifest = {
        "bundle_id": bundle.name, "created_utc": _utc(), "tool": TOOL_VERSION,
        "engagement_scope_id": scope_id, "operator": operator, "case_ref": case_ref, "notes": notes,
        "host": {"hostname": socket.gethostname(), "platform": platform.platform(),
                 "python": platform.python_version()},
        "clock_note": "timestamps are host clock UTC; no trusted timestamp authority applied",
        "files": _files(bundle),
    }
    (bundle / "manifest.json").write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", "utf8")
    seal = _seal(manifest)
    (bundle / "SEAL").write_text(json.dumps(seal, indent=2) + "\n", "utf8")
    cust.log("sealed", operator, manifest_sha256=seal["manifest_sha256"], hmac=bool(seal["hmac_sha256"]))
    return bundle


def verify_bundle(bundle: str | Path) -> dict:
    bundle = Path(bundle)
    problems = []
    manifest = json.loads((bundle / "manifest.json").read_text("utf8"))
    seal = json.loads((bundle / "SEAL").read_text("utf8"))
    want = _seal(manifest)
    if want["manifest_sha256"] != seal["manifest_sha256"]:
        problems.append("manifest.json changed after sealing")
    if seal.get("hmac_sha256"):
        if not os.environ.get("OFFSEC_EVIDENCE_KEY"):
            problems.append("bundle is HMAC-sealed; set OFFSEC_EVIDENCE_KEY to verify it")
        elif not hmac.compare_digest(want["hmac_sha256"] or "", seal["hmac_sha256"]):
            problems.append("HMAC seal mismatch")
    listed = {f["path"]: f for f in manifest["files"]}
    actual = {f["path"]: f for f in _files(bundle)}
    for p, f in listed.items():
        if p not in actual:
            problems.append(f"missing file {p}")
        elif actual[p]["sha256"] != f["sha256"]:
            problems.append(f"hash mismatch {p}")
    for p in actual.keys() - listed.keys():
        problems.append(f"unlisted file added {p}")
    prev = "genesis"
    for i, line in enumerate((l for l in (bundle / "custody.jsonl").read_text("utf8").splitlines() if l.strip()), 1):
        e = json.loads(line)
        h = e.pop("hash")
        if e["prevHash"] != prev or hashlib.sha256(prev.encode() + _canon(e)).hexdigest() != h:
            problems.append(f"custody chain broken at event {i}")
            break
        prev = h
    return {"bundle": bundle.name, "ok": not problems, "problems": problems, "files": len(listed)}


def record_verification(bundle: str | Path, actor: str) -> dict:
    res = verify_bundle(bundle)
    Custody(Path(bundle) / "custody.jsonl").log("verified", actor, ok=res["ok"], problems=res["problems"])
    return res
