#!/usr/bin/env python3
"""
Operation Tumbleweed source export (box-local; output is NOT committed because it
contains raw document / conversation text).

Reads:
  --site   the Operation-Tumbleweed website folder (OneDrive vault copy)
  --docs   the tumble-weed research notes folder (+ TXT-Documents tumbleweed files)
  --vault  the ChatGPT/Ghostlight vault sqlite index
Writes a JSON dataset { records: [...] } where every record carries
source_kind / source_id / source_title / source_date / source_sha256 for citation.
Messages from other people's profiles (e.g. jerry) are excluded. Lines that look
like credentials are dropped before export.

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
"""
import argparse, hashlib, html, json, re, sqlite3
from pathlib import Path

SECRET = re.compile(r"(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY|(?i:pass(word|wd)?|api[_-]?key|secret|token)\s*[:=]\s*\S{6,})")

CORE_CONVERSATIONS = {
    "670c0a85-0fb8-8004-830b-947cc8b05038",  # Operation Tumbleweed SITREP
    "670f2398-9778-8004-8025-8a77a1e29e0e",  # Project Overview and Assets
    "670c4e0e-1758-8004-8fb4-8d82248233fc",  # Disable Mouse Side Buttons
    "6711525a-3bf8-8004-a001-b5749461df90",  # User Inquiry Acknowledgment
    "6731ab12-5634-8004-8f23-715848c26839",  # Antigravity Aerospace Applications Summary
    "68f5b478-0434-832a-95f6-0976b82c13c2",  # Tumbleweed codebox merge
    "6717df8d-4ab0-8004-b61c-ee0b06938a42",  # Report Comparison Assistance
    "673f84b8-34a0-8004-9b7a-56d062012169",  # Document Merging Plan
    "670f4444-d010-8004-a3df-e5c45e5e8303",  # Honeywell Bechtel Financial Analysis
    "670ff7a8-1d6c-8004-9f82-8d15ea6d0117",  # Merge Information Request
    "670ffd19-0ecc-8004-aa73-2cbcadd12549",  # Truth Map and Connections
}
EXCLUDED_PROFILES = {"jerry"}

PROGRAM_PAGES = {"project-aurora", "project-thor", "tr-3b-black-manta", "zodiac-program", "majestic-12-re-programs", "operation-looking-glass", "black-budget-programs", "special-access-programs-and-black-budget-projects", "saps-black-budget"}
TECH_PAGES = {"advanced-materials", "directed-energy-weapons-dews", "nanotechnology-for-energy-storage", "hypersonic-and-stealth-technologies", "antigravity-and-propulsion-systems", "interdimensional-communication", "extraterrestrial-tech", "extraterrestrial-technology-reverse-engineering"}
TOPIC_PAGES = {"conclusion", "entities-overview", "patents", "patents-technologies", "financial-discrepancies", "major-companies", "notable-scientists-engineers", "use-of-shell-companies"}
NAV = re.compile(r"Operation Tumbleweed Home Entities Overview Patents & Technologies Extraterrestrial Tech RE SAPs & Black-Budget Financial Discrepancies Conclusion 🔍|© 2024 Operation Tumbleweed\. All rights reserved\.")


def scrub(text):
    kept, dropped = [], 0
    for line in text.splitlines():
        if SECRET.search(line):
            dropped += 1
            continue
        kept.append(line)
    return "\n".join(kept), dropped


def chunks(text, size=4000):
    paras, cur = re.split(r"\n\s*\n", text), ""
    for p in paras:
        if len(cur) + len(p) > size and cur:
            yield cur
            cur = ""
        cur += p + "\n\n"
        while len(cur) > size * 2:
            yield cur[:size]
            cur = cur[size:]
    if cur.strip():
        yield cur


def sha(b):
    return hashlib.sha256(b).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--site", required=True)
    ap.add_argument("--docs", nargs="*", default=[])
    ap.add_argument("--vault", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    records, stats = [], {"site_pages": 0, "site_empty": [], "docs": 0, "doc_chunks": 0, "conversations": 0, "messages": 0, "secret_lines_dropped": 0}
    site = Path(a.site)
    for f in sorted([site / "index.html", *sorted((site / "pages").glob("*.htm*"))]):
        raw = f.read_bytes()
        rel = f"Operation-Tumbleweed/{f.relative_to(site)}"
        if not raw.strip():
            stats["site_empty"].append(rel)
            continue
        t = raw.decode("utf8", "replace")
        heads = [html.unescape(re.sub(r"<[^>]+>", "", h)).strip() for h in re.findall(r"<h[1-3][^>]*>(.*?)</h[1-3]>", t, flags=re.S)]
        heads = [h for h in heads if h and h != "Operation Tumbleweed"]
        body = re.sub(r"<script.*?</script>|<style.*?</style>", " ", t, flags=re.S)
        body = re.sub(r"<(br|/p|/li|/h\d|/div)[^>]*>", "\n", body)
        text = html.unescape(re.sub(r"<[^>]+>", " ", body))
        text = NAV.sub(" ", re.sub(r"[ \t]+", " ", text))
        text, d = scrub(text)
        stats["secret_lines_dropped"] += d
        stem = f.stem
        subject, stype = None, None
        if stem not in TOPIC_PAGES and stem != "index" and heads:
            subject = re.sub(r"\s*\([^)]*\)\s*$", "", heads[0]).strip()
            stype = "program" if stem in PROGRAM_PAGES else "technology" if stem in TECH_PAGES else "organization"
        records.append({"source_kind": "website-page", "source_id": rel, "source_title": heads[0] if heads else stem, "source_date": None, "source_sha256": sha(raw), "subject": subject or "", "subject_type": stype or "", "text": text.strip()})
        stats["site_pages"] += 1
    for dpath in a.docs:
        p = Path(dpath)
        files = sorted(x for x in (p.rglob("*") if p.is_dir() else [p]) if x.is_file())
        for f in files:
            raw = f.read_bytes()
            if not raw.strip():
                continue
            text, d = scrub(raw.decode("utf8", "replace"))
            stats["secret_lines_dropped"] += d
            stats["docs"] += 1
            for i, c in enumerate(chunks(text)):
                records.append({"source_kind": "document", "source_id": f"{f.name}#{i + 1}", "source_title": f.name, "source_date": None, "source_sha256": sha(raw), "subject": "", "subject_type": "", "text": c.strip()})
                stats["doc_chunks"] += 1
    con = sqlite3.connect(a.vault)
    convs = {r[0]: r for r in con.execute("select id, title, create_time, profile from conversations")}
    tw = {r[0] for r in con.execute("select distinct conversation_id from messages_fts where messages_fts match 'tumbleweed'")}
    for cid in sorted(CORE_CONVERSATIONS | tw):
        meta = convs.get(cid)
        if not meta or (meta[3] or "") in EXCLUDED_PROFILES or (meta[3] or "") == "gemini":
            continue
        core = cid in CORE_CONVERSATIONS
        rows = con.execute("select role, create_time, text from messages_fts where conversation_id=? and role in ('user','assistant') order by create_time", (cid,)).fetchall()
        used = 0
        for idx, (role, ct, text) in enumerate(rows):
            if not text or (not core and "tumbleweed" not in text.lower()):
                continue
            text, d = scrub(text)
            stats["secret_lines_dropped"] += d
            for j, c in enumerate(chunks(text)):
                records.append({"source_kind": "vault-conversation", "source_id": cid, "source_title": meta[1], "source_date": (ct or meta[2] or "")[:10] or None, "source_sha256": None, "subject": "", "subject_type": "", "role": role, "message_index": idx + 1, "text": c.strip()})
            used += 1
        if used:
            stats["conversations"] += 1
            stats["messages"] += used
    Path(a.out).write_text(json.dumps({"records": records}, ensure_ascii=False))
    print(json.dumps(stats, indent=1))


if __name__ == "__main__":
    main()
