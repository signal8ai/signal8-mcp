/**
 * Signal8 MCP Tools Registry
 *
 * Registers the live Signal8 MCP tools on the server, organized by domain.
 * The exposed count is NOT written here (it drifted every time a tool landed).
 * It is pinned in one place, `registers exactly N tools` in
 * __tests__/tools-integration.test.ts, and every public surface (the /mcp
 * pages, llms.txt, the Markdown views, this package's README) reads it from
 * frontend/lib/mcp/tool-catalog.generated.json, which
 * scripts/mcp/generate-tool-catalog.ts (`npm run mcp:catalog`) writes from this
 * registry. Re-run that script after adding or removing a tool.
 *
 * Domains:
 * - Companies: search_companies, get_company_bundle, get_company_profile
 * - Company Data (Phase 2): get_quote, get_market_metrics, get_short_interest, get_float,
 *     get_financials, get_earnings, get_executives, get_peers, get_transcripts,
 *     get_news, get_analyst_consensus, get_material_events, get_clinical_trials (lead +
 *     collaborator trials, tagged sponsorRole),
 *     search_clinical_trials (market-wide)
 * - Short history (2026-12-27): get_short_interest_history, get_short_volume_history
 * - Fails to deliver (2026-12-27): get_fails_to_deliver, get_fails_to_deliver_leaders
 * - Crypto (2026-12-27): get_crypto_fear_greed
 * - Commitments of Traders (2026-12-28): get_cot_positions, get_cot_markets
 * - Trading halt history (2026-12-28): get_halt_history
 * - Market (cross-ticker): get_quotes_batch, get_quotes_universe, get_index_snapshot,
 *     get_sector_etf_snapshot, get_top_movers, get_top_performers, get_trading_halts
 * - Trading Halts (feature-2260): get_trading_halts (active NASDAQ/NYSE/AMEX halts)
 * - Calendar: get_earnings_calendar, get_economic_calendar, get_filing_calendar,
 *     get_lockup_expirations, get_post_earnings_movers, get_recent_material_filings,
 *     get_catalyst_calendar
 * - EDGAR Content (Signal8's SEC archive, `archiveFrom` → today): screen_sec_filings,
 *     screen_sec_filings_performance, search_sec_filings (incl. company filters),
 *     get_filing_documents, get_filing_structured, get_filing_document, get_filing_exhibits,
 *     get_exhibit_content, search_filing_text, lookup_accession_number
 * - Intelligence: get_counterparties, get_counsel, get_insiders, get_ownership, get_rofr_triggers,
 *     get_institutions, get_institution_detail, get_institution_holdings,
 *     get_banks, get_insider_transactions, get_insider_cluster_buys,
 *     get_institution_top_aum, get_institution_position_changes,
 *     get_counsel_cross_company, get_insider_cross_company,
 *     get_institution_activity, get_institution_filings, get_institution_derivatives,
 *     get_institution_portfolio_analytics, get_institutions_discovery
 * - Insider Positions: get_insider_positions, get_insider_positions_by_ticker
 * - Executive Trades: get_executive_trades (list + slug)
 * - Analyst: get_analyst_grades, get_price_target, get_analyst_coverage
 * - Compliance: get_compliance, get_recently_delisted (get_deficiencies, get_compliance_alerts, get_listing_classification are block-commented)
 * - Screener: screen_companies, get_screener_fields, get_premarket_scan_history
 * - Events/ATM/Splits: get_events, get_atm_activity, get_split_history
 * - ETF: get_etf_bundle
 * - Politicians: get_politicians, get_politician_detail, get_politician_transactions,
 *     get_politician_activity, get_politicians_most_active, get_politician_recent_trades,
 *     get_politician_late_filers, get_politician_committees, get_politician_sponsored_bills,
 *     get_politician_votes, get_politician_pnl, get_politicians_pnl_leaderboard,
 *     get_politician_roles, get_recent_congressional_votes, get_senate_trades_by_ticker,
 *     get_recently_sponsored_bills, get_trending_politicians,
 *     get_political_sector_rotation, get_cross_politician_donor_trade_overlap,
 *     get_politician_disclosures
 * - Cash Position: get_cash_position, get_cash_history, screen_must_raise,
 *     get_burn_rate_comparison, get_offerings_since_anchor, get_cash_runway_calendar
 * - Dilution (Signal8 Pro tier): get_dilution_coverage, get_dilution_coverage_list, get_dilution_risk,
 *     get_dilution_snapshot, get_dilution_instruments, get_baby_shelf_capacity,
 *     get_dilution_performance, get_dilution_history, get_financing_restrictions,
 *     get_expiring_restrictions (2026-12-26, behind api_financing_restrictions; bank / fund
 *     firms only since 2026-12-28), get_financing_offering_history (2026-12-28, same toggle)
 * - Underwriters (2026-11-17): get_underwriter_stats (firm stats for any key; the
 *     deal list and pipeline rows Signal8 Pro, decided by the backend route)
 * - Transactions (2026-12-01): get_stock_offerings (deal rows; delayed preview
 *     without Signal8 Pro, decided by the backend route), get_offering_statistics
 *     (catalog-wide and per-firm medians for any key)
 * - Intraday: get_intraday_bars, get_volume_profile, get_accumulation_snapshot
 * - Bulk data (2026-12-27): get_bulk_minute_bars (signed download URL, not the bars inline)
 * - Crypto derivatives (2026-12-27): get_crypto_derivatives_snapshot, get_crypto_funding,
 *     get_crypto_open_interest_history, get_crypto_perp_candles, get_stock_perp_snapshot, get_stock_perp_history
 * - Macro: get_eia_petroleum, get_commodity_alerts, get_macro_feed
 * - Donors (feature-199): get_politician_donors, get_politician_donor_summary,
 *     get_donor_aggregates, get_donor_trade_overlap
 * - Policy Events (feature-2175): get_policy_events, get_policy_trade_overlap,
 *     get_policy_trade_leaderboard
 * - Premarket/RVOL (feature-2300): get_rvol_history, get_live_rvol, get_premarket_scanner
 * - Social Calendar / reverse splits: get_upcoming_reverse_splits, get_recent_uplistings,
 *     get_reverse_split_lifecycle, get_reverse_splits_list, get_ended_reverse_splits,
 *     get_reverse_split_authority
 * - Streams (2026-11-28): get_stream_events (the real-time WebSocket's 24 h log, polled)
 * - Academy (signal8.ai/learn, KEYLESS — the only tools that work without an API
 *     key): search_learn_guides, get_learn_guide, define_term
 */

import { z } from 'zod/v4';
import { type McpServer } from '@modelcontextprotocol/server';
import { type Signal8ApiClient } from '../api-client.js';
import { SIGNAL8_BRAND, scrubUnexposedToolReferences, type McpBrand } from '../brand.js';
import { createProGate } from '../pro-gate.js';
import {
  SIGNAL8_PRO_COVERAGE_TOOL,
  signal8ProCoverage,
  signal8ProCoverageDescription,
} from './signal8-pro-catalog.js';
import { registerCompanyTools } from './companies.js';
import { registerCompanyDataTools } from './company-data.js';
import { registerShortHistoryTools } from './short-history.js';
import { registerFailsToDeliverTools } from './fails-to-deliver.js';
import { registerCryptoFearGreedTools } from './crypto-fear-greed.js';
import { registerMacroSeriesTools } from './macro-series.js';
import { registerCotTools } from './cot.js';
import { registerHaltHistoryTools } from './halt-history.js';
import { registerMarketTools } from './market.js';
import { registerCalendarTools } from './calendar.js';
// DISABLED: import { registerExtractionTools } from './extractions.js';
import { registerEdgarTools } from './edgar.js';
import { registerIntelligenceTools } from './intelligence.js';
import { registerComplianceTools } from './compliance.js';
import { registerSsrTools } from './ssr.js';
import { registerSsrHistoryTools } from './ssr-history.js';
import { registerScreenerTools } from './screener.js';
import { registerEventsAndAtmTools } from './events-atm.js';
import { registerEtfTools } from './etf.js';
import { registerPoliticianTools } from './politicians.js';
import { registerCashPositionTools } from './cash-position.js';
import { registerDilutionTools } from './dilution.js';
import { registerUnderwriterTools } from './underwriters.js';
import { registerTransactionsTools } from './transactions.js';
import { registerIntradayTools } from './intraday.js';
import { registerBulkBarsTools } from './bulk-bars.js';
import { registerCryptoDerivativesTools } from './crypto-derivatives.js';
// DISABLED: import { registerMacroTools } from './macro.js';
import { registerInsiderPositionsTools } from './insider-positions.js';
import { registerExecutiveTradesTools } from './executive-trades.js';
import { registerAnalystTools } from './analyst.js';
import { registerDonorTools } from './donors.js';
import { registerPolicyTools } from './policy.js';
import { registerFloorIntelligenceTools } from './floor-intelligence.js';
import { registerPremarketTools } from './premarket.js';
import { registerPremarketWatchlistTool } from './premarket-watchlist.js';
import { registerSocialCalendarTools } from './social-calendar.js';
import { registerLearnTools } from './learn.js';
import { registerStreamTools } from './streams.js';
import { registerListingTools } from './listings.js';
import { endTrialToolsEnabled, registerBillingTools } from './billing.js';
import { registerCryptoPaymentTools } from './crypto-payment.js';
import { octoToolsEnabled, registerOctoTools } from './octo.js';
import { registerTradeDraftTools } from './trade-draft.js';
import { withFreeTasterScope } from '../free-taster.js';
import {
  descriptionFor,
  hiddenToolsFor,
  neutralCommerceFor,
  neutralizeToolResult,
  neutralPlanMessage,
  type McpClientKind,
} from '../client-policy.js';

/**
 * Register the live Signal8 MCP tools on the server (every active
 * server.registerTool() call in the imported files minus the DISABLED_TOOLS set
 * below; the count is pinned by the integration test, see the file header).
 *
 * Each tool wraps a `/api/v1/` endpoint with:
 * - Zod input validation
 * - Descriptive metadata for LLM tool selection
 * - Standardized error handling via toolHandler wrapper
 *
 * @param server - McpServer instance to register tools on
 * @param client - Authenticated API client for backend calls
 * @param brand - Product brand (brand.ts). Signal8 (default) exposes every live
 *   tool. DilutionScan exposes only `DILUTIONSCAN_TOOLS` (the SAME
 *   implementations, filtered here) and wraps each handler in the Pro gate.
 */
/**
 * Generic output schema injected onto every tool (see registerAllTools).
 *
 * Tool responses vary (objects, arrays, scalars, null), but MCP requires both
 * the declared `outputSchema` and the returned `structuredContent` to be JSON
 * objects. So we wrap every response as `{ data: <result> }` — `toolHandler`
 * emits `structuredContent: { data }` on success, and this schema validates it.
 * `z.unknown()` accepts any payload, so no tool call can ever fail output
 * validation. Advertising an outputSchema per tool raises the Smithery quality
 * score; the wrapper avoids editing all 86 registration sites.
 */
const GENERIC_OUTPUT_SCHEMA = z.object({ data: z.unknown() });

/** Tools whose answer can come from a live external system. Keep this list honest: openWorldHint false is a claim to OpenAI's reviewers. */
// get_cash_history and get_dilution_history read data.sec.gov company-concept
// live on a cache miss (cash-position.ts, dilution-history-service.ts). OpenAI's
// scan flagged get_dilution_history for claiming false (2026-11-09).
const OPEN_WORLD_TOOLS: ReadonlySet<string> = new Set([
  'lookup_accession_number',
  'get_cash_history',
  'get_dilution_history',
  // An Octo answer can draw on web search as well as Signal8 data (2026-12-26).
  'get_octo_answer',
]);

export function registerAllTools(
  server: McpServer,
  client: Signal8ApiClient,
  brand: McpBrand = SIGNAL8_BRAND,
  clientKind: McpClientKind = 'other',
): void {
  // Per-client policy (client-policy.ts): tools hidden from this client are
  // never registered, so they are neither listed nor callable (a tools/call
  // for one is refused by the SDK as an unknown tool). ChatGPT results also
  // pass through the neutral-wording scrub.
  const hiddenForClient = hiddenToolsFor(clientKind);
  const neutral = neutralCommerceFor(clientKind);
  const neutralLine = brand.id === 'signal8'
    ? neutralPlanMessage()
    : neutralPlanMessage(brand.displayName.replace(/ MCP$/, ''), brand.upgradeUrl);
  // ---------------------------------------------------------------------------
  // Per-tool disables (QA 2026-06-16). Commented out until their data / upstream
  // issues are resolved. Re-enable by deleting the entry. Done centrally (not by
  // gutting each register fn) because these 6 share files with kept tools.
  //   - get_executive_trades: BUG — amountMax truncates thousands ($50,000→50),
  //     corrupting amountMax/amountMidpoint/buy-sell totals. ROOT CAUSE IS
  //     UPSTREAM ai-api's OGE 278-T amount parser (the proxy passes the value
  //     through unmodified; formatAmountRange here is correct). FIX BELONGS IN
  //     ai-api, NOT this repo.
  //   - get_politician_sponsored_bills: hits Congress.gov live; errors when the
  //     key is unset / egress-blocked (e.g. staging).
  //   - get_trending_politicians, get_*_donor_trade_overlap, get_bill_impact,
  //     get_politician_upcoming_bills: depend on data pipelines (surge precompute,
  //     donor↔trade overlap, floor calendar) that currently yield no rows.
  // ---------------------------------------------------------------------------
  const DISABLED_TOOLS = new Set<string>([
    'get_executive_trades',
    'get_politician_sponsored_bills',
    'get_trending_politicians',
    'get_cross_politician_donor_trade_overlap',
    'get_donor_trade_overlap',
    'get_bill_impact',
    'get_politician_upcoming_bills',
  ]);
  const allowed = brand.toolAllowlist ? new Set<string>(brand.toolAllowlist) : null;
  const proGate = brand.requirePro ? createProGate(client, brand, Date.now, clientKind) : null;
  const originalRegisterTool = server.registerTool.bind(server) as (
    name: string,
    ...rest: unknown[]
  ) => unknown;
  (server as { registerTool: (name: string, ...rest: unknown[]) => unknown }).registerTool = (
    name: string,
    ...rest: unknown[]
  ): unknown => {
    if (DISABLED_TOOLS.has(name)) return undefined;
    if (hiddenForClient.has(name)) return undefined;
    // Brand allowlist (DilutionScan exposes a curated subset). Selection only:
    // the tool's implementation is the Signal8 one, untouched.
    if (allowed && !allowed.has(name)) return undefined;
    // Inject the generic outputSchema into the tool config (rest[0]) unless the
    // tool already declares one, so every exposed tool advertises an output
    // schema without touching 86 registration sites.
    const [config, ...others] = rest;
    // Curated brands: a description must not point at a tool this brand does
    // not register (see scrubUnexposedToolReferences). Since 2026-11-05 no
    // description names another tool at all (description-policy.test.ts), so
    // this is a backstop; cross-tool workflow lives in the brand instructions.
    if (allowed && config && typeof config === 'object') {
      const c = config as Record<string, unknown>;
      if (typeof c.description === 'string') {
        c.description = scrubUnexposedToolReferences(c.description, allowed);
      }
    }
    // Mirror the tool's display title into annotations.title. The MCP spec
    // reads a display name from either place, but the Claude connector
    // directory checks annotations.title and flagged every tool without it
    // (2026-11-04). One place here instead of ~110 registration sites.
    if (config && typeof config === 'object') {
      const c = config as { title?: unknown; annotations?: Record<string, unknown> };
      if (typeof c.title === 'string' && c.title.length > 0) {
        c.annotations = { ...(c.annotations ?? {}) };
        if (typeof c.annotations.title !== 'string') c.annotations.title = c.title;
      }
    }
    // OpenAI's plugin portal requires all three behaviour hints on every tool.
    // The MCP defaults are the WRONG way round for us (openWorldHint defaults
    // to true), so state them: every tool here is a read of Signal8's own
    // closed data service. Only a read-only tool is touched; a tool that ever
    // declares readOnlyHint false must set its own hints.
    if (config && typeof config === 'object') {
      const c = config as { annotations?: Record<string, unknown> };
      if (c.annotations?.readOnlyHint === true) {
        if (typeof c.annotations.destructiveHint !== 'boolean') c.annotations.destructiveHint = false;
        // A tool that can reach a system we do not control is open-world.
        // OpenAI's scan flagged lookup_accession_number: when a filing is not
        // in Signal8's archive it answers from SEC EDGAR live.
        if (typeof c.annotations.openWorldHint !== 'boolean') c.annotations.openWorldHint = OPEN_WORLD_TOOLS.has(name);
      }
    }
    if (neutral && config && typeof config === 'object') {
      const c = config as Record<string, unknown>;
      if (typeof c.description === 'string') c.description = descriptionFor(clientKind, name, c.description);
    }
    if (config && typeof config === 'object' && !('outputSchema' in config)) {
      (config as Record<string, unknown>).outputSchema = GENERIC_OUTPUT_SCHEMA;
    }
    // Pro gate (requirePro brands): the handler is the LAST argument. Check the
    // entitlement before it runs and answer with the denial instead. A denial
    // carries `isError` and no structuredContent, so the output schema does
    // not apply to it.
    if (proGate) {
      const handler = others[others.length - 1];
      if (typeof handler === 'function') {
        const gate = proGate;
        others[others.length - 1] = async (...args: unknown[]): Promise<unknown> => {
          const denied = await gate();
          if (denied) return denied;
          return (handler as (...a: unknown[]) => unknown)(...args);
        };
      }
    }
    // Free taster (backend toggle `mcp_free_taster`): run every handler in a
    // scope that collects the backend's free-calls headers and appends
    // "Free Signal8 calls left today: N of 10" to a successful result. A Pro
    // account's responses carry no header, so its results are unchanged.
    {
      const handler = others[others.length - 1];
      if (typeof handler === 'function') {
        others[others.length - 1] = (...args: unknown[]): Promise<unknown> =>
          withFreeTasterScope(() => (handler as (...a: unknown[]) => unknown)(...args), { neutral });
      }
    }
    // Neutral-wording clients (ChatGPT, Claude, Gemini, Perplexity): outermost, so nothing a handler, the Pro gate or the backend
    // says reaches it with a price, an upgrade prompt or a checkout link.
    if (neutral) {
      const handler = others[others.length - 1];
      if (typeof handler === 'function') {
        others[others.length - 1] = async (...args: unknown[]): Promise<unknown> =>
          neutralizeToolResult(await (handler as (...a: unknown[]) => unknown)(...args), neutralLine);
      }
    }
    return originalRegisterTool(name, config, ...others);
  };

  registerCompanyTools(server, client);       // search_companies, get_company_bundle, get_company_profile
  registerCompanyDataTools(server, client);   // Phase 2: 14 company data tools (incl. get_ipo_lockup)
  registerShortHistoryTools(server, client);  // get_short_interest_history, get_short_volume_history (2026-12-27, api_short_history)
  registerFailsToDeliverTools(server, client); // get_fails_to_deliver, get_fails_to_deliver_leaders (2026-12-27, api_fails_to_deliver)
  registerCryptoFearGreedTools(server, client); // get_crypto_fear_greed (2026-12-27, api_crypto_fear_greed)
  registerMacroSeriesTools(server, client);   // list_macro_series, get_macro_series (2026-12-28, api_macro_series)
  registerCotTools(server, client);           // get_cot_positions, get_cot_markets (2026-12-28, api_cot)
  registerHaltHistoryTools(server, client);   // get_halt_history (2026-12-28, api_halt_history)
  registerMarketTools(server, client);        // cross-ticker market tools: get_top_movers, get_market_breadth, get_market_regime_history, get_trading_halts (batch/snapshot/top-performers block-commented behind rights review)
  registerCalendarTools(server, client);      // 6 calendar / material-filing tools (incl. get_catalyst_calendar)
  // DISABLED: AI extractions feature deprecated — get_extractions, get_filing_extractions, get_extraction_dashboard, get_extraction_by_type
  // registerExtractionTools(server, client);
  registerEdgarTools(server, client);          // 10 EDGAR archive tools (screen, performance, search, documents, structured, document, exhibits, exhibit, text search, accession)
  registerIntelligenceTools(server, client);  // 15 intelligence tools (Phase 1 + 3 + 4 cross-company)
  registerSsrTools(server, client);           // get_ssr_list (SEC Rule 201 short sale restriction list, 2026-11-26)
  registerSsrHistoryTools(server, client);    // get_ssr_history (Rule 201 history, 2026-12-28, api_ssr_history)
  registerComplianceTools(server, client);    // get_compliance, get_recently_delisted (get_deficiencies, get_compliance_alerts, get_listing_classification are block-commented)
  registerScreenerTools(server, client);      // screen_companies, get_premarket_scan_history (feature-2300)
  registerEventsAndAtmTools(server, client);  // get_events, get_atm_activity, get_split_history, get_split_performance
  registerEtfTools(server, client);           // get_etf_bundle
  registerPoliticianTools(server, client);   // 20 politician trading tools (STOCK Act + committees + bills + votes + P&L + discovery)
  registerCashPositionTools(server, client); // 6 cash position & runway tools
  registerDilutionTools(server, client);     // 7 dilution tools (Signal8 Pro tier): coverage, risk, snapshot, instruments, ib6, performance, history
  registerUnderwriterTools(server, client);  // get_underwriter_stats (2026-11-17): firm stats free, deal list + pipeline rows Signal8 Pro (route-enforced)
  registerTransactionsTools(server, client);  // get_stock_offerings, get_offering_statistics (2026-12-01): transactions catalog; delayed preview without Pro (route-enforced), aggregates for every key
  registerIntradayTools(server, client);    // 3 intraday analysis tools (bars, volume profile, accumulation)
  registerBulkBarsTools(server, client);    // get_bulk_minute_bars (2026-12-27): signed download link for many symbols of bars; backend kill switch api_bulk_bars (default ON)
  registerCryptoDerivativesTools(server, client); // 6 crypto / 24/7 perp tools (2026-12-27); backend toggle api_crypto_derivatives (fail-closed)
  // DISABLED: macro feeds are dormant upstream (ai-api serves no eia-petroleum/commodity-price items) — get_eia_petroleum, get_commodity_alerts, get_macro_feed
  // registerMacroTools(server, client);
  registerInsiderPositionsTools(server, client); // 2 insider-position tools (by CIK + by ticker)
  registerExecutiveTradesTools(server, client);  // 1 executive-branch trades tool (list + slug)
  registerAnalystTools(server, client);          // 3 analyst tools (grades, price target, coverage)
  registerDonorTools(server, client);            // 4 campaign-donor tools (feature-199): per-politician list + summary + market-wide aggregate + donor-trade overlap
  registerPolicyTools(server, client);           // 3 policy-event overlap tools (feature-2175): EO list + per-politician overlap + leaderboard
  registerFloorIntelligenceTools(server, client); // 3 floor-intelligence tools: legislative catalyst calendar + bill impact + per-politician upcoming bills
  registerPremarketTools(server, client);        // 3 premarket/RVOL tools (feature-2300): get_rvol_history, get_live_rvol, get_premarket_scanner
  registerPremarketWatchlistTool(server, client); // get_premarket_watchlist (2026-12-24): scanner + dilution overhang/risk + reverse split + compliance in one call
  registerSocialCalendarTools(server, client);   // 6 social-calendar / reverse-split tools: get_upcoming_reverse_splits, get_recent_uplistings, get_reverse_split_lifecycle, get_reverse_splits_list, get_ended_reverse_splits, get_reverse_split_authority
  registerLearnTools(server, client);            // 3 Academy tools (keyless): search_learn_guides, get_learn_guide, define_term
  registerCryptoPaymentTools(server, client);  // create_pro_crypto_payment (NOT read-only), get_crypto_payment_status (2026-12-26): pay for Signal8 Pro in crypto; backend toggle crypto_payments
  registerListingTools(server, client);          // get_listing_universe, get_listing_status (2026-12-27): point-in-time universe incl. delisted/renamed; backend toggle listing_universe_api
  registerStreamTools(server, client);           // get_stream_events (2026-11-28): poll the real-time WebSocket's 24 h log (filings, press releases, analyses)
  if (brand.id === 'signal8') registerTradeDraftTools(server, client); // draft_order (NOT read-only, never places; 2026-12-26): a brokerage order DRAFT + Signal8 confirm link; backend toggle mcp_trade_drafts
  // end_trial_preview + end_trial_confirm (2026-12-26): dark unless
  // SIGNAL8_MCP_END_TRIAL_TOOLS=true, so the default tool list, catalog and
  // pinned count are unchanged. The backend route has its own fail-closed
  // toggle (`mcp_end_trial_tool`). Signal8 brand only: no brand allowlist names them.
  if (brand.id === 'signal8' && endTrialToolsEnabled()) registerBillingTools(server, client);
  // ask_octo + get_octo_answer (2026-12-26): ask Octo, metered by the same
  // allowance as the app. Listed by default (SIGNAL8_MCP_OCTO_TOOLS=false hides
  // them); the backend routes need the fail-closed toggle `mcp_octo_ask`.
  // Signal8 brand only (tools/octo.ts).
  if (brand.id === 'signal8' && octoToolsEnabled()) registerOctoTools(server, client);

  // Curated brands only: the Signal8 Pro cross-sell (signal8-pro-catalog.ts).
  // Registered through the ORIGINAL registerTool on purpose: it is not a Signal8
  // catalogue tool (so no brand allowlist entry) and it must NOT sit behind the
  // brand's Pro gate, because it is the upgrade path a free account reads.
  if (brand.toolAllowlist && !hiddenForClient.has(SIGNAL8_PRO_COVERAGE_TOOL)) {
    const payload = signal8ProCoverage(brand);
    originalRegisterTool(
      SIGNAL8_PRO_COVERAGE_TOOL,
      {
        title: 'Signal8 Pro Coverage',
        description: signal8ProCoverageDescription(brand),
        inputSchema: z.object({}),
        outputSchema: GENERIC_OUTPUT_SCHEMA,
        annotations: {
          title: 'Signal8 Pro Coverage',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async () => ({
        content: [{ type: 'text', text: JSON.stringify(payload) }],
        structuredContent: { data: payload },
      }),
    );
  }
}
