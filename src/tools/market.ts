/**
 * Market Data MCP Tools
 *
 * Cross-ticker market tools wrapping the v1 public market routes:
 *   - get_quotes_batch         POST /market/quotes
 *   - get_quotes_universe      GET  /market/quotes/universe/:universe
 *   - get_index_snapshot       POST /market/quotes  (10 major index ETFs)
 *   - get_sector_etf_snapshot  GET  /market/sector-snapshot
 *   - get_top_movers           GET  /market/movers/{direction}
 *   - get_market_breadth       GET  /market/breadth?universe=...
 *   - get_market_regime_history GET /market/regime/history?score=&from=&to=
 *   - get_top_performers      GET  /market/top-performers/:universe
 *   - get_trading_halts        GET  /trading-halts   (task-2286, feature-2260)
 *
 * The single-ticker `get_quote` tool lives in `company-data.ts` (it wraps
 * `/companies/:ticker/quote`) — do not re-register it here.
 *
 * NOTE: `Signal8ApiClient.baseUrl` already includes `/api/v1/public`, so
 * paths here are relative (e.g. `/market/...`, NOT `/public/market/...`).
 */

import { z } from 'zod/v3';
import { type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';
import { LONG_RUNNING_HALT_DAYS, shapeTradingHalts } from './output-shaping.js';

/**
 * Major market index ETFs returned by get_index_snapshot.
 * Covers US equities (SPY, QQQ, DIA, IWM, VTI), volatility (VXX),
 * bonds (TLT), gold (GLD), oil (USO), and China (FXI).
 */
// DISABLED with get_index_snapshot (licensing review 2026-06-13):
// const INDEX_ETFS = ['SPY', 'QQQ', 'DIA', 'IWM', 'VTI', 'VXX', 'TLT', 'GLD', 'USO', 'FXI'];

/**
 * Register the active cross-ticker market tools on the MCP server.
 *
 * Currently active: get_top_movers, get_market_breadth, get_market_regime_history,
 * get_trading_halts.
 * The batch/universe/snapshot/top-performers tools remain block-commented out
 * behind the 2026-06-13 market-data licensing review.
 */
export function registerMarketTools(server: McpServer, client: Signal8ApiClient): void {
  // DISABLED (licensing review 2026-06-13): vendor batch-quote (market data) — pending a data
  // licensing review.
  /*
  // ── Batch quotes ─────────────────────────────────────────────
  server.registerTool(
    'get_quotes_batch',
    {
      title: 'Get Quotes (Batch)',
      description:
        'Get current stock quotes for multiple tickers in a single request. Use when ' +
        'you need real-time prices for a basket of stocks (watchlist, portfolio, peer set). ' +
        'For a single ticker prefer get_quote.',
      inputSchema: z.object({
        tickers: z
          .array(z.string().min(1))
          .min(1)
          .max(200)
          .describe('Array of ticker symbols (1–200, e.g. ["AAPL","MSFT","NVDA"])'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ tickers }) =>
      toolHandler(() => client.post('/market/quotes', { tickers })),
  );

  // ── Universe quotes ──────────────────────────────────────────
  server.registerTool(
    'get_quotes_universe',
    {
      title: 'Get Quotes for Index Universe',
      description:
        'Get current quotes for an entire index universe (S&P 500, Nasdaq 100, or ' +
        'Dow 30). Returns one row per constituent.',
      inputSchema: z.object({
        universe: z
          .enum(['sp500', 'ndx', 'dji'])
          .describe('Index universe: sp500 (S&P 500), ndx (Nasdaq 100), dji (Dow 30)'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ universe }) =>
      toolHandler(() =>
        client.get(`/market/quotes/universe/${encodeURIComponent(universe)}`),
      ),
  );
  */

  // DISABLED (licensing review 2026-06-13): both call a market-data endpoint
  // (/market/quotes, /market/sector-snapshot) which we don't own. Gated until
  // re-pointed to our own snapshots (see TODO in QA-AUDIT-TRACKER.md).
  /*
  // ── Index snapshot ───────────────────────────────────────────
  server.registerTool(
    'get_index_snapshot',
    {
      title: 'Get Market Snapshot',
      description:
        'Get a snapshot of major market tickers with current price, day change, and ' +
        'percent change. Use for "how is the market doing" / index-level checks. ' +
        'Returns quotes for: ' + INDEX_ETFS.join(', ') + '.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => toolHandler(() => client.post('/market/quotes', { tickers: INDEX_ETFS })),
  );

  // ── Sector ETF snapshot ──────────────────────────────────────
  server.registerTool(
    'get_sector_etf_snapshot',
    {
      title: 'Get Sector ETF Snapshot',
      description:
        'Get a snapshot of the 11 SPDR sector ETFs (XLK, XLF, XLV, XLY, XLP, XLE, XLI, ' +
        'XLB, XLRE, XLU, XLC) with current price, day change, and percent change. Use ' +
        'for sector-rotation analysis.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => toolHandler(() => client.get('/market/sector-snapshot')),
  );
  */

  // ── Top movers ───────────────────────────────────────────────
  server.registerTool(
    'get_top_movers',
    {
      title: 'Get Top Market Movers',
      description:
        'Top stock movers: gainers (largest % up), losers (largest % down), or active ' +
        '(highest volume). Optional session window (overnight / premarket / regular / afterhours; ' +
        'not supported for active). When session is omitted it follows the clock: the overnight ' +
        'board while the overnight session trades (9:00 PM to 4:00 AM ET), otherwise regular. A ' +
        'regular board read outside a trading day is the last completed session, returned with ' +
        'asOf (that date) and stale=true: it is that date\'s board, not the current move. An optional date (YYYY-MM-DD) returns a ' +
        "past trade date's gainers/losers on a historical daily close-to-close basis " +
        '(computed from split-adjusted daily bars, not intraday); session is rejected ' +
        'when date is set, date is not supported for direction=active, and a non-trade ' +
        'date (weekend/holiday) returns an empty list (not an error). Penny-stock ' +
        'artifacts are filtered by default; includePennyStocks=true includes sub-$1 movers.',
      inputSchema: z.object({
        direction: z
          .enum(['gainers', 'losers', 'active'])
          .describe('Mover direction: gainers, losers, or active (volume)'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Optional max rows (1–100). Backend default applied when omitted.'),
        session: z
          .enum(['overnight', 'premarket', 'regular', 'afterhours'])
          .optional()
          .describe(
            'Session window: overnight (9:00 PM to 4:00 AM ET, Sunday to Thursday nights; the ' +
              'session belongs to the trade date it ends on, and change is measured against the ' +
              'previous trade date\'s regular-session close, the same basis as premarket), ' +
              'premarket (4:00 to 9:30 AM ET), regular (RTH close-to-close), afterhours ' +
              '(4:00 to 8:00 PM ET). Omitted: overnight while that session trades, otherwise ' +
              'regular. Live-only; rejected (400) when combined with date.',
          ),
        includePennyStocks: z
          .boolean()
          .optional()
          .describe(
            'Loosen penny-stock artifact guards. Default false enforces ' +
              'prev_close >= $1 and a $1M dollar-volume floor. Set true to allow ' +
              'sub-$1 movers (prev_close >= $0.10, no dollar-volume floor). The ' +
              'ABS(change_pct) <= 500 cap applies in both modes.',
          ),
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be formatted YYYY-MM-DD')
          .optional()
          .describe(
            "Optional past trade date (YYYY-MM-DD). When set, returns that day's top " +
              'gainers/losers computed on a historical daily close-to-close basis from ' +
              'split-adjusted daily bars (NOT intraday, NOT session-specific). Rejected ' +
              'with 400 when combined with a non-regular session or with ' +
              'direction="active"; a future or malformed date is also 400. A weekend/' +
              'holiday date returns an empty list, not an error.',
          ),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ direction, limit, session, includePennyStocks, date }) => {
      const params: Record<string, string> = {};
      if (limit !== undefined) params.limit = String(limit);
      // Forward `session` only when the caller set one. Omitted, the backend
      // follows the clock (overnight while that session trades, 2026-12-07),
      // so an explicit `regular` must be sent as-is, not dropped as "default".
      if (session !== undefined) params.session = session;
      if (includePennyStocks === true) params.includePennyStocks = 'true';
      // task-2303: forward the historical target date. The backend route
      // owns validation (format/calendar/not-future/session-combo/active-combo)
      // and credit metering is set server-side, so no MCP-side change (AC #10).
      if (date !== undefined) params.date = date;
      return toolHandler(() =>
        client.get(`/market/movers/${encodeURIComponent(direction)}`, params),
      );
    },
  );

  // ── Market-wide news (top stories) ───────────────────────────
  server.registerTool(
    'get_market_news',
    {
      title: 'Get Market News (Top Stories)',
      description:
        'Get the latest market-wide news across all tickers, most recent first ' +
        '(not filtered to one company). Every item is significance-classified at ingest ' +
        '(critical | major | standard); the default filter of critical,major is the ' +
        '"top stories" view. Served by the /news/latest public endpoint (added 2026-07-29; ' +
        '404 on a backend without it).',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(50).optional()
          .describe('Maximum items to return (1-50). Defaults to 10.'),
        significance: z.string().optional()
          .describe(
            'CSV of levels to include, e.g. "critical,major" (default) or "critical,major,standard". Only ' +
              'critical, major and standard exist; any other value is rejected.',
          ),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ limit, significance }) =>
      toolHandler(() =>
        client.get('/news/latest', {
          limit: String(limit ?? 10),
          ...(significance ? { significance } : {}),
        }),
      ),
  );

  // ── Market breadth ───────────────────────────────────────────
  server.registerTool(
    'get_market_breadth',
    {
      title: 'Get Market Breadth',
      description:
        'Get market breadth aggregates (advance/decline counts and ratio, ' +
        'percent of constituents above their 50DMA and 200DMA, and counts of ' +
        'new 52-week highs/lows) for a chosen universe (sp500, ndx, or all): a ' +
        'snapshot of overall market state.',
      inputSchema: z.object({
        universe: z
          .enum(['sp500', 'ndx', 'all'])
          .default('sp500')
          .describe('Universe to aggregate over: sp500, ndx, or all (default sp500)'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ universe }) =>
      toolHandler(() =>
        client.get(
          `/market/breadth?universe=${encodeURIComponent(universe)}`,
        ),
      ),
  );

  // ── Market regime history (2026-12-04) ───────────────────────
  server.registerTool(
    'get_market_regime_history',
    {
      title: 'Get Market Regime History',
      description:
        "Daily history of Signal8's market regime score, one row per trading session: score (0-100), regime " +
        'band (GREEN, AMBER, RED or UNSCORABLE) with its label, the part (bucket) scores, coverage, basis, ' +
        'computedAt and computation. Two scores: scbs (Small-Cap Breadth Sentiment: breadth, participation, ' +
        'credit, stress) and roro (Risk-On / Risk-Off: equity breadth, credit and speculative appetite, rates / ' +
        'dollar / macro, volatility and stress). History starts 2010-01-04. Window: from / to (YYYY-MM-DD), ' +
        'default the last 90 days, at most 400 calendar days per call, so split a longer test into several ' +
        'calls. computation "live" means the row was computed on its session or the next trading day ' +
        '(by 06:00 US Eastern the morning after); "backfill" means it was computed later from the data as ' +
        'it stood then, which is not the same as what a live reader saw that day. Most rows before late ' +
        'September 2026 are backfill. A part or score that was not measured is null with a reason, never 0; ' +
        'an UNSCORABLE day has no score. basis "snapshot" is the provisional post-close pass, "daybars" the ' +
        'reconciled one. The score describes the tape on that day; it is not a forecast or a trading signal. ' +
        'HTTP 503 FEATURE_DISABLED means the endpoint is switched off.',
      inputSchema: z.object({
        score: z
          .enum(['scbs', 'roro'])
          .optional()
          .describe('Which regime score: scbs (small caps, default) or roro (risk-on / risk-off).'),
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
          .optional()
          .describe('First session, YYYY-MM-DD (default 89 days before to).'),
        to: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
          .optional()
          .describe('Last session, YYYY-MM-DD (default today, US Eastern; at most 400 days after from).'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ score, from, to }) => {
      const params: Record<string, string> = {};
      if (score) params.score = score;
      if (from) params.from = from;
      if (to) params.to = to;
      return toolHandler(() => client.get('/market/regime/history', params));
    },
  );

  // ── Trading halts (task-2286, feature-2260) ──────────────────
  server.registerTool(
    'get_trading_halts',
    {
      title: 'Get Active Trading Halts',
      description:
        'List securities currently halted across NASDAQ/NYSE/AMEX (from the consolidated ' +
        'exchange halt list). Each halt includes ticker, market, haltCode ' +
        '(T1/T2/T12/LUDP/H10/...), human-readable reason, haltedAt, haltAgeDays, and the ' +
        'scheduled resumptionAt when one is set. `halts` holds halts that began within the ' +
        `last ${LONG_RUNNING_HALT_DAYS} days; \`longRunningHalts\` holds older halts the feed still lists ` +
        '(often regulatory halts that have lasted months or years); they are not new halts. ' +
        '`asOf` is when the list was read. An empty list is a normal state (no active ' +
        'halts right now), not an error. Halt rows carry no price.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () =>
      toolHandler(async () => shapeTradingHalts(await client.get('/trading-halts'), new Date())),
  );

  // DISABLED (licensing review 2026-06-13): price-change/index-constituents (market
  // data) — pending a data licensing review.
  /*
  // ── Top performers ──────────────────────────────────────────
  server.registerTool(
    'get_top_performers',
    {
      title: 'Get Top Performers',
      description:
        'Get the best or worst performing stocks in an index universe (S&P 500, ' +
        'Nasdaq 100, Dow 30) over a selectable time period. Returns ticker + ' +
        'percent change sorted by performance. Useful for "what are the top ' +
        'gainers in the S&P this month" or "worst performers in NDX YTD" queries.',
      inputSchema: z.object({
        universe: z
          .enum(['sp500', 'ndx', 'dji'])
          .describe('Index universe: sp500, ndx, or dji'),
        period: z
          .enum(['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y'])
          .default('1D')
          .describe('Return period (default 1D). Options: 1D, 5D, 1M, 3M, 6M, YTD, 1Y.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(10)
          .describe('Number of results (1–100, default 10)'),
        direction: z
          .enum(['gainers', 'losers'])
          .default('gainers')
          .describe('Sort direction: gainers (best first) or losers (worst first). Default gainers.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ universe, period, limit, direction }) => {
      const params: Record<string, string> = {};
      if (period) params.period = period;
      if (limit !== undefined) params.limit = String(limit);
      if (direction) params.direction = direction;
      return toolHandler(() =>
        client.get(
          `/market/top-performers/${encodeURIComponent(universe)}`,
          params,
        ),
      );
    },
  );
  */
}
