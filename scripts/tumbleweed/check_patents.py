#!/usr/bin/env python3
"""
Registry check for patent numbers named in the Tumbleweed corpus: fetch each number's
public Google Patents page and record whether it resolves and its title.
A "found" result shows the number exists in the public registry and what it is titled —
it does not verify any claim the corpus makes about it.
Usage: check_patents.py <tumbleweed-entities.csv> <out.csv>
Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
"""
import csv, html, re, sys, time, urllib.request, urllib.error
from datetime import datetime, timezone

def candidates(num):
    # US + digits (+ kind code). Grants: try as-is, then with B1/B2; applications already carry A1
    if re.search(r"[AB]\d$", num):
        return [num]
    return [num, num + "B2", num + "B1", num + "A"]

def fetch(pn):
    url = f"https://patents.google.com/patent/{pn}/en"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (research registry check)"})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            body = r.read().decode("utf8", "replace")
            m = re.search(r'<meta name="DC.title" content="([^"]*)"', body) or re.search(r"<title>(.*?)</title>", body, re.S)
            return url, r.status, html.unescape(m.group(1)).strip() if m else ""
    except urllib.error.HTTPError as e:
        return url, e.code, ""
    except Exception as e:
        return url, 0, f"error: {type(e).__name__}"

rows = [r for r in csv.DictReader(open(sys.argv[1])) if r["type"] == "patent"]
out = []
for r in rows:
    num = r["name"]
    res = None
    for pn in candidates(num):
        url, status, title = fetch(pn)
        time.sleep(1.0)
        if status == 200:
            res = (pn, url, status, title)
            break
        res = res or (pn, url, status, title)
    pn, url, status, title = res
    out.append([r["entity_id"], num, pn, url, status, "found" if status == 200 else "not-found" if status == 404 else "unchecked", title, datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")])
    print(num, status, title[:70], flush=True)
with open(sys.argv[2], "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["entity_id", "patent_as_cited", "registry_number_tried", "url", "http_status", "result", "registry_title", "checked_at_utc"])
    w.writerows(out)
