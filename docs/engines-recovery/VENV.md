# Engines smoke venv

Hub engine runners prefer `<ENGINES_ROOT>/.venv/bin/python`.

## Create (from the engines checkout)

```bash
cd "${ENGINES_ROOT:-/workspace/singular-ty-engines}"
python3 -m venv .venv
.venv/bin/pip install -U pip
.venv/bin/pip install -r requirements-smoke.txt
```

`requirements-smoke.txt` pulls `click`, `PyYAML`, and `requests` (no ML stack).

## Honesty rules

- If `.venv` is missing, routes fall back to system `python3` but **must not** claim a green smoke or healthy engine when the script fails or deps are absent.
- `/api/engines/axios/status` returns a `venv` object: `present`, `path`, `python_source`, and a `bootstrap` command when missing.
- Never invent `SMOKE_OK` / `HANDSHAKE_OK`.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
