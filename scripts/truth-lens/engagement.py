"""ENGAGEMENT_ONLY User-Agent / client-hint / UUID spoofing for authorized pentest jobs.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Off by default. Unlocks only after the staged engagement ladder (same pattern as
lib/offsec/scope-ladder.ts):
  Stage 1  env flag TRUTH_LENS_ENGAGEMENT_SPOOF=1 on an authorized host
  Stage 2  an engagement scope file (json) that is active, in-window, and names the target
  Stage 3  per-action attestation string containing "authorized under scope <id>"
           AND (default since t967u, 2026-11-23) a priest-signed AXA1 glyph token bound to op="engagement",
           this target and this scope id. The typed phrase alone is refused: words never authorize.
           Legacy phrase-only mode needs an explicit TRUTH_LENS_GLYPH_ATTEST=0 on the host (logged in the reason).

Grok Bot's research / canary / OSINT_RECON path NEVER calls build_headers() with engagement=True.
When the gate refuses, the ordinary research UA is used and the refusal is returned so the caller
can log it. Nothing here invents a blocked engine's answer.
"""

from __future__ import annotations

import json
import os
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

LABEL = "ENGAGEMENT_ONLY"
RESEARCH_UA = "TruthLens/0.2 (+research; polite; blocks logged as data; no spoof)"
DEFAULT_SPOOF = {
    "user_agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "sec_ch_ua": '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
    "sec_ch_ua_mobile": "?0",
    "sec_ch_ua_platform": '"Windows"',
    "accept_language": "en-US,en;q=0.9",
}


@dataclass(frozen=True)
class GateResult:
    allowed: bool
    stage: int
    reason: str
    label: str = LABEL
    scope_id: Optional[str] = None


def load_scope(path: Path) -> Optional[dict]:
    if not path or not Path(path).exists():
        return None
    return json.loads(Path(path).read_text())


def check_ladder(*, stage1_enabled: Optional, scope: Optional[dict], target: str, attestation: str,
                 glyph_token: Optional[str] = None, keyring=None, require_glyph: Optional[bool] = None,
                 now: Optional[float] = None) -> GateResult:
    """Mirror of lib/offsec/scope-ladder.checkLadder for the Python research tools.

    BeliefFrameShield (glyph_private, AXIOGLYPH-X): the stage-3 phrase "authorized under scope <id>" is plain text,
    so any injected page or prompt can type it. With require_glyph (or TRUTH_LENS_GLYPH_ATTEST=1) stage 3 also needs
    a priest-signed AXA1 token bound to op="engagement", this target and this scope id.

    STRICT IS THE DEFAULT for engagement/offsec contexts (owner decision t967u). require_glyph=None resolves to
    strict unless the host sets TRUTH_LENS_GLYPH_ATTEST=0 (legacy phrase mode, reported in the reason). The
    research path (build_headers(engagement=False)) never reaches this ladder and is unchanged."""
    if not stage1_enabled:
        return GateResult(False, 1, "stage1_locked: set TRUTH_LENS_ENGAGEMENT_SPOOF=1 on an authorized host to unlock")
    if not scope:
        return GateResult(False, 2, "stage2_no_scope: pass an engagement scope json (active, in-window, names the target)")
    if not scope.get("active"):
        return GateResult(False, 2, "stage2_scope_inactive: activate the engagement scope", scope_id=scope.get("id"))
    now = time.time() if now is None else now
    try:
        starts = _parse_iso(scope["startsAt"])
        ends = _parse_iso(scope["endsAt"])
    except Exception as e:  # noqa: BLE001
        return GateResult(False, 2, f"stage2_bad_window: {e}", scope_id=scope.get("id"))
    if now < starts or now > ends:
        return GateResult(False, 2, "stage2_out_of_window: now is outside the authorization window", scope_id=scope.get("id"))
    targets = [t.casefold() for t in (scope.get("authorizedTargets") or [])]
    if target and not any(t in target.casefold() or target.casefold() in t for t in targets):
        return GateResult(False, 2, f"stage2_target_not_in_scope: {target!r} not in authorizedTargets", scope_id=scope.get("id"))
    att = (attestation or "").strip().casefold()
    sid = (scope.get("id") or "").casefold()
    if "authorized under scope" not in att or (sid and sid not in att):
        return GateResult(False, 3, 'stage3_attestation: per-action attestation must contain "authorized under scope <id>"',
                          scope_id=scope.get("id"))
    if require_glyph is None:
        require_glyph = strict_default()
    if require_glyph:
        if keyring is None or not glyph_token:
            return GateResult(False, 3, "stage3_glyph: a priest-signed AXA1 attestation token is required (words alone never authorize)",
                              scope_id=scope.get("id"))
        import glyph_private as GP
        v = GP.verify_attestation(glyph_token, keyring, "engagement", target, scope.get("id") or "", now=now)
        if not v["ok"]:
            return GateResult(False, 3, f"stage3_glyph: {v['reason']}", scope_id=scope.get("id"))
    return GateResult(True, 3, "ok" if require_glyph else "ok_legacy_phrase_mode: TRUTH_LENS_GLYPH_ATTEST=0 (glyph token not required)",
                      scope_id=scope.get("id"))


def strict_default() -> bool:
    """Strict glyph attestation is ON unless the host explicitly opts out with TRUTH_LENS_GLYPH_ATTEST=0/false/no."""
    return os.environ.get("TRUTH_LENS_GLYPH_ATTEST", "").strip().lower() not in ("0", "false", "no", "off")


def verify_ring(agent: str = "SQUAD:engagement-gate"):
    """Initiate ring (verify key only, cannot mint) from the operator's master key; None if no key on this host."""
    import glyph_private as GP
    m = GP.load_master()
    return GP.PriestGate(m).issue(agent) if m else None


def _parse_iso(s: str) -> float:
    # Accept Z / +00:00 / bare; no third-party deps.
    from datetime import datetime, timezone
    s = s.replace("Z", "+00:00")
    return datetime.fromisoformat(s).timestamp()


def env_stage1() -> bool:
    return os.environ.get("TRUTH_LENS_ENGAGEMENT_SPOOF", "").strip() in ("1", "true", "yes")


def build_headers(*, engagement: bool = False, scope_path: Optional[Path] = None, target: str = "",
                  attestation: str = "", config: Optional[dict] = None, glyph_token: Optional[str] = None,
                  keyring=None) -> tuple[dict, GateResult]:
    """Return (headers, gate). Research path: engagement=False → research UA, stage0 refuse.
    Engagement path: three-stage ladder; on refuse, returns the research UA and the refusal."""
    if not engagement:
        return ({"User-Agent": RESEARCH_UA, "X-Truth-Lens-Mode": "RESEARCH"}, GateResult(False, 0, "research_path: spoof never used"))
    scope = load_scope(Path(scope_path)) if scope_path else None
    if glyph_token and keyring is None:
        keyring = verify_ring()
    gate = check_ladder(stage1_enabled=env_stage1(), scope=scope, target=target, attestation=attestation,
                        glyph_token=glyph_token, keyring=keyring)
    if not gate.allowed:
        return ({"User-Agent": RESEARCH_UA, "X-Truth-Lens-Mode": "RESEARCH", "X-Engagement-Gate": gate.reason}, gate)
    cfg = {**DEFAULT_SPOOF, **(config or {})}
    headers = {
        "User-Agent": cfg["user_agent"],
        "sec-ch-ua": cfg["sec_ch_ua"],
        "sec-ch-ua-mobile": cfg["sec_ch_ua_mobile"],
        "sec-ch-ua-platform": cfg["sec_ch_ua_platform"],
        "Accept-Language": cfg["accept_language"],
        "X-Truth-Lens-Mode": LABEL,
        "X-Engagement-Scope": gate.scope_id or "",
    }
    if cfg.get("session_uuid"):
        headers["X-Engagement-Session"] = str(cfg["session_uuid"])
    elif cfg.get("mint_uuid"):
        headers["X-Engagement-Session"] = str(uuid.uuid4())
    return headers, gate
