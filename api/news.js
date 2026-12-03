// FLASH News relay for the CoinMarketCap RWA page sandbox (v3, 2026-11-30)
//
// This function stands in for the "partner server". Both keys live only here and never reach the browser.
// The browser sends a slug, a tab and a language. Nothing else shapes the query.
//
//   GET /api/news?slug=nvidia&tab=latest|important&lang=en
//
// 1. CoinMarketCap RWA API: who is this asset
//      GET /v5/real-world-assets/info?rwa_slug=<slug>      -> slug, symbol, name, rwa_id, asset_type
//    The FLASH search terms are built from that answer: the slug with spaces for hyphens, plus the symbol
//    ("nvidia,NVDA"). Eleven assets carry a fixed override in assets.json ("exception": true), for names the rule
//    cannot reach (TSMC, Novartis, Santander, AB InBev, AT&T, ...) or tickers that are common words (MS, CAT, COP).
//    The answer is kept for 6 hours (an asset's identity does not change during the day).
// 2. FLASH News API: the news for those terms
//      latest      keyword=<terms>&limit=50
//      important   the same with impact=4,5. Fewer than 10 stories, or the newest older than 7 days:
//                  called again with impact=3,4,5.
//      chart       the live chart's markers (assets marked "chart": true only): impact=4,5, after=<30 days ago, on the hour>,
//                  limit=100, paged back with before=<oldest> up to 4 calls until 30 days are covered.
//                  The page keeps event stories about the asset, one per clusterId.
//
// Safeguards: allowlist (assets.json slugs x 2 tabs x 16 languages), GET/HEAD only, redirects not followed,
// upstream error bodies not copied, 60 s memo for news.

const ASSETS = require("./assets.json");

const UPSTREAM = (() => {
  const raw = process.env.FLASH_API_BASE || "https://api.flash.im/v1/news";   // default = production
  try { const u = new URL(raw); return u.origin + u.pathname; } catch { return raw.split("?")[0].split("#")[0]; }
})();
const FLASH_KEY = (process.env.FLASH_API_KEY || "").trim() || null;
const CMC_BASE = "https://pro-api.coinmarketcap.com";
const CMC_KEY = (process.env.CMC_API_KEY || "").trim() || null;

const LANGS = new Set(["en", "zh-CN", "zh-TW", "ko", "ja", "ru", "tr", "de", "es", "fr", "vi", "th", "id", "hi", "it", "pt"]);
const TABS = new Set(["latest", "important", "chart"]);
const BY_SLUG = new Map(ASSETS.map((a) => [a.slug, a]));
const LIMIT = 50;                     // 5 on screen, "Show more" adds 5
const IMPORTANT_MIN = 10;
const IMPORTANT_FRESH_DAYS = 7;       // a list of old stories is as empty as no stories
const CHART_DAYS = 30;                // the chart's longest range (1M)
const CHART_LIMIT = 100;
const CHART_PAGES = 4;                // at most 4 calls (400 stories) per chart, then the oldest part stays without icons

const qs = (p) =>
  Object.entries(p)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");

const MEMO = new Map();               // "slug|tab|lang" -> { at, payload }
const MEMO_TTL_MS = 60_000;
const IDENT = new Map();              // slug -> { at, ident, call }
const IDENT_TTL_MS = 6 * 3600_000;

async function get(url, headers) {
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch(url, { headers: { Accept: "application/json", ...headers }, signal: ctl.signal, redirect: "manual" });
    clearTimeout(timer);
    if (r.status >= 300 && r.status < 400) return { status: 502, body: null, ms: Date.now() - t0 };
    let body = null;
    try { body = await r.json(); } catch { body = null; }
    return { status: r.status, body, ms: Date.now() - t0 };
  } catch (e) {
    clearTimeout(timer);
    return { status: e && e.name === "AbortError" ? 504 : 502, body: null, ms: Date.now() - t0 };
  }
}

// 1. CoinMarketCap: the asset's identity
const INFLIGHT = new Map();           // slug -> promise, so the two tabs of one page view share one CMC call
function identity(slug) {
  const hit = IDENT.get(slug);
  if (hit && Date.now() - hit.at < IDENT_TTL_MS) return Promise.resolve({ ...hit, cached: true });
  if (INFLIGHT.has(slug)) return INFLIGHT.get(slug);
  const p = fetchIdentity(slug).finally(() => INFLIGHT.delete(slug));
  INFLIGHT.set(slug, p);
  return p;
}
async function fetchIdentity(slug) {
  const path = "/v5/real-world-assets/info";
  const r = await get(`${CMC_BASE}${path}?${qs({ rwa_slug: slug })}`, { "X-CMC_PRO_API_KEY": CMC_KEY });
  const a = r.status === 200 && r.body && r.body.data && r.body.data.rwa_assets && r.body.data.rwa_assets[0];
  const call = { api: "cmc", method: "GET", path, params: { rwa_slug: slug }, status: r.status, ms: r.ms,
                 credits: (r.body && r.body.status && r.body.status.credit_count) || 0 };
  if (!a) return { ident: null, call, cached: false };
  const ident = { slug: a.slug, symbol: a.symbol, name: a.name, rwaId: a.rwa_id, assetType: a.asset_type,
                  primaryExchange: a.primary_exchange || null, industry: a.industry || null };
  IDENT.set(slug, { at: Date.now(), ident, call });
  return { ident, call, cached: false };
}

function terms(asset, ident) {
  if (asset.exception) return { keyword: asset.keyword, rule: "override" };
  return { keyword: [ident.slug.replace(/-/g, " "), ident.symbol], rule: "slug + symbol" };
}

async function flash(params) {
  const url = `${UPSTREAM}?${qs(params)}`;
  const r = await get(url, { "User-Agent": "FLASH-cmc-rwa-sandbox/3.0", Authorization: `Bearer ${FLASH_KEY}` });
  const items = (r.body && r.body.items) || [];
  return { ...r, url, items, call: { api: "flash", method: "GET", url, status: r.status, ms: r.ms, count: items.length } };
}

// Stories saved before the image host moved still carry the old bucket address in sourceImageUrl (Odaily's fixed
// picture). The same file is served from media-delivery.flash.im, so the address goes out there. Once the API sends
// the new host itself this changes nothing.
const OLD_IMAGE_HOST = /^https:\/\/[a-z]+-ai-files\.s3\.amazonaws\.com\//;
function moveHost(it) {
  const fix = (u) => (typeof u === "string" ? u.replace(OLD_IMAGE_HOST, "https://media-delivery.flash.im/") : u);
  const out = { ...it, sourceImageUrl: fix(it.sourceImageUrl) };
  if (it.source && it.source.logoUrl) out.source = { ...it.source, logoUrl: fix(it.source.logoUrl) };
  return out;
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET" && req.method !== "HEAD") return res.status(405).json({ error: "method not allowed" });

  const slug = String(req.query.slug || "");
  const tab = String(req.query.tab || "latest") === "top" ? "important" : String(req.query.tab || "latest");   // "top" = the v2 pages' name
  const lang = String(req.query.lang || "en");
  const asset = BY_SLUG.get(slug);
  if (!asset) return res.status(400).json({ error: "unknown slug" });
  if (!TABS.has(tab)) return res.status(400).json({ error: "unknown tab", allowed: [...TABS] });
  if (tab === "chart" && !asset.chart) return res.status(400).json({ error: "no live chart for this slug" });
  if (!LANGS.has(lang)) return res.status(400).json({ error: "unsupported lang", allowed: [...LANGS] });
  if (!FLASH_KEY || !CMC_KEY) {
    return res.status(500).json({ slug, tab, error: "server not configured",
                                  detail: (!CMC_KEY ? "CMC_API_KEY " : "") + (!FLASH_KEY ? "FLASH_API_KEY " : "") + "not set on this server" });
  }

  const memoKey = `${slug}|${tab}|${lang}`;
  const hit = MEMO.get(memoKey);
  if (hit && Date.now() - hit.at < MEMO_TTL_MS) {
    res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=300");
    return res.status(200).json({ ...hit.payload, cached: true });
  }

  const id = await identity(slug);
  const cmcCalls = [{ ...id.call, cached: !!id.cached }];
  if (!id.ident) return res.status(502).json({ slug, tab, error: "CoinMarketCap upstream error", cmcCalls });
  const t = terms(asset, id.ident);

  const base = { keyword: t.keyword.join(","), limit: LIMIT };
  if (asset.category) base.category = asset.category;
  if (lang !== "en") base.lang = lang;

  const flashCalls = [];
  const after = new Date(Math.floor((Date.now() - CHART_DAYS * 864e5) / 3600e3) * 3600e3).toISOString();   // on the hour: one URL per hour
  let r = await flash(tab === "important" ? { ...base, impact: "4,5" }
                      : tab === "chart" ? { ...base, impact: "4,5", after, limit: CHART_LIMIT } : base);
  flashCalls.push(r.call);
  let impact = tab === "latest" ? null : "4,5";
  if (tab === "important" && r.status === 200) {
    const newest = r.items.reduce((m, it) => Math.max(m, Date.parse(it.publishedAt) || 0), 0);
    const stale = newest < Date.now() - IMPORTANT_FRESH_DAYS * 864e5;
    if (r.items.length < IMPORTANT_MIN || stale) {        // thin (or only old) at impact 4-5: impact 3 joins
      const r3 = await flash({ ...base, impact: "3,4,5" });
      flashCalls.push(r3.call);
      if (r3.status === 200) { r = r3; impact = "3,4,5"; }
    }
  }
  if (tab === "chart" && r.status === 200) {          // 100 impact 4-5 stories can be a week for a big name: page back to 30 days
    const seen = new Set(r.items.map((it) => it.id));
    let items = r.items.slice();
    // another language holds only the translated stories, so a page can come back short of 100 without being the
    // last (zh-CN: 98): page on until 30 days are covered or a page brings nothing new
    for (let page = 1; page < CHART_PAGES && items.length; page++) {
      const oldest = items[items.length - 1].publishedAt;
      if (!oldest || Date.parse(oldest) <= Date.parse(after)) break;
      const rp = await flash({ ...base, impact: "4,5", after, before: oldest, limit: CHART_LIMIT });
      flashCalls.push(rp.call);
      if (rp.status !== 200) break;
      const fresh = rp.items.filter((it) => !seen.has(it.id));
      fresh.forEach((it) => seen.add(it.id));
      items = items.concat(fresh);
      if (!fresh.length) break;
    }
    r = { ...r, items };
  }
  if (r.status !== 200 || !r.body) {
    return res.status(502).json({ slug, tab, upstreamStatus: r.status, error: "FLASH upstream error", cmcCalls, flashCalls });
  }

  const payload = {
    slug, tab, lang,
    asset: { ...id.ident, keyword: t.keyword, rule: t.rule, category: asset.category || null },
    impact,                           // what the Important list holds: "4,5" or "3,4,5"
    items: r.items.map(moveHost),
    cmcCalls, flashCalls,
    fetchedAt: new Date().toISOString(),
  };
  MEMO.set(memoKey, { at: Date.now(), payload });
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=300");
  return res.status(200).json(payload);
};
