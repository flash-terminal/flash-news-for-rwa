# Notes on the CoinMarketCap API

What the API made possible in this build, and where it got in the way. Every point comes from a call we made; the raw answers are in [`evidence/`](evidence/README.md).

## What worked well

*   **The underlying company is the asset, the tokens are its wrappers.** This is the shape news needs: one identity per company, however many tokens exist. Nvidia has nine tokens and one `rwa_slug`.
*   **Addressed by the page's own slug.** `/v5/real-world-assets/info?rwa_slug=nvidia` takes the same slug the page URL uses, so a page needs no lookup table of its own.
*   **One credit for an identity.** `info` returns name, ticker, asset type, exchange and industry in a single 1-credit call.
*   **The RWA and crypto sides join cleanly.** Each token in `quotes/latest` carries its `crypto_id`, which goes straight into `/v3/cryptocurrency/quotes/historical`. Two calls from a stock slug to a price history.
*   **`credit_count` in every answer.** It let us print the cost of each call in the page's "API calls" panel without keeping our own price list.

## Where it got in the way

*   **No alternative names.** `info` returns one `name` and one `symbol`. News calls Taiwan Semiconductor "TSMC", Anheuser-Busch InBev "AB InBev", and writes "AT&T" where the slug says `att-inc`. Some tickers are ordinary words (`MS`, `CAT`, `COP`). For 11 of the 100 assets we keep a fixed override in `api/assets.json`. An `aliases` field on the asset would remove most of them.
*   **No price of the stock itself.** The RWA quotes return the tokenized side: average tokenized price, tokenized market cap and volume, and the tokens. `tradfi_markets` links to a venue but carries no quote. There is no price history for the underlying, so the live chart draws the largest token's price and says so under the chart. A history of `average_tokenized_price` per asset would let a chart follow the asset instead of one wrapper.
*   **Candles and market pairs are outside the hackathon plan.** `/v2/cryptocurrency/ohlcv/historical` and `/v5/real-world-assets/market-pairs/list` both answered with error 1006. So the chart is a line built from `quotes/historical`, and the Markets table on the demo pages stays as saved.
*   **No logo.** `about.logo` is null on the asset in `info`, so a page cannot take the asset's logo from the API.
*   **`error_code` changes type between versions.** The v5 RWA answers return `"error_code": "0"` (a string), the v3 answers return `"error_code": 0` (a number). A client that checks `=== 0` works on one and fails on the other.
