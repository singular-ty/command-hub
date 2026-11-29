#!/usr/bin/env python3
"""hub_bridge — JSON-in / JSON-out bridge so the Command Hub can call the Truth Lens Python tools.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

    python3 hub_bridge.py taxonomy
    python3 hub_bridge.py grade   '{"old":"CORRELATED","new":"DOCUMENTED","new_source":false,"confidence":0.6}'
    python3 hub_bridge.py tier    '{"url":"https://patents.google.com/patent/US10144532B2/en","kind":""}'
    python3 hub_bridge.py recall  '{"query":"Pais","memory":"/path/memory.jsonl"}'
    python3 hub_bridge.py engagement '{"check":true,"scope":{…},"target":"…","attestation":"…"}'

Pure local computation: no network, no keys. The Python modules stay the single source of truth;
the hub never re-implements evidence rules in TypeScript.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import evidence  # noqa: E402
import provenance  # noqa: E402


def taxonomy(_: dict) -> dict:
    return {
        "states": list(evidence.STATES),
        "kernel_states": evidence.KERNEL_STATES,
        "evidential": sorted(evidence.EVIDENTIAL),
        "interpretive": sorted(evidence.INTERPRETIVE),
        "absence_states": list(evidence.ABSENCE_STATES),
        "confidence_unit": {str(k): v for k, v in evidence.KERNEL_CONFIDENCE.items()},
        "confidence_0_5": {str(k): v for k, v in evidence.CONFIDENCE_SCALE.items()},
        "source_tiers": {str(k): v for k, v in provenance.TIER_LABELS.items()},
        "rule": "Kernel §7: no silent promotion. Interpretive → evidential needs NEW evidence (a source not already cited).",
    }


def grade(a: dict) -> dict:
    old = evidence.normalize_state(a["old"]) if a.get("old") else None
    new = evidence.normalize_state(a["new"])
    promo = evidence.is_promotion(old, new)
    new_source = bool(a.get("new_source"))
    allowed = (not promo) or new_source
    out = {"old": old and evidence.display_state(old), "new": evidence.display_state(new), "is_promotion": promo,
           "new_source": new_source, "allowed": allowed,
           "verdict": "ALLOWED" if allowed else "BLOCKED: SILENT PROMOTION (kernel §7) — cite a new source first",
           "class": "EVIDENTIAL" if new in evidence.EVIDENTIAL else ("DISPROVEN" if new == "DISPROVEN" else "INTERPRETIVE")}
    if a.get("confidence") is not None:
        c = float(a["confidence"])
        out["confidence"] = {"unit": evidence.to_unit(evidence.from_unit(c)), "label": evidence.unit_label(c)}
    if a.get("url") or a.get("kind"):
        out["source_tier"] = provenance.source_tier(a.get("url", ""), a.get("kind", ""))
    return out


def tier(a: dict) -> dict:
    ov = a.get("override")
    return provenance.source_tier(a.get("url", ""), a.get("kind", ""), int(ov) if ov is not None else None, a.get("override_reason", ""))


def recall(a: dict) -> dict:
    from memory import MemoryStore
    ms = MemoryStore(Path(a["memory"]))
    res = ms.recall(a.get("query", ""))
    res["chain"] = ms.verify_chain()
    return res


def engagement(a: dict) -> dict:
    """ENGAGEMENT_ONLY gate CHECK (no request is sent, no headers are returned). Off unless all three stages pass."""
    if not os.path.exists(os.path.join(HERE, "engagement.py")):
        return {"present": False, "status": "NOT_BUILT"}
    import engagement as eng
    out = {"present": True, "label": eng.LABEL, "stage1_enabled": eng.env_stage1(), "research_ua": eng.RESEARCH_UA,
           "ladder": ["stage 1: TRUTH_LENS_ENGAGEMENT_SPOOF=1 on an authorized host",
                      "stage 2: active, in-window engagement scope that names the target",
                      'stage 3: per-action attestation containing "authorized under scope <id>"',
                      "stage 3 (strict, default): priest-signed AXA1 glyph token bound to engagement/target/scope"],
           "strict_glyph_attest": eng.strict_default(),
           "research_path": "never uses the engagement option (build_headers(engagement=False))"}
    if a.get("check"):
        keyring = None
        if a.get("glyph_token"):
            try:
                keyring = eng.verify_ring()
            except ImportError:
                # Verifier deps (e.g. numpy) missing: no keyring, check_ladder fails closed.
                keyring = None
        g = eng.check_ladder(stage1_enabled=eng.env_stage1(), scope=a.get("scope"), target=a.get("target", ""),
                             attestation=a.get("attestation", ""), glyph_token=a.get("glyph_token") or None,
                             keyring=keyring)
        out["gate"] = {"allowed": g.allowed, "stage": g.stage, "reason": g.reason, "scope_id": g.scope_id}
    return out


OPS = {"taxonomy": taxonomy, "grade": grade, "tier": tier, "recall": recall, "engagement": engagement}


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv or argv[0] not in OPS:
        print(json.dumps({"ok": False, "error": f"op must be one of {sorted(OPS)}"}))
        return 2
    try:
        arg = json.loads(argv[1]) if len(argv) > 1 else {}
        print(json.dumps({"ok": True, "op": argv[0], "result": OPS[argv[0]](arg)}, ensure_ascii=False, default=str))
        return 0
    except (ValueError, KeyError, TypeError) as e:
        print(json.dumps({"ok": False, "op": argv[0], "error": str(e)}))
        return 1
    except Exception as e:
        print(json.dumps({"ok": False, "op": argv[0], "error": f"{type(e).__name__}: {e}"}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
