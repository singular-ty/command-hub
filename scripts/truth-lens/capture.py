"""Archive capture records (S3v3n Method §31, §47).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Saves the bytes we actually saw (raw/<sha256>.<ext>), their hash, the accessed
time, and the nearest Wayback capture (reuses opsearch cache:). A page that later
disappears is an observation to investigate, not proof of suppression.
"""

from __future__ import annotations

import hashlib
import time
from pathlib import Path
from typing import Optional


def capture(url: str, content: bytes | str, outdir: Path, *, title: str = "", publisher: str = "", author: str = "",
            notes: str = "", wayback: Optional[dict] = None, ext: str = "html") -> dict:
    data = content.encode("utf-8", "replace") if isinstance(content, str) else (content or b"")
    digest = hashlib.sha256(data).hexdigest()
    raw = Path(outdir) / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    path = raw / f"{digest[:16]}.{ext}"
    if not path.exists():
        path.write_bytes(data)
    closest = (wayback or {}).get("closest") or {}
    return {
        "url": url, "title": title, "date_accessed": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "publisher": publisher,
        "author": author, "sha256": digest, "bytes": len(data), "saved_as": str(path),
        "archive_link": closest.get("url"), "archive_timestamp": closest.get("timestamp"),
        "archive_captures_listed": len((wayback or {}).get("neighbours") or []),
        "screenshot": None, "pdf": None, "notes": notes,
    }
