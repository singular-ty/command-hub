"""Pluggable, model-agnostic LLM backends. The core search engine runs without any of them.

Backends speak a tiny chat interface: a list of {role, content} messages in,
text out. Missing keys or unreachable servers return a structured skip, never a
invented completion.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

import requests

PROMPT_FILE = Path(__file__).resolve().parent / "prompts" / "axios_eye_of_truth.md"

KNOWN_BACKENDS = ("none", "openai", "ollama", "venice")


def load_system_prompt() -> str:
    if PROMPT_FILE.exists():
        return PROMPT_FILE.read_text(encoding="utf-8")
    return "You are a careful research assistant. Prefer primary sources. Do not invent citations."


def _env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


def resolve_backend(name: Optional[str] = None) -> dict:
    """Pick a backend from --backend / TRUTH_LENS_LLM. Default is none (no model)."""
    raw = (name or _env("TRUTH_LENS_LLM") or "none").strip().lower() or "none"
    if raw in {"off", "disabled", "disabled"}:
        raw = "none"
    if raw not in KNOWN_BACKENDS:
        return {"id": raw, "status": "skipped", "reason": f"unknown backend {raw!r}; known: {', '.join(KNOWN_BACKENDS)}"}
    if raw == "none":
        return {"id": "none", "status": "disabled", "reason": "no LLM configured; operator recipes stay deterministic"}
    if raw == "openai":
        key = _env("OPENAI_API_KEY") or _env("TRUTH_LENS_OPENAI_API_KEY")
        base = _env("OPENAI_BASE_URL") or _env("TRUTH_LENS_OPENAI_BASE_URL") or "https://api.openai.com/v1"
        model = _env("OPENAI_MODEL") or _env("TRUTH_LENS_OPENAI_MODEL") or "gpt-4o"
        if not key:
            return {"id": "openai", "status": "skipped", "reason": "OPENAI_API_KEY not set"}
        return {"id": "openai", "status": "ready", "base_url": base.rstrip("/"), "model": model, "auth": "api_key"}
    if raw == "ollama":
        base = _env("OLLAMA_URL") or _env("TRUTH_LENS_OLLAMA_URL") or "http://127.0.0.1:11434"
        model = _env("OLLAMA_MODEL") or _env("TRUTH_LENS_OLLAMA_MODEL") or "llama3.1"
        return {"id": "ollama", "status": "ready", "base_url": base.rstrip("/"), "model": model, "auth": "none"}
    if raw == "venice":
        key = _env("VENICE_API_KEY") or _env("TRUTH_LENS_VENICE_API_KEY")
        base = _env("VENICE_BASE_URL") or _env("TRUTH_LENS_VENICE_BASE_URL") or "https://api.venice.ai/api/v1"
        model = _env("VENICE_MODEL") or _env("TRUTH_LENS_VENICE_MODEL") or "llama-3.3-70b"
        if not key:
            return {"id": "venice", "status": "skipped", "reason": "VENICE_API_KEY not set"}
        return {"id": "venice", "status": "ready", "base_url": base.rstrip("/"), "model": model, "auth": "api_key"}
    return {"id": raw, "status": "skipped", "reason": "unhandled"}


def complete(
    messages: list[dict],
    *,
    backend: Optional[dict] = None,
    temperature: float = 0.2,
    top_p: float = 0.9,
    max_tokens: int = 1200,
    timeout: int = 60,
) -> dict:
    """Return {status, text, model, reason}. Never invents a completion on failure."""
    cfg = backend or resolve_backend()
    if cfg.get("status") != "ready":
        return {"status": cfg.get("status") or "skipped", "text": None, "model": cfg.get("model"), "reason": cfg.get("reason")}
    kind = cfg["id"]
    try:
        if kind in {"openai", "venice"}:
            url = cfg["base_url"] + "/chat/completions"
            headers = {"Authorization": f"Bearer {_key_for(kind)}", "Content-Type": "application/json", "Accept": "application/json"}
            body = {
                "model": cfg["model"],
                "messages": messages,
                "temperature": temperature,
                "top_p": top_p,
                "max_tokens": max_tokens,
            }
            resp = requests.post(url, json=body, headers=headers, timeout=timeout)
            if not resp.ok:
                return {"status": "error", "text": None, "model": cfg["model"], "reason": f"HTTP {resp.status_code}: {(resp.text or '')[:240]}"}
            data = resp.json()
            text = ((data.get("choices") or [{}])[0].get("message") or {}).get("content")
            if not text:
                return {"status": "error", "text": None, "model": cfg["model"], "reason": "empty completion"}
            return {"status": "ok", "text": text, "model": cfg["model"], "reason": "ok"}
        if kind == "ollama":
            url = cfg["base_url"] + "/api/chat"
            body = {
                "model": cfg["model"],
                "messages": messages,
                "stream": False,
                "options": {"temperature": temperature, "top_p": top_p, "num_predict": max_tokens},
            }
            resp = requests.post(url, json=body, timeout=timeout)
            if not resp.ok:
                return {"status": "error", "text": None, "model": cfg["model"], "reason": f"HTTP {resp.status_code}: {(resp.text or '')[:240]}"}
            data = resp.json()
            text = (data.get("message") or {}).get("content") or data.get("response")
            if not text:
                return {"status": "error", "text": None, "model": cfg["model"], "reason": "empty completion"}
            return {"status": "ok", "text": text, "model": cfg["model"], "reason": "ok"}
    except Exception as exc:  # noqa: BLE001
        return {"status": "error", "text": None, "model": cfg.get("model"), "reason": str(exc)}
    return {"status": "skipped", "text": None, "model": None, "reason": "unhandled backend"}


def _key_for(kind: str) -> str:
    if kind == "venice":
        return _env("VENICE_API_KEY") or _env("TRUTH_LENS_VENICE_API_KEY")
    return _env("OPENAI_API_KEY") or _env("TRUTH_LENS_OPENAI_API_KEY")


def research_expand(query: str, *, backend_name: Optional[str] = None, temperature: float = 0.2) -> dict:
    """Ask the configured model for extra operator-aware follow-ups. Core recipes do not depend on this."""
    cfg = resolve_backend(backend_name)
    system = load_system_prompt()
    user = (
        "The operator's query is:\n\n"
        f"{query}\n\n"
        "Propose up to 8 follow-up search queries that use advanced operators "
        "(site:, filetype:, intitle:, quoted phrases, minus-noise, archive.org). "
        "For each, one line: `query — why`. No captcha advice, no scraping advice, "
        "no claims that a result is true just because it ranks."
    )
    result = complete(
        [{"role": "system", "content": system}, {"role": "user", "content": user}],
        backend=cfg,
        temperature=temperature,
    )
    result["backend"] = cfg.get("id")
    return result
