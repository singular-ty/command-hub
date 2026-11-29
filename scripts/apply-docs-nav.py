#!/usr/bin/env python3
"""Insert a Documentation sidebar link and a Help-page pointer to /docs."""
from pathlib import Path
import sys

root = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
sidebar = root / "components/layout/sidebar.tsx"
help_page = root / "app/help/page.tsx"

needle = """  {\n    title: \"Help / Docs\",\n    href: \"/help\",\n    icon: BookOpen,\n  },"""

insert = """  {\n    title: \"Documentation\",\n    href: \"/docs\",\n    icon: BookOpen,\n    status: \"new\",\n  },\n  {\n    title: \"Help / Docs\",\n    href: \"/help\",\n    icon: BookOpen,\n  },"""

text = sidebar.read_text(encoding="utf-8")
if 'href: "/docs"' in text or "href: '/docs'" in text:
    print("sidebar already has /docs")
elif needle not in text:
    sys.exit("sidebar needle not found in " + str(sidebar))
else:
    sidebar.write_text(text.replace(needle, insert, 1), encoding="utf-8")
    print("patched sidebar")

help_text = help_page.read_text(encoding="utf-8")
old = "const LINKS: Array<{ href: string; title: string; blurb: string; external?: boolean }> = ["
new = old + "\n  { href: \"/docs\", title: \"Documentation\", blurb: \"Setup and configuration for every hub section.\" },"
if "/docs" in help_text and "title: \"Documentation\"" in help_text:
    print("help page already mentions /docs")
elif old not in help_text:
    sys.exit("help page LINKS not found")
else:
    help_page.write_text(help_text.replace(old, new, 1), encoding="utf-8")
    print("patched help page")
