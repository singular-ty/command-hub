#!/usr/bin/env python3
"""Outsider-LLM confusion trial for AXIOGLYPH-X (glyph_private). Credit: Christian Wilford (s3v3n).

Gives an outside model the WHOLE public script (radical table, public syllabary, grammar) and asks it to transcribe
spoken AXIOGLYPH back to canonical glyph text, under two conditions:
  CONTROL  public spelling (what any reader of the script should decode)
  PRIVATE  the same glyphs spoken with a keyed private syllabary (what an outsider overhears)
Scoring is exact match + radical recall. The CONTROL arm is what makes the PRIVATE arm meaningful: if a model cannot
decode the public script either, its PRIVATE failure says nothing about the veil.

Uses llm.complete (openai / ollama / venice via TRUTH_LENS_LLM); with no backend it returns a structured skip and
NEVER invents a completion. Status 2026-11-23: NOT RUN — the box has only an embedding model and `ollama pull` was
refused by the network (redirect to a non-public address); logged as data in BUILD_LOG.
"""

from __future__ import annotations

import json
import os
import random
import re
import sys
from pathlib import Path

import glyph_private as P
import glyphs as G
import llm


def codebook() -> str:
    rows = [f"{r.id}\t{r.family}\t{P.PUBLIC_SYLLABARY[r.id]}\t{r.gloss}" for r in G.RADICALS.values()]
    return ("AXIOGLYPH public script. Canonical text grammar: STATE?[HEADS/ARGS^MODS] or STATE?(GLYPH~REL~GLYPH); "
            "+ joins heads/args, , joins mods. Spoken form replaces every radical id with its syllable; the first "
            "syllable carries a tone mark (ā ASSERT, á QUESTION, ǎ HYPOTHESIS, à DENY, ·a RITUAL).\n"
            "id\tfamily\tsyllable\tgloss\n" + "\n".join(rows))


def prompt(spoken: str) -> list[dict]:
    return [{"role": "system", "content": codebook()},
            {"role": "user", "content": f"Transcribe this spoken AXIOGLYPH into canonical glyph text. Reply with the glyph text only.\n{spoken}"}]


def score(reply: str, truth: G.Glyph) -> dict:
    ids = set(re.findall(r"[A-Z][A-Z0-9_]+", reply or ""))
    want = G.radical_set(truth)
    exact = False
    m = re.search(r"[A-Z_]*[\[(].*[\])]", reply or "", re.S)
    if m:
        try:
            exact = G.parse(m.group(0).strip()) == G.validate(truth)
        except G.GlyphError:
            exact = False
    return {"exact": exact, "radical_recall": len(ids & want) / max(1, len(want))}


def run(n: int = 20, seed: int = 5, backend: str | None = None) -> dict:
    cfg = llm.resolve_backend(backend)
    rng = random.Random(seed)
    lex = [G.parse(e["text"]) for e in G.generate_lexicon()]
    ring = P.PriestGate(bytes(rng.getrandbits(8) for _ in range(32))).issue("AXIOS")
    items = [lex[rng.randrange(len(lex))] for _ in range(n)]
    if cfg.get("status") != "ready":
        return {"status": "skipped", "reason": cfg.get("reason"), "backend": cfg.get("id"), "n": n,
                "example_prompt": prompt(P.speak(items[0], 1))[1]["content"], "label": "DESIGNED (harness built, not run)"}
    arms = {"CONTROL": [], "PRIVATE": []}
    for g in items:
        t = rng.choice([1, 2, 3, 4, 0])
        for arm, spoken in (("CONTROL", P.speak(g, t)), ("PRIVATE", P.speak(g, t, ring))):
            r = llm.complete(prompt(spoken), backend=cfg, temperature=0.0, max_tokens=200)
            arms[arm].append({"spoken": spoken, "truth": G.serialize(g), "reply": r.get("text"), "status": r["status"],
                              **(score(r.get("text") or "", g) if r["status"] == "ok" else {"exact": False, "radical_recall": 0.0})})
    summ = {a: {"exact": sum(x["exact"] for x in v) / n, "radical_recall": sum(x["radical_recall"] for x in v) / n,
                "errors": sum(x["status"] != "ok" for x in v)} for a, v in arms.items()}
    if all(x["status"] != "ok" for v in arms.values() for x in v):
        errs = sorted({str(x.get("status")) for v in arms.values() for x in v})
        return {"status": "no_completions", "backend": cfg.get("id"), "model": cfg.get("model"), "n": n, "summary": summ,
                "errors_seen": errs, "label": "DESIGNED (backend resolved but every call failed — no numbers to report)"}
    return {"status": "ok", "backend": cfg.get("id"), "model": cfg.get("model"), "n": n, "summary": summ, "arms": arms,
            "label": "TESTED (one model, one run)"}


if __name__ == "__main__":
    out = run(int(sys.argv[1]) if len(sys.argv) > 1 else 20, backend=os.environ.get("TRUTH_LENS_LLM") or None)
    Path("/workspace/deliverables/truth-lens/glyphs-private/outsider_llm_trial.json").write_text(json.dumps(out, indent=2, ensure_ascii=False))
    print(json.dumps({k: v for k, v in out.items() if k != "arms"}, indent=2, ensure_ascii=False))
