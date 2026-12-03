/* ==========================================================================
   FLASH x CoinMarketCap RWA page sandbox - runtime v3 (2026-11-30)

   The saved CoinMarketCap page stays as saved (prices, chart, tables, About). This script
     1. removes ads and pop-ups
     2. adds the control bar (Asset, Language, status, API calls)
     3. adds "{Name} News" directly under Markets, in CoinMarketCap's own news markup:
        Top | Latest (Latest opens first; Top = impact 4-5, internal name "important"), 5 stories + "Show more" (5 more),
        a closed row = headline, summary (2 lines), Source, IMPACT dots; click = open in place:
        whole summary + entities + "Read original" (new window); no cover
   One request per tab to our relay: it asks the CoinMarketCap RWA API who the asset is, builds the FLASH
   search terms from that answer and calls the FLASH News API. Both keys stay on the relay.
   ========================================================================== */
(function () {
  "use strict";
  var CFG = window.FL_CFG || {};
  var LOG = (window.FL_LOG = []);
  var LANGS = [["en", "English"], ["zh-CN", "简体中文"], ["zh-TW", "繁體中文"], ["ko", "한국어"], ["ja", "日本語"], ["ru", "Русский"],
               ["tr", "Türkçe"], ["de", "Deutsch"], ["es", "Español"], ["fr", "Français"], ["vi", "Tiếng Việt"], ["th", "ไทย"],
               ["id", "Bahasa Indonesia"], ["hi", "हिन्दी"], ["it", "Italiano"], ["pt", "Português"]];
  var IMAGES = [["publisher", "Publisher image"], ["flash", "FLASH NewsCover"]];
  var FIRST = 5, STEP = 5, BAR_H = 52;
  var UP = "#16C784", DOWN = "#EA3943", FLAT = "#A1A7BB";      /* CoinMarketCap up / down / neutral text colours */
  var S = { slug: CFG.slug, lang: "en", tab: "latest", cover: "publisher", shown: FIRST };
  var CACHE = {};                                               /* "tab|lang" -> payload or {error} */
  var OPEN = {};                                                /* story id -> open */

  document.documentElement.classList.add("fl-wait");

  /* ---------------------------------------------------------------- helpers */
  function q(s, r) { return (r || document).querySelector(s); }
  function qa(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function sec(t) { return qa('[data-test="' + t + '"]').sort(function (a, b) { return b.textContent.length - a.textContent.length; })[0] || null; }
  function slot(n) { return q('[data-fl-slot="' + n + '"]'); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function step(name, fn) { try { fn(); LOG.push("ok   " + name); } catch (e) { LOG.push("FAIL " + name + ": " + e.message); } }
  function need(el, what) { if (!el) throw new Error("not found: " + what); return el; }
  function langName(c) { for (var i = 0; i < LANGS.length; i++) if (LANGS[i][0] === c) return LANGS[i][1]; return c; }
  function ago(iso) {                          /* CoinMarketCap's own wording: "45 minutes ago", "1 day ago" */
    var s = Math.max(0, ((window.FL_NOW || Date.now()) - Date.parse(iso)) / 1000), n, u;   /* FL_NOW: the local demo's frozen time */
    if (s < 3600) { n = Math.max(1, Math.round(s / 60)); u = "minute"; }
    else if (s < 86400) { n = Math.round(s / 3600); u = "hour"; }
    else if (s < 86400 * 30) { n = Math.round(s / 86400); u = "day"; }
    else { n = Math.round(s / (86400 * 30)); u = "month"; }
    return n + " " + u + (n === 1 ? "" : "s") + " ago";
  }
  function fetchJSON(url) {
    var F = window.FL_FROZEN;                    /* the local demo only (demo3.js, never deployed): answers from a frozen copy, no call */
    if (F) {
      if (F[url]) { var c = JSON.parse(JSON.stringify(F[url])); c.__status = 200; return Promise.resolve(c); }
      (window.FL_FROZEN_MISS = window.FL_FROZEN_MISS || []).push(url);
      if (window.console) console.warn("[demo] missing frozen " + url);
      return Promise.resolve({ __status: 0, error: "missing frozen" });
    }
    return fetch(url, { headers: { Accept: "application/json" } }).then(function (r) {
      return r.json().then(function (j) { j.__status = r.status; return j; }, function () { return { __status: r.status, error: "HTTP " + r.status }; });
    });
  }
  /* only https, never from a host we do not show */
  /* publishers whose API logo sits on a host safeUrl refuses: the same logo from FLASH's own logo store,
     or the publisher's own site icon where the store has none (SCMP, Odaily). Checked on screen 12-03 (WSJ had none). */
  var FM = "https://ai-media-assets.s3.us-east-1.amazonaws.com/flash-media/";
  var LOGO_FIX = { "Wall Street Journal": FM + "wsj.com.png", "Decrypt": FM + "decrypt.co.png", "Guardian": FM + "theguardian.com.png",
    "The Block": FM + "theblock.co.png", "Bitcoin Magazine": FM + "bitcoinmagazine.com.png", "Protos": FM + "protos.com.png",
    "White House": FM + "whitehouse.gov.png", "U.S. SEC": FM + "sec.gov.png", "Daily Hodl": FM + "dailyhodl.com.png",
    "SCMP": "https://assets-v2.i-scmp.com/production/icons/scmp-icon-192x192.png", "Odaily": "https://www.odaily.news/logo.svg" };
  function safeUrl(u) {
    if (typeof u !== "string" || !/^https:\/\//i.test(u)) return "";
    try { var h = new URL(u).hostname; return /-ai-files\.s3\./i.test(h) ? "" : u; } catch (e) { return ""; }
  }

  /* ---------------------------------------------------------------- 1. ads and pop-ups */
  function removeAds() {
    qa('[class*="CMCSponsorWrapper"], [data-test="RDP_BETWEEN_CONTENT_AD"]').forEach(function (e) { e.remove(); });
    qa("iframe").forEach(function (e) { e.remove(); });
    qa("#onetrust-consent-sdk, .gravity-recaptcha-container, #in-page-channel-node-id-v2").forEach(function (e) { e.remove(); });
    /* the ad inside the community list: items are absolutely placed, so pull the later ones up by its height */
    var cm = sec("section-community");
    var list = cm && q("main.live-chat-container", cm);
    if (list) {
      var items = qa('[data-test="virtual-item"]', list), shift = 0;
      items.forEach(function (it) {
        var isAd = !!q('[class*="AdWrapper"], [id^="google_ads"], [id^="sevio-ad"]', it) || it.textContent.trim() === "Ad";
        var y = new DOMMatrixReadOnly(getComputedStyle(it).transform).m42;
        if (isAd) { shift += it.getBoundingClientRect().height + 1; it.remove(); return; }
        if (shift) it.style.transform = "translateY(" + (y - shift) + "px)";
      });
      if (shift && list.style.height) list.style.height = (parseFloat(list.style.height) - shift) + "px";
    }
  }

  /* ---------------------------------------------------------------- 2. "{Name} News" under Markets */
  function setupNews() {
    var markets = need(sec("section-market-table"), "Markets section");
    var box = document.createElement("div");
    box.innerHTML = CFG.newsSection;
    var el = need(box.firstElementChild, "news section markup");
    markets.after(el);
    el.style.gridColumn = getComputedStyle(markets).gridColumn;   /* the page is a 3-column grid: stay in the middle column */
    var tokens = sec("section-token-table");                      /* same inner spacing as the sections around it */
    if (tokens) { var ts = getComputedStyle(tokens); el.style.padding = ts.paddingTop + " " + ts.paddingRight + " " + ts.paddingBottom + " " + ts.paddingLeft; }
    need(slot("news-title"), "news title").textContent = CFG.name + " News";
    slot("news").innerHTML = "";
    qa("[data-fl-tab]").forEach(function (li) { li.style.cursor = "pointer"; });
  }
  function dots(n) {
    var v = Math.max(0, Math.min(5, Math.round(n || 0))), out = '<span class="fl-dots' + (v >= 4 ? " hi" : "") + '" title="Impact ' + v + ' of 5">';
    for (var i = 0; i < 5; i++) out += '<i class="' + (i < v ? "on" : "") + '"></i>';
    return out + "</span>";
  }
  function impactTag(n) { return '<span class="fl-imp"><span class="fl-imp-lab">IMPACT</span>' + dots(n) + "</span>"; }
  function moreTag(it) { return it.relatedCount > 1 ? " +" + (it.relatedCount - 1) + " more" : ""; }
  function glyph(v) {
    var p = v === "Positive" ? ["m5 12 7-7 7 7", "M12 19V5"] : v === "Negative" ? ["M12 5v14", "m19 12-7 7-7-7"] : v === "Neutral" ? ["M5 12h14"] : null;
    if (!p) return "";
    var c = v === "Positive" ? UP : v === "Negative" ? DOWN : FLAT;
    return '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="' + c + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-label="' + v + '" role="img">' +
      p.map(function (d) { return '<path d="' + d + '"></path>'; }).join("") + "</svg>";
  }
  /* entities: API order, also without a sentiment (no arrow), at most 3, one line (fitEnts drops what does not fit) */
  /* the asset's own entity first (a story can match on its 14th entity, so show why it is here),
     then the rest in API order; also without a sentiment (no arrow), at most 3, one line (fitEnts drops what does not fit) */
  function assetTerms() {
    var d = CACHE[S.tab + "|" + S.lang] || CACHE["latest|" + S.lang], a = (d && d.asset) || {}, t = {};
    (a.keyword || []).concat([a.symbol, a.name, CFG.symbol, CFG.name]).forEach(function (x) { if (x) t[String(x).toLowerCase().trim()] = 1; });
    return t;
  }
  function isAsset(e, T) {
    return [e.name, e.ticker].concat(e.aliases || []).some(function (x) { return x && T[String(x).toLowerCase().trim()]; });
  }
  function entsHTML(it) {
    var seen = {}, T = assetTerms(), all = (it.entities || []).filter(function (e) {
      var k = String((e && e.name) || "").toLowerCase(); if (!k || seen[k]) return false; seen[k] = 1; return true;
    });
    var own = all.filter(function (e) { return isAsset(e, T); });
    var list = own.concat(all.filter(function (e) { return own.indexOf(e) < 0; })).slice(0, 3);
    if (!list.length) return "";
    return '<div class="fl-ents">' + list.map(function (e) {
      return '<span class="fl-ent"' + (e.entitySentiment ? ' title="' + esc(e.entitySentiment) + '"' : "") + '><span class="nm">' + esc(e.name) + "</span>" + glyph(e.entitySentiment) + "</span>";
    }).join("") + "</div>";
  }
  function fitEnts() {
    qa(".fl-ents").forEach(function (box) {
      var chips = qa(".fl-ent", box); if (!chips.length) return;
      var top = chips[0].offsetTop;
      chips.forEach(function (c) { if (c.offsetTop > top + 2) c.remove(); });
    });
  }
  function coverUrls(it) {
    if (S.cover !== "flash") { var p = safeUrl(it.sourceImageUrl); return p ? [p] : []; }
    var u = [];
    (it.covers || []).forEach(function (c) { var x = c && safeUrl(c.url); if (x && u.indexOf(x) < 0) u.push(x); });
    return u.slice(0, 2);
  }
  function coverHTML(it, cls) {
    var u = coverUrls(it), alt = esc(it.headline);
    if (u.length < 2) return '<img alt="' + alt + '" class="' + cls + '" data-role=img loading="lazy" src="' + esc(u[0] || CFG.defaultImg) + '" onerror="flImgErr(this)">';
    return '<div class="' + cls + ' fl-split" data-role=img role="img" aria-label="' + alt + '">' +
      u.map(function (s) { return '<img alt="" loading="lazy" src="' + esc(s) + '" onerror="flImgErr(this)">'; }).join("") + "</div>";
  }
  window.flImgErr = function (img) {
    var box = img.parentNode;
    if (box && box.classList && box.classList.contains("fl-split")) {
      box.removeChild(img);
      box.classList.remove("fl-split"); box.classList.add("fl-split-one");
      if (!box.querySelector("img")) box.innerHTML = '<img alt="" src="' + CFG.defaultImg + '">';
      return;
    }
    img.onerror = null;
    if (img.src !== CFG.defaultImg) img.src = CFG.defaultImg;
  };
  function newsItem(it) {
    var src = it.source || {}, lg = safeUrl(src.logoUrl) || LOGO_FIX[src.name] || "", open = !!OPEN[it.id];
    var orig = /^https?:\/\//i.test(it.sourceUrl || "") ? esc(it.sourceUrl) : "";
    var logo = lg ? '<img alt="" src="' + esc(lg) + '" loading="lazy" class="fl-src-logo" onerror="this.remove()">' : "";
    return '<div data-direction=ltr class="sc-4c05d6ef-0 sc-d84aa2d1-0 dlQYLv kblOqm fl-row' + (open ? " open" : "") + '" data-fl-id="' + esc(it.id) + '" role="button" tabindex="0" aria-expanded="' + open + '">' +
      '<div class="sc-4c05d6ef-0 dlQYLv news_time"><span class="sc-c1554bc0-0 beMhmT base-text">' + esc(ago(it.publishedAt)) + "</span></div>" +
      '<div display=flex class="sc-4c05d6ef-0 lRcwr"><div display=flex class="sc-4c05d6ef-0 EpfET news_description">' +
      '<div class="sc-4c05d6ef-0 dlQYLv"><div class="sc-4c05d6ef-0 dlQYLv news_description--title"><div class="sc-4c05d6ef-0 dlQYLv news_title">' +
      '<h5 class="sc-c1554bc0-0 hhbAcs base-text' + ((it.impact || 0) >= 4 ? " fl-hl-hi" : "") + '">' + esc(it.headline) + "</h5></div></div>" +
      /* closed: summary in 2 lines; open: the whole summary, entities and "Read original" (no cover) */
      '<div class="sc-4c05d6ef-0 kuptWG news_subtitle"><span class="sc-c1554bc0-0 ifZhTU base-text">' + esc(it.summary || "") + "</span></div>" +
      (open ? entsHTML(it) : "") +
      "</div>" +
      '<div display=flex class="sc-4c05d6ef-0 aiZlW fl-src-row">' + (src.name ? '<span class="sc-c1554bc0-0 eruczp base-text fl-src-lab">Source:</span>' : "") + logo + '<span class="sc-c1554bc0-0 eruczp base-text">' + esc(src.name || "") + esc(moreTag(it)) + "</span>" + (src.name ? '<span class="sc-c1554bc0-0 eruczp base-text fl-mid">·</span>' : "") + impactTag(it.impact) + "</div>" +
      (open && orig ? '<div class="fl-orig-row"><a class="fl-orig BaseButton_base__34gwo bt-base BaseButton_t-default__8BIzz BaseButton_size-sm__oHKNE BaseButton_v-tertiary__AhlyE BaseButton_vd__gUkWt" href="' + orig +
        '" target="_blank" rel="nofollow noopener noreferrer">Read original &#8599;</a></div>' : "") +
      "</div>" +
      "</div></div>";
  }
  /* Top: impact 4-5 (3-5 when the relay widened it), newest first; impact is not a sort key here */
  function tabList(tab) {
    tab = tab || S.tab;
    var d = CACHE[tab + "|" + S.lang], list = ((d && d.items) || []).slice();
    if (tab === "important") {
      var wide = d && d.impact === "3,4,5", floor = wide ? 3 : 4;
      list = list.filter(function (it) { return (it.impact || 0) >= floor; });
      list.sort(function (a, b) { return Date.parse(b.publishedAt) - Date.parse(a.publishedAt); });
    }
    return list;
  }
  function emptyNote(d) {
    if (!d) return "Loading news …";
    if (d.error) return "Live feed unavailable: " + esc(d.error) + ".";
    if (S.lang !== "en") return "No " + (S.tab === "important" ? "high-impact " : "") + "articles are published in " + esc(langName(S.lang)) + " for this asset yet.";
    return S.tab === "important" ? "No high-impact news for this asset yet." : "No news matched this asset yet.";
  }
  /* Top that stays empty after impact 3 joined (Welltower): the toggle keeps Latest only */
  function topEmpty() {
    var d = CACHE["important|" + S.lang];
    return !!(d && !d.error && !tabList("important").length);
  }
  function renderNews() {
    var host = slot("news"); if (!host) return;
    var noTop = topEmpty();
    qa('[data-fl-tab="important"]').forEach(function (li) { li.style.display = noTop ? "none" : ""; });
    if (noTop && S.tab === "important") { S.tab = "latest"; S.shown = FIRST; }
    var d = CACHE[S.tab + "|" + S.lang], list = tabList();
    host.innerHTML = list.slice(0, S.shown).map(newsItem).join("") || '<div class="fl-note">' + emptyNote(d) + "</div>";
    var more = slot("news-more");
    if (more) more.style.display = list.length > S.shown ? "flex" : "none";
    fitEnts();
    markTab();
  }
  function markTab() {
    var on = null;
    qa("[data-fl-tab]").forEach(function (li) {
      var sel = li.getAttribute("data-fl-tab") === S.tab;
      li.classList.toggle("Tab_selected__zLjtL", sel); li.setAttribute("aria-selected", sel ? "true" : "false");
      if (sel) on = li;
    });
    var hl = slot("tab-hl");                    /* CoinMarketCap's own sliding highlight */
    if (!hl || !on) return;
    var base = hl.parentNode.getBoundingClientRect(), r = on.getBoundingClientRect();
    if (!r.width) return;
    hl.style.width = Math.round(r.width) + "px";
    hl.style.height = Math.round(r.height) + "px";
    hl.style.transform = "translate3d(" + Math.round(r.left - base.left) + "px,0px,0px)";
  }
  function setTab(t) {
    S.tab = t; S.shown = FIRST;
    renderNews();
    if (!CACHE[t + "|" + S.lang]) loadTab(t);
  }
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t.closest) return;
    if (t.closest("#fl-calls-btn")) { var p = q("#fl-calls"); p.hidden = !p.hidden; if (!p.hidden) renderCalls(); return; }
    if (!t.closest("#fl-calls")) { var pp = q("#fl-calls"); if (pp) pp.hidden = true; }
    var tab = t.closest("[data-fl-tab]");
    if (tab) { e.preventDefault(); setTab(tab.getAttribute("data-fl-tab")); return; }
    if (t.closest('[data-fl-slot="news-more"] button')) { e.preventDefault(); S.shown += STEP; renderNews(); return; }
    if (t.closest(".fl-orig")) return;            /* our own links open as they are */
    var row = t.closest(".fl-row");
    if (row) { var id = row.getAttribute("data-fl-id"); OPEN[id] = !OPEN[id]; renderNews(); }
  });
  document.addEventListener("keydown", function (e) {
    if ((e.key === "Enter" || e.key === " ") && e.target.classList && e.target.classList.contains("fl-row")) { e.preventDefault(); e.target.click(); }
  });

  /* ---------------------------------------------------------------- 2b. live chart (top 5 only, CFG.chart)
     CoinMarketCap's Stock | Tokenized switch: Tokenized opens first and is ours, drawn from the CoinMarketCap API
     (/api/chart: the largest token by market cap, 1D 5D 1M, 1M first). Stock keeps the saved picture.
     News at this time: impact 4 to 5 + the asset among the entities + event stories and price stories that name the asset
     (no Roundup / Analysis / Opinion headline) + one per clusterId, a neutral icon on the line at publishedAt, all of them; icons within 26px share one. */
  var EV = { "regulation-action": 1, "policy-decision": 1, "data-release": 1, "security-incident": 1, "corporate-action": 1, "legal-action": 1,
             "geopolitical-event": 1, "funding-deal": 1, "election": 1, "appointment": 1, "diplomatic-event": 1, "official-statement": 1,
             "ops-notice": 1, "disaster": 1 };
  var LIVE = window.FL_LIVE = { mode: "tokenized", range: "1M", data: {}, mk: [], pop: null, open: {} };   /* FL_LIVE: read by the local demo */
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function usd(v) { return "$" + (v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : v.toFixed(v >= 1 ? 2 : 4)); }
  function chartTabs() {
    var ch = sec("section-chart"); if (!ch) return {};
    var t = {}; qa('li[data-role="Tab"]', ch).forEach(function (li) { t[li.getAttribute("data-index")] = li; }); return t;
  }
  function setupLiveChart() {
    if (!CFG.chart) return;
    var ch = need(sec("section-chart"), "chart section");
    var cc = need(q('[class*="ChartContainer"]', ch), "chart container");
    var T = chartTabs();
    need(T["tab-tokenized"] && T["tab-asset"] && T["tab-1D"] && T["tab-7D"] && T["tab-1M"], "chart tabs");
    ["tab-TradingView", "tab-1Y", "tab-All", "tab-6", "tab-8"].forEach(function (k) { if (T[k]) T[k].style.display = "none"; });
    LIVE.cls = { on: T["tab-asset"].className, off: T["tab-tokenized"].className };            /* saved: Stock selected */
    LIVE.rcls = { on: T["tab-1D"].className, off: T["tab-1M"].className };
    cc.style.position = "relative";
    /* CoinMarketCap's chart body has "contain: content", which cuts off the popover at the chart's bottom edge */
    for (var up = cc; up && up !== ch.parentElement; up = up.parentElement) if (/paint|content|strict/.test(getComputedStyle(up).contain)) up.style.contain = "none";
    var box = document.createElement("div");
    box.className = "fl-live"; box.setAttribute("data-fl-slot", "chart");
    cc.appendChild(box);
    var note = document.createElement("div");
    note.className = "fl-live-note"; note.setAttribute("data-fl-slot", "chart-note");
    cc.after(note);
    LIVE.cc = cc; LIVE.saved = cc.firstElementChild; LIVE.chip = Array.prototype.slice.call(cc.children).filter(function (e) { return e !== LIVE.saved && e !== box && /Market|hours/i.test(e.textContent); })[0] || null;   /* "Market closed": the stock's, not the token's */
    T["tab-asset"].addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); LIVE.mode = "stock"; drawLive(); }, true);
    T["tab-tokenized"].addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); LIVE.mode = "tokenized"; drawLive(); }, true);
    [["tab-1D", "1D"], ["tab-7D", "5D"], ["tab-1M", "1M"]].forEach(function (p) {
      T[p[0]].style.cursor = "pointer";
      T[p[0]].addEventListener("click", function (e) {
        e.preventDefault(); e.stopPropagation();
        if (LIVE.mode !== "tokenized") return;
        LIVE.range = p[1]; LIVE.pop = null; drawLive(); loadChart(p[1]);
      }, true);
    });
    T["tab-tokenized"].style.cursor = T["tab-asset"].style.cursor = "pointer";
  }
  function markChartTabs() {
    var T = chartTabs(), tok = LIVE.mode === "tokenized";
    if (T["tab-asset"]) { T["tab-asset"].className = tok ? LIVE.cls.off : LIVE.cls.on; T["tab-asset"].setAttribute("aria-selected", tok ? "false" : "true"); }
    if (T["tab-tokenized"]) { T["tab-tokenized"].className = tok ? LIVE.cls.on : LIVE.cls.off; T["tab-tokenized"].setAttribute("aria-selected", tok ? "true" : "false"); }
    [["tab-1D", "1D"], ["tab-7D", "5D"], ["tab-1M", "1M"]].forEach(function (p) {
      var li = T[p[0]]; if (!li) return;
      var sel = tok ? LIVE.range === p[1] : p[1] === "1D";                                       /* Stock: the saved picture is 1D */
      li.className = sel ? LIVE.rcls.on : LIVE.rcls.off; li.setAttribute("aria-selected", sel ? "true" : "false");
    });
  }
  function loadChart(range) {
    if (!CFG.chart || LIVE.data[range]) return Promise.resolve();
    LIVE.data[range] = { loading: true };
    return fetchJSON("/api/chart?slug=" + encodeURIComponent(S.slug) + "&range=" + range).then(function (j) {
      if (j.__status !== 200 && !j.error) j.error = "HTTP " + j.__status;
      LIVE.data[range] = j;
    }).catch(function () { LIVE.data[range] = { error: "network error" }; }).then(function () { drawLive(); status(); });
  }
  /* the stories the chart may carry: impact 4-5 (relay), the asset among the entities, event stories and price stories
     whose headline names the asset, one per clusterId */
  function namedIn(it, T) {
    var hl = String(it.headline || "").toLowerCase();
    return (it.entities || []).some(function (e) {
      if (!isAsset(e, T)) return false;
      return [e.name, e.ticker].concat(e.aliases || []).some(function (n) {
        n = String(n || "").toLowerCase(); if (n.length < 2) return false;
        for (var i = hl.indexOf(n); i >= 0; i = hl.indexOf(n, i + 1)) {      /* a whole word: "gold" yes, "goldman" no */
          if (!/[a-z]/.test(hl.charAt(i - 1) || " ") && !/[a-z]/.test(hl.charAt(i + n.length) || " ")) return true;
        }
        return false;
      });
    });
  }
  /* which stories and where: always the English list, so the icons stay put when the language changes;
     the popover shows each story in the chosen language when it is translated, in English when it is not */
  function chartStories() {
    var d = CACHE["chart|en"], T = assetTerms(), seen = {}, out = [];
    ((d && d.items) || []).forEach(function (it) {
      if ((it.impact || 0) < 4 || !(EV[it.eventType] || (it.eventType === "market-move" && namedIn(it, T)))) return;
      if (/^(Roundup|Analysis|Opinion)\s*:/i.test(it.headline || "")) return;    /* a roundup or analysis stays off the chart, even with an event type */
      if (!(it.entities || []).some(function (e) { return isAsset(e, T); })) return;
      var k = it.clusterId || it.id; if (seen[k]) return; seen[k] = 1;
      out.push(it);
    });
    return out;
  }
  function drawLive() {
    if (!CFG.chart || !LIVE.cc) return;
    markChartTabs();
    var tok = LIVE.mode === "tokenized", box = slot("chart"), note = slot("chart-note");
    LIVE.saved.style.visibility = tok ? "hidden" : "";
    if (LIVE.chip) LIVE.chip.style.display = tok ? "none" : "";
    box.style.display = tok ? "" : "none"; note.style.display = tok ? "" : "none";
    if (!tok) return;
    var d = LIVE.data[LIVE.range];
    if (!d || d.loading) { box.innerHTML = '<div class="fl-live-msg">Loading the tokenized price …</div>'; return; }
    if (d.error || !d.points) { box.innerHTML = '<div class="fl-live-msg">Price unavailable: ' + esc(d.error || "no data") + ".</div>"; note.innerHTML = ""; return; }
    var pts = d.points, W = box.clientWidth || 650, H = box.clientHeight || 390, L = 4, R = 64, Tp = 34, B = 26, pw = W - L - R, ph = H - Tp - B;
    var t0 = pts[0][0], t1 = pts[pts.length - 1][0], lo = Infinity, hi = -Infinity;
    pts.forEach(function (p) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); });
    var pv = (hi - lo) * 0.08 || hi * 0.01; lo -= pv; hi += pv;
    function X(t) { return L + (t - t0) / (t1 - t0) * pw; }
    function Y(v) { return Tp + (1 - (v - lo) / (hi - lo)) * ph; }
    var up = pts[pts.length - 1][1] >= pts[0][1], col = up ? UP : DOWN;
    var path = pts.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1); }).join(" ");
    var s = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '"><defs><linearGradient id="fl-lg" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="' + col + '" stop-opacity=".25"/><stop offset="1" stop-color="' + col + '" stop-opacity="0"/></linearGradient></defs>';
    for (var i = 0; i <= 4; i++) {
      var v = lo + (hi - lo) * (i + 0.5) / 5, y = Y(v);
      s += '<line class="fl-lg-grid" x1="' + L + '" x2="' + (L + pw) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '"/><text class="fl-lg-ax" x="' + (L + pw + 8) + '" y="' + (y + 4).toFixed(1) + '">' + (v >= 1000 ? Math.round(v).toLocaleString("en-US") : v.toFixed(2)) + "</text>";
    }
    var by = Y(pts[0][1]);
    s += '<line class="fl-lg-base" x1="' + L + '" x2="' + (L + pw) + '" y1="' + by.toFixed(1) + '" y2="' + by.toFixed(1) + '"/>';
    s += '<path d="' + path + " L" + X(t1).toFixed(1) + " " + (Tp + ph) + " L" + X(t0).toFixed(1) + " " + (Tp + ph) + ' Z" fill="url(#fl-lg)"/>';
    s += '<path d="' + path + '" fill="none" stroke="' + col + '" stroke-width="1.8" stroke-linejoin="round"/>';
    var day = LIVE.range === "1D";
    for (var k = 0; k <= 5; k++) {
      var tt = t0 + (t1 - t0) * k / 5, dt = new Date(tt);
      s += '<text class="fl-lg-ax" x="' + X(tt).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' + (k === 0 ? "start" : k === 5 ? "end" : "middle") + '">' +
        (day ? pad(dt.getHours()) + ":" + pad(dt.getMinutes()) : dt.getDate() + " " + MON[dt.getMonth()]) + "</text>";
    }
    /* News at this time: neutral icons on the line, 26px apart at least (closer ones share one icon with a count) */
    /* a story after the last price point (the hour still running) sits on the last bar */
    var st = chartStories().filter(function (it) { var t = Date.parse(it.publishedAt); return t >= t0 && t <= Math.max(t1, Date.now()); })
      .sort(function (a, b) { return Date.parse(a.publishedAt) - Date.parse(b.publishedAt); });
    /* a story sits on the bar it was published in, at the bar's start: a story inside a steep hour shows at the foot of the move, not part way up it */
    function barOf(t) { var i = 0; while (i + 1 < pts.length && pts[i + 1][0] <= t) i++; return pts[i]; }
    LIVE.mk = [];
    st.forEach(function (it) {
      var b = barOf(Date.parse(it.publishedAt)), x = X(b[0]), m = LIVE.mk[LIVE.mk.length - 1];
      if (m && x - m.x0 < 26) { m.items.push(it); return; }
      LIVE.mk.push({ x0: x, x: x, bar: b, items: [it] });
    });
    LIVE.mk.forEach(function (m, n) {
      var y = Y(m.bar[1]), x = m.x;
      var top = Math.max(2, y - 34);
      s += '<line class="fl-mk-stem" x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + (top + 22) + '" y2="' + y.toFixed(1) + '"/>' +
           '<circle class="fl-mk-dot" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3"/>' +
           '<g class="fl-mk" data-mk="' + n + '" transform="translate(' + (x - 11).toFixed(1) + "," + top.toFixed(1) + ')"><rect width="22" height="20" rx="5"/>' +
           (m.items.length > 1 ? '<text x="11" y="14.5">' + m.items.length + "</text>"
             : '<path d="M6 6.5h10M6 10h10M6 13.5h6" stroke-width="1.6" stroke-linecap="round" fill="none"/>') + "</g>";
      m.y = top;
    });
    s += '<line class="fl-lg-cross" x1="0" x2="0" y1="' + Tp + '" y2="' + (Tp + ph) + '" visibility="hidden"/></svg>' +
      '<div class="fl-lg-tip" hidden></div><div class="fl-pop" hidden></div>';
    box.innerHTML = s;
    var svg = q("svg", box), tip = q(".fl-lg-tip", box), cross = q(".fl-lg-cross", box);
    svg.addEventListener("mousemove", function (e) {
      var r = svg.getBoundingClientRect(), px = e.clientX - r.left;
      if ((e.target.closest && e.target.closest(".fl-mk")) || px < L || px > L + pw) { tip.hidden = true; cross.setAttribute("visibility", "hidden"); return; }
      var t = t0 + (px - L) / pw * (t1 - t0), best = pts[0];
      pts.forEach(function (p) { if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p; });
      var bx = X(best[0]), dd = new Date(best[0]);
      cross.setAttribute("x1", bx); cross.setAttribute("x2", bx); cross.setAttribute("visibility", "visible");
      tip.innerHTML = '<span class="fl-lg-tip-t">' + dd.getDate() + " " + MON[dd.getMonth()] + ", " + pad(dd.getHours()) + ":" + pad(dd.getMinutes()) + "</span><b>" + usd(best[1]) + "</b>";
      tip.hidden = false;
      var w = tip.offsetWidth, left = bx + 12; if (left + w > W - R) left = bx - w - 12;
      tip.style.left = Math.max(0, left) + "px";
    });
    svg.addEventListener("mouseleave", function () { tip.hidden = true; cross.setAttribute("visibility", "hidden"); });
    svg.addEventListener("click", function (e) {
      var g = e.target.closest && e.target.closest(".fl-mk");
      LIVE.pop = g ? (LIVE.pop === +g.getAttribute("data-mk") ? null : +g.getAttribute("data-mk")) : null;
      drawPop();
    });
    drawPop();
    var tk = d.token || {};
    note.innerHTML = '<span><b>Tokenized price</b> · ' + esc(tk.symbol) + (tk.issuer ? " (" + esc(tk.issuer) + ")" : "") + ", the largest " + esc(CFG.name) +
      " token by market cap · live from the CoinMarketCap API</span>" +
      '<span class="fl-live-key"><svg width="16" height="15" viewBox="0 0 22 20"><rect x="1" y="1" width="20" height="18" rx="5" fill="#fff" stroke="#3861FB" stroke-width="2"/><path d="M6 6.5h10M6 10h10M6 13.5h6" stroke="#3861FB" stroke-width="1.6" stroke-linecap="round"/></svg>News at this time: impact 4 to 5 events</span>';
  }
  function chartText(it) {
    if (S.lang === "en") return it;
    var d = CACHE["chart|" + S.lang], hit = null;
    ((d && d.items) || []).some(function (x) { if (x.id === it.id) { hit = x; return true; } return false; });
    return hit || it;
  }
  /* the popover of one icon: every story under it, newest last as on the line; a story opens in place */
  function drawPop() {
    var box = slot("chart"), pop = box && q(".fl-pop", box);
    if (!pop) return;
    var m = LIVE.pop == null ? null : LIVE.mk[LIVE.pop];
    if (!m) { pop.hidden = true; return; }
    var d0 = new Date(Date.parse(m.items[0].publishedAt)), oldList = q(".fl-pop-list", pop), keep = oldList && !pop.hidden ? oldList.scrollTop : 0;
    pop.innerHTML = '<div class="fl-pop-h"><b>News at this time</b><span>' + d0.getDate() + " " + MON[d0.getMonth()] + ", " + pad(d0.getHours()) + ":" + pad(d0.getMinutes()) +
      '</span><button type="button" class="fl-pop-x" aria-label="Close">&times;</button></div><div class="fl-pop-list">' +
      m.items.map(function (it) {
        it = chartText(it);
        var src = it.source || {}, lg = safeUrl(src.logoUrl) || LOGO_FIX[src.name] || "", op = !!LIVE.open[it.id];
        var orig = /^https?:\/\//i.test(it.sourceUrl || "") ? esc(it.sourceUrl) : "";
        var cv = safeUrl(it.sourceImageUrl) ? [safeUrl(it.sourceImageUrl)] : [];   /* the publisher's own image; none = no picture */
        return '<div class="fl-pop-it' + (op ? " open" : "") + '" data-pid="' + esc(it.id) + '"><div class="fl-pop-meta">' + esc(ago(it.publishedAt)) + " · " +
          (lg ? '<img alt="" src="' + esc(lg) + '" onerror="this.remove()">' : "") + esc(src.name || "") + dots(it.impact) + "</div>" +
          '<div class="fl-pop-hl">' + esc(it.headline) + "</div>" +
          (op && cv.length ? '<div class="fl-pop-cover' + (cv.length > 1 ? " split" : "") + '">' + cv.map(function (u) { return '<img alt="" src="' + esc(u) + '" onerror="this.remove()">'; }).join("") + "</div>" : "") +
          (op ? '<div class="fl-pop-sum">' + esc(it.summary || "") + "</div>" + entsHTML(it) +   /* the asset's own entity first, with sentiment */ (orig ? '<a class="fl-pop-orig" href="' + orig + '" target="_blank" rel="nofollow noopener noreferrer">Read original &#8599;</a>' : "") : "") +
          "</div>";
      }).join("") + "</div>";
    pop.hidden = false;
    fitEnts();
    var W = box.clientWidth, w = pop.offsetWidth, left = m.x + 16;
    if (left + w > W) left = m.x - w - 16;
    pop.style.left = Math.max(0, left) + "px";
    pop.style.maxHeight = "";
    pop.style.top = Math.max(0, Math.min(m.y, box.clientHeight - pop.offsetHeight - 4)) + "px";
    /* never past the bottom of the window: the list scrolls inside instead (1 or 2 stories opened) */
    var room = window.innerHeight - pop.getBoundingClientRect().top - 12;
    if (pop.offsetHeight > room) pop.style.maxHeight = Math.max(240, room) + "px";
    var list = q(".fl-pop-list", pop);
    list.scrollTop = keep;
    if (LIVE.justOpened) {                                          /* bring the story just opened into view */
      var row = q('.fl-pop-it[data-pid="' + LIVE.justOpened + '"]', list);
      if (row && (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)) list.scrollTop = row.offsetTop - 4;
      LIVE.justOpened = null;
    }
    pop.onclick = function (e) {
      e.stopPropagation();
      if (e.target.closest(".fl-pop-x")) { LIVE.pop = null; drawPop(); return; }
      if (e.target.closest(".fl-pop-orig")) return;
      var row = e.target.closest(".fl-pop-it"); if (!row) return;
      var id = row.getAttribute("data-pid"); LIVE.open[id] = !LIVE.open[id]; LIVE.justOpened = LIVE.open[id] ? id : null; drawPop();
    };
  }

  /* ---------------------------------------------------------------- 3. control bar + API calls panel */
  function opts(list) { return list.map(function (l) { return '<option value="' + esc(l[0]) + '">' + esc(l[1]) + "</option>"; }).join(""); }
  function buildBar() {
    var bar = q("#fl-bar"); if (!bar) return;
    var pages = (CFG.pages || [{ slug: CFG.slug, label: CFG.name + " (" + CFG.symbol + ")" }]).map(function (p) { return [p.slug, p.label]; });
    bar.innerHTML = '<span class="fl-brand"><img alt="" src="' + CFG.logo + '">FLASH AI</span><span class="fl-sep"></span>' +
      '<span class="fl-lab">Asset</span><select id="fl-asset">' + opts(pages) + "</select>" +
      '<span class="fl-lab">Language</span><select id="fl-lang">' + opts(LANGS) + "</select>" +
      '<span class="fl-grow"></span><span class="fl-badge" id="fl-badge"><span class="fl-dot" id="fl-dot"></span><span id="fl-status">loading …</span></span>' +
      '<button id="fl-calls-btn" type="button">API calls<span class="fl-count" id="fl-count">0</span></button><div id="fl-calls" hidden></div>';
    q("#fl-asset").value = S.slug; q("#fl-lang").value = S.lang;
    q("#fl-asset").addEventListener("change", function () { location.href = "asset-" + this.value + ".html" + location.hash; });
    q("#fl-lang").addEventListener("change", function () { S.lang = this.value; S.shown = FIRST; setHash(); renderNews(); loadTab(S.tab); if (CFG.chart) { if (!CACHE["chart|en"]) loadTab("chart", "en"); if (S.lang !== "en" && !CACHE["chart|" + S.lang]) loadTab("chart"); drawLive(); } status(); });
  }
  function setHash() { try { history.replaceState(null, "", "#lang=" + S.lang + "&cover=" + S.cover); } catch (e) {} }
  function readHash() {
    var h = {}; location.hash.replace(/^#/, "").split("&").forEach(function (kv) { var p = kv.split("="); if (p[0]) h[p[0]] = decodeURIComponent(p[1] || ""); });
    if (h.lang && LANGS.some(function (l) { return l[0] === h.lang; })) S.lang = h.lang;
    if (h.cover && IMAGES.some(function (l) { return l[0] === h.cover; })) S.cover = h.cover;
  }
  /* The saved chart is a picture of CoinMarketCap's canvas (SingleFile keeps a canvas as an image). Its height is fixed
     and its width follows the middle column, so on a wider screen the picture stretches sideways. Cap the page grid so
     the middle column is as wide as the chart was when the page was saved (the grid is centred; narrower screens as before). */
  var CHART = null;                                               /* the chart boxes and their saved heights */
  function lockChart() {
    var ch = sec("section-chart"), cvs = ch ? qa("canvas", ch) : [];
    var cv = cvs.filter(function (c) { return c.width > 300 && c.height > 200; })[0];
    var grid = cv && sec("section-market-table") && sec("section-market-table").parentElement;
    if (!cv || !grid) return;
    if (!CHART) {                                                 /* first run: remember the saved layout */
      var mini = cvs.filter(function (c) { return c !== cv && c.width > 300 && c.height < 120; })[0];
      var boxes = [];
      for (var e = cv.closest('[class*="ChartContainer"]'); e && e !== ch.parentElement; e = e.parentElement) boxes.push({ el: e, h: e.getBoundingClientRect().height });
      CHART = { h: cv.getBoundingClientRect().height, mini: mini, miniH: mini ? mini.getBoundingClientRect().height : 0, boxes: boxes };
    }
    /* reset to the saved layout */
    grid.style.maxWidth = ""; grid.style.marginLeft = ""; grid.style.marginRight = "";
    CHART.boxes.forEach(function (b) { b.el.style.height = ""; });
    if (CHART.mini) CHART.mini.style.height = "";
    if (!CHART.h) return;
    var want = CHART.h * cv.width / cv.height;                    /* chart width at the saved proportions */
    /* wider screen: narrow the (centred) page grid until the chart is as wide as it was saved */
    for (var i = 0; i < 6; i++) {
      var over = cv.getBoundingClientRect().width - want;
      if (over < 2) break;
      grid.style.maxWidth = Math.round(grid.getBoundingClientRect().width - over) + "px";
      grid.style.marginLeft = grid.style.marginRight = "auto";
    }
    /* narrower screen: lower the chart (main + small overview) by the same factor, and its fixed-height boxes with it */
    var s = cv.getBoundingClientRect().width / want;
    if (s < 0.99) {
      var drop = Math.round((CHART.h + CHART.miniH) * (1 - s));
      if (CHART.mini) CHART.mini.style.height = Math.round(CHART.miniH * s) + "px";
      CHART.boxes.forEach(function (b) { b.el.style.height = Math.round(b.h - drop) + "px"; });
    }
  }
  /* the bar is fixed at the top, so everything CoinMarketCap pins to the top moves down by its height */
  function offsetPinned() {
    document.body.style.paddingTop = BAR_H + "px";
    qa("body *").forEach(function (el) {
      if (el.closest("#fl-bar")) return;
      var cs = getComputedStyle(el);
      if (cs.position !== "sticky" && cs.position !== "fixed") return;
      var top = parseFloat(cs.top);
      if (isNaN(top) || top > 200) return;
      for (var p = el.parentElement; p; p = p.parentElement) { var pp = getComputedStyle(p).position; if (pp === "sticky" || pp === "fixed") return; }
      el.style.top = (top + BAR_H) + "px";
    });
  }
  function allCalls() {
    var cmc = [], fl = [];
    [["latest", "Latest tab"], ["important", "Important tab"]].forEach(function (t) {
      var d = CACHE[t[0] + "|" + S.lang]; if (!d || d.error && !d.flashCalls) return;
      (d.cmcCalls || []).forEach(function (c) {                 /* one identity call serves both tabs: list it once */
        if (cmc.some(function (x) { return x.c.path === c.path; })) { if (cmc[0].c.cached && !c.cached) cmc[0].c = c; return; }
        cmc.push({ c: c, use: "Search terms for both tabs" });
      });
      (d.flashCalls || []).forEach(function (c, i) { fl.push({ c: c, use: t[1] + (i ? ": impact 3 joins (fewer than 10 at 4 to 5, or none in 7 days)" : t[0] === "important" ? ": impact 4 to 5" : "") }); });
    });
    if (CFG.chart) {                                                 /* the live chart: tokens + price, then its news */
      var seenTok = false;
      ["1M", "5D", "1D"].forEach(function (r) {
        var d = LIVE.data[r]; if (!d || !d.cmcCalls) return;
        d.cmcCalls.forEach(function (c) {
          if (/quotes\/latest/.test(c.path)) { if (seenTok) return; seenTok = true; cmc.push({ c: c, use: "Chart: the tokens of this asset, the largest by market cap" }); return; }
          cmc.push({ c: c, use: "Chart: tokenized price, " + r });
        });
      });
      var dc = CACHE["chart|en"];
      ((dc && dc.flashCalls) || []).forEach(function (c, i) { fl.push({ c: c, use: "Chart: News at this time (impact 4 to 5, last 30 days)" + (i ? ", page " + (i + 1) : "") }); });
      var dl = S.lang !== "en" && CACHE["chart|" + S.lang];
      ((dl && dl.flashCalls) || []).forEach(function (c, i) { fl.push({ c: c, use: "Chart: the same stories in " + langName(S.lang) + (i ? ", page " + (i + 1) : "") }); });
    }
    return { cmc: cmc, fl: fl };
  }
  function renderCalls() {
    var p = q("#fl-calls"); if (!p) return;
    var A = allCalls(), d = CACHE["latest|" + S.lang] || CACHE["important|" + S.lang], a = d && d.asset;
    var h = "<h4>1. CoinMarketCap API: who is this asset" + (CFG.chart ? ", and its tokenized price" : "") + "</h4><p>Our server asks CoinMarketCap for this page's slug" +
      (CFG.chart ? ", then for the price history of its largest token (the chart)" : "") + ". The key stays on the server.</p>";
    h += "<table><thead><tr><th>Endpoint</th><th>Used by</th><th class=fl-num>Status</th><th class=fl-num>Time</th><th class=fl-num>Credits</th></tr></thead><tbody>";
    A.cmc.forEach(function (x) {
      var c = x.c, ps = Object.keys(c.params || {}).map(function (k) { return k + "=" + c.params[k]; }).join("&");
      h += "<tr><td><code>GET " + esc(c.path) + "</code><br><code class=fl-q>" + esc(ps) + "</code></td><td class=fl-use>" + esc(x.use) + "</td>" +
           '<td class="fl-num ' + (c.status === 200 ? "fl-ok" : "fl-bad") + '">' + c.status + '</td><td class="fl-num">' + (c.cached ? (/real-world-assets\/info/.test(c.path) ? "cached (6 h)" : "cached (10 min)") : c.ms + " ms") + '</td><td class="fl-num">' + (c.cached ? 0 : c.credits || 0) + "</td></tr>";
    });
    h += "</tbody></table>";
    if (a) {
      h += '<p class="fl-meta-line">' + [["slug", a.slug], ["symbol", a.symbol], ["name", a.name], ["rwa_id", a.rwaId], ["asset_type", a.assetType], ["primary_exchange", a.primaryExchange]]
        .filter(function (x) { return x[1] != null; }).map(function (x) { return "<span>" + esc(x[0]) + " <b>" + esc(x[1]) + "</b></span>"; }).join("") + "</p>";
      h += "<h4>2. Search terms</h4><p>" + (a.rule === "override"
        ? "This asset uses a fixed list (the rule cannot reach its common name, or its ticker is a common word): "
        : "The slug with spaces for hyphens, plus the symbol: ") + "<code>keyword=" + esc(a.keyword.join(",")) + "</code>" +
        (a.category ? " <code>category=" + esc(a.category) + "</code>" : "") + "</p>";
    }
    h += "<h4>3. FLASH News API: the news for those terms</h4><p>Latest = every story for the terms. Important = impact 4 to 5; with fewer than 10, or none in the last 7 days, impact 3 joins.</p>";
    h += "<table><thead><tr><th>Endpoint</th><th>Used by</th><th class=fl-num>Status</th><th class=fl-num>Time</th><th class=fl-num>Stories</th></tr></thead><tbody>";
    A.fl.forEach(function (x) {
      var u = x.c.url || "", path = u, query = "";
      try { var uo = new URL(u); path = uo.pathname; query = decodeURIComponent(uo.search.slice(1)); } catch (e) {}
      h += "<tr><td><code>GET " + esc(path) + "</code><br><code class=fl-q>" + esc(query) + "</code></td><td class=fl-use>" + esc(x.use) + "</td>" +
           '<td class="fl-num ' + (x.c.status === 200 ? "fl-ok" : "fl-bad") + '">' + x.c.status + '</td><td class="fl-num">' + x.c.ms + ' ms</td><td class="fl-num">' + x.c.count + "</td></tr>";
    });
    h += "</tbody></table>";
    p.innerHTML = h;
  }
  function status() {
    var A = allCalls(), d = CACHE[S.tab + "|" + S.lang];
    var cnt = q("#fl-count"); if (cnt) cnt.textContent = A.cmc.length + A.fl.length;
    var dot = q("#fl-dot"), st = q("#fl-status");
    var bad = d && d.error;
    if (dot) dot.className = "fl-dot" + (!d ? " wait" : bad ? " err" : "");
    if (st) st.textContent = !d ? "loading " + S.lang + " …" : bad ? "unavailable · " + d.error : "live · " + S.lang;
    var p = q("#fl-calls"); if (p && !p.hidden) renderCalls();
  }

  /* ---------------------------------------------------------------- load */
  function loadTab(tab, forLang) {
    var lang = forLang || S.lang, key = tab + "|" + lang;
    status();
    return fetchJSON(CFG.news + "?slug=" + encodeURIComponent(S.slug) + "&tab=" + tab + "&lang=" + encodeURIComponent(lang)).then(function (j) {
      if (j.__status !== 200 && !j.error) j.error = "HTTP " + j.__status;
      CACHE[key] = j;
    }).catch(function () { CACHE[key] = { error: "network error", items: [] }; }).then(function () {
      if (lang === S.lang) { renderNews(); status(); }
      if (tab === "chart" && (lang === S.lang || lang === "en")) { LIVE.pop = null; drawLive(); status(); }
    });
  }
  function start() {
    readHash();
    step("bar", buildBar);
    step("ads", removeAds);
    step("news", setupNews);
    step("pinned", offsetPinned);
    step("chart", lockChart);
    if (CFG.chart) step("live chart", function () { setupLiveChart(); drawLive(); });
    renderNews();
    document.documentElement.classList.remove("fl-wait");
    loadTab("latest");
    loadTab("important");
    if (CFG.chart) { loadChart(LIVE.range); loadTab("chart", "en"); if (S.lang !== "en") loadTab("chart"); }
    /* width changes (window resize, zoom): fit the chart again; height-only changes are ignored */
    var rz, lastW = document.documentElement.clientWidth;
    function onWidth() { var w = document.documentElement.clientWidth; if (w === lastW) return; lastW = w; clearTimeout(rz); rz = setTimeout(function () { lockChart(); renderNews(); drawLive(); }, 150); }
    window.addEventListener("resize", onWidth);
    if (window.ResizeObserver) new ResizeObserver(onWidth).observe(document.documentElement);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
