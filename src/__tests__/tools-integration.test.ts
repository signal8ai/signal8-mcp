/**
 * MCP Server Integration Tests
 *
 * Verifies that all tools in EXPECTED_TOOLS, 4 prompts, and 5 resources are registered
 * correctly with proper metadata, annotations, and handler behavior.
 */

import { describe, it, expect, beforeAll, vi } from 'vitest';
import { toolInputJsonSchema } from '../json-schema.js';
import { registerAllTools } from '../tools/index.js';
import { registerAllResources } from '../resources/index.js';
import { registerAllPrompts } from '../prompts/index.js';
import { CapturingServer, createMockClient, type CapturedTool } from './helpers.js';

/* ── Expected registrations ───────────────────────────────────────── */

// Authoritative set of tools registered at runtime (108). Derived by running
// registerAllTools() and confirmed byte-for-byte against the live
// mcp.signal8.ai tools/list. Keep sorted; the count + "no unexpected tools"
// assertions below guard drift.
const EXPECTED_TOOLS = [
  'ask_octo',
  'create_pro_crypto_payment',
  'define_term',
  'draft_order',
  'get_accumulation_snapshot',
  'get_analyst_consensus',
  'get_analyst_coverage',
  'get_analyst_estimates',
  'get_analyst_grades',
  'get_baby_shelf_capacity',
  'get_borrow_history',
  'get_cash_history',
  'get_cash_position',
  'get_cash_runway_calendar',
  'get_catalyst_calendar',
  'get_clinical_trials',
  'get_company_profile',
  'get_compliance',
  'get_cot_markets',
  'get_cot_positions',
  'get_crypto_payment_status',
  'get_delisting_determinations',
  'get_dilution_coverage',
  'get_dilution_coverage_list',
  'get_dilution_history',
  'get_dilution_instruments',
  'get_dilution_performance',
  'get_dilution_risk',
  'get_dilution_snapshot',
  'get_distress_watch',
  'get_domicile_history',
  'get_domicile_moves',
  'get_donor_aggregates',
  'get_earnings',
  'get_earnings_calendar',
  'get_economic_calendar',
  'get_ended_reverse_splits',
  'get_etf_bundle',
  'get_executives',
  'get_exhibit_content',
  'get_expiring_restrictions',
  'get_filing_calendar',
  'get_filing_document',
  'get_filing_documents',
  'get_filing_exhibits',
  'get_filing_structured',
  'get_financials',
  'get_financing_offering_history',
  'get_financing_restrictions',
  'get_float',
  'get_float_history',
  'get_halt_history',
  'get_historical_prices',
  'get_insider_cluster_buys',
  'get_insider_cross_company',
  'get_insider_positions',
  'get_insider_positions_by_ticker',
  'get_insider_transactions',
  'get_insiders',
  'get_institution_activity',
  'get_institution_derivatives',
  'get_institution_detail',
  'get_institution_filings',
  'get_institution_holdings',
  'get_institution_portfolio_analytics',
  'get_institution_position_changes',
  'get_institution_top_aum',
  'get_institutions',
  'get_institutions_leaderboards',
  'get_intraday_bars',
  'get_bulk_minute_bars',
  'get_crypto_derivatives_snapshot',
  'get_crypto_funding',
  'get_crypto_open_interest_history',
  'get_crypto_perp_candles',
  'get_stock_perp_snapshot',
  'get_stock_perp_history',
  'get_ipo_lockup',
  'get_learn_guide',
  'get_legislative_calendar',
  'get_listing_events',
  'get_listing_notices',
  'get_live_rvol',
  'get_macro_series',
  'get_market_breadth',
  'get_market_metrics',
  'get_market_news',
  'get_market_regime_history',
  'get_news',
  'get_octo_answer',
  'get_offering_statistics',
  'get_offshore_domicile_moves',
  'get_ownership',
  'get_pending_suspension_list',
  'get_policy_events',
  'get_policy_trade_leaderboard',
  'get_policy_trade_overlap',
  'get_political_sector_rotation',
  'get_politician_activity',
  'get_politician_committees',
  'get_politician_detail',
  'get_politician_disclosures',
  'get_politician_donor_summary',
  'get_politician_donors',
  'get_politician_late_filers',
  'get_politician_pnl',
  'get_politician_recent_trades',
  'get_politician_roles',
  'get_politician_scorecard',
  'get_politician_transactions',
  'get_politician_votes',
  'get_politicians',
  'get_politicians_most_active',
  'get_politicians_pnl_leaderboard',
  'get_post_earnings_movers',
  'get_premarket_scan_history',
  'get_premarket_scanner',
  'get_premarket_watchlist',
  'get_price_target',
  'get_quote',
  'get_recent_congressional_votes',
  'get_recent_material_filings',
  'get_recent_uplistings',
  'get_recently_delisted',
  'get_recently_sponsored_bills',
  'get_reverse_split_authority',
  'get_reverse_split_lifecycle',
  'get_reverse_splits_list',
  'get_rvol_history',
  'get_senate_trades_by_ticker',
  'get_short_interest',
  'get_short_interest_history',
  'get_short_volume_history',
  'get_fails_to_deliver',
  'get_fails_to_deliver_leaders',
  'get_crypto_fear_greed',
  'get_split_history',
  'get_split_performance',
  'get_ssr_history',
  'get_ssr_list',
  'get_listing_universe',
  'get_listing_status',
  'get_stock_offerings',
  'get_stock_price_change',
  'get_stream_events',
  'get_top_movers',
  'get_trading_halts',
  'get_underwriter_stats',
  'get_upcoming_reverse_splits',
  'get_volume_profile',
  'list_macro_series',
  'lookup_accession_number',
  'screen_companies',
  'screen_listing_risk',
  'screen_must_raise',
  'screen_sec_filings',
  'screen_sec_filings_performance',
  'search_clinical_trials',
  'search_companies',
  'search_filing_text',
  'search_institutions',
  'search_learn_guides',
  'search_sec_filings',
] as const;

const EXPECTED_PROMPTS = [
  'company_due_diligence',
  'screening_workflow',
  'institutional_analysis',
  'explain_dilution',
] as const;

const EXPECTED_RESOURCES = [
  'company-profile',
  'extraction-types',
  'learn-index',
  'learn-guide',
  'learn-glossary-term',
] as const;

/* ── Test setup ───────────────────────────────────────────────────── */

let server: CapturingServer;
let toolMap: Map<string, CapturedTool>;

beforeAll(() => {
  server = new CapturingServer();
  const client = createMockClient();

  // Register everything on the capturing server
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s = server as any;
  registerAllTools(s, client);
  registerAllResources(s, client);
  registerAllPrompts(s, client);

  // Build tool lookup for individual assertions
  toolMap = new Map(server.tools.map((t) => [t.name, t]));
});

/* ── Tool registration ────────────────────────────────────────────── */

describe('tool registration', () => {
  it('registers exactly 163 tools', () => {
    // 135 + create_pro_crypto_payment + get_crypto_payment_status (2026-12-26)
    // + draft_order (2026-12-26) + ask_octo + get_octo_answer (2026-12-26)
    // + get_financing_restrictions + get_expiring_restrictions (2026-12-26)
    // + get_short_interest_history + get_short_volume_history
    // + get_listing_universe + get_listing_status + get_bulk_minute_bars (2026-12-27).
    // + get_fails_to_deliver, get_fails_to_deliver_leaders, get_crypto_fear_greed,
    // list_macro_series, get_macro_series, get_cot_positions, get_cot_markets and 6 crypto
    // derivatives / stock perp tools (2026-12-28).
    // + get_financing_offering_history (2026-12-28).
    // + get_ssr_history, get_halt_history (2026-12-28).
    expect(server.tools).toHaveLength(163);
  });

  it.each(EXPECTED_TOOLS)('registers tool: %s', (name) => {
    expect(toolMap.has(name)).toBe(true);
  });

  it('has no unexpected tools', () => {
    const expected = new Set<string>(EXPECTED_TOOLS);
    const unexpected = server.tools
      .map((t) => t.name)
      .filter((n) => !expected.has(n));
    expect(unexpected).toEqual([]);
  });

  it('all tools have readOnlyHint: true annotation, except the crypto payment creator, draft_order and ask_octo', () => {
    // create_pro_crypto_payment creates an order and a deposit address,
    // draft_order stores an order draft (never places one), and ask_octo starts
    // a metered research run and saves a chat: the three tools that state
    // readOnlyHint false (2026-12-26).
    const WRITE = new Set(['create_pro_crypto_payment', 'draft_order', 'ask_octo']);
    const missing = server.tools
      .filter((t) => !WRITE.has(t.name) && t.config.annotations?.readOnlyHint !== true)
      .map((t) => t.name);
    expect(missing).toEqual([]);
  });

  it('all tools have a title', () => {
    const missing = server.tools
      .filter((t) => !t.config.title || typeof t.config.title !== 'string')
      .map((t) => t.name);
    expect(missing).toEqual([]);
  });

  it('all tools have a description', () => {
    const missing = server.tools
      .filter(
        (t) => !t.config.description || typeof t.config.description !== 'string',
      )
      .map((t) => t.name);
    expect(missing).toEqual([]);
  });

  it('all tools have an inputSchema', () => {
    const missing = server.tools
      .filter((t) => !t.config.inputSchema)
      .map((t) => t.name);
    expect(missing).toEqual([]);
  });

  // The v2 SDK still accepts a raw zod shape but deprecates it, and the
  // catalog generator / json-schema.ts need a real schema object.
  it('every inputSchema is a schema object, not a raw shape', () => {
    const raw = server.tools
      .filter((t) => !(t.config.inputSchema as { '~standard'?: { jsonSchema?: unknown } })?.['~standard']?.jsonSchema)
      .map((t) => t.name);
    expect(raw).toEqual([]);
  });

  it('all tool names use snake_case', () => {
    const nonSnake = server.tools
      .map((t) => t.name)
      .filter((n) => n !== n.toLowerCase() || n.includes('-'));
    expect(nonSnake).toEqual([]);
  });
});

/* ── Schema richness (Smithery quality score) ─────────────────────── */

describe('schema richness', () => {
  // Gap 1 — param descriptions must reach the emitted JSON Schema.
  // History: under the v1 SDK, zod v4 `.describe()` text vanished on prod
  // because the SDK converted schemas with a DIFFERENT zod copy (descriptions
  // live in a per-instance registry), so the tools sat on zod/v3. The v2 SDK
  // converts each schema through its OWN `~standard.jsonSchema` (zod >= 4.2),
  // so descriptions survive any copy split. These tests guard a .describe()
  // removal and a zod below 4.2 (no `~standard.jsonSchema` → helper throws).
  // The cross-instance condition itself is covered by the dual-era HTTP test
  // only when the SDK's zod is a separate copy; the post-deploy curl is the proof.
  it('Gap 1: param descriptions are set on the zod 4 schema', () => {
    const tool = toolMap.get('search_companies')!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const shape = (tool.config.inputSchema as any).shape;
    expect(shape.query?.description).toMatch(/Search query/);
  });

  it('Gap 1: param descriptions are emitted into the JSON Schema', () => {
    const tool = toolMap.get('search_companies')!;
    const obj = tool.config.inputSchema;
    const json = toolInputJsonSchema(obj) as any;
    expect(json.properties.query.description).toMatch(/Search query/);
  });

  // task-2320 — the new suppressed-cohort param must reach the JSON Schema too.
  // It is the only way an agent learns the escape hatch exists, so a silent
  // `.describe()` loss here makes the whole feature undiscoverable.
  it('get_premarket_scan_history exposes a DESCRIBED includeNoHistory param', () => {
    const tool = toolMap.get('get_premarket_scan_history')!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const shape = (tool.config.inputSchema as any).shape;
    expect(shape.includeNoHistory).toBeDefined();
    expect(shape.includeNoHistory?.description).toMatch(/no-history/);

    const obj = tool.config.inputSchema;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = toolInputJsonSchema(obj) as any;
    expect(json.properties.includeNoHistory.type).toBe('boolean');
    expect(json.properties.includeNoHistory.description).toMatch(/no-cutoff-history/);
    // It must stay OPTIONAL — a required flag would break every existing caller.
    expect(json.required ?? []).not.toContain('includeNoHistory');
  });

  it('get_rvol_history documents baselineState/advRatio in its description', () => {
    const tool = toolMap.get('get_rvol_history')!;
    expect(tool.config.description).toMatch(/baselineState/);
    expect(tool.config.description).toMatch(/advRatio/);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const shape = (tool.config.inputSchema as any).shape;
    expect(Object.keys(shape).sort()).toEqual([
      'asOfTime',
      'baselineDays',
      'days',
      'session',
      'ticker',
    ]);
  });

  // The configurable RVOL baseline window: its `.describe()` text must reach
  // the emitted JSON schema on BOTH tools, or the parameter reaches the model
  // undocumented.
  it.each(['get_rvol_history', 'get_premarket_scan_history'])(
    '%s exposes an OPTIONAL, clamped, DESCRIBED baselineDays',
    (toolName) => {
      const tool = toolMap.get(toolName)!;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const shape = (tool.config.inputSchema as any).shape;
      expect(shape).toHaveProperty('baselineDays');

      const obj = tool.config.inputSchema;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const json = toolInputJsonSchema(obj) as any;
      const prop = json.properties.baselineDays as Record<string, unknown>;
      // Descriptions survive …
      expect(String(prop.description)).toMatch(/baseline/i);
      expect(String(prop.description)).toMatch(/90/);
      // … and the documented bounds match the backend clamp.
      expect(prop.type).toBe('integer');
      expect(prop.minimum).toBe(20);
      expect(prop.maximum).toBe(250);
      // Optional — a required window would break every existing caller.
      expect(json.required ?? []).not.toContain('baselineDays');
    },
  );

  // Gap 2 — every exposed tool advertises an outputSchema (injected generically
  // in registerAllTools). Smithery credits output-schema presence per tool.
  it('Gap 2: every tool declares an outputSchema', () => {
    const missing = server.tools
      .filter((t) => !t.config.outputSchema)
      .map((t) => t.name);
    expect(missing).toEqual([]);
  });
});

/* ── Prompt registration ──────────────────────────────────────────── */

describe('prompt registration', () => {
  it('registers exactly 4 prompts', () => {
    expect(server.prompts).toHaveLength(4);
  });

  it.each(EXPECTED_PROMPTS)('registers prompt: %s', (name) => {
    const found = server.prompts.some((p) => p.name === name);
    expect(found).toBe(true);
  });

  it('all prompts have a title', () => {
    const missing = server.prompts
      .filter((p) => !p.config.title || typeof p.config.title !== 'string')
      .map((p) => p.name);
    expect(missing).toEqual([]);
  });

  it('all prompts have a description', () => {
    const missing = server.prompts
      .filter(
        (p) =>
          !p.config.description || typeof p.config.description !== 'string',
      )
      .map((p) => p.name);
    expect(missing).toEqual([]);
  });
});

/* ── Resource registration ────────────────────────────────────────── */

describe('resource registration', () => {
  it('registers exactly 5 resources', () => {
    expect(server.resources).toHaveLength(5);
  });

  it.each(EXPECTED_RESOURCES)('registers resource: %s', (name) => {
    const found = server.resources.some((r) => r.name === name);
    expect(found).toBe(true);
  });
});

/* ── Tool handler execution ───────────────────────────────────────── */

describe('tool handler execution', () => {
  it('returns formatted JSON content on success', async () => {
    const mockData = { ticker: 'AAPL', name: 'Apple Inc.' };

    // Stub global fetch for the handler invocation
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockData),
      }),
    );

    const tool = toolMap.get('get_company_profile');
    expect(tool).toBeDefined();

    const result = await tool!.handler({ ticker: 'AAPL' });

    expect(result).toHaveProperty('content');
    expect(result.content).toHaveLength(1);
    expect(result.content[0].type).toBe('text');

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed).toEqual(mockData);
    expect(result.isError).toBeUndefined();
    // Gap 2: success results carry structuredContent wrapping the data as { data }
    expect(result.structuredContent).toEqual({ data: mockData });

    vi.unstubAllGlobals();
  });

  it('returns isError: true on API error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: () =>
          Promise.resolve({
            error: { code: 'NOT_FOUND', message: 'Company not found' },
          }),
      }),
    );

    const tool = toolMap.get('search_companies');
    expect(tool).toBeDefined();

    const result = await tool!.handler({ query: 'ZZZZ' });

    expect(result.isError).toBe(true);
    expect(result.content).toHaveLength(1);

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.code).toBe('NOT_FOUND');
    expect(parsed.error).toBe('Company not found');

    vi.unstubAllGlobals();
  });

  it('handles network/parse errors gracefully', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: () => Promise.reject(new Error('invalid json')),
      }),
    );

    const tool = toolMap.get('get_quote');
    expect(tool).toBeDefined();

    const result = await tool!.handler({ ticker: 'AAPL' });

    expect(result.isError).toBe(true);
    expect(result.content).toHaveLength(1);

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.code).toBeDefined();

    vi.unstubAllGlobals();
  });
});
