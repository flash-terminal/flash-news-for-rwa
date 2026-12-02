# -*- coding: utf-8 -*-
"""
check_100.py - static checks of the 100 built pages (2026-12-03)

Per page: rank pill = list rank, the Asset select holds the 100 in rank order, our config names this asset,
no script other than ours, no API key value (the values are read from KEY/ and only compared, never printed),
no image host we do not show. Then the deploy size.

Usage: python check_100.py
"""
import io, os, re, json, glob

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
PUB = os.path.join(ROOT, "sandbox", "cmc-rwa-vercel", "public")
DEPLOY = os.path.join(ROOT, "sandbox", "cmc-rwa-vercel")

rank = json.load(io.open(os.path.join(HERE, "rank_100.json"), encoding="utf-8"))["assets"]
keys = []
for f in ("flash_key_production.txt", "cmc-test-key-1119.txt"):
    p = os.path.join(ROOT, "KEY", f)
    if os.path.exists(p):
        v = io.open(p, encoding="utf-8").read().strip()
        if len(v) >= 16:
            keys.append(v)

order = [a["slug"] for a in rank]
bad, total = [], 0
for a in rank:
    p = os.path.join(PUB, "asset-%s.html" % a["slug"])
    if not os.path.exists(p):
        bad.append((a["slug"], "not built")); continue
    h = io.open(p, encoding="utf-8").read()
    total += os.path.getsize(p)
    pills = re.findall(r">#(\d+)<", h)
    if pills != [str(a["rank"])]:
        bad.append((a["slug"], "pill %s, list rank %d" % (pills, a["rank"])))
    m = re.search(r"window\.FL_CFG=(\{.*?\});</script>", h, flags=re.S)
    cfg = json.loads(m.group(1).replace("<\\/", "</")) if m else {}
    if cfg.get("slug") != a["slug"]:
        bad.append((a["slug"], "config slug %r" % cfg.get("slug")))
    if [x["slug"] for x in cfg.get("pages", [])] != order:
        bad.append((a["slug"], "select is not the 100 in rank order"))
    if len(re.findall(r"<script\b", h)) != 2:
        bad.append((a["slug"], "%d script tags (ours = 2)" % len(re.findall(r"<script\b", h))))
    if any(k in h for k in keys):
        bad.append((a["slug"], "an API key value is in the page"))
    if "-ai-files.s3." in h:
        bad.append((a["slug"], "-ai-files.s3. host"))
    miss = [r for r in set(re.findall(r"s/[0-9a-f]{16}\.\w+", h)) if not os.path.exists(os.path.join(PUB, r))]
    if miss:
        bad.append((a["slug"], "%d shared files missing" % len(miss)))
    if re.search(r"data:[\w/+.-]+;base64,[A-Za-z0-9+/=]{2000,}", h):
        bad.append((a["slug"], "a large data URI is still inline"))

extra = [f for f in os.listdir(PUB) if f.endswith(".html") and f != "index.html" and f[6:-5] not in order]
api = sorted(os.listdir(os.path.join(DEPLOY, "api")))
files = [os.path.join(r, f) for d in ("public", "api") for r, _, fs in os.walk(os.path.join(DEPLOY, d)) for f in fs]         + [os.path.join(DEPLOY, x) for x in ("vercel.json", "package.json")]
dep = sum(os.path.getsize(f) for f in files)
shared = os.listdir(os.path.join(PUB, "s")) if os.path.isdir(os.path.join(PUB, "s")) else []
keyhit = [f for f in glob.glob(os.path.join(DEPLOY, "api", "*")) + glob.glob(os.path.join(DEPLOY, "*.json"))
          if any(k in io.open(f, encoding="utf-8", errors="ignore").read() for k in keys)]
print("pages checked: %d / 100 | problems: %d" % (sum(1 for a in rank if os.path.exists(os.path.join(PUB, "asset-%s.html" % a["slug"]))), len(bad)))
for b in bad:
    print("  ", b)
print("html outside the 100:", extra or "none")
print("api files:", api, "| key value in api or json files:", "yes " + str(keyhit) if keyhit else "no")
print("pages %.1f MB | shared files %d | deploy folder %d files, %.1f MB" % (total / 1e6, len(shared), len(files), dep / 1e6))
