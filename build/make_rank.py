# -*- coding: utf-8 -*-
"""
make_rank.py - the 100 assets of the CoinMarketCap RWA entry, in the list page's order (2026-12-02)

Reads the list page save (rank, slug, name, symbol of every row) and the asset page saves in
hackerton/cmc/HTML and its subfolders, and writes rank_100.json:
  rank 1..100 from the list page, and for each the newest save of that slug (or null when none came).
Ranks follow market cap and move every minute, so one list page is the single source:
the detail pages show this rank and the Asset select follows it.

Usage: python make_rank.py
"""
import io, os, re, glob, json, html
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(ROOT, "hackerton", "cmc", "HTML")
OUT = os.path.join(HERE, "rank_100.json")


def list_rows():
    f = sorted(glob.glob(os.path.join(SRC, "Top Tokenized*.html")))[-1]
    h = io.open(f, encoding="utf-8").read()
    rows = []
    for r in h.split("<tr")[1:]:
        rk = re.search(r"RankWrapper[^>]*>(\d+)<", r)
        sl = re.search(r"/real-world-assets/([\w.-]+)/", r)
        nm = re.search(r'asset-item-name">([^<]*)<', r)
        sy = re.search(r'asset-item-name">[^<]*</span></a><span[^>]*>([^<]*)<', r)
        if rk and sl and nm:
            rows.append((int(rk.group(1)), sl.group(1), html.unescape(nm.group(1)), sy.group(1) if sy else None))
    m = re.search(r"saved date: ([^\n]+)", h[:1500])
    return f, m.group(1).strip() if m else "", rows


def saves():
    best = {}
    for f in glob.glob(os.path.join(SRC, "*", "*.html")) + glob.glob(os.path.join(SRC, "*.html")):
        head = io.open(f, encoding="utf-8").read(1500)
        m = re.search(r"url: https://coinmarketcap\.com/real-world-assets/([\w.-]+)/", head)
        if not m:
            continue
        t = datetime.strptime(re.search(r"saved date: ([^\n]+)", head).group(1).strip()[:24], "%a %b %d %Y %H:%M:%S")
        pill = re.search(r">#(\d+)<", io.open(f, encoding="utf-8").read())
        c = {"save": os.path.relpath(f, ROOT).replace(os.sep, "/"), "savedAt": t.strftime("%Y-%m-%d %H:%M"),
             "pillInSave": int(pill.group(1)) if pill else None}
        if m.group(1) not in best or c["savedAt"] > best[m.group(1)]["savedAt"]:
            best[m.group(1)] = c                      # the newest save of a slug wins
    return best


def main():
    f, saved, rows = list_rows()
    if len(rows) < 100:
        raise SystemExit("list page: only %d rows" % len(rows))
    best = saves()
    assets = []
    for rk, slug, name, sym in rows:
        if rk > 100:
            break
        assets.append(dict({"rank": rk, "slug": slug, "name": name, "symbol": sym}, **best.get(slug, {"save": None})))
    out = {"list": os.path.relpath(f, ROOT).replace(os.sep, "/"), "listSavedAt": saved,
           "extraSaves": sorted(s for s in best if s not in {a["slug"] for a in assets}), "assets": assets}
    io.open(OUT, "w", encoding="utf-8").write(json.dumps(out, ensure_ascii=False, indent=1))
    miss = [(a["rank"], a["slug"]) for a in assets if not a["save"]]
    print("rank_100.json: %d assets, %d with a save, missing %s" % (len(assets), len(assets) - len(miss), miss))
    print("saves outside the top 100:", out["extraSaves"])
    print("rank in the save differs from the list:", sum(1 for a in assets if a.get("pillInSave") not in (None, a["rank"])))


if __name__ == "__main__":
    main()
