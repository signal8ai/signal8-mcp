# Changelog

All notable changes to the `@signal8ai/mcp` package are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.29.0] - 2026-12-28

### Fixed
- **`get_intraday_bars` no longer drops whole sessions from multi-day ranges.** A long 5-minute (or any intraday)
  pull could come back without sessions our minute store was missing (for example SPY 2025-01-28..03-07 and the
  Fridays 2026-05-22, 05-29, 06-05 and 06-12) while saying `truncated: false`; one-day calls had them. Missing
  sessions are now re-fetched, and an upstream answer that failed part-way is no longer cached.
- `extended` false (the default) now returns regular-session bars only at 1-minute resolution too. Before, 1-minute
  replies could carry 04:00-20:00 bars, which pushed long ranges over the 5,000-bar cap early.

### Added
- `get_intraday_bars` replies say whether they are complete: `complete`, `sessionCheck` (`measured`,
  `expectedSessions`, `missing`), `sessionsMissing` (YYYY-MM-DD, only when any) and `partial` (an upstream request
  failed part-way; retry). Existing fields (`total`, `count`, `truncated`, `candles`) are unchanged.
- `keep` (`latest`, the default and the old behaviour, or `earliest`) on `get_intraday_bars`. When the 5,000-bar
  cap cuts a reply it now names the cut (`kept`, `cut` with count and first/last timestamps) and returns a cursor:
  `nextTo` for `latest`, `nextFrom` for `earliest`.
- Documented that a daily bar's high/low covers 04:00-20:00 ET trading and some prints minute bars leave out, so it
  can differ from the regular-session intraday max/min.
- **Suspect-print flags on bars** (server-side, switched on per environment): `get_bulk_minute_bars` files gain a
  `flag` column / `"flag"` key (empty / null = not flagged, else `isolated_spike` or `isolated_wick`);
  `get_intraday_bars` and `get_historical_prices` candles gain `suspect` and, on flagged candles, `suspectReason`.
  A bar is flagged when its close (or only its high / low) sits far off a level the stock traded at both before and
  after it, on thin volume, with no nearby bar reaching that price. Bars are never changed or removed.
- `excludeSuspect` (boolean, default false) on `get_bulk_minute_bars`, `get_intraday_bars` and
  `get_historical_prices`: drop flagged bars.
- **`get_ssr_history({ ticker?, from, to, limit?, cursor? })`**: historical SEC Rule 201 short sale restriction days
  for backtests, one row per stock and trigger date with `triggerDate`, `triggerTime`, `restrictedSessions`
  ([trigger date, next session], holidays skipped), `source` and per-row `coverage`. From the exchanges' own daily
  short sale restriction files (Nasdaq listings from 2011; NYSE, NYSE American and NYSE Arca from 2015-03-25), plus
  `derived` rows, a labelled day-bar approximation, for Cboe listings and dates with no file. Reply-level `coverage`
  separates read, no file, error and not fetched per source; `coverage.ticker.notMeasured` lists unmeasured dates,
  never "no SSR". Signal8 Pro. Switched off until the `api_ssr_history` toggle is on (HTTP 503 FEATURE_DISABLED).
- **`get_halt_history({ from, to, ticker?, codes?, limit?, cursor? })`**: historical US trading halts for a window
  of ET calendar days, oldest first, LULD volatility pauses included (`LUDP`, `M`; `codes: ["LULD"]` expands to every
  pause code). Each halt: `haltCode`, `initialHaltCode` (null = not observed), `reason`, `category`, `isLuld`,
  `haltedAt`, `haltDate`, `resumptionQuoteAt`, `resumptionTradeAt`, `durationSeconds`, `isActive`, `recordedBy`.
  Keyset pages (`limit` up to 1000, `nextCursor`). `coverage` is per day (`coverageStart`, `coverageEnd`,
  `notFetchedDays`, `complete`): an empty answer on a day that was not read is not "no halts". Signal8 Pro.
  Switched off until the `api_halt_history` toggle is on (HTTP 503 FEATURE_DISABLED).
- **`get_financing_offering_history({ ticker })`**: one company's past financings read from its offering documents,
  one row per deal after the read-time merge (a 424B and the closing 8-K of one deal are one row; `sourceFilings`
  lists both): `dealType`, `date` with `dateBasis` (pricing, else closing, else first filing), `grossProceedsUsd`,
  `agents`, `agentFeePct` (the underwriting discount), `pricePerShareUsd`, `shares`, `documentsRead` and
  `notMeasured`. A null figure is not measured and is named in `notMeasured`, never 0 or "none";
  `pricePerShareUsd` and `shares` are always null for now. Signal8 Pro. Switched off until the
  `api_financing_restrictions` toggle is on (HTTP 503 FEATURE_DISABLED).

### Changed
- `get_bulk_minute_bars` description and coverage notes: minute bars are now held from 2024-10-15 (was 2025-05-16).
- **`get_expiring_restrictions` is for bank and fund firms and Signal8 Enterprise only.** Signal8 Pro alone is no
  longer enough: the key's owner must also be an active member of a bank or fund firm on Signal8, or hold an active
  Signal8 Enterprise plan. Any other Pro key gets 403 `FEATURE_NOT_AVAILABLE` with `requiredPlan: "bank_fund"`, and
  the body names the Signal8 Enterprise checkout (`upgradeUrl`, `upgrade {plan, priceMonthlyUsd, checkoutUrl}`).
  Sandbox keys do not skip this check.
- **`get_financing_restrictions`** title and description now say up front that it returns the buyers' resale
  registration rights (filing and effectiveness deadlines, liquidated damages, demand and piggyback rights).

## [0.28.0] - 2026-12-27

### Changed
- **MCP protocol 2026-07-28, dual-era.** Moved from the v1 TypeScript SDK (`@modelcontextprotocol/sdk` 1.26) to the
  v2 SDK (`@modelcontextprotocol/server` 2.6 + `@modelcontextprotocol/node`). The hosted HTTP server
  (`createMcpHandler`) and the stdio entry (`serveStdio`) now answer `server/discover` and per-request `_meta`
  requests at 2026-07-28, and keep serving 2025-era clients that open with `initialize` (2025-11-25, 2025-06-18,
  2025-03-26), statelessly. A 2026-07-28 client no longer gets a 400 on its first probe and no longer has to fall
  back. An unknown modern version gets the spec's `-32022` UnsupportedProtocolVersionError.
- `server/discover` is served without a key, like `initialize` and `tools/list`; tool calls still need one.
- Tool schemas are zod 4 (>= 4.2, now a dependency instead of a peer). Input JSON Schemas are emitted as draft
  2020-12 (was draft-07). Requires Node 20+.

### Added
- **`get_bulk_minute_bars({ tickers, from, to, interval?, format?, session? })`**: many symbols of 1m / 5m / 1d
  bars in one gzipped CSV or NDJSON file, returned as a short-lived signed download link. Priced in bulk credits per
  ticker-day. Highest API plan.
- **`get_premarket_scan_history`** now answers from point-in-time stored scans for every day, with no market-cap
  floor, and returns 503 `SCAN_TIMEOUT` instead of a 500 when a day is slow.
- **`get_fails_to_deliver({ ticker, from?, to? })`**: SEC fails-to-deliver per settlement date for one company
  (`quantity` = the cumulative fails balance, the SEC file's `price`, `value`), with `coverage.coverageStart` /
  `coverageEnd`. A settlement date with no row is `not_in_files`, an uncovered weekday `not_measured`, both with null
  figures, never zero. Window defaults to 90 days, at most 366. Signal8 Pro.
- **`get_fails_to_deliver_leaders({ from?, to?, minValue?, minQuantity?, sortBy?, limit?, includeFunds? })`**:
  market-wide ranking of fails-to-deliver over a settlement-date window (at most 92 days). Signal8 Pro.
- **`get_crypto_fear_greed({ from?, to? })`**: the daily Crypto Fear & Greed index (0-100 + classification) since
  2018-02-01, with the `attribution` block its source licence requires next to any display. Signal8 Pro.
- Switched off until the `api_fails_to_deliver` / `api_crypto_fear_greed` toggles are on (HTTP 503 FEATURE_DISABLED).
- **`list_macro_series({ search? })`** and **`get_macro_series({ series, from?, to?, as_of?, limit? })`**: stored US
  government macro time series (Treasury yields and spreads, 10-year breakeven, fed funds, CPI / core CPI, PCE /
  core PCE, unemployment, payrolls, initial claims, GDP, M2, Fed total assets, reverse repos, the TGA, the broad
  dollar index), by id or alias ("10y yield", "cpi", "fed funds"). Each observation carries `realtimeStart` (its
  release or revision date) and `as_of` returns the series as known on a past day, for backtests without
  look-ahead. A missing value is `null`, never zero. `source` names the issuing agency. Signal8 Pro. Switched off
  until the `api_macro_series` toggle is on (HTTP 503 FEATURE_DISABLED).
- **`get_cot_positions({ market, report_type?, from?, to? })`**: weekly CFTC Commitments of Traders futures
  positioning for one market (common name such as `gold`, `S&P 500`, `10Y note`, `EUR`, `Bitcoin CME`, a CFTC
  contract code, or search text) in the `legacy`, `disaggregated` or `tff` report: per trader category long, short,
  spread, the CFTC's week-over-week changes, trader counts, `net` and `netChange`. Not published is null, a report
  week without the market is in `notReportedWeeks`; never zero. Default window 52 weeks. Signal8 Pro.
- **`get_cot_markets({ search?, report_type?, limit? })`**: find Commitments of Traders markets and contract codes,
  with the reports that carry each one and the common-name map.
- Both are switched off until the `api_cot` toggle is on (HTTP 503 FEATURE_DISABLED).
- **Crypto and 24/7 perpetual futures** (data from a decentralized perpetual futures exchange, stored by Signal8):
  `get_crypto_derivatives_snapshot({ market?, type?, at? })`, `get_crypto_funding({ market, from?, to? })`,
  `get_crypto_open_interest_history({ market, from?, to?, interval? })`, `get_crypto_perp_candles({ market, from?, to?, interval? })`,
  `get_stock_perp_snapshot({ ticker })` and `get_stock_perp_history({ ticker, kind, book?, from?, to?, interval? })`.
  Every main-book crypto perp plus single stocks, ETFs, commodities, FX, rates, crypto indices and private companies;
  equity index markets are not carried. `coverageStart` in every reply; a gap is not measured (null), never zero.
  Switched off until the `api_crypto_derivatives` toggle is on (HTTP 503 FEATURE_DISABLED). Paid API plan.
- **`get_short_interest_history({ ticker, from?, to? })`**: every twice-monthly short interest settlement on record
  for one company, as published (`history`) and carried onto today's share basis (`currentBasisHistory`, with
  `changePercent`), plus `basisOmittedCount`, `basisUnresolved` and `spansSplit`. No settlement on record is
  `available: false`, never zero short interest. Former and delisted symbols are accepted. Signal8 Pro.
- **`get_short_volume_history({ ticker, from?, to? })`**: daily off-exchange short sale volume from the FINRA Reg SHO
  daily files, one entry per weekday (`reported`, `not_in_files` or `not_measured`, the last two with null figures,
  never zero), with `coverage.coverageStart`. Daily trade volume, not short interest. Window defaults to 30 days,
  at most 366. Signal8 Pro.
- Both are switched off until the `api_short_history` toggle is on (HTTP 503 FEATURE_DISABLED).
- **`get_listing_universe`** and **`get_listing_status`**: the point-in-time universe of US exchange-listed
  symbols for a date (daily bars from 2003), INCLUDING symbols since delisted, acquired, renamed or moved to OTC,
  each with what became of it (listed / renamed / delisted / unknown), CIK on the date only when unambiguous
  (symbol reuse flagged), verified renames and Form 25 basis. For backtests without survivorship bias. The
  backend routes are dark until the `listing_universe_api` toggle is on.

## [0.27.0] - 2026-12-27

### Added
- **Per-client tool policy on the hosted server.** Each request to `https://mcp.signal8.ai/mcp` is classified by
  its `initialize` clientInfo, its User-Agent and, for an OAuth access token, the client the token was issued to;
  when the signals disagree the strictest family wins. The family decides which tools are listed AND callable (a
  hidden tool is refused server-side as not found) and whether results use neutral plan wording:
  - **ChatGPT, Gemini, Perplexity and Grok**: no `draft_order`, no crypto payment tools, no end-trial tools and
    no `get_signal8_pro_coverage`.
  - **Claude** (claude.ai, Claude Desktop, Claude mobile): no crypto payment tools, end-trial tools or
    `get_signal8_pro_coverage`; keeps `ask_octo`, `get_octo_answer` and `draft_order`.
  - **Every other client** (Claude Code, Cursor, Codex, the stdio package, generic clients): the full tool list,
    unchanged.
  For those directory clients, results carry no prices, upgrade prompts, trial offers or checkout links; a
  plan-gated refusal reads only "This needs a Signal8 plan that includes it. Plans: https://signal8.ai/pro".
- **`get_premarket_watchlist`**: the premarket momentum table in one call. The top measured premarket gainers
  with their catalyst, gross dilution overhang (a lower bound when an instrument has no stated size), dilution
  risk level, reverse-split status and open listing notices, composed from the existing scanner and dilution
  endpoints so every plan gate still applies. A missing overhang is null with a reason, never 0; a block the
  caller is not entitled to reads `withheld`; a compliance or reverse-split leg whose source failed reads
  `not_measured`, is named in `unmeasured[]` and makes the block `partial`.
- **`create_pro_crypto_payment`** (not read-only) and **`get_crypto_payment_status`**: pay for Signal8 Pro
  (30 or 365 days) with a one-off crypto payment, and read its status. Does not renew. Off unless the
  server's `crypto_payments` toggle is on. Not offered to directory clients (see the client policy above).
- **`end_trial_preview`** and **`end_trial_confirm`** (not read-only): a two-step way for a Signal8 Pro trial
  user to end the trial and start paying. The preview charges nothing and returns the amount, the cadence, the
  next renewal and a single-use confirm code (10 minutes); the confirm charges the card, and asks the user first
  through MCP elicitation where the client supports it. Registered only when `SIGNAL8_MCP_END_TRIAL_TOOLS=true`,
  so the default tool list does not include them. Not offered to directory clients.
- **`get_financing_restrictions`** and **`get_expiring_restrictions`**. One company's financing terms from its
  offering documents, grouped as ROFR (the bank's right of first refusal paired with its tail period), share
  issuance restrictions (standstill, variable rate transaction ban, lock-up, with exempt issuances), participation
  and registration rights, each with status, holder, duration, a code-computed end date, the verbatim quote and
  the EDGAR link; and live terms across companies ending within N days. `not_found_in_docs_read` is not measured,
  never "none"; `governing_doc_unfiled` means the governing agreement was never filed. Signal8 Pro. Switched off
  until the `api_financing_restrictions` toggle is on.
- **Ask Octo: `ask_octo` and `get_octo_answer`.** Ask Octo, Signal8's AI research analyst, a question in plain
  English and get a written answer with numbered sources, tables as data, follow-up suggestions and a link to the
  conversation in Signal8. Metered by the caller's Octo allowance, the SAME allowance and usage window as the
  Signal8 app (free accounts: 1 question per rolling 24 hours; Octo plan and Signal8 Pro: 5-hour and weekly
  limits). An answer not ready within about 40 seconds comes back as `status: "running"` with a `threadId` for
  `get_octo_answer`, so no call runs into a client's 60-second timeout. At the limit the result gives the reset
  time and the upgrade link (and, for a free account while it is on sale, the Octo plan); with no account it
  explains how to sign up. Listed by default; `SIGNAL8_MCP_OCTO_TOOLS=false` hides them.
- **`draft_order`** (not read-only, never places an order). Drafts a US stock order (ticker, buy or sell,
  shares, market or limit, day or GTC, regular or extended session) for the signed-in user's own brokerage
  account connected to Signal8 and returns `confirmUrl`, a plain `summary` and `expiresAt`. Nothing is sent to
  a broker by the tool: the user opens the link on Signal8, signed in to the same account, checks the prefilled
  order and presses Place, and Signal8 runs its normal trading checks and disclosures. A draft works once and
  expires after 15 minutes. With no brokerage connected for trading, or trading unavailable for the account,
  the response is `drafted: false` with the reason and `connectUrl`. Off until enabled on the server (the call
  then answers `FEATURE_DISABLED`).
- **`includeCapUnknown` on `get_upcoming_reverse_splits`** (default false). When true, rows whose market cap
  is not measured come back inside `splits` with `capMeasured: false`, `capWithheldReason`, and
  `marketCapUsd`, `floatShares` and `price` null; `capUnknownIncludedCount` counts them. Such a row carries no
  size claim. Requires no ceiling: `maxMarketCap` unset (sent as 1000000000000) or 1000000000000; a lower
  ceiling is rejected by the API.

### Fixed
- **`authenticateApiKey()`** validated keys against `/auth/validate`, which the API never served, so it
  rejected every key. It now checks `GET /account/entitlement`: a bad key is still `UNAUTHORIZED` (401); a
  real key on an account with no API plan (the API's 403 `PRO_REQUIRED` or a free-taster refusal) is accepted
  and returns a client, since the API only sends a 403 after the key validated. A 429, 5xx or network error is
  re-thrown unchanged. The
  `AuthValidationResponse` type is kept for compatibility and marked deprecated.

### Changed
- **`get_upcoming_reverse_splits`** description no longer asks for a "scheduled as of now" caveat; it still
  states the list is not a record of all or every split.
- **`draft_order`** is annotated `destructiveHint: true` (still not read-only, `openWorldHint: false`), so clients
  that honour the hint ask the user before drafting an order. A draft still destroys nothing and places nothing.
- Tool descriptions no longer name other tools or open with instructions to the model (directory description
  policy); DilutionScan's `get_dilution_instruments` keeps its sentence that `lookup_failed` means not measured.
- The default tool list is 142 tools (was 134 in 0.26.0).

## [0.26.0] - 2026-12-07

### Changed
- **`get_top_movers`**: `session` no longer defaults to `regular`. Omitted, the board follows the clock: the
  overnight board while the overnight session trades (9:00 PM to 4:00 AM ET), otherwise regular. An explicit
  `session: "regular"` is now sent as-is; a regular board read outside a trading day is the last completed
  session's, returned with `asOf` (that date) and `stale: true`.
- **`get_quote`** and **`get_stock_price_change`** return `marketSession`, the session trading now. While it is
  `overnight`, the quote's `currentPrice`/`changePercent` and the 1D change are the last regular session's; the
  live figures are `overnightPrice` and `overnightChangePercent`.
- **`get_premarket_scanner`** `meta` names its board: `session` (ranking basis), `sessionDate`, `marketSession`
  and `stale`.

## [0.25.1] - 2026-12-05

### Changed
- **`get_quote`** returns `overnightPrice` and `overnightChangePercent`: the last overnight-session trade
  (9:00 PM to 4:00 AM ET) of the current trade date and its percent change against the previous regular
  close. Both are null when not measured (no overnight trade yet this trade date, a halted ticker, or before
  overnight trading began on 2026-12-07), never zero and never a previous night's value.

## [0.25.0] - 2026-12-05

### Changed
- **23/5 overnight trading** (from Sunday 2026-12-06 9:00 PM ET): `get_top_movers` accepts `session: "overnight"`
  (9:00 PM to 4:00 AM ET, ranked against the previous trade date's regular-session close, the same basis as
  premarket). `get_intraday_bars` `extended: true` now covers overnight, premarket and after-hours, so one trade date
  spans 9:00 PM the evening before to 8:00 PM, with bars anchored at the trade date's 9:00 PM overnight start.
  `get_rvol_history` and `get_live_rvol` state that premarket keeps its 4:00 AM ET start (overnight volume is not
  premarket volume). `get_pending_suspension_list` states the list is not read during the overnight session.

### Added
- **`get_borrow_history`**: daily borrow fee, rebate and shares available for one company from Signal8's snapshot of
  one broker's shortable-stock file (from 2026-11-12), each value with its as-of time, plus the current file's
  reading with `intraday`. Not market-wide lending: no utilization or shares on loan. A symbol absent from a
  snapshot is `not_on_lendable_list` with null figures, never zero. Signal8 Pro. Switched off until the
  `api_borrow_history` toggle is on.
- **`get_market_regime_history({ score?, from?, to? })`**: the daily history of Signal8's market regime
  score (scbs or roro) from 2010-01-04, one row per session with the score, band, part scores, coverage
  and `computation` (`live` or `backfill`, from when the row was computed). At most 400 days per call.

## [0.24.0] - 2026-12-01

### Added
- **`get_stock_offerings`**: financing deals across US-listed small caps (public offerings, registered directs,
  private placements, ATM block sales, other), each read from the SEC filing that priced it, with the discount to
  the prior close and the return from the offer price on the offer day and after 10, 30 and 90 days. Filters: deal
  type, dates, ticker or company text, placement agent, discount bucket, view; sorts by date, size, price or any
  return window. Signal8 Pro: every deal. Other keys: a delayed preview (the 10 most recent deals at least 14 days
  old) with the full matching count in `preview.totalRows`.
- **`get_offering_statistics`**: medians over every deal in the catalog by deal type, year, discount bucket and
  warrants, each with n; with `agent`, one placement agent's figures; with `agents`, the league of firms. Same for
  every key.

## [0.23.1] - 2026-12-01

### Changed
- README only: Signal8 Pro is $29.50/mo or $294/yr, the free sign-in allowance (10 calls a day) is described, and the opening line says what the server covers. No code change from 0.23.0.

## [0.23.0] - 2026-11-28

### Added

- **`get_stream_events({ channels?, since?, limit?, ...filters })`**: reads Signal8's real-time
  stream of SEC filings and press releases (raw and with Signal8's AI read) from the last 24 hours,
  without holding a WebSocket. Returns a cursor so an agent can poll for what arrived since its last
  call. Signal8 Pro: live, every filter (tickers, forms, 8-K items, event types, significance, market
  cap, exchange, security type), up to 200 events per call. Free accounts: the 5 most recent events,
  at least 15 minutes old, filtered by channel and ticker, no cursor.
- **`get_catalyst_calendar`**: dated catalysts across US-listed companies (listing-compliance
  deadlines and hearings, reverse split dates and meetings, warrant expiries, convertible maturities,
  shelf expiries, lock-up expiries), each with a date basis (stated, computed or estimate) and a source link.
- **`get_listing_events`**: the history of exchange listing events for one company or market-wide
  (deficiency notices, compliance regained, determinations, suspensions, removals), read from SEC filings,
  company press releases and exchange records.
- **`screen_listing_risk`**: screen US-listed stocks by listing risk (open deficiency types, days to
  deadline and more).

## [0.22.0] - 2026-11-27

### Added

- **`get_distress_watch({ date? })`**: the daily distress report for one US trading day.
  Upcoming trading suspensions, delisting determinations and panel actions, new listing
  deficiencies, bankruptcy filings, compliance regained and securities recently removed, each
  row tied to the filing or exchange notice it came from.
- **`get_listing_notices`** (deficiency, delisting and hearing-deadline notices),
  **`get_delisting_determinations`** (staff determinations and hearing deadlines, market-wide)
  and **`get_pending_suspension_list`** (the Nasdaq pending suspension / delisting list).
- **`get_ssr_list`**: stocks under the SEC Rule 201 short sale restriction today.
- **`get_dilution_coverage_list`**: every ticker with a dilution analysis and when each was last rebuilt.

### Changed

- **`get_compliance`** now returns `exchangeActions` (hearing requested, staff determination,
  panel exception or denial, suspension date) and `bidPriceCurePeriod`, which states when no
  cure period applies because of a reverse split in the prior 12 months.
- Dilution tools: Overhead Supply leaves a not-yet-effective or EDGAR-withdrawn S-1/F-1 out of
  the level and shows it as the if-pending figure; ADS units and as-filed convertibles are
  described.

## [0.21.0] - 2026-11-20

### Added

- **`get_float_history({ ticker, basis: "filings" })`**: a float history rebuilt from SEC
  filings back to 2023, one point per filing date (`GET /companies/:ticker/float-history/filings`).
  Shares outstanding minus affiliates: officers and directors, Schedule 13D holders, holders
  tied to the board whatever schedule they file, and 10%+ holders with no passive 13G. Each point
  carries `calc` (the subtraction line by line), `sources` (filings with verbatim quotes and
  links) and `flags`; `source` is `ownership_table`, `snapshot` or `rolled`. A point with
  `floatLow`/`floatHigh` and no `floatShares` is a range, never a midpoint. `basis: "daily"`
  (the default) is unchanged. A date with no point was not measured.

### Changed

- **Tool results no longer carry data-vendor names** (2026-11-18). Every result passes
  through `scrubProviderNames`: a `source`/`provider`/`vendor` field naming a third-party
  data vendor is removed (as the hosted API already does), the same token under any other
  key reads `vendor`, and a field holding a vendor API or CDN URL is removed. Tickers are
  never touched. `get_trading_halts` no longer names a feed vendor in its description.

### Added

- **Rebasing disclosure, closing source, other share classes, renamed symbols** (2026-11-18,
  a paying API customer's report; response fields only, no schema or prompt change):
  - `get_dilution_instruments`: every row's `basis` now carries `asFiled` (the as-filed value of each
    rebased field), `presentedBasis` (`as_of_<date>`) and `splitsApplied` [{effectiveDate, ratio}]
    (the chain splits multiplied in; `null` on a withheld row, whose `asFiled` is empty). Rebased
    share counts are rounded to whole shares in the output only (a count of 72,777.78 is served as
    72,778; `asFiled` keeps the filed figure).
  - `get_dilution_instruments` `recent_offerings` rows (and `offerings[]` in `get_dilution_history`)
    carry `closingStatus` ("confirmed" | "unconfirmed" | "not_reported") and `closingSource`: the
    earliest citation whose quote states a completed closing, never an "expected to close"
    sentence. `primarySource` stays the announcement.
  - `get_float` and `get_dilution_snapshot`: `float.otherShareClasses[]` (per class `sharesAsStated`,
    `asOf`, `basis`, `sharesCurrent`, `rebased`, `splitsSinceAsOf`, `splitsApplied`, `source`).
    Published even when the float is withheld; a class dated before a later split is a
    `pre_split_statement` with `sharesCurrent: null`, never a current count. `null` = not
    measured.
  - Every `/dilution/{ticker}/*` tool resolves a symbol recorded as a same-CIK rename (GNTA to
    SAEN) to its successor and returns `resolvedFrom` (`via: "rename"`), even while SEC's mapping
    still lists the old symbol. A symbol held by a different company is not resolved.

- **`get_dilution_instruments` ATM rows carry `terminationBasis` + `terminationDate`**
  (2026-11-17, extraction PROMPT_VERSION 2670.0): whether the sales agreement was
  terminated (and when), has a scheduled end date of its own, runs with no fixed end, or the
  filings read state none. Rows extracted before 2670.0 read `not_recorded`, never "no end".
  A salesHistory point's `cumulativeSharesSoldStatus: "not_stated"` marks a `0` share count
  as a placeholder rather than a measured zero (absent on older snapshots).

- **`get_recently_delisted({ days?, ticker?, q?, securityKind?, reason?, limit? })`** (2026-11-17):
  securities removed or suspended from Nasdaq, NYSE or NYSE American in the last 30, 60 or
  90 days, the signal8.ai/recently-delisted list (`GET /recently-delisted`, newly mounted on
  the public API, no plan gate). The reason is the Rule 12d2-2 provision of the Form 25 or the
  exchange's own words, never inferred from price; a null field means not measured. Filters
  run server-side (`total` counts matches before `limit`, max 500); an unknown value is a 400.
  Also on the DilutionScan MCP (`DILUTIONSCAN_TOOLS`, now 36 tools) and the SplitScanner MCP
  (`SPLITSCANNER_TOOLS`, now 24 tools), with a workflow line in each brand's server instructions.

- **`get_underwriter_stats({ firm?, includeDeals?, includePipeline?, limit? })`** (2026-11-17):
  placement agents and underwriters of small-cap offerings, from the DilutionScan
  underwriter statistics (`/dilution/underwriters`, now also mounted on the public API).
  Without `firm`: firms by deal count with median Day 1 / Day 2 / Day 20 moves and the
  below-offer share, each with `n`. With `firm` (free text such as "Maxim" or "HCW",
  resolved by the backend `/dilution/underwriters/resolve`): the stat block, run-up and
  news splits, the 3 newest deals and, on request, the full deal list and pipeline rows,
  which the backend returns only to Signal8 Pro (`dealsLocked` / `locked` otherwise).
  Also on the DilutionScan MCP (`DILUTIONSCAN_TOOLS`, now 35 tools), with a workflow line
  in its server instructions.

- **`get_live_rvol({ ticker })`** (2026-11-16): a ticker's relative volume right now, exactly
  as the company page and Terminal show it (the same `/market/live` row and shared
  resolver): `shown` (the one VOL + RVOL on screen), `premarket` (RVOL·TOD, RVOL·D and
  both averages) and `day` (RVOL·D vs the 30-day average day). `get_rvol_history` covers
  completed sessions only and its description now says so and points here.

### Changed

- README rewritten (2026-11-12): opens with what the server covers, states which tools
  work without an API key (the three Academy tools) and what needs Signal8 Pro, adds
  Claude Code and hosted Cursor configs, and replaces the stale tool lists (25 tools that
  are no longer registered) with a table of all 113 registered tools. `package.json`
  description and keywords updated to match. No code changes.

## [0.20.0] - 2026-11-09

### Changed

- **`get_politician_late_filers`** description (2026-11-03): states late filings as a fact
  about the dates on the report (disclosed more than 45 days after the trade) and no longer
  calls them violations. Behaviour and response shape are unchanged.

### Added

- **`get_ended_reverse_splits({ outcome, from, to, exchange, limit, cursor })`** and
  **`get_reverse_split_authority({ minRemaining, expiringBefore, exchange, limit, cursor })`**
  (2026-11-03): two cross-company screens over the SEC-filing tracker. Ended = episodes
  that ended without the split taking effect (`vote_failed`, `abandoned`,
  `authority_expired`, `postponed_indefinitely`), newest first, each with `endedOn` and
  the basis of that date, the tracker's closing note and the closing filing. Authority =
  one row per company whose board still holds an approval it may use without another vote,
  with the approved ratio or range, cumulative cap, expiry, approval route and `room`:
  used vs remaining from the same terms the company panel shows (ratios combine by
  product). A remaining room the documents do not let us compute is null WITH a reason,
  never "none remaining", and the row is listed. Rows carry every source document. Same
  gates as the Reverse Splits page tracker tabs, per-row Pro lock from the key owner
  (`/api/v1/public/reverse-splits/ended` and `/authority`), cursor paging.
- **`get_split_performance({ ticker, windowDays, limit })`** (2026-11-03): how one
  ticker's price moved in the N calendar days (default 30, max 365) after EACH stock
  split it already executed, newest first, up to 30 splits, in one call. Per split:
  ratio, kind, first post-split close and window-end close as traded, % from the
  first post-split close and from the last pre-split close (moved onto the post-split
  basis by the split ratio), and the lowest low / highest high vs the first close.
  The response states its `basis` (each row on that split's own post-split basis, not
  today's). Null = not measured (missing or refused bar, or a window that reaches a
  later split), with a `notMeasured` reason per field; never 0. Signal8 Pro: the same
  tier key as Octo's chat (`tools_ai_research`), read from the API key owner's
  effective tier; a sandbox key does not unlock it. Backed by
  `GET /api/v1/public/splits/:ticker/performance`, which shares its SQL with Octo's
  `s8_get_split_performance`.
- **`get_reverse_splits_list({ view, limit, offset, cap, type, exchange, board, domicile })`**
  (2026-11-02) — the cross-company lists the Signal8 Reverse Splits page serves, one
  view per call: `upcoming` (effective tomorrow through 30 market days ahead; the vendor
  calendar UNION the SEC-filing tracker, one row per security), `recent` (past 30 days),
  `approved_no_date` (approved, no effective date stated yet), `vote_pending` (proposed;
  the shareholder vote has not happened) and `cancelled` (2026-11-09: tracked proposals
  that ended without the split taking effect in the past 90 days, withdrawn, vote failed,
  not approved, authority expired or postponed indefinitely, each with a `cancelled`
  object: outcome, label, end date and its basis, and any newer open proposal). Rows carry the stage, tracker state, ratio or
  range, meeting / approved / effective dates, `effectiveDateSource`,
  `marketCalendarAgrees`, the source filings and documents, verification, cap / type /
  venue, `approvalPath`, `domicile`, `splitAuthority` and `authorityTerms` (a cumulative
  cap lets the board split in steps without a new vote until the authority expires).
  Null = not measured, never "no split"; a deadline is never an effective date. The split
  facts are Signal8 Pro: a key not owned by a Pro account gets every row `locked: true`
  with only the company on it (`access: "preview"`, `lockedCount`) — withheld, not absent.
  Backed by the new `/api/v1/public/reverse-splits` mount, which applies the page's own
  per-row tier gate from the key owner's effective tier (a sandbox key does not unlock
  rows). `get_upcoming_reverse_splits` is unchanged (vendor calendar only) and its
  description now says so and names this tool.
- **`get_reverse_split_lifecycle(ticker)`** — the reverse-split lifecycle Signal8
  tracks from the company's own SEC filings: episodes (proposed → vote → approved
  → ratio / date → charter filed, or closed), dates, ratio or authorised range,
  and every fact with its verbatim quote and EDGAR source. Not stated = not
  measured; `coverage: "unresolved"` = not matched to a registrant; an empty
  list is not "no split"; `effectiveDate` is the issuer-stated, scheduled date.
- **Approval path, domicile and split authority on `get_reverse_split_lifecycle`**
  (when `approvalAvailable`): per-episode `approvalPath` (shareholder vote / written
  consent / board only / pre-approved range / unknown, with the verbatim quote),
  `domicile` (null = not measured) and `splitAuthority` with its `basis`. Only an own
  prior board-only filing or a charter clause means the board can split without a
  vote; `unknown` / `domicile_default_only` is not a finding. Since 2026-11-02
  these fields are part of every successful response (`approvalAvailable: true`);
  the flag is kept so older clients keep working.
- **`includeLifecycle` on `get_upcoming_reverse_splits`** — attaches the tracked
  episode per row (`null` = not tracked; missing key = unresolved) with
  `lifecycleAvailable`.
- **`days` (7 / 30 / 90) on `get_insider_cluster_buys`**, and the response now
  carries `asOf` and `lookback` (`from`, `to`, `days`, by transaction date).

### Changed

- **`get_trading_halts` separates long-running halts.** `halts` (and `count`) now
  hold only halts that began within the last 30 days; older halts the Nasdaq feed
  still lists (e.g. multi-year T12 regulatory halts) move to `longRunningHalts`
  (`longRunningCount`). Every row gains `haltAgeDays` (null = start time not
  readable) and `longRunning`; the response gains `asOf` (when the list was read).
- **`screen_sec_filings_performance` returns numbers, not numeric strings**, for
  `price_at_filing`, `return_*d`, `market_cap_computed`, `price` and every
  aggregate stat (null stays null, never 0), plus `asOf` and a `units` map
  (returns are percent points).
- **Tool results are compact JSON** (no indentation) in both the text content and
  the resources, roughly 30% fewer tokens per call. `structuredContent` is unchanged.

## [0.19.0] - 2026-10-20

### Added

- **Cash-runway screens keep companies whose estimated cash is already exhausted.**
  `screen_must_raise` includes them by default (`includeExhausted`, default true)
  and lists them first; `get_cash_runway_calendar` includes them when the window
  starts today or earlier; `screen_companies` takes `includeRunwayExhausted`.
  Such rows carry `cash_runway_months: null` with `cashRunwayReason:
  "estimate_would_be_negative"` and `cashRunwayAsOf` — an estimate rolled forward
  from a dated balance, never a reported zero balance.
- **`market` filter (`"otc"` / `"exchange"`)** on `screen_companies`,
  `screen_must_raise` and `get_cash_runway_calendar`, read from listing data
  rather than the exchange label. Rows carry `listingMarket`.
- **Snapshot cash on screener rows and filters.** `estimatedCurrentCash` /
  `estimatedCashAsOf` (the dilution-snapshot cash projection; null = not
  measured), `minCash` / `maxCash` filters and an `estimated_current_cash` sort
  on `screen_companies`.
- **`get_news` returns AI-analysed SEC filings** (category `sec_filing`, with
  `formType` + `accessionNumber`) alongside news and press releases.

### Changed

- **Float rendering rule:** `get_float`, `get_dilution_snapshot`,
  `get_premarket_scanner` and `screen_companies` descriptions no longer ask for
  `~` / `<=` / `>=` glyphs. A point is printed as a plain dated number; a ceiling
  or floor is described in words as a bound. New float rungs
  `form4_rolled_forward_estimate` and `best_estimate` are documented.
- **`get_dilution_snapshot`: bounded totals** — a null share total may sit beside
  `<key>Ceiling` / `<key>Floor`; report the ceiling as "at most".
- **`get_quote`:** `sharesOutstandingEstimateKind`
  `"stated_as_of"` (the issuer's last stated count, dated, with later issuances
  listed in `statedAsOf.events`) and `marketCapAsOf`.
- **`get_short_interest`:** new `shortInterestPercentReason`
  `"float_class_scope_mismatch"`.

## [0.18.1] - 2026-10-15

### Changed

- **Tool descriptions no longer name third-party market-data vendors.** Float,
  float-history and screener descriptions now say "a market-data vendor tier".
- **`get_dilution_risk`: `overheadSupply` is now total potential dilution excluding
  shelf** (warrants / convertibles / preferred at gross counts, plus ATM and
  equity-line remaining at the current price, plus live S-1 shares, plus effective
  resale overhang) banded Low up to 20% / Medium 20-50% / High over 50% of shares
  outstanding. The description names `details.overheadSupplyBasis` and the new floor
  reason `overhead_capacity_unquantified`.
- **`get_dilution_risk`: per-level floor, ceiling and best estimate**
  (`details.levelBounds`). A level whose floor and ceiling agree is exact and is no
  longer listed in `levelsLowerBoundScope`; an ATM / equity line with no stated
  remaining is read as its authorised total less reported sales (or the full total
  when it started after the last periodic report), recorded in
  `atmRemainingBasis` / `elocRemainingBasis`.

## [0.18.0] - 2026-10-14

### Added

- **`explain_dilution` prompt** — reads a company's dilution data and explains
  each figure with the Signal8 Academy guides, citing their URLs.
- **Dilution in the server instructions.** The `initialize` instructions now name the dilution workflow (call
  `get_dilution_coverage` first, then `get_dilution_risk`,
  `get_dilution_snapshot`, `get_dilution_instruments`) and the rule that a
  null, withheld or unavailable figure means NOT MEASURED, never "no dilution".

### Changed

- **Tool descriptions no longer quote per-call credit costs.** Public plans have
  no per-call credits; descriptions now give plain size guidance instead.
- **README:** the Dilution section lists the seven live tools (it still listed
  retired `get_instruments` / `get_baby_shelf` and called the category
  disabled), tool count updated, prompts list corrected. Package description
  names dilution.

### Added

- **Section search and the exhibit-type filter on `search_sec_filings` /
  `search_filing_text`** (2026-10-09, archive "Wave 3"). Three new optional
  params on both tools: `section` (comma-separated: `business`, `risk_factors`,
  `cybersecurity`, `legal_proceedings`, `mdna`, `market_risk`, `controls`, `ex99`
  for press-release exhibits, `item_X_YY` for an 8-K item; aliases `mda`, `risk`,
  `legal`, `cyber`, `press_release`, `5.02`) restricts matching to those sections;
  `exhibitTypes` (e.g. `EX-10` family, `EX-99.1` exact) keeps filings carrying
  any of them; `matchedSections` (default true) toggles the per-row
  `matchedSections`. A section is applied only when `meta.sections` says so —
  otherwise `meta.unsupported` (`{ param, reason }`) explains that the whole
  filing was searched. An exhibit filter the rows cannot prove is listed in
  `ignoredFilters` / `meta.unsupported`. With `facets=true`, `facets.sections` /
  `facets.exhibitTypes` appear when measured. Unknown values are a 400. All
  additive; until the archive's v2 index is live, sections report
  `meta.unsupported` and rows carry no `matchedSections`.
- **`get_politician_scorecard`** (2026-10-09). Top 5 and bottom 5 politicians
  (Congress + executive-branch officials) by ESTIMATED P&L on trades disclosed in
  the last 90 days (at least 5 trades in the window), SPY's return over the same
  window, and `imageUrl` — a 2160x2700 PNG card of the same ranking with the
  estimate disclaimer printed on it. Calls the new
  `GET /api/v1/public/politicians/scorecard?window=90` (api_pro); against an older
  backend it returns 404. Tool count 107 -> 108.
- **Search syntax, facets and query understanding on `search_sec_filings` /
  `search_filing_text`** (2026-10-09, archive "Wave 2"). Both descriptions now
  document the full query syntax — quotes, `OR`, `-exclude`, `w1 NEAR/10 w2`,
  trailing `word*`, tickers / `$TICKER`, form codes and `item 5.02`.
  `search_sec_filings` gains `facets` (boolean, default false: adds top-level
  `facets { forms, years, items }`, each `[{ value, count }]` over the whole
  result set, present only when measured) and `understand` (boolean, default
  true; false searches the words literally). The archive's reading of the query
  is passed through as `meta.understanding` (tickers, companies, forms, items,
  years, synonym expansions). Rows may carry `items`, `exhibitTypes` and
  `primaryDocType`; `meta.diversity` reports relevance page 1's per-company cap.
  `search_filing_text` gains `understand` and `facets` too. All additive; absent
  against an archive that predates them.
- **Signal8 Academy tools, resources and prompt.** `search_learn_guides`,
  `get_learn_guide` and `define_term` (tools), `signal8://learn`,
  `signal8://learn/guides/{track}/{slug}` and `signal8://learn/glossary/{slug}`
  (resources), and the `explain_dilution` prompt, which reads the dilution tools
  through the Academy guides and holds the not-measured rule. Content comes from
  the new KEYLESS `GET /api/v1/public/learn/*` backend routes, so these work on
  the stdio server with no `SIGNAL8_API_KEY`. Requires that backend change to be
  deployed first; against an older backend the three tools return 401/404.
  Tool count 104 -> 107.
- **`match` and `sort` on `search_sec_filings` and `search_filing_text`**
  (2026-10-08). `match: "exact" | "stemmed"` chooses word matching for the
  full-text query — `exact` matches a word only as itself (EDGAR full-text
  search's own behaviour: "split" does not match "splits"), `stemmed` also
  matches English variations. Omitted ⇒ `stemmed`, the previous behaviour.
  `search_filing_text` also gains `sort` (`newest` | `relevance`). The mode actually applied
  is reported in the response's `meta.matchMode` (plus
  `meta.matchModeFallbackReason` when it differs from the request), and
  `meta.engine` names the search engine; `meta` is absent when not stated.

### Changed

- **`get_dilution_risk` now returns floor levels and partial scores** (backend
  change, 2026-10-06). Where the API used to withhold `overall`, `overheadSupply`
  and `score` on any unsized instrument, it now publishes them with the hedge
  beside each value: `levelsAreLowerBound` / `levelsLowerBoundReason` (always
  present) and `score` out of `scoreMaxMeasured` with `scoreUnmeasuredComponents`.
  Below 70 measured points the score is still withheld. The tool description
  now spells out the floor and the `offeringAbility` semantics (a live facility
  at a measured $0 drawable reads `medium`).

## [0.17.0] - 2026-10-04

### Added

- **Company filters on `search_sec_filings`** — `minMarketCap` / `maxMarketCap`,
  `minFloat` / `maxFloat`, `minPrice` / `maxPrice`, `sectors`, `industries`,
  `exchanges` (NASDAQ, NYSE, AMEX = NYSE American, OTC), `companyTypes`
  (operating, fund, spac), `foreignIssuer` and `recentIpo`. Same contract as the
  signal8.ai/sec-filings page: served only from Signal8's archive, against the
  filer's own CIK, on issuer-filed forms only (third-party forms such as Form 4
  and SCHEDULE 13D/G are dropped and listed in `companyFilter.droppedForms`).
  Companies with no measured value for a filter are excluded and counted in
  `companyFilter.unknown`. Unknown values are a 400 that lists the valid names.
  When the archive cannot answer, the call fails with
  `COMPANY_FILTER_NOT_APPLIED` and a reason; it never returns unfiltered rows.
  Company-filtered results are cursor-paged.
- **`get_filing_documents`** — every document in a filing by accession number
  (type, description, size, `stored`, `secUrl`), plus the `filingId` and each
  document's `exhibitId`, so the agent can go straight to
  `get_exhibit_content` / `get_filing_document`. Wraps
  `GET /api/v1/public/edgar/accession/:acc/documents`.
- **`get_filing_structured`** — parsed Form 3/4/5 (per-transaction table with
  exercise prices, ownership nature, owner relationships including the filer's
  own "Other" text), 13F-HR holdings and XML SCHEDULE 13D/G. 13F values are
  normalised to dollars (`valueUsd`, `totalMarketValueUsd`, `valueUnit`),
  because the SEC changed the `<value>` unit from thousands to dollars on
  2023-01-03. Holdings are capped by `holdingsLimit` with `holdingsTotal` /
  `holdingsTruncated`. Wraps the new
  `GET /api/v1/public/edgar/accession/:acc/structured` (Pro).
- **`get_politician_disclosures`** — a per-DISCLOSURE politician trade feed:
  one item per congressional STOCK Act PTR or executive OGE 278-T with at least
  one trade at or above `minAmount` (bracket lower bound, default 50001), each
  carrying every trade of the report. Pass the returned `nextCursor` back as
  `since` to receive each disclosure exactly once; without `since` only the last
  48h is returned. Wraps `GET /api/v1/public/politicians/disclosures` (Pro).

### Changed

- **EDGAR tool descriptions describe the archive.** Every EDGAR tool now states
  its coverage (filings from October 2021 to today; older filings may be absent,
  so an empty result is not proof of absence), that record-only rows
  (`bodyStored: false`) have no readable body, and how ids chain between tools.
  `search_sec_filings` documents the websearch query grammar, `totalRelation` /
  `totalEstimate`, and relevance ranking over the newest 500 matches (250 for a
  quoted phrase; the old text said 1,000). `search_filing_text` explains when to
  use it instead of `search_sec_filings` with `q`.
- **`search_sec_filings` responses carry `searchIndex`, `totalEstimate`,
  `appliedFilters` and `notes`.** An empty full-text result is only definitive
  when `searchIndex.complete` is true; otherwise `notes` says the index has not
  confirmed full coverage. Before this the API dropped both fields, so an
  unconfirmed zero looked like "no matches".
- Company-filtered rows use the same keys as unfiltered ones (`id` = the
  filingId, `cik`, `company_name`, `accession_number`, `form_type`, …) plus
  `ticker`, so they chain into `get_filing_document` the same way.

### Removed

- The commented-out `get_exhibit_ai_extractions` registration and its mentions
  in the tool registry header (the tool has not been exposed since 2026-06).

## [0.16.1] - 2026-09-23

### Changed

- **Dilution tools are part of Signal8 Pro, not an add-on.** The seven dilution
  tools and `get_cash_position` said they required the "Dilution Snapshots
  add-on" and returned `403 ADDON_REQUIRED` without it. That add-on is no longer
  sold. Access now comes with the Pro tier, and a denial is
  `403 FEATURE_NOT_AVAILABLE` with `requiredTier: "pro"`. The old wording sent
  agents looking for a product that doesn't exist and an error code the API no
  longer returns.

### Fixed

- **`get_float` describes the float contract as the API actually returns it.**
  It now documents `tradeableFloatCeiling` (an upper bound, "at most X"),
  `affiliateBasis.floatLowerBound` / `floatUpperBound` (a range, whose two ends
  can each be null on their own), `floatEstimate` (a badged estimate that is
  never promoted into `floatShares`), and `vendorFallback`. It lists all seven
  `floatWithheldReason` values, adding `split_post_dates_basis`: the share basis
  pre-dates a reverse split and can't be restated. Two things the old text got
  wrong: it said the bounds come "both ends or neither", and it implied
  `affiliateBasis` only appears on withheld results.
- 🔴 **Not measured is not zero.** A bound must never be fed into a market cap,
  a percent-of-float or a short-interest ratio. A null or absent float means it
  was not measured, never "no float". A numeric `0` is a measured zero and will
  pass a null check, so consumers must gate on the reason field, not the value.

## [0.16.0] - 2026-09-18

### Added

- **Seven dilution tools.** `get_dilution_snapshot`, `get_dilution_instruments`,
  `get_dilution_risk`, `get_dilution_history`, `get_dilution_coverage`,
  `get_dilution_performance` and `get_baby_shelf_capacity` expose the dilution
  snapshot product — warrants, convertibles, preferred, ATMs, shelfs/S-3s, ELOCs
  and the Baby Shelf (General Instruction I.B.6) capacity calculation.
  🔴 Absence is never a favourable claim: an uncovered ticker returns a stated
  "not measured" rather than a zero, and a withheld snapshot is withheld on every
  one of these tools rather than only the primary one.
- **Two corporate-action calendar tools.** `get_upcoming_reverse_splits` and
  `get_recent_uplistings`. Reverse splits carry the stage (proposed → in_effect)
  and, where the filing stated one, the effective date; a conditional or hedged
  date is rendered verbatim rather than parsed into a claim. Uplistings are the
  FINRA OTC daily-list record of a security leaving the OTC market — where the
  new symbol could not be resolved it is reported as unresolved rather than
  guessed, because a wrong ticker is a false claim about a company that did not
  uplist.

Tool count 92 → **101**.

### Changed

- **The default RVOL baseline window is now 30 trading sessions (was 90).**
  Affects `get_rvol_history`, `get_premarket_scan_history`, and the
  `rvol` / `liveRvol` / `premarketPaceRatio` fields on `get_premarket_scanner`
  whenever `baselineDays` is omitted. Pass `baselineDays: 90` to reproduce the
  previous denominator. The 20-prior-session warm-up gate is unchanged, so at
  the new default a ticker needs 20 of its last 30 sessions populated — thinly
  traded names that had an RVOL under the 90-row window may now return
  `rvol: null` with `baselineState: "warming"` (full-session basis) or
  `"no-cutoff-history"` (as-of basis). Tool descriptions updated to match.
- **A float withheld as `affiliate_basis_stale` is now stated as a RANGE**
  rather than returned blank. A blank reads as "no data"; the range says what is
  actually known.
- **Split responses carry their uncertainty on the wire** instead of resolving it
  silently.
- **`get_cash_position` reads the model from the dilution snapshot** rather than
  the previously frozen service.
- Premarket surfaces now reflect a ticker rename that was previously invisible on
  two of them.

### Removed

- **`get_legal_counsels`** — the standalone Legal Counsels feature was dropped
  (the page had been disabled for months). Callers of this tool will now get an
  unknown-tool error rather than a stale answer.
- **Four sec-extraction instrument flags and `rofr_status` / `last_financing_*`
  are no longer exposed on the screener surface.** They were withdrawn rather
  than left in place because the filters would have silently returned empty
  result sets. Dilution is served by the seven dedicated tools above.

## [0.15.0] - 2026-07-31

### Added

- **`get_premarket_scan_history` / `get_premarket_scanner` now expose the RVOL
  denominator.** Every row carries `baselineVolume` (the same-cutoff trailing
  average the `rvol` was divided by) and `baselineThin` (`baselineVolume < 200`).
  Needed because on the `asOfTime` basis a large minority of rows divide by
  almost nothing — a reported `130,600x` can mean "5.5M shares against a 42-share
  baseline". The magnitude is noise there even though the underlying event is
  real. `rvol` itself is UNCHANGED. Note this is an as-of-only effect: the
  full-session basis is clean.
- **`minBaselineVolume` and `minSessionVolume` filters** on
  `get_premarket_scan_history`. The first floors the denominator, the second the
  numerator; they are not interchangeable — a name can have a healthy session
  volume against a near-zero baseline, or vice versa.
- **As-of transparency on `get_premarket_scan_history`.** `meta.asOfApplied`
  reports the *snapped* cutoff actually used (`asof-0415`) or `null`, with
  `meta.asOfIgnored` / `meta.asOfIgnoredReason`. Previously a degraded read was
  only visible via the per-row `basis` field, which is overloaded — it reads
  `full-session` both when you did not ask for an as-of basis and when you asked
  and we could not serve it.

### Changed

- **`get_rvol_history.days` is now `1–90, optional` (was `1–365` with a forced
  default of 180).** The `.default(180)` meant every call that omitted `days`
  sent 180, which the server rejects — the tool 400'd on every default
  invocation. Omitting `days` now applies the server default of 30. Calls
  passing `days > 90` fail at schema validation instead of as an opaque 400.
- **`floatShares` no longer reports `0` for an uncomputable float.** A stored
  zero passed `maxFloat` filters and sorted in as the lowest-float name in the
  market — e.g. a ~$50B ADR ranking 4th in a "float under 10M shares" screen.
  Those sources now fall through, recovering a real float where one is derivable
  (SDEV: ~2.98M shares) and otherwise reporting no value rather than a wrong one.

## [0.14.0] - 2026-07-30

### Added

- **`get_rvol_history`** — per-day relative-volume time series for a ticker,
  bucketed by trading session (premarket 04:00–09:30 ET, regular, after-hours, or
  all four). Each day compares that session's volume to a trailing same-session
  baseline. Optional `asOfTime` switches to a TRUE time-of-day basis: both the
  numerator and its baseline become the cumulative premarket volume known by that
  15-minute ET cutoff, so "is this busy for 08:00?" is answerable directly rather
  than against a full-session denominator (which reads roughly 10x low that early).
  Every row carries a `basis` field reporting the cutoff used, or `full-session`
  where it degraded — check it before comparing rows. Optional `baselineDays`
  (default 90) sets the trailing window.
- **`get_premarket_scan_history`** — market-wide premarket scan for one past trade
  date: per-ticker session volume and RVOL joined to screener data, filterable by
  price, market cap and float. Supports the same `asOfTime` / `baselineDays`.
- **`get_premarket_scanner`** — the live premarket board (gap, RVOL, float, squeeze
  score, news/catalyst flags). `universe: "lowfloat"` selects a separate low-float
  board (float under 10M shares, no top-100 slice); `sort` picks `gap` or `rvol` on
  it. An empty `rows` array with a `meta.reason` is a normal off-hours state, not an
  error.
- **`get_float_history`** — point-in-time float per trade date (float shares, shares
  outstanding, and the source the figure came from), so float expansion across a
  dilution event is visible where the latest-only `get_float` cannot show it. This
  series is FORWARD-ONLY from mid-2026 and is not backfilled, so an empty result is
  expected rather than an error. Each row's `source` is included because float
  quality varies by provider.
- **`get_market_news`** — market-wide top stories across all tickers, most recent
  first, significance-classified at ingest (`critical` | `major` | `standard`). For
  news about one company use `get_news` with a ticker instead.

## [0.13.0] - 2026-07-17

### Added

- **`get_intraday_bars` gains an optional `extended` boolean.** When `true`
  (1-minute resolution only), the backend returns premarket (04:00–09:30 ET)
  and after-hours (16:00–20:00 ET) bars in addition to the regular session.
  Any other resolution combined with `extended=true` returns a 400 from the
  API. Omitting the parameter is byte-identical to previous behavior.

## [0.12.3] - 2026-07-01

### Fixed

- **Exclude test files from the production `tsc` build.** `tsconfig.json` only
  excluded `src/__tests__`, so `tsc` compiled `src/tools/__tests__/*.test.ts`
  (which import `vitest`) into `dist/`. That shipped test cruft in the npm
  package and broke isolated builds where `vitest` isn't installed — e.g. Glama's
  Docker build test failed with `Cannot find module 'vitest'`. Exclude now covers
  `src/**/__tests__/**` and `src/**/*.test.ts`. No runtime/tool changes.

## [0.12.2] - 2026-07-01

### Changed

- **stdio server starts in discovery-only mode when `SIGNAL8_API_KEY` is unset**
  instead of throwing at startup. `initialize` / `tools/list` now work without a
  credential (tool calls still fail closed with the backend's 401), mirroring the
  HTTP transport's unauth discovery. This lets keyless scanners — e.g. Glama's
  sandbox build test — introspect the tool catalog without a key. Configs that set
  the key are unaffected. A one-line stderr warning is printed when no key is set.

## [0.12.1] - 2026-06-30

### Fixed

- **Param descriptions now actually emit on the hosted server (follow-up to 0.12.0).**
  0.12.0 switched tool schemas to `import { z } from 'zod'` so `.describe()`
  would be structural (v3). That held only while the installed `zod` was 3.x;
  the dependency since resolved to **zod 4.1.13**, under which bare `'zod'` is the
  **v4** API on both bun and node — so `.describe()` went back into v4's
  per-instance registry and descriptions were dropped again when the hosted
  server (run from source via bun) converted schemas with a different zod copy.
  Pinned tool schema construction to the explicit **`zod/v3`** subpath, which is a
  true v3 schema (structural `_def.description`) regardless of the installed zod
  major. Verified under bun-from-source (the hosted runtime): all 281 params
  across 86 tools emit descriptions.

## [0.12.0] - 2026-06-28

### Fixed

- **Tool parameter descriptions now appear in the emitted `inputSchema`.** Tool
  schemas were built with `zod/v4`, which stores `.describe()` text in a
  per-instance global registry; on the hosted deployment the server's zod copy
  differed from the SDK's, so every parameter description was dropped from the
  `tools/list` JSON Schema (enums/min/max survived because they are structural).
  Switched tool schema construction to zod v3 (`import { z } from 'zod'`), where
  `.describe()` is stored structurally on the node and survives conversion. No
  per-tool description edits were needed — they already existed in source.

### Added

- **Output schemas.** Every tool now advertises an `outputSchema` and returns
  `structuredContent`. Responses are wrapped as `{ data: <result> }`
  (`z.object({ data: z.unknown() })`) — injected once via the tool registry and
  the shared `toolHandler`, so all 86 tools are covered without per-tool edits.
  Improves client structured-output support and MCP-directory quality scoring.

## [0.8.0] - 2026-05-18

### Added

- **Intraday tools** — `get_intraday_bars`, `get_volume_profile`, `get_accumulation_snapshot` for intraday price action, volume distribution, and buy/sell pressure analysis.
- **Macro tools** — `get_eia_petroleum`, `get_commodity_alerts`, `get_macro_feed` for energy/commodity data and macro event feeds.
- **Politician trading tools** — `get_politicians`, `get_politician_detail`, `get_politician_transactions`, `get_politician_activity`, `get_politicians_most_active`, `get_politician_recent_trades`, `get_politician_late_filers`, `get_politician_committees`, `get_politician_sponsored_bills`, `get_politician_votes` for congressional STOCK Act disclosure analysis.
- **`get_institution_position_changes`** — track quarterly 13F position changes for institutional investors.
- **`get_post_earnings_movers`** — find stocks with largest moves after earnings releases.

## [0.3.0] - 2026-04-30

### Added

- **`get_market_breadth`** (task-1862) — new market-breadth tool returning
  advance/decline counts and ratio, percent of constituents trading above
  their 50-day and 200-day moving averages, and counts of new 52-week
  highs/lows for a chosen universe (`sp500`, `ndx`, `all`). Point-in-time
  only. Backed by `GET /api/v1/public/market/breadth` (2 credits, cached
  60s in Redis).
- **`session` parameter on `get_top_movers`** (task-1860) — optional
  `session: 'premarket' | 'regular' | 'afterhours'` (default `regular`).
  Selects the window the rankings are computed over so out-of-RTH callers
  get the live extended-hours mover list. Omitting the parameter preserves
  byte-identical default behavior.

### Fixed

- **`get_quote` README clarity** (task-1859) — sample response now shows
  the extended-hours fields (`preMarketPrice`, `preMarketChangePercent`,
  `afterHoursPrice`, `afterHoursChangePercent`) with a note describing
  when each window populates and when the fields are `null`.
- **`get_quotes_batch` / `get_quotes_universe` extended-hours fields**
  (task-1861) — previously zeroed out for batched calls during pre-market
  and after-hours windows because the vendor cache layer dropped the
  `preMarket*` / `afterHours*` columns. The cache key has been bumped so
  stale entries auto-invalidate, and the columns are now populated in the
  batch path during active windows (matches single-ticker `get_quote`).

### Notes (post-merge — human only)

This package is **not** auto-published. After this branch merges to `main`
and the prod deploy succeeds:

1. From a local checkout of `main`:
   ```bash
   cd packages/mcp-server
   npm publish        # requires npm 2FA on @signal8ai
   ```
2. Tag the release:
   ```bash
   git tag mcp-v0.3.0
   git push origin mcp-v0.3.0
   ```

AI agents are forbidden from running either step (production access
policy in `CLAUDE.md`).

## [0.2.1] - 2026-04-22

Earlier releases were not formally captured in this changelog. See git
history (`git log packages/mcp-server`) for changes prior to 0.3.0.
