# Signal8 MCP server (@signal8ai/mcp)

MCP server for SEC filings, insider trading (Form 4) and congressional (STOCK Act) trades data, for Claude, ChatGPT and Cursor.

**Price:** free Signal8 account: 10 calls a day over OAuth sign-in; Signal8 Pro $29.50/mo ($294/yr) for every tool and the full API limits.

[![npm](https://img.shields.io/npm/v/@signal8ai/mcp?label=npm)](https://www.npmjs.com/package/@signal8ai/mcp)
[![MCP Registry](https://img.shields.io/badge/MCP%20Registry-ai.signal8%2Fmcp-blue)](https://registry.modelcontextprotocol.io/v0/servers/ai.signal8%2Fmcp/versions)
[![mcp.so](https://img.shields.io/badge/mcp.so-Signal8-6f42c1)](https://mcp.so/servers/signal8)
[![Glama](https://img.shields.io/badge/Glama-Signal8-0b7285)](https://glama.ai/mcp/servers/signal8ai/signal8-mcp)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-signal8ai-signal8-mcp-737f62bb/badge.svg)](https://www.tensorblock.co/mcp/servers/github-signal8ai-signal8-mcp-737f62bb)


<a href="https://glama.ai/mcp/servers/signal8ai/signal8-mcp"><img width="380" height="200" src="https://glama.ai/mcp/servers/signal8ai/signal8-mcp/badge" alt="Signal8 MCP server on Glama" /></a>

Signal8 MCP server for SEC EDGAR filings, Form 4 insider trades, 13F institutional
holdings, congressional STOCK Act trades and dilution data. It gives Claude,
Cursor and any other Model Context Protocol client 132 read-only tools over the
[Signal8](https://signal8.ai) API.

- **Hosted:** `https://mcp.signal8.ai/mcp` (Streamable HTTP, API key or OAuth sign-in)
- **Local:** `npx -y @signal8ai/mcp` (stdio)
- **Registry name:** `ai.signal8/mcp` in the official MCP Registry

**What works without an API key:** the three Signal8 Academy tools,
`search_learn_guides`, `get_learn_guide` and `define_term` (plain-English guides
to dilution, SEC filings and market structure, plus a glossary), and the
`signal8://learn` resources. On the local server they work with
`SIGNAL8_API_KEY` unset. On the hosted server they need a signed-in Signal8
account, which can be a free one.

**Free calls when signed in:** on the hosted server, a free Signal8 account signed in over OAuth (as Claude and ChatGPT do) also gets 10 calls a day on company search, quotes, company profiles, top movers, the premarket scanner (top 5 rows), float, short interest, split history, the reverse-split calendar and lifecycle, and dilution snapshots (3 different tickers a week), resetting at midnight ET.

**What needs Signal8 Pro:** everything beyond that. API and MCP access are included
with Signal8 Pro ($29.50/mo or $294/yr): 120 requests per minute, 10,000 requests
per day, up to 3 API keys, no per-call charges. Upgrade at
[signal8.ai/pro](https://signal8.ai/pro) and create a key at
[signal8.ai/developer/api-keys](https://signal8.ai/developer/api-keys). Without a
key the server still starts and lists its tools; calls to the other tools
return an `API_KEY_REQUIRED` error.

## Quick start

### Claude.ai and Claude Desktop (no key to copy)

Settings > Connectors > Add custom connector, paste `https://mcp.signal8.ai/mcp`,
then sign in with your Signal8 account when Claude asks.

### Claude Desktop with an API key (local server)

Add to `claude_desktop_config.json`
(macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`,
Windows: `%APPDATA%\Claude\claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "signal8": {
      "command": "npx",
      "args": ["-y", "@signal8ai/mcp"],
      "env": {
        "SIGNAL8_API_KEY": "sk_live_your_key_here"
      }
    }
  }
}
```

Leave out the `env` block to use only the Academy tools.

### Claude Code

Hosted server, sign in with OAuth (run `/mcp` in Claude Code to authenticate):

```bash
claude mcp add --transport http signal8 https://mcp.signal8.ai/mcp
```

Hosted server with an API key:

```bash
claude mcp add --transport http signal8 https://mcp.signal8.ai/mcp \
  --header "Authorization: Bearer sk_live_your_key_here"
```

Local server:

```bash
claude mcp add signal8 -e SIGNAL8_API_KEY=sk_live_your_key_here -- npx -y @signal8ai/mcp
```

### Cursor

Add to `.cursor/mcp.json` in your project (or `~/.cursor/mcp.json` for all projects).
Hosted:

```json
{
  "mcpServers": {
    "signal8": {
      "url": "https://mcp.signal8.ai/mcp",
      "headers": {
        "Authorization": "Bearer sk_live_your_key_here"
      }
    }
  }
}
```

Local:

```json
{
  "mcpServers": {
    "signal8": {
      "command": "npx",
      "args": ["-y", "@signal8ai/mcp"],
      "env": {
        "SIGNAL8_API_KEY": "sk_live_your_key_here"
      }
    }
  }
}
```

### Cline

Open Cline's MCP Servers panel, choose Configure MCP Servers, and add this to
`cline_mcp_settings.json` (Cline CLI: `~/.cline/data/settings/cline_mcp_settings.json`):

```json
{
  "mcpServers": {
    "signal8": {
      "command": "npx",
      "args": ["-y", "@signal8ai/mcp"],
      "env": {
        "SIGNAL8_API_KEY": "sk_live_your_key_here"
      }
    }
  }
}
```

Leave out the `env` block to use only the Academy tools. Step-by-step notes for
agents are in [llms-install.md](llms-install.md).

### Any other MCP client

```bash
SIGNAL8_API_KEY=sk_live_your_key_here npx -y @signal8ai/mcp
```

or point a Streamable HTTP client at `https://mcp.signal8.ai/mcp` with
`Authorization: Bearer sk_live_...`.

## Tools (132)

This table lists every tool the server registers, generated from the live
registry (`npm run mcp:catalog` at the repo root). Each tool's full input
schema and description are returned by `tools/list`. "Free tier" means a free
Signal8 account signed in to the hosted server can call it within the daily
free allowance; with an API key every tool needs Signal8 Pro.

### Company & profile (3)

| Tool | What it returns | Access |
|---|---|---|
| `get_company_profile` | Enriched profile: CIK, exchange, sector, industry. | Pro, or free tier (hosted) |
| `get_executives` | Key executives and officers with title and pay. | Pro |
| `search_companies` | Search for companies by name or ticker. | Pro, or free tier (hosted) |

### Market data (13)

| Tool | What it returns | Access |
|---|---|---|
| `get_accumulation_snapshot` | Intraday accumulation/distribution metrics. | Pro |
| `get_float` | Float and share-structure data, shares outstanding. | Pro, or free tier (hosted) |
| `get_float_history` | Point-in-time float per trade date, with source. | Pro |
| `get_historical_prices` | Historical OHLCV candles (daily/weekly/monthly). | Pro |
| `get_intraday_bars` | Intraday candles at 1/5/15/30/60-minute resolution. | Pro |
| `get_market_breadth` | Advance/decline counts and breadth ratio. | Pro |
| `get_market_metrics` | Volume averages, volatility, and trend for a company. | Pro |
| `get_quote` | Current quote (price, volume, change) for one company. | Pro, or free tier (hosted) |
| `get_short_interest` | Short volume, short ratio, and days to cover. | Pro, or free tier (hosted) |
| `get_stock_price_change` | Percent price change across multiple timeframes. | Pro |
| `get_top_movers` | Top gainers, losers, or most-active by volume. | Pro, or free tier (hosted) |
| `get_trading_halts` | Currently-active NASDAQ/NYSE/AMEX trading halts. | Pro |
| `get_volume_profile` | Volume distribution across price levels for a day. | Pro |

### Financials & earnings (6)

| Tool | What it returns | Access |
|---|---|---|
| `get_clinical_trials` | Clinical-trial data for a biotech/pharma company. | Pro |
| `get_earnings` | Historical EPS and revenue, actual vs estimate. | Pro |
| `get_financials` | Income statement, balance sheet, and cash flow. | Pro |
| `get_market_news` | Market-wide top stories across all tickers. | Pro |
| `get_news` | Recent news articles and press releases. | Pro |
| `search_clinical_trials` | Search clinical trials market-wide. | Pro |

### Analyst coverage (5)

| Tool | What it returns | Access |
|---|---|---|
| `get_analyst_consensus` | Ratings consensus: target price + buy/hold/sell. | Pro |
| `get_analyst_coverage` | Consolidated grades, targets, and coverage breadth. | Pro |
| `get_analyst_estimates` | Forward EPS, revenue, EBITDA, and net-income estimates. | Pro |
| `get_analyst_grades` | Recent upgrades, downgrades, and initiations. | Pro |
| `get_price_target` | Price-target data (consensus or per-analyst). | Pro |

### SEC filings & EDGAR (11)

| Tool | What it returns | Access |
|---|---|---|
| `get_exhibit_content` | Full text/HTML of a single exhibit. | Pro |
| `get_filing_document` | Full raw text/HTML of a filing by internal id. | Pro |
| `get_filing_documents` | Every document in a filing, with the ids to read each one. | Pro |
| `get_filing_exhibits` | List the readable exhibits within a filing. | Pro |
| `get_filing_structured` | Parsed Form 3/4/5 transactions, 13F holdings, and Schedule 13D/G. | Pro |
| `get_stream_events` | New filings and press releases from the real-time stream's last 24 hours, with a cursor to poll for what arrived since the last call. | Pro |
| `lookup_accession_number` | Look up a filing/exhibit by accession number. | Pro |
| `screen_sec_filings` | Screen filings across all companies by company + filing filters. | Pro |
| `screen_sec_filings_performance` | Price performance after filings, with aggregate stats. | Pro |
| `search_filing_text` | Full-text search that returns the matching passage per filing. | Pro |
| `search_sec_filings` | Search filings by CIK, form, date, 8-K items, full text, or company filters (market cap, float, sector, exchange...). | Pro |

### Calendars (13)

| Tool | What it returns | Access |
|---|---|---|
| `get_catalyst_calendar` | Dated catalysts across companies: hearing and compliance deadlines, pending suspensions, reverse splits and split votes, warrant, convertible, shelf and lock-up expiries. Each date marked stated, computed or estimate (expiries need Pro or an account). | Pro |
| `get_earnings_calendar` | Upcoming and recent earnings releases. | Pro |
| `get_economic_calendar` | Macro events: CPI, FOMC, jobs reports, GDP. | Pro |
| `get_ended_reverse_splits` | Failed votes, abandoned splits and expired authorities across companies (Pro rows). | Pro |
| `get_filing_calendar` | Forward-looking 10-K / 10-Q filing deadlines. | Pro |
| `get_legislative_calendar` | Upcoming House/Senate floor-vote catalysts. | Pro |
| `get_post_earnings_movers` | Stocks that moved sharply after earnings on a date. | Pro |
| `get_recent_material_filings` | Recent material 8-K filings (last 7 days). | Pro |
| `get_recent_uplistings` | OTC-to-exchange uplistings FINRA recorded on a day. | Pro |
| `get_reverse_split_authority` | Boards still holding reverse-split authority: cap, used vs remaining, expiry (Pro rows). | Pro |
| `get_reverse_split_lifecycle` | A ticker's reverse-split lifecycle from its SEC filings, with quotes. | Pro, or free tier (hosted) |
| `get_reverse_splits_list` | Cross-company reverse splits: upcoming, recent, approved with no date, vote pending (Pro rows). | Pro |
| `get_upcoming_reverse_splits` | Reverse splits scheduled in a day window, sub-cap issuers. | Pro, or free tier (hosted) |

### Insider trading (6)

| Tool | What it returns | Access |
|---|---|---|
| `get_insider_cluster_buys` | Detect 3+ distinct insiders buying in a window. | Pro |
| `get_insider_cross_company` | Insider patterns across multiple companies. | Pro |
| `get_insider_positions` | Open insider positions for a CIK (insider or issuer). | Pro |
| `get_insider_positions_by_ticker` | Per-insider position aggregates by ticker, since the Form 4 coverage start. | Pro |
| `get_insider_transactions` | Detailed Form 4 insider transaction history. | Pro |
| `get_insiders` | Insider-trading discovery with cluster-buy detection. | Pro |

### Institutions / 13F & ownership (12)

| Tool | What it returns | Access |
|---|---|---|
| `get_institution_activity` | Position changes over recent 13F periods. | Pro |
| `get_institution_derivatives` | An institution's reported PUT/CALL 13F positions. | Pro |
| `get_institution_detail` | Detail on a specific institution by CIK. | Pro |
| `get_institution_filings` | List of 13F filings for an institution. | Pro |
| `get_institution_holdings` | Full portfolio from an institution's latest 13F. | Pro |
| `get_institution_portfolio_analytics` | Sector allocation and top-holdings analytics. | Pro |
| `get_institution_position_changes` | Diff an institution's two latest 13F snapshots. | Pro |
| `get_institution_top_aum` | Top institutional holders ranked by AUM. | Pro |
| `get_institutions` | 13F holders for a company, with weight and shares. | Pro |
| `get_institutions_leaderboards` | Market-wide leaderboards (top AUM, most active). | Pro |
| `get_ownership` | Unified ownership: Form 4 + 13F + 13D/G combined. | Pro |
| `search_institutions` | Search 13F institutional investors by name. | Pro |

### Cash & capital (7)

| Tool | What it returns | Access |
|---|---|---|
| `get_cash_history` | 10 years of quarterly cash from XBRL filings. | Pro |
| `get_cash_position` | AI cash model: anchor, burn rate, and runway. | Pro |
| `get_cash_runway_calendar` | Companies projected to run out of cash in a window. | Pro |
| `get_ipo_lockup` | IPO lock-up terms from the final prospectus: who is bound, the stated length, computed expiry dates, early-release clauses and any 8-K waivers seen. | Pro |
| `get_split_history` | Forward/reverse split history with dates and ratios. | Pro, or free tier (hosted) |
| `get_split_performance` | Price move in the days after each executed split, one call (Pro). | Pro |
| `screen_must_raise` | Companies with imminent capital-raise needs by runway. | Pro |

### Dilution (Signal8 Pro) (11)

| Tool | What it returns | Access |
|---|---|---|
| `get_baby_shelf_capacity` | SEC Form S-3 I.B.6 raisable-now shelf capacity. | Pro |
| `get_dilution_coverage` | Whether a ticker is covered, how fresh, and why not. | Pro |
| `get_dilution_coverage_list` | Every covered company and when each analysis was last rebuilt. | Pro |
| `get_dilution_history` | Shares-outstanding and cash series with offerings. | Pro |
| `get_dilution_instruments` | One instrument family's rows with SEC citations. | Pro |
| `get_dilution_performance` | Stock performance after dilution events. | Pro |
| `get_dilution_risk` | Dilution pressure score, levels, and driver breakdown. | Pro |
| `get_dilution_snapshot` | Summary totals, cash position, float, and provenance. | Pro, or free tier (hosted) |
| `get_offering_statistics` | Median discount and returns by deal type, year and placement agent. | Pro |
| `get_stock_offerings` | Offerings across companies with discount and returns after the deal; delayed preview without Pro. | Pro |
| `get_underwriter_stats` | Underwriter and placement-agent deal stats; deal list and pipeline rows Pro. | Pro |

### Compliance & listing (12)

| Tool | What it returns | Access |
|---|---|---|
| `get_compliance` | Full Nasdaq/NYSE compliance-rules evaluation. | Pro |
| `get_delisting_determinations` | Market-wide Staff Delisting Determinations, filterable by the computed hearing request deadline. | Pro |
| `get_distress_watch` | One day's listing distress: scheduled suspensions, delisting determinations and hearings, new deficiencies, bankruptcies, regained compliance and exchange removals. | Pro |
| `get_domicile_history` | Where a company is incorporated and every domicile move on record: stated by its own filing with the stage and the sentence that states it, or observed from its filing covers. | Pro |
| `get_domicile_moves` | Market-wide log of companies whose own filings state a proposed, approved or completed domicile move to any jurisdiction, US states included, filterable by destination, origin and stage. | Pro |
| `get_listing_events` | Listing event history for one company or market-wide: deficiency notices, delisting determinations, hearings, Panel decisions, suspensions, regained compliance and Form 25 removals, each with its source filing. | Pro |
| `get_listing_notices` | A company's deficiency and delisting notices from SEC filings, with Staff Delisting Determination hearing facts. | Pro |
| `get_offshore_domicile_moves` | Companies whose own filings state a proposed, approved or completed move of their domicile into an offshore jurisdiction, with the evidence and whether a reverse split is on record. | Pro |
| `get_pending_suspension_list` | Nasdaq's pending suspension and delisting list as last read, with recent changes. | Pro |
| `get_recently_delisted` | Securities removed or suspended from US exchanges in the last 30/60/90 days, reason on record. | Pro |
| `get_ssr_list` | Stocks under the SEC Rule 201 short sale restriction today and carried over from the last session. | Pro |
| `screen_listing_risk` | Screen stocks by listing risk: open deficiencies, deadlines and hearing deadlines within N days, pending suspension, reverse split needed or near the cap. | Pro |

### Screeners (1)

| Tool | What it returns | Access |
|---|---|---|
| `screen_companies` | Screen by price, volume, runway, float, market cap, more. | Pro |

### Premarket & RVOL (4)

| Tool | What it returns | Access |
|---|---|---|
| `get_live_rvol` | RVOL right now, as the company page and Terminal show it. | Pro |
| `get_premarket_scan_history` | Market-wide premarket scan for one past trade date. | Pro |
| `get_premarket_scanner` | Live premarket board: gap, RVOL, float, squeeze score. | Pro, or free tier (hosted) |
| `get_rvol_history` | Session RVOL series; as-of cutoffs for time-of-day RVOL. | Pro |

### ETFs (1)

| Tool | What it returns | Access |
|---|---|---|
| `get_etf_bundle` | Aggregated ETF data: profile, holdings, sectors, perf. | Pro |

### Congress & politicians (18)

| Tool | What it returns | Access |
|---|---|---|
| `get_political_sector_rotation` | Sectors politicians have been trading over a window. | Pro |
| `get_politician_activity` | Activity metrics by period (30d/90d/1y/all). | Pro |
| `get_politician_committees` | Committee assignments for a politician. | Pro |
| `get_politician_detail` | Full profile: party, state, chamber, trade stats. | Pro |
| `get_politician_disclosures` | Per-disclosure trade feed with an exactly-once polling cursor. | Pro |
| `get_politician_late_filers` | Late-filing violations (disclosed >45 days late). | Pro |
| `get_politician_pnl` | Estimated realized + unrealized trading P&L. | Pro |
| `get_politician_recent_trades` | Recent STOCK Act trades across all politicians. | Pro |
| `get_politician_roles` | Committee leadership roles (Chair, Ranking Member). | Pro |
| `get_politician_scorecard` | Top/bottom 5 by estimated 90-day P&L, SPY benchmark, card image. | Pro |
| `get_politician_transactions` | Paginated STOCK Act trade history for a politician. | Pro |
| `get_politician_votes` | Congressional voting records for a politician. | Pro |
| `get_politicians` | List/search politicians with STOCK Act disclosures. | Pro |
| `get_politicians_most_active` | Most active congressional traders by count. | Pro |
| `get_politicians_pnl_leaderboard` | Rank politicians by estimated trading P&L. | Pro |
| `get_recent_congressional_votes` | Recent roll-call votes across all members. | Pro |
| `get_recently_sponsored_bills` | Most recently introduced bills across sponsors. | Pro |
| `get_senate_trades_by_ticker` | Reverse lookup: who traded a given ticker. | Pro |

### Campaign finance & policy (6)

| Tool | What it returns | Access |
|---|---|---|
| `get_donor_aggregates` | Market-wide campaign-finance rollups for a cycle. | Pro |
| `get_policy_events` | Mirrored executive orders from the Federal Register. | Pro |
| `get_policy_trade_leaderboard` | Rank politicians by trades near executive orders. | Pro |
| `get_policy_trade_overlap` | A politician's trades near policy events. | Pro |
| `get_politician_donor_summary` | Donor summary: cycle totals and top donors. | Pro |
| `get_politician_donors` | Campaign donors (individuals + PACs) for a politician. | Pro |

### Signal8 Academy (free, no key) (3)

| Tool | What it returns | Access |
|---|---|---|
| `define_term` | Glossary definition for a term, alias or slug. | No API key |
| `get_learn_guide` | One Academy guide as Markdown, with related guides and terms. | No API key |
| `search_learn_guides` | Search the Academy's plain-English guides by keyword. | No API key |

## How it compares

- **SEC EDGAR APIs (sec.gov, data.sec.gov).** Free and keyless; SEC asks for a
  declared User-Agent and at most 10 requests per second. They return filings
  and XBRL facts as EDGAR publishes them. Open-source EDGAR MCP servers wrap
  these APIs and share those properties.
- **Signal8.** Requires a Pro API key for everything except the Academy tools.
  Adds data that EDGAR does not publish in parsed form: Form 3/4/5, 13F and
  Schedule 13D/G parsed into rows, 13F quarter-over-quarter diffs, a combined
  ownership view, dilution instruments (warrants, convertibles, ATMs, shelves)
  with the filing sentence each figure was read from, cash runway estimates,
  and sources outside EDGAR: congressional and executive-branch STOCK Act
  disclosures, FEC campaign finance, Federal Register executive orders, FINRA
  uplistings, trading halts, quotes and intraday bars.

## Resources

| Resource | URI | Key needed |
|---|---|---|
| Company profile | `signal8://companies/{ticker}/profile` | Yes |
| Extraction types | `signal8://extraction-types` | No (static list) |
| Academy index | `signal8://learn` | No |
| Academy guide | `signal8://learn/guides/{track}/{slug}` | No |
| Glossary term | `signal8://learn/glossary/{slug}` | No |

"Key needed" applies to the local server. The hosted server asks for a key or
a signed-in account before any `resources/read` or tool call.

Academy tracks: `dilution`, `filings`, `market-structure`, `signal8`. Academy
content is fetched from `GET /api/v1/public/learn/*`, so guide updates appear
without a package release.

## Prompts (4)

| Prompt | Arguments | Description |
|--------|-----------|-------------|
| `company_due_diligence` | `ticker` | Multi-step due diligence research for a company |
| `screening_workflow` | `sector?`, `marketCapMax?` | Discover screener filters, run a screen, analyse the results |
| `institutional_analysis` | `ticker` | Institutional ownership and position-change analysis |
| `explain_dilution` | `ticker` | Dilution coverage, score, snapshot and instruments explained with Academy citations |

## Hosted endpoint

```
POST https://mcp.signal8.ai/mcp
Authorization: Bearer sk_live_your_key_here
Content-Type: application/json
```

Clients that support MCP OAuth need no key: the server advertises its
authorization server at
`https://mcp.signal8.ai/.well-known/oauth-protected-resource` (OAuth 2.1 with
PKCE and dynamic client registration, issued by `https://api.signal8.ai`).
Unauthenticated `initialize` and `tools/list` are answered; tool calls need a
key or a signed-in account. OAuth connections have the same Pro requirement and
rate limits as API keys.

## Environment variables (local server)

| Variable | Required | Description |
|----------|----------|-------------|
| `SIGNAL8_API_KEY` | For every tool except the Academy tools | Your Signal8 API key (`sk_live_...`) |
| `SIGNAL8_API_URL` | No | API base URL (default: `https://api.signal8.ai/api/v1/public`) |

## Programmatic usage

```typescript
import { createMcpServer, Signal8ApiClient } from '@signal8ai/mcp';

const client = new Signal8ApiClient({
  baseUrl: 'https://api.signal8.ai/api/v1/public',
  apiKey: 'sk_live_xxx',
});

const server = createMcpServer(client);
// Connect to any MCP transport...
```

## Links

- Product page: [signal8.ai/mcp](https://signal8.ai/mcp)
- API docs: [signal8.ai/developer/docs](https://signal8.ai/developer/docs)
- Changelog: [CHANGELOG.md](./CHANGELOG.md)

## License

MIT, see the [LICENSE](./LICENSE) file. Copyright (c) 2025-2026 Signal8 AI, Inc.

Use of the hosted Signal8 API and data is additionally governed by the Signal8
[Terms of Service](https://signal8.ai/terms).
