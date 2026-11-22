"""Deterministic OSINT / advanced-search operator recipes.

These do not require an AI backend. An optional LLM can *add* more variants;
this module is the always-on core. Operators that only work on some engines
are labeled. This is query construction, not anti-bot evasion.
"""

from __future__ import annotations

from dataclasses import dataclass, asdict


@dataclass
class Recipe:
    query: str
    intent: str
    engines: str  # "most" | "google-like" | "archive" | "independent"
    note: str = ""


def expand(query: str) -> list[dict]:
    q = " ".join((query or "").split())
    if not q:
        return []
    quoted = f'"{q}"'
    recipes = [
        Recipe(q, "as-typed", "most", "The raw query; use this as the baseline cell."),
        Recipe(quoted, "exact-phrase", "most", "Data-void check: if almost nothing ranks, the phrasing itself may be rare."),
        Recipe(f"{q} site:.edu", "institutional-edu", "most", "Restrict to teaching/research hosts."),
        Recipe(f"{q} site:.gov", "institutional-gov", "most", "Restrict to government hosts (US-centric TLD)."),
        Recipe(f"{q} site:.ac.uk OR site:.edu.au", "institutional-ac", "google-like", "Other academic TLDs; not all engines honor OR."),
        Recipe(f"{q} filetype:pdf", "primary-pdf", "google-like", "Often papers, reports, scans. Bing uses filetype: too; Marginalia may not."),
        Recipe(f'intitle:"{q}"', "title-match", "google-like", "Pages with the phrase in the title."),
        Recipe(f"inurl:{q.split()[0]}", "url-token", "google-like", "First token in the URL; refine by hand."),
        Recipe(f"{q} -site:pinterest.com -site:reddit.com -site:youtube.com", "minus-noise", "google-like", "Drop common forums/media that crowd a first page."),
        Recipe(f"{q} before:2020", "date-before", "google-like", "Engine-specific (Google). Use only as a planned cell."),
        Recipe(f"{q} after:2020", "date-after", "google-like", "Engine-specific (Google). Use only as a planned cell."),
        Recipe(f"https://web.archive.org/web/*/{q.replace(' ', '+')}", "archive-wildcard", "archive", "Not a ranked web search; a starting archive.org URL pattern."),
        Recipe(f"{q} cache:", "cache", "google-like", "Google cache: operator is engine-specific and often stale; prefer archive.org."),
    ]
    return [asdict(r) for r in recipes]


def format_recipes(query: str) -> str:
    lines = [f"# Operator recipes for {query!r}", ""]
    for r in expand(query):
        lines.append(f"- **{r['intent']}** (`{r['engines']}`): `{r['query']}`")
        if r.get("note"):
            lines.append(f"  - {r['note']}")
    lines.append("")
    lines.append("Use official APIs where they accept the same operators; do not scrape a blocked HTML engine.")
    lines.append("")
    return "\n".join(lines)
