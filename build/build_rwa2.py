# -*- coding: utf-8 -*-
"""
build_rwa2.py - FLASH x CoinMarketCap RWA page sandbox, v2 (2026-11-30)

The saved CoinMarketCap page is kept exactly as saved. The build only
  - removes every script and swaps the CSP so the page may call our own /api relays
  - adds the control bar slot, our stylesheet, the config and the runtime
  - carries the news section (markup + the CSS rules it needs) over from the CoinMarketCap sandbox v1.12
    (sandbox/cmc-vercel/public/asset-nvda.html), so the news area is the same as there
Ads are removed and the news section is placed by runtime2.js.

Input   : hackerton/cmc/HTML/*.html (SingleFile saves; the slug is read from the "url:" line of each file)
Output  : sandbox/cmc-rwa-vercel/public/rwa-<slug>.html

Usage   : python build_rwa2.py nvidia          (one slug)      python build_rwa2.py --all
"""
import io, os, re, sys, json, glob, base64
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
SANDBOX = os.path.dirname(HERE)
ROOT = os.path.dirname(SANDBOX)
SRC = os.path.join(ROOT, "hackerton", "cmc", "HTML")
OUT = os.path.join(SANDBOX, "cmc-rwa-vercel", "public")
KIT_SRC = os.path.join(SANDBOX, "cmc-vercel", "public", "asset-nvda.html")
ASSETS = os.path.join(SANDBOX, "cmc-rwa-vercel", "api", "assets.json")

CSP = ("default-src 'none'; font-src 'self' data:; img-src 'self' data: https:; style-src 'unsafe-inline'; "
       "media-src 'self' data:; script-src 'unsafe-inline'; connect-src 'self'; object-src 'none'; "
       "frame-src 'none'; form-action 'none'; base-uri 'none';")

# classes of one news item, as runtime2.js writes it (same markup as the sandbox v1.12 item)
ITEM_CLASSES = ("sc-4c05d6ef-0 sc-d84aa2d1-0 dlQYLv kblOqm news_time sc-c1554bc0-0 beMhmT base-text lRcwr EpfET "
                "news_description news_description--title news_title hhbAcs kuptWG news_subtitle ifZhTU aiZlW eruczp "
                "news_image eMA-DDr sc-61586b32-0 jnyGof loaded").split()


def die(msg):
    raise SystemExit("BUILD STOPPED: " + msg)


def read(p):
    return io.open(p, encoding="utf-8").read()


def data_uri(path, mime):
    return "data:%s;base64,%s" % (mime, base64.b64encode(open(path, "rb").read()).decode("ascii"))


# ---------------------------------------------------------------- news kit from the sandbox v1.12
def element_at(html, start):
    """the whole <div ...>...</div> that starts at `start`"""
    depth, i = 0, start
    for m in re.finditer(r"<(/?)div\b", html[start:]):
        depth += -1 if m.group(1) else 1
        if depth == 0:
            end = html.index(">", start + m.start()) + 1
            return html[start:end]
    die("news section: unbalanced div")


def split_rules(css):
    """top-level rules of a stylesheet: [(prelude, body)]"""
    out, i, n = [], 0, len(css)
    while i < n:
        j = css.find("{", i)
        if j < 0:
            break
        depth, k = 1, j + 1
        while k < n and depth:
            c = css[k]
            if c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
            k += 1
        out.append((css[i:j].strip(), css[j + 1:k - 1]))
        i = k
    return out


def pick_rules(css, classes):
    pat = re.compile(r"\.(%s)(?![\w-])" % "|".join(re.escape(c) for c in sorted(classes, key=len, reverse=True)))
    keep = []
    for pre, body in split_rules(css):
        if pre.startswith("@media") or pre.startswith("@supports"):
            inner = pick_rules(body, classes)
            if inner:
                keep.append("%s{%s}" % (pre, inner))
        elif pre.startswith("@"):
            continue
        elif pat.search(pre) and "data:" not in body:
            keep.append("%s{%s}" % (pre, body))
    return "".join(keep)


def news_kit():
    src = read(KIT_SRC)
    m = re.search(r"<div\b[^>]*\bid=\"?section-coin-news\"?[^>]*>", src)
    if not m:
        die("news section not found in the sandbox v1.12 page")
    sec = element_at(src, m.start())
    if 'data-fl-slot=news' not in sec.replace('"', ""):
        die("news slot not found inside the news section")
    classes = set(ITEM_CLASSES)
    for c in re.findall(r'class="([^"]*)"', sec) + re.findall(r"class=([^\s\">]+)", sec):
        classes.update(c.split())
    classes = {c for c in classes if re.match(r"^[A-Za-z_][\w-]*$", c)}
    css = "".join(pick_rules(s, classes) for s in re.findall(r"<style\b[^>]*>(.*?)</style>", src, flags=re.S))
    syms = {}
    for sid in set(re.findall(r'<use href="?#([\w-]+)', sec)):
        s = re.search(r"<symbol\b[^>]*\bid=\"?%s\"?[^>]*>.*?</symbol>" % re.escape(sid), src, flags=re.S)
        if s:
            syms[sid] = s.group(0)
    return sec, css, syms


# ---------------------------------------------------------------- one page
def sources():
    by = {}
    for f in glob.glob(os.path.join(SRC, "*.html")):
        head = io.open(f, encoding="utf-8").read(700)
        m = re.search(r"url: https://coinmarketcap\.com/real-world-assets/([\w.-]+)/", head)
        if m:
            by[m.group(1)] = f
    return by


def build(slug, path, asset, kit):
    html = read(path)
    m = re.search(r"saved date: ([^\n]+)", html[:700])
    saved = m.group(1).strip() if m else ""

    html, n = re.subn(r"<script\b[^>]*>.*?</script>", "", html, flags=re.S)
    pat = r"<meta http-equiv=content-security-policy content=\"[^\"]*\">"
    if len(re.findall(pat, html)) != 1:
        die("%s: CSP meta: %d matches" % (slug, len(re.findall(pat, html))))
    html = re.sub(pat, lambda _: '<meta http-equiv=content-security-policy content="%s">' % CSP, html)

    sec, kit_css, syms = kit
    missing = [s for sid, s in syms.items() if not re.search(r"<symbol\b[^>]*\bid=\"?%s\"?[\s>]" % re.escape(sid), html)]
    cfg = {"slug": slug, "name": asset["name"], "symbol": asset["symbol"], "savedAt": saved,
           "cmc": "/api/cmc", "news": "/api/news", "newsSection": sec,
           "logo": data_uri(os.path.join(HERE, "flash-mark.png"), "image/png"),
           "defaultImg": data_uri(os.path.join(SANDBOX, "cmc", "assets", "default-news.jpg"), "image/jpeg"),
           "builtAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")}
    css = read(os.path.join(HERE, "runtime2.css"))
    js = read(os.path.join(HERE, "runtime2.js"))
    if "</script" in js.lower():
        die("runtime2.js contains a closing script tag")

    b = re.search(r"<body\b[^>]*>", html)
    if not b:
        die("%s: body tag not found" % slug)
    head = '<div id="fl-bar" role="toolbar" aria-label="FLASH sandbox controls"></div>'
    if missing:
        head += '<svg style="display:none" aria-hidden="true">' + "".join(missing) + "</svg>"
    # everything goes right after <body>: the saved page holds nested frames, so the last </body> is not the page's own
    tail = ("<style id=fl-kit-css>" + kit_css + "</style><style id=fl-runtime-css>" + css + "</style>"
            "<script>window.FL_CFG=" + json.dumps(cfg, ensure_ascii=False).replace("</", "<\\/") + ";</script>"
            "<script>" + js + "</script>")
    html = html[:b.end()] + head + tail + html[b.end():]

    out = os.path.join(OUT, "rwa-%s.html" % slug)
    io.open(out, "w", encoding="utf-8", newline="\n").write(html)
    print("%-28s scripts removed %2d | %5.1f MB | kit css %d B | icons added %d | saved %s" %
          (slug, n, len(html.encode("utf-8")) / 1e6, len(kit_css), len(missing), saved[:24]))


def main():
    args = sys.argv[1:]
    if not args:
        die("usage: build_rwa2.py <slug> [<slug> ...] | --all")
    table = {a["slug"]: a for a in json.load(io.open(ASSETS, encoding="utf-8"))}
    src = sources()
    slugs = sorted(src) if args == ["--all"] else args
    kit = news_kit()
    os.makedirs(OUT, exist_ok=True)
    for s in slugs:
        if s not in src:
            die("no saved page for slug %r" % s)
        if s not in table:
            die("slug %r is not in assets.json" % s)
        build(s, src[s], table[s], kit)


if __name__ == "__main__":
    main()
