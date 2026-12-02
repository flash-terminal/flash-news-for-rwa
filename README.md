# FLASH News for RWA

**Matching news to a tokenized stock takes a vast amount of metadata. The CoinMarketCap RWA API provides it in a single call.**

FLASH News for RWA is what that call makes possible: a live news section on the real-world asset pages of the top 100 tokenized assets. CoinMarketCap says which asset a token stands for. The FLASH News API returns what is happening to it, ranked by impact, in 16 languages.

Built for *Build with CMC: API Hackathon Round 2*, track **Real World Assets**.

*   Live demo: https://rwa.flash.im
*   Demo video: (link to be added)
*   Evidence of real API calls: [`evidence/`](evidence/README.md)
*   Notes on the API: [`FEEDBACK.md`](FEEDBACK.md)

## The problem: a token does not tell you which news is its own

Tokenized stocks trade around the clock, and the companies behind them keep making news. Anyone who wants to match that news to a tokenized stock, for a trading page, an alert or a research tool, hits the same wall. The hard part is not finding news. It is knowing which news belongs to which token.

Take Nvidia. On the day we saved the answer in [`evidence/`](evidence/rwa-quotes-latest-nvidia.json), CoinMarketCap listed **nine tokens** of the same stock:

`NVDAX` · `NVDAB` · `NVDAon` · `NVDAc` · `rNVDA` · `WNVDAX` · `NVDA.D` · `NVDA` · `NVDA`

No newsroom writes about `NVDAon`. All nine match the same news: the news about Nvidia Corp. To make that match, you have to know several things that the token itself does not carry, for every token of every asset:

| What you have to know | Why the match needs it |
| --- | --- |
| Which company or asset is underneath | News is written about companies, not about wrappers |
| The name and the ticker the market uses | These are the search terms. A token symbol is not |
| That many tokens are one asset | Nine tokens must share one news feed, not nine empty ones |
| What kind of asset it is, and where it lists | Gold and Silver sit on the same list as Apple, and are not companies |
| Which token stands for the asset on a chart, and its id in the price API | To draw one price line and place news on it |

CoinMarketCap tracks thousands of tokenized assets and their wrappers. Without an API, this metadata is a table somebody keeps by hand for every one of them, and fixes every time an issuer lists a new wrapper.

## The solution: one CoinMarketCap call

The CoinMarketCap RWA API is built the way news needs it: the underlying asset is the record, and the tokens are its wrappers. One call, addressed by the same slug the page URL uses, costs 1 credit and answers the first four rows of that table:

```
GET /v5/real-world-assets/info?rwa_slug=nvidia

  name              Nvidia Corp
  symbol            NVDA
  slug              nvidia
  rwa_id            2
  asset_type        stock
  primary_exchange  Nasdaq
```

From that answer the relay builds the search terms, `nvidia,NVDA`, and asks the FLASH News API. The search runs on the slug and the ticker; the rest of the identity is printed in the page's "API calls" panel. That is the whole join:

```
page ──▶ relay ──▶ CoinMarketCap  /v5/real-world-assets/info?rwa_slug=nvidia      who is this
                └▶ FLASH News API /v1/news?keyword=nvidia,NVDA&limit=50           what is happening to it
```

The same rule, with no table of companies behind it, serves all 100 pages, the stocks and Gold and Silver alike. Eleven assets carry a fixed override, because news uses a name the API does not return (TSMC, AB InBev) or the ticker is an ordinary word (`MS`, `CAT`). Those are listed in [`FEEDBACK.md`](FEEDBACK.md).

The fifth row takes one more call. `/v5/real-world-assets/quotes/latest` returns the asset's tokens, each with its market cap and its `crypto_id`. The relay takes the largest, and `/v3/cryptocurrency/quotes/historical` returns its price history. Two calls from a stock slug to a live chart.

## What you see

*   **A news section on each of the 100 pages**, directly under Markets. *Latest* is every story about the asset, newest first. *Top* keeps the stories with impact 4 to 5 on the FLASH scale of 1 to 5. When that returns fewer than 10 stories, or none from the last 7 days, impact 3 joins.
*   **16 languages.** One switch changes every headline and summary.
*   **A live chart with news on it, on the top 5 pages** (Gold, Apple, Nvidia, Alphabet, Microsoft). The tokenized price comes live from the CoinMarketCap API, and each impact 4 to 5 story about the asset is marked at the time it was published. The markers show when a story came out. They make no claim about why the price moved. The line under the chart names the token it draws, so nobody reads it as the stock's own price.
*   **An "API calls" panel on every page.** Every call the page just made: the CoinMarketCap call with its parameters, status, time and credits, the identity that came back, the search terms built from it, then the FLASH calls.

Both API keys live in the relay's environment and never reach the browser. The relay accepts only the 100 known slugs, a fixed set of tabs and ranges, and 16 languages. It does not follow redirects and does not copy upstream error bodies.

## CoinMarketCap endpoints used

| Endpoint | Used for | Credits | Kept for |
| --- | --- | --- | --- |
| `/v5/real-world-assets/info` | The identity of the asset behind each page | 1 | 6 hours |
| `/v5/real-world-assets/quotes/latest` | The tokens of the asset, to pick the one the chart draws | 1 | 10 minutes |
| `/v3/cryptocurrency/quotes/historical` | That token's price history (5-minute points for 1D, hourly for 5D and 1M) | 2 to 8 | 10 minutes |

A full pass over the 100 pages is at most 100 `info` calls.

## What is live and what is not

Each demo page is a saved copy of the CoinMarketCap RWA asset page, taken between 29 November and 2 December 2026, with the FLASH bar on top so it cannot be mistaken for the original. Prices and tables are as of the save. The news section, the asset identity behind it, the "API calls" panel and the Tokenized chart on the top 5 pages are live.

The saved pages are CoinMarketCap's, so they are **not in this repository**. What is here is everything we wrote.

## What is in this repository

| Path | What |
| --- | --- |
| `api/news.js` | The news relay: CoinMarketCap identity, then the FLASH News API |
| `api/chart.js` | The chart relay: token list, then price history |
| `api/assets.json` | The 100 assets in CoinMarketCap's RWA rank order, with the 11 search-term overrides |
| `page/runtime3.js`, `page/runtime3.css` | The script and styles added to each page: control bar, news section, live chart, "API calls" panel |
| `build/` | The tools that produced the 100 pages from the saved copies, and the static check. Published as used: paths point to our working tree, and the saved pages they read are not included |
| `evidence/` | Raw CoinMarketCap answers |
| `devserver.js` | A local server with the same layout as the deployment |

## Run it

```
set CMC_API_KEY=...        (your CoinMarketCap key)
set FLASH_API_KEY=...      (a FLASH News API key, https://flash.im)
node devserver.js
```

Then call the relay directly:

```
http://localhost:8480/api/news?slug=nvidia&tab=latest&lang=en
http://localhost:8480/api/news?slug=att-inc&tab=important&lang=ko
http://localhost:8480/api/chart?slug=nvidia&range=1M
```

Deploying to Vercel needs no build step: `api/` becomes functions, `public/` is served as is. Set the two keys as environment variables. No key is stored in this repository.

## What we measured

A probe of all 100 assets on 2 December 2026, 10 stories per asset:

*   All 100 assets returned news. 95 returned the full 10.
*   Of 973 stories returned, 972 named the page's company among the story's own entities.

## Built for this hackathon

The FLASH News API existed before the hackathon and is used in production by Binance, CryptoRank and KuCoin. Everything that joins it to CoinMarketCap is new: the two relays, the news section on the RWA asset pages, the live chart with news markers, the 100-asset build and the "API calls" panel.
