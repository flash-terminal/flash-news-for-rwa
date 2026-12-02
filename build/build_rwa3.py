# -*- coding: utf-8 -*-
"""
build_rwa3.py - FLASH x CoinMarketCap RWA page sandbox, v3 (2026-11-30)

The saved CoinMarketCap page is kept as saved. The build only
  - removes every script and swaps the CSP so the page may call our own /api relay
  - adds the control bar slot, our stylesheet, the config and runtime3.js
  - carries CoinMarketCap's news section markup + the CSS it needs over from the sandbox v1.12 page
    (helpers of build_rwa2.py), with the tabs renamed to Important | Latest
runtime3.js places "{Name} News" directly under Markets and fills it from /api/news.

Input   : rank_100.json (make_rank.py: list page order + the newest save of each slug in hackerton/cmc/HTML)
Output  : sandbox/cmc-rwa-vercel/public/asset-<slug>.html

Usage   : python build_rwa3.py nvidia          python build_rwa3.py --all
"""
import io, os, re, sys, json, base64, hashlib, shutil
from datetime import datetime, timezone

import build_rwa2 as v2
from build_rwa2 import die, read, data_uri, HERE, SANDBOX, OUT, ASSETS, CSP

PAGE = "asset-%s.html"
WEBP_Q = 80


def webp(html):
    """saved PNG/JPEG data URIs -> WebP when smaller (the old CMC sandbox did the same for the Vercel size limit)"""
    from PIL import Image
    def one(m):
        raw = base64.b64decode(m.group(2))
        lossless = "<canvas" in html[max(0, m.start() - 600):m.start()]    # the saved chart: keep every pixel
        try:
            im = Image.open(io.BytesIO(raw))
            if im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGBA")
            o = io.BytesIO()
            im.save(o, "WEBP", lossless=True, method=4) if lossless else im.save(o, "WEBP", quality=WEBP_Q, method=4)
        except Exception:
            return m.group(0)
        w = base64.b64encode(o.getvalue()).decode("ascii")
        return "data:image/webp;base64," + w if len(w) < len(m.group(2)) else m.group(0)
    return re.sub(r"data:(image/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)", one, html)


SHARED = "s"                      # public/s/<hash>.<ext>: every image or font of 2 KB or more, stored once
EXT = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg", "image/x-icon": "ico",
       "image/gif": "gif", "font/woff": "woff", "font/woff2": "woff2"}


def share(html):
    """data URIs of 2 KB or more -> files named by their content. The same logo, font or picture sits on most of the
    100 pages (149 of 206 MB was repeats, 12-03): stored once, the deploy is about 73 MB, and the browser keeps
    them cached when the Asset select opens the next page."""
    d = os.path.join(OUT, SHARED)
    os.makedirs(d, exist_ok=True)
    def one(m):
        ext = EXT.get(m.group(1))
        if not ext:
            return m.group(0)
        name = "%s.%s" % (hashlib.sha1(m.group(0).encode("ascii")).hexdigest()[:16], ext)
        f = os.path.join(d, name)
        if not os.path.exists(f):
            io.open(f, "wb").write(base64.b64decode(m.group(2)))
        return SHARED + "/" + name
    return re.sub(r"data:([\w/+.-]+);base64,([A-Za-z0-9+/=]{2000,})", one, html)


def kit3():
    sec, css, syms = v2.news_kit()
    n = len(re.findall(r'data-fl-tab="top"', sec))
    if n != 1:
        die("kit: top tab %d matches" % n)
    sec = sec.replace('data-fl-tab="top"', 'data-fl-tab="important"').replace("data-index=tab-top", "data-index=tab-important")
    return sec, css, syms


def build(slug, path, asset, kit, pages):
    html = read(path)
    m = re.search(r"saved date: ([^\n]+)", html[:700])
    saved = m.group(1).strip() if m else ""

    # the SingleFile banner comment: a viewer with the SingleFile extension gets its info badge on top of our bar
    #; the save date is already in FL_CFG.savedAt
    head2k, c = re.subn(r"<!--\s*Page saved with SingleFile.*?-->", "", html[:2000], count=1, flags=re.S)
    if c != 1:
        die("%s: SingleFile comment not found" % slug)
    html = head2k + html[2000:]
    html, n = re.subn(r"<script\b[^>]*>.*?</script>", "", html, flags=re.S)
    # every iframe is an ad or a widget frame the runtime removes on load anyway; SingleFile keeps each as a srcdoc
    # copy with its images (one animated ad = 16 to 23 MB), so they go here (half the weight of the 100 pages, 12-03)
    html = re.sub(r"""<iframe\b(?:[^>"']|"[^"]*"|'[^']*')*>.*?</iframe>""", "", html, flags=re.S | re.I)
    pat = r"<meta http-equiv=content-security-policy content=\"[^\"]*\">"
    if len(re.findall(pat, html)) != 1:
        die("%s: CSP meta: %d matches" % (slug, len(re.findall(pat, html))))
    html = re.sub(pat, lambda _: '<meta http-equiv=content-security-policy content="%s">' % CSP, html)
    mb0 = len(html.encode("utf-8")) / 1e6
    html = webp(html)
    # the rank pill shows the list page's rank (ranks move with market cap; one list page is the source, rank_100.json)
    html, k = re.subn(r">#\d+<", ">#%d<" % asset["rank"], html)
    if k != 1:
        die("%s: rank pill: %d matches" % (slug, k))
    if "data-test=section-market-table" not in html and 'data-test="section-market-table"' not in html:
        die("%s: Markets section not found" % slug)

    sec, kit_css, syms = kit
    missing = [s for sid, s in syms.items() if not re.search(r"<symbol\b[^>]*\bid=\"?%s\"?[\s>]" % re.escape(sid), html)]
    # a symbol may point to a gradient the page lacks (the CMC AI logo did): copy those from the kit page
    kit_src = read(v2.KIT_SRC)
    defs = []
    for sid, sym in syms.items():
        for ref in sorted(set(re.findall(r"url\(#([\w-]+)\)", sym))):
            if re.search(r"\bid=\"?%s\"?[\s>]" % re.escape(ref), html):
                continue
            d = re.search(r"<(linearGradient|radialGradient|clipPath|mask|filter)\b[^>]*\bid=\"?%s\"?[\s>].*?</\1>" % re.escape(ref), kit_src, flags=re.S | re.I)
            if not d:
                die("%s: %s needs #%s, not in the kit page either" % (slug, sid, ref))
            defs.append(d.group(0))
    cfg = {"slug": slug, "name": asset["name"], "symbol": asset["symbol"], "savedAt": saved, "chart": bool(asset.get("chart")),
           "news": "/api/news", "newsSection": sec, "pages": pages,
           "logo": data_uri(os.path.join(HERE, "flash-mark.png"), "image/png"),
           "defaultImg": data_uri(os.path.join(SANDBOX, "cmc", "assets", "default-news.jpg"), "image/jpeg"),
           "builtAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")}
    css = read(os.path.join(HERE, "runtime3.css"))
    js = read(os.path.join(HERE, "runtime3.js"))
    if "</script" in js.lower():
        die("runtime3.js contains a closing script tag")

    b = re.search(r"<body\b[^>]*>", html)
    if not b:
        die("%s: body tag not found" % slug)
    head = '<div id="fl-bar" role="toolbar" aria-label="FLASH sandbox controls"></div>'
    if missing or defs:
        head += '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' + ("<defs>" + "".join(defs) + "</defs>" if defs else "") + "".join(missing) + "</svg>"
    # everything goes right after <body>: the saved page holds nested frames, so the last </body> is not the page's own
    tail = ("<style id=fl-kit-css>" + kit_css + "</style><style id=fl-runtime-css>" + css + "</style>"
            "<script>window.FL_CFG=" + json.dumps(cfg, ensure_ascii=False).replace("</", "<\\/") + ";</script>"
            "<script>" + js + "</script>")
    html = html[:b.end()] + head + tail + html[b.end():]

    for bad in ("-ai-files.s3.",):
        if bad in html[b.end():b.end() + len(head) + len(tail)].lower():
            die("%s: our insert contains %r" % (slug, bad))

    html = share(html)
    out = os.path.join(OUT, PAGE % slug)
    io.open(out, "w", encoding="utf-8", newline="\n").write(html)
    print("%-28s scripts removed %3d | %5.1f MB (saved page %.1f MB) | saved %s" % (slug, n, len(html.encode("utf-8")) / 1e6, mb0, saved[:28]))


RANK = os.path.join(HERE, "rank_100.json")
ROOT = os.path.dirname(os.path.dirname(HERE))


def main():
    """the 100 assets of rank_100.json (list page order, newest save of each slug); --all builds every one"""
    args = sys.argv[1:]
    if not args:
        die("usage: build_rwa3.py <slug> [<slug> ...] | --all")
    rank = json.load(io.open(RANK, encoding="utf-8"))["assets"]
    table = {a["slug"]: a for a in json.load(io.open(ASSETS, encoding="utf-8"))}
    for a in rank:
        t = table.get(a["slug"])
        if not t or t["rank"] != a["rank"]:
            die("%s: rank_100.json and assets.json disagree" % a["slug"])
        if not a.get("save"):
            die("%s: no saved page" % a["slug"])
    by = {a["slug"]: a for a in rank}
    slugs = [a["slug"] for a in rank] if args == ["--all"] else args
    for s in slugs:
        if s not in by:
            die("slug %r is not in rank_100.json" % s)
    pages = [{"slug": a["slug"], "label": "%s (%s)" % (table[a["slug"]]["name"], table[a["slug"]]["symbol"])} for a in rank]
    kit = kit3()
    os.makedirs(OUT, exist_ok=True)
    if args == ["--all"]:                     # a full build writes the shared files afresh (no leftovers)
        shutil.rmtree(os.path.join(OUT, SHARED), ignore_errors=True)
    for s in slugs:
        build(s, os.path.join(ROOT, by[s]["save"]), dict(table[s], rank=by[s]["rank"]), kit, pages)


if __name__ == "__main__":
    main()
