#!/usr/bin/env python3
"""Regenerate config/companion/MODEL_CATALOG.json from Nova's MODEL_REGISTRY.yaml + the GPT t1350u historical roster.
Usage: python3 scripts/companion/gen-model-catalog.py path/to/MODEL_REGISTRY.yaml
The EchoNexus config/echonexus/MODEL_REGISTRY.yaml is merged live at runtime (lib/companion-ai/model-catalog.ts)."""
import json, sys, yaml
src = sys.argv[1] if len(sys.argv) > 1 else "build-notes/local-ai-research/MODEL_REGISTRY.yaml"
r = yaml.safe_load(open(src))
out = []
def add(**k):
    base = {"tag": None, "label": "", "roles": [], "capabilities": [], "capsVerified": False, "sizeGB": None, "contextMax": None, "abliterated": False, "fitsVram": None, "runtime": "ollama", "source": "", "control": None, "note": None}
    base.update(k); out.append(base)
for m in r["models"]:
    caps = m.get("capabilities") or []
    add(tag=m["ollama_tag"], label=m["id"], roles=[m["role"]], capabilities=caps, capsVerified=bool(caps), sizeGB=m.get("size_gb"), contextMax=m.get("context_max"),
        abliterated="abliterated" in m["ollama_tag"], fitsVram=m.get("fit", {}).get("full_vram"), source="nova-registry-2026-11-29", control=m.get("control_baseline"), note=m.get("note"))
    for a in m.get("alt_tags") or []:
        add(tag=a, label=m["id"] + " (alt tag)", roles=[m["role"]], capabilities=caps, capsVerified=bool(caps), contextMax=m.get("context_max"), abliterated="abliterated" in a, source="nova-registry-2026-11-29")
    cb = m.get("control_baseline")
    if cb and not any(o["tag"] == cb for o in out):
        q = cb.startswith("qwen3.8")
        add(tag=cb, label=m["id"] + " control (base, not abliterated)", roles=["control_baseline"], capabilities=["thinking", "tools", "vision"] if q else [], capsVerified=q, sizeGB=18 if q else None,
            source="nova-registry-2026-11-29", note="base model kept as a quality control next to the abliterated pick")
roster = [
    ("LLaMA 2", "llama2-uncensored:7b", ["chat"], "uncensored fine-tune preferred over base llama2:7b", True, "llama2:7b"),
    ("Mistral 7B", "dolphin-mistral:7b", ["chat"], "Dolphin (uncensored) variant preferred over base mistral:7b", True, "mistral:7b"),
    ("Mixtral 8x7B / Dolphin-Mixtral", "dolphin-mixtral:8x7b", ["chat"], "26 GB: CPU offload on 16 GB VRAM; Dolphin (uncensored) variant", True, "mixtral:8x7b"),
    ("DPO-tuned Mixtral", "nous-hermes2-mixtral:8x7b", ["chat"], "Nous Hermes 2 Mixtral DPO; 26 GB: CPU offload", False, None),
    ("Yi-34B", "yi:34b", ["chat"], "19 GB: partial offload", False, None),
    ("Phi-2", "dolphin-phi:2.7b", ["chat_tiny"], "Dolphin (uncensored) Phi-2; base is phi:2.7b", True, "phi:2.7b"),
    ("TinyLLaMA", "tinyllama:1.1b", ["chat_tiny"], None, False, None),
    ("Zephyr 7B", "zephyr:7b", ["chat"], None, False, None),
    ("Nous Hermes", "nous-hermes2:10.7b", ["chat"], "Nous Research Hermes 2 (Solar 10.7B)", False, None),
    ("MythoMax", "hf.co/TheBloke/MythoMax-L2-13B-GGUF:Q4_K_M", ["chat_creative"], "not in the Ollama library: pulled straight from the Hugging Face GGUF", False, None),
    ("Code Llama", "codellama:7b", ["coding"], None, False, None),
    ("DeepSeek-Coder 6.7B", "deepseek-coder:6.7b", ["coding"], None, False, None),
    ("LLaVA", "llava:7b", ["vision"], None, False, None),
    ("MiniCPM-V", "minicpm-v:8b", ["vision"], "library tag is MiniCPM-V 2.6; a 4.5 tag in the Ollama library is UNVERIFIED", False, None),
]
for lab, tag, roles, note, abl, base in roster:
    if any(o["tag"] == tag for o in out): continue
    add(tag=tag, label=f"{lab} (GPT t1350u roster)", roles=roles, capabilities=["vision"] if "vision" in roles else [], abliterated=abl, source="gpt-roster-t1350u", control=base, note=note)
for lab, cap, note in [
    ("Whisper", "speech-to-text", "runs in the phone/voice stack (faster-whisper sidecar), not Ollama"),
    ("Bark", "text-to-speech", "PLANNED: no local runtime installed; voice uses ElevenLabs"),
    ("Tortoise TTS", "text-to-speech", "PLANNED: no local runtime installed"),
    ("MiniCPM-o 2.6", "omni (audio+vision)", "PLANNED: no Ollama tag verified; needs a vLLM/llama.cpp runtime"),
    ("Stable Diffusion", "image-generation", "PLANNED: no local SD runtime on G18 (EchoNexus IMAGE role)"),
]:
    add(label=f"{lab} (GPT t1350u roster)", roles=[cap], runtime="external", source="gpt-roster-t1350u", note=note)
json.dump({"version": 1, "generated": "2026-11-29", "sources": {
    "nova-registry-2026-11-29": "local-ai-research MODEL_REGISTRY.yaml (capabilities read from ollama.com model pages; VRAM fit INFERRED, not benchmarked)",
    "gpt-roster-t1350u": "EchoNexus Prime 42 GPT architecture, historical model roster (interchangeable population)",
    "echonexus": "config/echonexus/MODEL_REGISTRY.yaml (merged live at runtime)"}, "models": out},
    open("config/companion/MODEL_CATALOG.json", "w"), indent=1, ensure_ascii=False)
print(len(out), "entries")
