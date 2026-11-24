"""Engagement-ladder gate for the honeypot/DPI lab (Python mirror of lib/offsec/scope-ladder.ts).

Same three stages, same files, same audit hash-chain format as the TS ladder, so the
hub's /api/offsec/engagements scopes and audit trail cover this module too:

  Stage 1  capability ships OFF. Master switch: env OFFSEC_HONEYPOT=1.
  Stage 2  an ACTIVE, in-window engagement scope (data/offsec/scopes.json) must
           authorize the target (bind address / lab network label).
  Stage 3  per-action attestation: "authorized under scope <id>".

Every check (allowed or refused) is appended to local-data/scope-audit/audit.jsonl with
hash = sha256(prevHash + JSON.stringify(base)), byte-compatible with appendAudit() in TS.

Maturity: BUILT + TESTED. Provenance: CO-DESIGNED (S3v3n spec, assistant build).
"""
from __future__ import annotations

import hashlib
import json
import os
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

STAGE1_ENV = "OFFSEC_HONEYPOT"


def _root(root: Optional[str | Path]) -> Path:
    return Path(root or os.environ.get("OFFSEC_ROOT") or os.getcwd())


def scope_file(root=None) -> Path:
    return _root(root) / "data" / "offsec" / "scopes.json"


def audit_file(root=None) -> Path:
    return _root(root) / "local-data" / "scope-audit" / "audit.jsonl"


def _iso_now() -> str:
    # JS toISOString(): millisecond precision, Z suffix
    d = datetime.now(timezone.utc)
    return d.strftime("%Y-%m-%dT%H:%M:%S.") + f"{d.microsecond // 1000:03d}Z"


def _parse_iso(s: str) -> float:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def _js_stringify(obj: dict) -> str:
    """JSON.stringify equivalent for flat dicts: insertion order, no spaces, undefined dropped."""
    clean = {k: v for k, v in obj.items() if v is not None}
    return json.dumps(clean, separators=(",", ":"), ensure_ascii=False)


def list_scopes(root=None) -> list[dict]:
    f = scope_file(root)
    try:
        raw = json.loads(f.read_text("utf8"))
        return raw if isinstance(raw, list) else []
    except (OSError, ValueError):
        return []


def create_scope(*, name: str, authorization_ref: str, authorized_targets: list[str],
                 operator_identity: str, starts_at: str, ends_at: str,
                 client: str | None = None, active: bool = False, root=None) -> dict:
    if not name.strip():
        raise ValueError("name required")
    if not authorization_ref.strip():
        raise ValueError("authorizationRef required (SOW/ROE/authorization)")
    if not operator_identity.strip():
        raise ValueError("operatorIdentity required")
    targets = [t.strip().lower() for t in authorized_targets if t and t.strip()]
    if not targets:
        raise ValueError("at least one authorized target required")
    if _parse_iso(ends_at) < _parse_iso(starts_at):
        raise ValueError("endsAt must be after startsAt")
    now = _iso_now()
    scope = {
        "id": str(uuid.uuid4()), "name": name.strip()[:160], "client": client or None,
        "authorizationRef": authorization_ref.strip()[:400], "authorizedTargets": targets,
        "operatorIdentity": operator_identity.strip()[:160], "startsAt": starts_at,
        "endsAt": ends_at, "active": bool(active), "createdAt": now, "updatedAt": now,
        "lattice_sync": False,
    }
    scope = {k: v for k, v in scope.items() if v is not None}
    f = scope_file(root)
    f.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    all_scopes = list_scopes(root) + [scope]
    f.write_text(json.dumps(all_scopes, indent=2) + "\n", "utf8")
    os.chmod(f, 0o600)
    return scope


def target_matches(scope: dict, target: str) -> bool:
    """Identical semantics to targetMatches() in scope-ladder.ts."""
    t = target.strip().lower()
    if not t:
        return False
    for a in scope.get("authorizedTargets", []):
        if a == t or t.endswith("." + a):
            return True
        if a.endswith("*") and t.startswith(a[:-1]):
            return True
        if t.startswith(a):
            return True
    return False


@dataclass
class LadderCheck:
    allowed: bool
    stage: int
    reason: str
    scope: Optional[dict] = None


def check_ladder(*, capability: str, scope_id: str | None, target: str | None,
                 attestation: str | None, stage1_enabled: bool | None = None,
                 root=None, now: float | None = None) -> LadderCheck:
    if stage1_enabled is None:
        stage1_enabled = os.environ.get(STAGE1_ENV) == "1"
    if not stage1_enabled:
        return LadderCheck(False, 1, f"stage1_locked: {capability} disabled by default; set {STAGE1_ENV}=1 on an authorized lab host")
    scope = next((s for s in list_scopes(root) if s.get("id") == scope_id), None) if scope_id else None
    if not scope:
        return LadderCheck(False, 2, "stage2_no_scope: create + activate an engagement scope")
    if not scope.get("active"):
        return LadderCheck(False, 2, "stage2_scope_inactive: activate the scope", scope)
    t_now = now if now is not None else datetime.now(timezone.utc).timestamp()
    if t_now < _parse_iso(scope["startsAt"]) or t_now > _parse_iso(scope["endsAt"]):
        return LadderCheck(False, 2, "stage2_out_of_window: current time is outside the authorization window", scope)
    if target and not target_matches(scope, target):
        return LadderCheck(False, 2, f"stage2_target_not_in_scope: {target} is not in authorizedTargets", scope)
    att = (attestation or "").strip().lower()
    if not att or not (scope["id"].lower() in att or "authorized under scope" in att):
        return LadderCheck(False, 3, f'stage3_attestation_required: confirm "authorized under scope {scope["id"]}"', scope)
    return LadderCheck(True, 3, "ok", scope)


def append_audit(*, scope_id, capability, target=None, operator=None, attestation="",
                 allowed: bool, reason=None, root=None) -> dict:
    f = audit_file(root)
    f.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    prev = "genesis"
    try:
        lines = [l for l in f.read_text("utf8").strip().split("\n") if l]
        if lines:
            prev = json.loads(lines[-1])["hash"]
    except (OSError, ValueError, KeyError):
        prev = "genesis"
    base = {
        "id": str(uuid.uuid4()), "ts": _iso_now(), "scopeId": scope_id, "capability": capability,
        "target": target, "operator": operator, "attestation": (attestation or "")[:400],
        "allowed": allowed, "reason": reason, "prevHash": prev,
    }
    # JSON.stringify keeps scopeId:null (null != undefined); keep it explicitly.
    clean = {k: v for k, v in base.items() if v is not None or k == "scopeId"}
    canon = json.dumps(clean, separators=(",", ":"), ensure_ascii=False)
    h = hashlib.sha256((prev + canon).encode("utf8")).hexdigest()
    full = {**clean, "hash": h}
    with open(f, "a", encoding="utf8") as fh:
        fh.write(json.dumps(full, separators=(",", ":"), ensure_ascii=False) + "\n")
    os.chmod(f, 0o600)
    return full


def verify_audit_chain(root=None) -> tuple[bool, int, str]:
    """Recompute the whole chain. Returns (ok, entries, detail)."""
    f = audit_file(root)
    if not f.exists():
        return True, 0, "empty"
    prev = "genesis"
    n = 0
    for n, line in enumerate((l for l in f.read_text("utf8").split("\n") if l.strip()), 1):
        e = json.loads(line)
        h = e.pop("hash")
        if e.get("prevHash") != prev:
            return False, n, f"entry {n}: prevHash break"
        canon = json.dumps(e, separators=(",", ":"), ensure_ascii=False)
        if hashlib.sha256((prev + canon).encode("utf8")).hexdigest() != h:
            return False, n, f"entry {n}: hash mismatch (tampered)"
        prev = h
    return True, n, "ok"


def enforce(*, capability, scope_id, target, attestation, operator=None,
            stage1_enabled=None, root=None) -> LadderCheck:
    c = check_ladder(capability=capability, scope_id=scope_id, target=target,
                     attestation=attestation, stage1_enabled=stage1_enabled, root=root)
    append_audit(scope_id=scope_id, capability=capability, target=target, operator=operator,
                 attestation=attestation or "", allowed=c.allowed, reason=c.reason, root=root)
    return c
