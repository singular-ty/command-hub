#!/usr/bin/env python3
"""
Ingest Operation Tumbleweed Data-Dumps into structured records.

Reads byte-identical *copies* of the OneDrive vault dumps (never writes back to
the originals). Normalizes encodings/whitespace in memory, redacts credential
spans, dedupes paragraphs, parses records (date, source, author/speaker, text,
cited patents), and annotates contested wording without rewriting source text:

  - "Axiom" is a contested alias for AXIOS
  - "Shadow Veil" is a contested wording for Shadow Reclamation

Raw record text is written only to a gitignored local-data path. The committed
report has counts, sha256s, and patent lists — no raw dump text, no secret values.

Usage:
  python3 scripts/tumbleweed/ingest_dumps.py \\
    --dumps-dir <copy-of-files> \\
    --out-records <gitignored.json> \\
    --report <committed-report.json> \\
    [--merge-existing tumbleweed-sources.json] \\
    [--out-sources combined-sources.json] \\
    [--expected-sha256 SHA256SUMS] \\
    [--zip <copy-of-zip>]

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import unicodedata
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")

# Hard credential patterns. Values are never stored in the report.
HARD_SECRETS = [
    ("openai-like-sk", re.compile(r"sk-[A-Za-z0-9_-]{16,}")),
    ("github-pat-classic", re.compile(r"ghp_[A-Za-z0-9]{20,}")),
    ("github-pat", re.compile(r"github_pat_[A-Za-z0-9_]{20,}")),
    ("aws-access-key", re.compile(r"AKIA[0-9A-Z]{16}")),
    ("slack-token", re.compile(r"xox[baprs]-[A-Za-z0-9-]{10,}")),
    ("private-key-block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
]

# Legacy loose assignment regex used by export_sources.py (for comparison only).
LOOSE_ASSIGN = re.compile(
    r"(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|"
    r"AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|"
    r"-----BEGIN [A-Z ]*PRIVATE KEY|"
    r"(?i:pass(word|wd)?|api[_-]?key|secret|token)\s*[:=]\s*\S{6,})"
)
ASSIGN = re.compile(
    r"(?i)(?P<key>pass(?:word|wd)?|api[_-]?key|secret|token)\s*[:=]\s*(?P<rhs>\S{6,})"
)

CONTESTED = [
    (re.compile(r"\bAxiom\b"), "Axiom", "contested alias for AXIOS — source text left unchanged"),
    (re.compile(r"\bShadow Veil\b", re.I), "Shadow Veil", "contested wording for Shadow Reclamation — source text left unchanged"),
]

# US grants 7–8 digits, applications YYYY + 7 digits with optional kind code, optional commas/spaces.
PATENT_RE = re.compile(
    r"\b(?:(?:U\.?\s*S\.?\s*(?:Patent\s*)?)|(?:Patent\s+(?:No\.?|Number|#)?\s*:?\s*(?:U\.?\s*S\.?\s*)?))?"
    r"(?:US\s?)?"
    r"(?P<num>\d{4}[/\s]?\d{7}|\d{1,2},?\d{3},?\d{3}|\d{7,11})"
    r"(?P<kind>\s?[A-Z]\d)?"
    r"\b",
    re.I,
)
PATENT_CONTEXT = re.compile(r"(US|U\.S\.|patent|patents|uspto)", re.I)

END_DOC = re.compile(
    r"^\s*(END OF(?: EXPANDED)? REPORT|# End of Comprehensive Data Categorization|END OF COMPREHENSIVE.*)\s*$",
    re.I,
)
BOOK_START = re.compile(r"^\s*BOOK STARTS HERE\s*$", re.I)
BANNER = re.compile(r"^={20,}\s*$")
FILE_LABEL = re.compile(r"^datadump(?:-\d+)?\s*$", re.I)
PLACEHOLDER_DATE = re.compile(r"\[insert date\]|tbd|n/?a|todo", re.I)
DATE_ON_FIELD = re.compile(
    r"^\s*Date\s*:\s*(.+?)\s*$",
    re.I,
)
AUTHOR_ON_FIELD = re.compile(r"^\s*Author\s*:\s*(.+?)\s*$", re.I)
TITLE_ON_FIELD = re.compile(r"^\s*Title\s*:\s*(.+?)\s*$", re.I)
SPEAKER_LINE = re.compile(
    r"^\s*(?:\*\*)?(User|Assistant|Human|ChatGPT|Grok|Claude|Gemini|System|Axiom)(?:\*\*)?\s*:\s+",
    re.I,
)
# Date values we will accept (not event dates buried in prose).
DATE_VALUE = re.compile(
    r"^\s*(?:"
    r"(?P<iso>(?:19|20)\d{2}-\d{2}-\d{2})"
    r"|(?P<mdy>\d{1,2}/\d{1,2}/(?:19|20)\d{2})"
    r"|(?P<mon>(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+(?:19|20)\d{2})"
    r")\s*$",
    re.I,
)


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def parse_sha256sums(text: str) -> dict[str, str]:
    """Parse `sha256sum` output (hash  path) into a map of basename -> hash."""
    out = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split(None, 1)
        if len(parts) != 2:
            continue
        digest, path = parts
        out[Path(path).name] = digest
    return out


def looks_like_credential_rhs(rhs: str) -> bool:
    """True when the assigned value looks like a secret, not a short English word."""
    if not rhs or len(rhs) < 8:
        return False
    if re.fullmatch(r"[A-Za-z][A-Za-z'-]{0,14}", rhs):
        return False
    classes = sum(
        [
            bool(re.search(r"[a-z]", rhs)),
            bool(re.search(r"[A-Z]", rhs)),
            bool(re.search(r"\d", rhs)),
            bool(re.search(r"[^A-Za-z0-9]", rhs)),
        ]
    )
    if len(rhs) >= 16 and classes >= 2:
        return True
    if len(rhs) >= 12 and classes >= 3:
        return True
    if re.match(r"^(sk-|ghp_|github_pat_|AKIA|xox[baprs]-)", rhs):
        return True
    return False


def redact_secrets(text: str) -> tuple[str, list[dict]]:
    """Redact credential spans in place. Returns (text, events without values)."""
    events: list[dict] = []

    def mark(kind: str, start: int) -> None:
        line_no = text.count("\n", 0, start) + 1
        events.append({"kind": kind, "line_no": line_no})

    out = text
    # Work on a list of replacements applied from left to right on the original? Safer: iterate patterns on current string.
    for kind, cre in HARD_SECRETS:
        def sub_hard(m, kind=kind):
            mark(kind, m.start())
            return f"[REDACTED:{kind}]"
        out = cre.sub(sub_hard, out)

    def sub_assign(m):
        rhs = m.group("rhs")
        if not looks_like_credential_rhs(rhs):
            return m.group(0)
        key = m.group("key").lower()
        if "pass" in key:
            kind = "password-assignment"
        elif "api" in key:
            kind = "api-key-assignment"
        elif "token" in key:
            kind = "token-assignment"
        else:
            kind = "secret-assignment"
        mark(kind, m.start())
        return f"{m.group('key')}=[REDACTED:{kind}]"

    out = ASSIGN.sub(sub_assign, out)
    return out, events


def loose_hits_not_redacted(original: str, redacted: str) -> int:
    """Count lines the legacy regex would drop that we did not redact."""
    n = 0
    for a, b in zip(original.splitlines(), redacted.splitlines()):
        if LOOSE_ASSIGN.search(a) and a == b and "[REDACTED:" not in b:
            n += 1
    # lines only in original if lengths differ — compare by index up to min, then leftover original lines
    oa, rb = original.splitlines(), redacted.splitlines()
    if len(oa) != len(rb):
        for line in oa[len(rb):]:
            if LOOSE_ASSIGN.search(line):
                n += 1
    return n


def normalize_bytes(raw: bytes) -> dict:
    bom = raw.startswith(b"\xef\xbb\xbf")
    body = raw[3:] if bom else raw
    replaced = 0
    try:
        text = body.decode("utf-8")
        encoding = "utf-8"
    except UnicodeDecodeError:
        text = body.decode("utf-8", "replace")
        encoding = "utf-8-replace"
        replaced = text.count("\ufffd")
    crlf = text.count("\r\n")
    cr_only = text.count("\r") - crlf
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = unicodedata.normalize("NFC", text)
    # Strip trailing spaces/tabs per line; keep paragraph structure.
    text = "\n".join(line.rstrip(" \t") for line in text.split("\n"))
    return {
        "text": text,
        "encoding": encoding,
        "bom_stripped": bom,
        "crlf_converted": crlf,
        "cr_converted": cr_only,
        "utf8_replacements": replaced,
        "bytes": len(raw),
    }


def paragraph_key(text: str) -> str:
    n = unicodedata.normalize("NFC", text)
    n = re.sub(r"\s+", " ", n).strip().lower()
    return hashlib.sha256(n.encode("utf-8")).hexdigest() if n else ""


def substantial(text: str, min_len: int = 80) -> bool:
    return len(re.sub(r"\s+", " ", text).strip()) >= min_len


def extract_patents(text: str) -> list[str]:
    """Return unique normalized patent numbers (US + digits + optional kind)."""
    found: list[str] = []
    seen: set[str] = set()
    for m in PATENT_RE.finditer(text):
        # Require a US/patent cue in the match or a short left context, to skip bare years and IDs.
        window = text[max(0, m.start() - 24) : m.end() + 8]
        raw = m.group(0)
        if not (PATENT_CONTEXT.search(raw) or PATENT_CONTEXT.search(window) or raw.strip().upper().startswith("US")):
            continue
        digits = re.sub(r"\D", "", m.group("num"))
        kind = (m.group("kind") or "").replace(" ", "").upper()
        # Filter obviously too-short / year-only
        if len(digits) < 7:
            continue
        # 4-digit years alone already excluded by {7,}
        num = "US" + digits + kind
        if num not in seen:
            seen.add(num)
            found.append(num)
    return found


def contested_annotations(text: str) -> list[dict]:
    out = []
    for cre, term, note in CONTESTED:
        hits = list(cre.finditer(text))
        if hits:
            out.append({"term": term, "count": len(hits), "annotation": note})
    return out


def parse_date_value(value: str) -> str | None:
    value = value.strip()
    if not value or PLACEHOLDER_DATE.search(value):
        return None
    m = DATE_VALUE.match(value)
    if not m:
        return None
    if m.group("iso"):
        return m.group("iso")
    if m.group("mdy"):
        mm, dd, yy = m.group("mdy").split("/")
        return f"{int(yy):04d}-{int(mm):02d}-{int(dd):02d}"
    # Month name
    try:
        cleaned = re.sub(r",", "", m.group("mon"))
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        for fmt in ("%B %d %Y", "%b %d %Y", "%b. %d %Y"):
            try:
                return datetime.strptime(cleaned, fmt).strftime("%Y-%m-%d")
            except ValueError:
                continue
    except Exception:
        return None
    return None


def extract_header_meta(segment: str) -> dict:
    title = None
    author = None
    date = None
    speakers: list[str] = []
    for i, line in enumerate(segment.splitlines()):
        if i > 80 and title and (author or date):
            # still scan speakers in the body below
            break
        tm = TITLE_ON_FIELD.match(line)
        if tm and tm.group(1).strip() and not title:
            title = tm.group(1).strip()
            continue
        am = AUTHOR_ON_FIELD.match(line)
        if am and am.group(1).strip() and not author:
            author = am.group(1).strip()
            continue
        dm = DATE_ON_FIELD.match(line)
        if dm and date is None:
            date = parse_date_value(dm.group(1))
            continue
        if not title:
            s = line.strip()
            if s and not FILE_LABEL.match(s) and not BANNER.match(s) and not BOOK_START.match(s):
                if s.startswith("#"):
                    title = s.lstrip("#").strip() or title
    for line in segment.splitlines():
        sm = SPEAKER_LINE.match(line)
        if sm:
            sp = sm.group(1)
            if sp not in speakers:
                speakers.append(sp)
    return {"title": title, "author": author, "date": date, "speakers": speakers}


def split_documents(text: str) -> list[dict]:
    """Split a dump file into document segments at clear boundaries only."""
    lines = text.splitlines()
    segments: list[list[str]] = []
    cur: list[str] = []

    def flush():
        nonlocal cur
        body = "\n".join(cur).strip("\n")
        if body.strip():
            segments.append(cur)
        cur = []

    i = 0
    while i < len(lines):
        line = lines[i]
        if BOOK_START.match(line):
            if any(x.strip() and not BOOK_START.match(x) for x in cur):
                flush()
            # collapse consecutive BOOK STARTS HERE lines into the new segment
            cur.append(line)
            i += 1
            while i < len(lines) and (BOOK_START.match(lines[i]) or not lines[i].strip()):
                cur.append(lines[i])
                i += 1
            continue
        if BANNER.match(line) and i + 2 < len(lines) and BANNER.match(lines[i + 2]):
            # title banner — start a new doc if we already have substance
            if sum(1 for x in cur if x.strip()) > 8:
                flush()
            cur.extend([line, lines[i + 1], lines[i + 2]])
            i += 3
            continue
        cur.append(line)
        if END_DOC.match(line):
            flush()
        i += 1
    flush()
    out = []
    for idx, seglines in enumerate(segments, 1):
        raw = "\n".join(seglines).strip("\n")
        meta = extract_header_meta(raw)
        out.append({"index": idx, "text": raw, **meta})
    if not out and text.strip():
        meta = extract_header_meta(text)
        out.append({"index": 1, "text": text, **meta})
    return out


def chunks(text: str, size: int = 4000):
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


def seed_seen_from_existing(records: list[dict]) -> set[str]:
    seen: set[str] = set()
    for r in records:
        t = r.get("text") or ""
        for para in re.split(r"\n\s*\n", t):
            if substantial(para):
                k = paragraph_key(para)
                if k:
                    seen.add(k)
    return seen


def dedupe_text(text: str, seen: set[str]) -> tuple[str, int, int]:
    """Drop substantial paragraphs already in `seen`; add new ones to `seen`.

    Returns (kept_text, unique_paras, duplicate_paras).
    """
    kept = []
    unique = dup = 0
    parts = re.split(r"(\n\s*\n)", text)  # keep delimiters
    buf = ""
    for part in parts:
        if re.fullmatch(r"\n\s*\n", part or ""):
            buf += part
            continue
        if substantial(part):
            k = paragraph_key(part)
            if k in seen:
                dup += 1
                buf = ""  # drop pending delimiter too
                continue
            if k:
                seen.add(k)
            unique += 1
        buf += part
        kept.append(buf)
        buf = ""
    if buf.strip():
        kept.append(buf)
    return "".join(kept).strip(), unique, dup


def zip_entry_timestamps(zip_path: Path) -> list[dict]:
    out = []
    with zipfile.ZipFile(zip_path) as zf:
        for info in zf.infolist():
            out.append(
                {
                    "name": Path(info.filename).name,
                    "timestamp_as_stored": "{:04d}-{:02d}-{:02d} {:02d}:{:02d}:{:02d}".format(*info.date_time),
                    "timezone": "unspecified (ZIP DOS timestamp)",
                }
            )
    return out


def ingest_dir(
    dumps_dir: Path,
    *,
    existing_records: list[dict] | None = None,
    expected_sha256: dict[str, str] | None = None,
    zip_path: Path | None = None,
) -> dict:
    def _is_dump_file(p: Path) -> bool:
        if not p.is_file():
            return False
        if p.name.startswith("SHA256") or p.suffix.lower() in {".zip", ".json", ".sha256", ".md"}:
            return False
        return p.suffix.lower() in {".txt", ".text"} or p.suffix == ""

    files = sorted((p for p in dumps_dir.iterdir() if _is_dump_file(p)), key=lambda p: p.name)
    if not files:
        raise SystemExit(f"no files in {dumps_dir}")

    seen = seed_seen_from_existing(existing_records or [])
    existing_para_count = len(seen)

    records: list[dict] = []
    file_reports = []
    secret_kinds: Counter = Counter()
    secret_total = 0
    loose_not_redacted = 0
    annot_counts: Counter = Counter()
    patents_all: list[str] = []
    patents_set: set[str] = set()
    dup_within = 0
    dup_existing = 0
    unique_kept_paras = 0
    crlf_files = 0
    bom_files = 0
    utf8_repl = 0

    for path in files:
        raw = path.read_bytes()
        digest = sha256_bytes(raw)
        expected = (expected_sha256 or {}).get(path.name)
        if expected_sha256 is not None and expected != digest:
            raise SystemExit(
                f"sha256 mismatch for {path.name}: copy={digest} expected={expected or 'MISSING'}"
            )
        norm = normalize_bytes(raw)
        if norm["crlf_converted"]:
            crlf_files += 1
        if norm["bom_stripped"]:
            bom_files += 1
        utf8_repl += norm["utf8_replacements"]

        redacted, events = redact_secrets(norm["text"])
        secret_total += len(events)
        for ev in events:
            secret_kinds[ev["kind"]] += 1
        loose_not_redacted += loose_hits_not_redacted(norm["text"], redacted)

        for ann in contested_annotations(redacted):
            annot_counts[ann["term"]] += ann["count"]

        # File-level patent list (before paragraph drop, so citations in duplicate
        # copies are still attributed to this file in the report).
        file_patents = extract_patents(redacted)
        for p in file_patents:
            if p not in patents_set:
                patents_set.add(p)
                patents_all.append(p)

        segments = split_documents(redacted)
        file_records = 0
        file_unique = file_dup = 0
        # Distinguish dups already in existing vs dups only within dumps
        for seg in segments:
            before_existing = set(seen)  # snapshot not needed per para; we track via counts
            kept, uniq, dup = dedupe_text(seg["text"], seen)
            file_unique += uniq
            file_dup += dup
            unique_kept_paras += uniq
            if not kept.strip():
                continue
            title = seg.get("title") or path.name
            author = seg.get("author")
            date = seg.get("date")
            speakers = seg.get("speakers") or []
            speaker = speakers[0] if speakers else (author or None)
            cited = extract_patents(kept)
            anns = contested_annotations(kept)
            for j, chunk in enumerate(chunks(kept), 1):
                rec = {
                    "source_kind": "data-dump",
                    "source_id": f"Data-Dumps_OperationTumbleweed/{path.name}#{seg['index']}.{j}",
                    "source_title": title,
                    "source_date": date,
                    "source_sha256": digest,
                    "source_file": path.name,
                    "segment_index": seg["index"],
                    "chunk_index": j,
                    "author": author or "",
                    "speaker": speaker or "",
                    "cited_patents": cited,
                    "annotations": anns,
                    "subject": "",
                    "subject_type": "",
                    "text": chunk.strip(),
                }
                records.append(rec)
                file_records += 1

        # Approximate split of duplicates: those whose keys were already in the
        # existing-corpus seed vs those added from earlier dump files. We compute
        # from dump-only by re-reading is too late; track below after all files
        # using file_dup as "duplicate paragraphs skipped" and split later.
        file_reports.append(
            {
                "name": path.name,
                "bytes": norm["bytes"],
                "sha256": digest,
                "encoding": norm["encoding"],
                "crlf_converted": norm["crlf_converted"],
                "bom_stripped": norm["bom_stripped"],
                "utf8_replacements": norm["utf8_replacements"],
                "segments": len(segments),
                "records_kept": file_records,
                "unique_paragraphs_kept": file_unique,
                "duplicate_paragraphs_skipped": file_dup,
                "patents_cited": file_patents,
                "secrets_redacted": sum(1 for ev in events),
            }
        )
        dup_within += file_dup  # refined below if we can

    # Refine duplicate split: we cannot perfectly recover after the fact, but
    # seed size vs current lets us report totals honestly.
    # file_dup already includes both existing-corpus and within-dump dups.
    dates = [r["source_date"] for r in records if r.get("source_date")]
    authors = Counter(r["author"] for r in records if r.get("author"))
    kinds_note = dict(secret_kinds)

    report = {
        "ingestedAt": datetime.now(ET).strftime("%Y-%m-%d %H:%M %Z"),
        "ingestedAt_iso": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "policy": {
            "originals": "never modified; only copies were read",
            "raw_text": "gitignored local-data only; not committed",
            "claims": "DOCUMENTED (stated in a source), claim_status=unverified; nothing OBSERVED",
            "physical_quantum_claims": "HYPOTHESIS unless independently measured",
            "contested_wording": [
                "Axiom is a contested alias for AXIOS — annotated, source text not rewritten",
                "Shadow Veil is a contested wording for Shadow Reclamation — annotated, source text not rewritten",
            ],
            "material_label": "research operation sources and claims with provenance; not labeled lore, myth, or fiction",
        },
        "originals": {
            "vault_path": "onedrive-vault/xboxlive777account/raw/Data-Dumps_OperationTumbleweed",
            "zip_path": "onedrive-vault/xboxlive777account/raw/Data-Dumps_OperationTumbleweed.zip",
            "files": [
                {
                    "name": f["name"],
                    "bytes": f["bytes"],
                    "sha256": f["sha256"],
                    "matches_expected": True if not expected_sha256 else expected_sha256.get(f["name"]) == f["sha256"],
                }
                for f in file_reports
            ],
            "zip": None,
        },
        "normalization": {
            "files": len(file_reports),
            "crlf_files": crlf_files,
            "bom_files": bom_files,
            "utf8_replacements": utf8_repl,
        },
        "secrets": {
            "redacted_count": secret_total,
            "kinds": kinds_note,
            "loose_regex_hits_not_redacted": loose_not_redacted,
            "note": "values are not recorded",
        },
        "dedupe": {
            "existing_corpus_paragraphs_seeded": existing_para_count,
            "unique_paragraphs_kept": unique_kept_paras,
            "duplicate_paragraphs_skipped": sum(f["duplicate_paragraphs_skipped"] for f in file_reports),
            "note": "substantial paragraphs (>=80 normalized chars) are hashed and kept once; later copies are skipped. Short lines stay with their kept segment.",
        },
        "records": {
            "kept": len(records),
            "by_source_file": {f["name"]: f["records_kept"] for f in file_reports},
            "with_date": len(dates),
            "with_author": sum(1 for r in records if r.get("author")),
            "authors": dict(authors),
            "date_range": {"min": min(dates) if dates else None, "max": max(dates) if dates else None},
        },
        "sources": {
            "kind": "data-dump",
            "files": len(file_reports),
            "file_reports": [
                {k: v for k, v in f.items() if k != "patents_cited"} | {"patents_cited_count": len(f["patents_cited"])}
                for f in file_reports
            ],
        },
        "patents_cited": {
            "unique": len(patents_all),
            "numbers": patents_all,
        },
        "annotations": {
            "Axiom": {
                "count": int(annot_counts.get("Axiom", 0)),
                "annotation": "contested alias for AXIOS — source text left unchanged",
            },
            "Shadow Veil": {
                "count": int(annot_counts.get("Shadow Veil", 0)),
                "annotation": "contested wording for Shadow Reclamation — source text left unchanged",
            },
        },
    }
    if zip_path and zip_path.is_file():
        report["originals"]["zip"] = {
            "name": zip_path.name,
            "sha256": sha256_file(zip_path),
            "entries": zip_entry_timestamps(zip_path),
        }
        if expected_sha256 and zip_path.name in expected_sha256:
            report["originals"]["zip"]["matches_expected"] = expected_sha256[zip_path.name] == report["originals"]["zip"]["sha256"]
    return {"records": records, "report": report}


def records_to_sources_payload(existing: list[dict], dump_records: list[dict]) -> dict:
    return {"records": list(existing) + list(dump_records)}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dumps-dir", required=True, help="Directory of byte-identical dump copies (not the vault originals)")
    ap.add_argument("--out-records", required=True, help="Gitignored JSON of dump records (includes text)")
    ap.add_argument("--report", required=True, help="Text-free ingest report (safe to commit)")
    ap.add_argument("--merge-existing", default=None, help="Existing tumbleweed-sources.json to dedupe against and merge")
    ap.add_argument("--out-sources", default=None, help="Combined sources JSON (gitignored)")
    ap.add_argument("--expected-sha256", default=None, help="sha256sum file to verify copies against locked originals")
    ap.add_argument("--zip", default=None, help="Copy of Data-Dumps_OperationTumbleweed.zip (optional, for pack timestamps + hash)")
    a = ap.parse_args(argv)

    expected = None
    if a.expected_sha256:
        expected = parse_sha256sums(Path(a.expected_sha256).read_text(encoding="utf-8"))

    existing = []
    if a.merge_existing:
        payload = json.loads(Path(a.merge_existing).read_text(encoding="utf-8"))
        existing = payload["records"] if isinstance(payload, dict) and "records" in payload else payload

    result = ingest_dir(
        Path(a.dumps_dir),
        existing_records=existing,
        expected_sha256=expected,
        zip_path=Path(a.zip) if a.zip else None,
    )
    out_records = Path(a.out_records)
    out_records.parent.mkdir(parents=True, exist_ok=True)
    out_records.write_text(json.dumps({"records": result["records"]}, ensure_ascii=False))
    report_path = Path(a.report)
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(result["report"], indent=2, ensure_ascii=False) + "\n")
    if a.out_sources:
        Path(a.out_sources).parent.mkdir(parents=True, exist_ok=True)
        Path(a.out_sources).write_text(json.dumps(records_to_sources_payload(existing, result["records"]), ensure_ascii=False))
    summary = {
        "records_kept": result["report"]["records"]["kept"],
        "secrets_redacted": result["report"]["secrets"]["redacted_count"],
        "unique_patents": result["report"]["patents_cited"]["unique"],
        "duplicates_skipped": result["report"]["dedupe"]["duplicate_paragraphs_skipped"],
    }
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
