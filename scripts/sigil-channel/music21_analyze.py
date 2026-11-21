#!/usr/bin/env python3
"""music21 chord analysis for the sigil channel tone layer.
stdin: {"midi": [60, 64, 67]}  stdout: one JSON line.
Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
"""
import json
import sys


def main() -> None:
    try:
        req = json.loads(sys.stdin.read() or "{}")
        midi = [int(m) for m in req.get("midi", [])]
        if not midi or len(midi) > 8 or any(m < 0 or m > 127 for m in midi):
            raise ValueError("midi must be 1..8 notes in 0..127")
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"bad request: {e}"}))
        return
    try:
        import music21
        from music21 import chord
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"music21 not importable: {e}"}))
        return
    c = chord.Chord(midi)
    root = c.root()
    print(json.dumps({
        "ok": True,
        "music21Version": music21.__version__,
        "commonName": c.commonName,
        "pitchedCommonName": c.pitchedCommonName,
        "quality": c.quality,
        "isConsonant": bool(c.isConsonant()),
        "forteClass": c.forteClass,
        "root": root.name if root is not None else "",
        "normalOrder": list(c.normalOrder),
    }))


if __name__ == "__main__":
    main()
