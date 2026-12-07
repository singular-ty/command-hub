# Skill pack: echonexus-signal-lock

| Field | Value |
|---|---|
| Id | **echonexus-signal-lock** (original name; AURORA BLACK also registers this pack as `aurora-signal-lock` with this id as an alias) |
| Provenance | **USER/Grok-ORIGINATED** (installed exactly as written) |
| Status | **IMPLEMENTED** (loaded verbatim from `hub-skills/echonexus-signal-lock/SKILL.md`) |
| Installer | `scripts/skills/install_echonexus_skill.sh` (sha256 `d8f88a6db7c7bad48790bff394fb8b1c62d6413bbc175b6fbf873c379d09d8b8`) |

The hub does not edit, reword or "fix" the pack. Modes: `off` (default), `auto`, `always`. API: `GET/POST /api/hub-skills` (hub token). Wired into `/api/dev-operator` and `/api/engines/[engine]/chat` when those routes are present.
