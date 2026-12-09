# Tokenized Stocks integration

Sources read: [Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview),
[List tokenized stocks](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks),
the API reference pages for list, metadata and corporate actions, and the B20 interface reference.

## What the API is (and is not)

Base URL `https://api.coinbase.com/v1/tokenized-stocks`, no API key, **read-only**.
It provides discovery, metadata, normalized supply, multipliers, NAV reference values, corporate
actions and prospectuses. It does not trade, execute, transfer, issue, mint, redeem or hold custody,
and it has no wallet balances or cost basis. `API_CAPABILITIES` in `packages/shared/src/stocks.ts`
encodes this and the UI shows it.

## `TokenizedStockService` (packages/shared/src/stocks.ts)

| Concern | Function | Notes |
|---|---|---|
| Discovery | `listAllStocks()` | Follows `next_page_token` (sent back as `page_token`) until omitted; other params unchanged; de-duplicates by address. |
| Metadata | `getMetadata(ticker)`, `getTotalSupply(address)`, `getChains()` | |
| Reference price | `navFreshness()` | `nav_price` + `nav_price_updated_at` with a configurable max age (`NAV_MAX_AGE_SECONDS`, default 26h). Status `fresh` / `stale` / `missing`. |
| Corporate actions | `getCorporateAction(id)`, `prospectusUrl(ticker)` | Prospectus endpoint is a 302 redirect, linked directly. |
| Onchain balances | `readB20Position(client, token, holder)` | `balanceOf`, `totalSupply`, `uiMultiplier`/`multiplier`, `balanceOfUI` via multicall. |
| Trading/execution | none | Not provided by the API. Bounded executes only on its testnet mock. |

Identity is the **contract address**, never the ticker (metadata is mutable). Every field except the
address is optional in the Zod schema, so missing or wrongly-typed fields become `null` and are listed
in `missingFields` instead of breaking the page. A record without a valid address is skipped and
counted.

## Live verification (2026-11-15)

The full live listing (358 records, one page at `page_size=500`) parsed with zero failures. Real
symbols carry a lowercase `c` suffix (`NVDAc`). The NVDAc record showed multiplier **1.00054**
(one token is not one share) and a NAV last updated Friday 23:36 UTC, correctly flagged **stale** on
Saturday: the feed holds its last value outside market hours.

## NAV rules Bounded follows

- NAV is a reference value, **never** an executable bid/ask, and is never used to authorise credit.
  Bounded's credit uses only the put strike, which is a contractual settlement amount.
- Missing NAV shows "Not provided"; nothing is fabricated.
- Stale NAV is flagged with its age and the bound used.

## B20 multiplier handling

Share-equivalent = `balanceOfUI(account)` read onchain (raw × multiplier / 1e18). If a contract lacks
`balanceOfUI`, the reader derives it from `uiMultiplier()`/`multiplier()` and labels the figure as
derived. Raw balances and share-equivalent balances are shown side by side. NVDA-DEMO implements the
same read methods (owner-controlled multiplier, default 1.0) so the app uses one code path, and a test
shows a multiplier change updating the share-equivalent balance while the raw balance stays the same.

## Separation from testnet execution

- The Stock universe page and asset detail view show **official** assets, labelled
  "Official Coinbase-issued tokenized stock", with an eligibility disclaimer, pause flags and NAV
  freshness. The detail view reads the B20 contract on **Base mainnet** (read-only).
- All execution uses **NVDA-DEMO** on Base Sepolia, labelled "Testnet mock asset".
- Official and mock data are never combined in one calculation.
- Official B20 stocks are not used as testnet collateral: their deployment, transfer policies and
  option-settlement compatibility on testnet have not been verified.

## Network note

Some networks' DNS resolvers block `api.coinbase.com` (seen on the development machine). The app
then shows "Could not reach the Tokenized Stocks API" rather than stale or invented data. Fix: use a
public DNS resolver (e.g. 1.1.1.1) — see SETUP.md troubleshooting.
