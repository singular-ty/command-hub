#!/usr/bin/env python3
"""Validate project_registry.json against project_registry.schema.json.
Uses `jsonschema` if installed; otherwise a built-in subset checker. Exit 0 = valid."""
import json, re, sys, collections, os
here = os.path.dirname(os.path.abspath(__file__))
reg = json.load(open(os.path.join(here, "project_registry.json")))
schema = json.load(open(os.path.join(here, "project_registry.schema.json")))
errors = []
try:
    import jsonschema
    for e in jsonschema.Draft202012Validator(schema).iter_errors(reg):
        errors.append(f"schema: {'/'.join(map(str, e.path))}: {e.message}")
    engine = "jsonschema"
except ImportError:
    engine = "builtin"
    item = schema["properties"]["systems"]["items"]
    for k in schema["required"]:
        if k not in reg: errors.append(f"missing top-level {k}")
    for i, s in enumerate(reg.get("systems", [])):
        for k in item["required"]:
            if k not in s: errors.append(f"[{i}] missing {k}")
        for k in s:
            if k not in item["properties"]: errors.append(f"[{i}] unknown field {k}")
        p = item["properties"]
        if not re.match(p["id"]["pattern"], s.get("id", "")): errors.append(f"[{i}] bad id {s.get('id')}")
        for k in ("plane", "maturity"):
            if s.get(k) not in p[k]["enum"]: errors.append(f"[{i}] bad {k} {s.get(k)}")
        ps = s.get("project_status", [])
        for v in ps:
            if v not in p["project_status"]["items"]["enum"]: errors.append(f"[{i}] bad project_status {v}")
        if "CONFIRMED BY OPERATOR" not in ps: errors.append(f"[{i}] missing CONFIRMED BY OPERATOR")
# extra checks
ids = [s["id"] for s in reg["systems"]]
for d, n in collections.Counter(ids).items():
    if n > 1: errors.append(f"duplicate id {d}")
banned = re.compile(r"\b(lore|myth|fiction)\b", re.I)
for s in reg["systems"]:
    if banned.search(json.dumps(s, ensure_ascii=False)): errors.append(f"{s['id']}: banned wording")
    if s["maturity"] in ("TESTED", "VALIDATED") and not s["tests"]: errors.append(f"{s['id']}: {s['maturity']} without tests evidence")
secretish = re.compile(r"(password\s*[:=]|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|BEGIN [A-Z ]*PRIVATE KEY)", re.I)
if secretish.search(json.dumps(reg, ensure_ascii=False)): errors.append("possible secret in registry")
print(f"engine={engine} systems={len(ids)}")
print("maturity:", dict(collections.Counter(s["maturity"] for s in reg["systems"])))
print("plane:", dict(collections.Counter(s["plane"] for s in reg["systems"])))
if errors:
    print("INVALID"); [print(" -", e) for e in errors]; sys.exit(1)
print("VALID")
