"""Append-only hypothesis ledger: question → prediction → test → result → next questions."""

from __future__ import annotations

import json
from pathlib import Path


def entry(query: str, *, prediction: str | None, test: dict, result: dict, next_questions: list[dict], when: str) -> dict:
    return {
        "question": query,
        "prediction": prediction or None,
        "prediction_declared": bool(prediction),
        "test": test,
        "result": result,
        "next_questions": next_questions,
        "recorded_at": when,
    }


def append(path: Path, entries: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as f:
        for e in entries:
            f.write(json.dumps(e, ensure_ascii=False) + "\n")
