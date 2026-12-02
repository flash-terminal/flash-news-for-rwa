// CoinMarketCap price relay for the live chart of the CoinMarketCap RWA page sandbox (2026-12-03)
//
// Only the assets marked "chart": true in assets.json (the top 5) get a live chart. The key stays here.
//
//   GET /api/chart?slug=nvidia&range=1D|5D|1M
//
// 1. /v5/real-world-assets/quotes/latest?rwa_slug=<slug>    the tokens of the asset; the chart follows the largest
//                                                            by market cap (kept 10 minutes)
// 2. /v3/cryptocurrency/quotes/historical?id=<token>        its price: 1D = 5 minutes x 288, 5D = 1 hour x 120,
//                                                            1M = 1 hour x 720 (kept 10 minutes)
// The CoinMarketCap RWA API has no price history of the stock itself, so the line is the tokenized price.
// The page lists every call (endpoint, parameters, status, time, credits) in its "API calls" panel.
//
// Safeguards: allowlist (chart assets x 3 ranges), GET/HEAD only, redirects not followed, upstream error bodies not copied.

const ASSETS = require("./assets.json");

const CMC_BASE = "https://pro-api.coinmarketcap.com";
const CMC_KEY = (process.env.CMC_API_KEY || "").trim() || null;
const CHART = new Set(ASSETS.filter((a) => a.chart).map((a) => a.slug));
const RANGES = { "1D": { interval: "5m", count: 288 }, "5D": { interval: "1h", count: 120 }, "1M": { interval: "1h", count: 720 } };
const TTL_MS = 10 * 60_000;

const qs = (p) => Object.entries(p).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
const MEMO = new Map();               // key -> { at, value }
const INFLIGHT = new Map();           // key -> promise (one upstream call for parallel requests)

async function get(url) {
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch(url, { headers: { Accept: "application/json", "X-CMC_PRO_API_KEY": CMC_KEY }, signal: ctl.signal, redirect: "manual" });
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

// one CMC call, kept TTL_MS; returns { value, call } with call.cached when it came from memory
function cached(key, path, params, pick) {
  const hit = MEMO.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve({ value: hit.value, call: { ...hit.call, cached: true } });
  if (INFLIGHT.has(key)) return INFLIGHT.get(key);
  const p = (async () => {
    const r = await get(`${CMC_BASE}${path}?${qs(params)}`);
    const call = { api: "cmc", method: "GET", path, params, status: r.status, ms: r.ms,
                   credits: (r.body && r.body.status && r.body.status.credit_count) || 0, cached: false };
    const value = r.status === 200 && r.body ? pick(r.body) : null;
    if (value) MEMO.set(key, { at: Date.now(), value, call });
    return { value, call };
  })().finally(() => INFLIGHT.delete(key));
  INFLIGHT.set(key, p);
  return p;
}

function largestToken(body) {
  const a = body.data && body.data.rwa_assets && body.data.rwa_assets[0];
  const toks = ((a && a.tokens) || []).filter((t) => t.crypto_id);
  if (!toks.length) return null;
  const t = toks.slice().sort((x, y) => (y.market_cap || 0) - (x.market_cap || 0))[0];
  return { symbol: t.symbol, name: t.name, issuer: t.issuer_name || null, cryptoId: t.crypto_id,
           marketCap: t.market_cap || null, tokens: toks.length, asset: a.name };
}

function series(body) {
  const d = body.data || {};
  const node = d.quotes ? d : Object.values(d)[0];
  const q = (node && node.quotes) || [];
  const pts = q.map((x) => [Date.parse(x.timestamp), x.quote && x.quote.USD && x.quote.USD.price])
               .filter((p) => !isNaN(p[0]) && typeof p[1] === "number")
               .map((p) => [p[0], +p[1].toPrecision(7)]);
  return pts.length >= 2 ? pts : null;
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET" && req.method !== "HEAD") return res.status(405).json({ error: "method not allowed" });

  const slug = String(req.query.slug || "");
  const range = String(req.query.range || "1M");
  if (!CHART.has(slug)) return res.status(400).json({ error: "no live chart for this slug" });
  if (!RANGES[range]) return res.status(400).json({ error: "unknown range", allowed: Object.keys(RANGES) });
  if (!CMC_KEY) return res.status(500).json({ slug, range, error: "server not configured", detail: "CMC_API_KEY not set on this server" });

  const tk = await cached("tok|" + slug, "/v5/real-world-assets/quotes/latest", { rwa_slug: slug }, largestToken);
  const cmcCalls = [tk.call];
  if (!tk.value) return res.status(502).json({ slug, range, error: "CoinMarketCap upstream error", cmcCalls });
  const R = RANGES[range];
  const h = await cached(`hist|${tk.value.cryptoId}|${range}`, "/v3/cryptocurrency/quotes/historical",
                         { id: tk.value.cryptoId, interval: R.interval, count: R.count }, series);
  cmcCalls.push(h.call);
  if (!h.value) return res.status(502).json({ slug, range, error: "CoinMarketCap upstream error", token: tk.value, cmcCalls });

  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=300, stale-while-revalidate=600");
  return res.status(200).json({ slug, range, token: tk.value, points: h.value, cmcCalls, fetchedAt: new Date().toISOString() });
};
