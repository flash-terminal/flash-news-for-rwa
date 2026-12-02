# Evidence of real CoinMarketCap API calls

Raw answers, saved as they came back. No key is in any of these files: the key travels in the `X-CMC_PRO_API_KEY` request header and CoinMarketCap does not echo it.

| File | Call | Result |
| --- | --- | --- |
| `rwa-info-nvidia.json` | `GET /v5/real-world-assets/info?rwa_slug=nvidia` | 200, 1 credit. The identity the news query is built from. |
| `rwa-quotes-latest-nvidia.json` | `GET /v5/real-world-assets/quotes/latest?rwa_slug=nvidia` | 200, 1 credit. Nine tokens of the same stock, each with its `crypto_id` and market cap. |
| `quotes-historical-nvidia-1h.json` | `GET /v3/cryptocurrency/quotes/historical?id=<crypto_id>&interval=1h&count=168` | 200, 2 credits. The price line of the live chart. |
| `ohlcv-historical-not-in-plan.json` | `GET /v2/cryptocurrency/ohlcv/historical?id=<crypto_id>` | Error 1006: the plan does not include this endpoint. This is why the chart is a line and not candles. |

## Where the calls are made in the code

*   `info`: [`api/news.js`](../api/news.js), `fetchIdentity()`
*   `quotes/latest` and `quotes/historical`: [`api/chart.js`](../api/chart.js), the two `cached()` calls in the handler

## See it live

Open any page of the demo and press **API calls** in the top bar. The panel lists every call the page just made: endpoint, parameters, status, time and credits for CoinMarketCap, then the FLASH calls built from that answer.
