/**
 * Financing deals catalog MCP tools (2026-12-01): `get_stock_offerings` and
 * `get_offering_statistics`.
 *
 * Both read the Signal8 transactions catalog, the same data as signal8.ai/transactions
 * (public routes `GET /transactions`, `/transactions/stats`, `/transactions/agents`,
 * `/transactions/agents/:slug`, backend `routes/transactions.ts`). The backend decides
 * the free/Pro split per call: a key without Signal8 Pro receives the delayed preview
 * (the 10 most recent deals at least 14 days old, every field, plus `preview` meta
 * carrying the full count); a Pro key receives the whole catalog. The statistics routes
 * are aggregates for every key. This file never grants or withholds anything itself.
 *
 * Not the same data as `get_underwriter_stats`: that tool reads published dilution
 * snapshots (DilutionScan underwriter pages, Day 0 to Day 60 moves from the pricing
 * date). These tools read the transactions catalog (offer-price discount and 10 / 30 /
 * 90 day returns from the offer price). Figures can differ for the same firm.
 *
 * Shaping only: rows are cut to the fields an answer needs (no notes paragraph, no
 * per-ticker card map); every null passes through as null (not measured).
 *
 * Description rules: descriptive only (description-policy.test.ts).
 */

import { z } from 'zod/v3';
import { type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

const DEAL_TYPES = ['public', 'registered_direct', 'pipe', 'atm_block', 'other'] as const;
const DISCOUNT_BUCKETS = ['deep', 'moderate', 'small', 'flat', 'premium'] as const;
const VIEWS = ['all', 'offerings', 'premium_pp'] as const;
const SORTS = ['date', 'ticker', 'gross', 'price', 'discount', 'offerDay', 'd10', 'd30', 'd90', 'current'] as const;
const RETURN_KEYS = ['discount', 'offerDay', 'd10', 'd30', 'd90', 'current'] as const;

type Rec = Record<string, unknown>;

function isRecord(x: unknown): x is Rec {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** The `data` of a `{ success, data }` envelope, or the body itself. */
function dataOf(body: unknown): Rec {
  if (isRecord(body) && isRecord(body.data)) return body.data;
  return isRecord(body) ? body : {};
}

/** `{ pct, reason }` per return window; a null pct keeps its reason (why it was not measured). */
function compactReturns(returns: unknown): Rec | null {
  if (!isRecord(returns)) return null;
  const out: Rec = {};
  for (const k of RETURN_KEYS) {
    const cell = returns[k];
    out[k] = isRecord(cell) ? { pct: cell.pct ?? null, reason: cell.pct === null || cell.pct === undefined ? (cell.reason ?? null) : null } : null;
  }
  return out;
}

/** One deal row, cut to what an answer needs. Exported for tests. */
export function compactDealRow(r: Rec): Rec {
  const citation = isRecord(r.citation) ? r.citation : null;
  return {
    ticker: r.ticker,
    companyName: r.companyName ?? null,
    exchange: r.exchange ?? null,
    date: r.date,
    dealType: r.dealType ?? null,
    instruments: r.instruments ?? null,
    pricePerShare: r.pricePerShare ?? null,
    sharesIssued: r.sharesIssued ?? null,
    grossProceedsDollars: r.grossProceedsDollars ?? null,
    warrantCoverage: r.warrantCoverage ?? null,
    placementAgent: r.placementAgent ?? null,
    referenceClose: r.referenceClose ?? null,
    returns: compactReturns(r.returns),
    filing: citation
      ? { accession: citation.accession ?? null, formType: citation.formType ?? null, filingDate: citation.filingDate ?? null }
      : null,
  };
}

/** The list payload: compact rows, summary, paging and the preview meta. Exported for tests. */
export function shapeOfferings(body: unknown): Rec {
  const d = dataOf(body);
  const rows = Array.isArray(d.rows) ? (d.rows as unknown[]).filter(isRecord) : [];
  return {
    entitled: d.entitled ?? null,
    summaryScope: d.summaryScope ?? null,
    preview: d.preview ?? null,
    totalCount: d.totalCount ?? null,
    offset: d.offset ?? null,
    limit: d.limit ?? null,
    returned: rows.length,
    summary: d.summary ?? null,
    asOfSession: d.asOfSession ?? null,
    builtAt: d.builtAt ?? null,
    deals: rows.map(compactDealRow),
  };
}

/** Lower-case letters and digits only, for loose firm-name matching. */
function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Resolve free text to one firm slug from the `/transactions/agents` league.
 * Exact slug, then exact normalised name, then a unique substring match.
 * Exported for tests.
 */
export function matchAgent(agents: Rec[], query: string): { slug: string | null; candidates: Rec[] } {
  const q = query.trim();
  const nq = norm(q);
  if (nq === '') return { slug: null, candidates: [] };
  const bySlug = agents.find((a) => a.slug === q.toLowerCase());
  if (bySlug) return { slug: String(bySlug.slug), candidates: [] };
  const exact = agents.filter((a) => norm(String(a.name ?? a.label ?? '')) === nq);
  if (exact.length === 1) return { slug: String(exact[0]!.slug), candidates: [] };
  const partial = agents.filter((a) => norm(String(a.name ?? a.label ?? '')).includes(nq) || norm(String(a.slug ?? '')).includes(nq));
  if (partial.length === 1) return { slug: String(partial[0]!.slug), candidates: [] };
  return {
    slug: null,
    candidates: partial.slice(0, 20).map((a) => ({ slug: a.slug, name: a.name ?? a.label ?? null, deals: a.deals ?? null })),
  };
}

/** One league row, compact. Exported for tests. */
export function compactAgentRow(a: Rec): Rec {
  return {
    slug: a.slug,
    name: a.name ?? a.label ?? null,
    deals: a.deals ?? null,
    leadDeals: a.leadDeals ?? null,
    firstDate: a.firstDate ?? null,
    lastDate: a.lastDate ?? null,
    medians: a.cells ?? null,
    types: a.types ?? null,
  };
}

export function registerTransactionsTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'get_stock_offerings',
    {
      title: 'Search Stock Offerings and Financing Deals',
      description:
        'Financing deals by US-listed small caps, across companies, from the Signal8 transactions catalog ' +
        '(signal8.ai/transactions): public offerings, registered directs, private placements (PIPEs), ATM block ' +
        'sales and other deals, each read from the SEC filing that priced it. Each deal carries date, deal type, ' +
        'instruments, price per share, shares, gross proceeds, warrant coverage, placement agent, the reference ' +
        'close, the filing accession, and `returns`: the discount or premium to the prior close and the return ' +
        'from the offer price on the offer day, after 10, 30 and 90 days and to the latest close, each as `pct` ' +
        '(percent) with a `reason` when not measured (for example `not_yet` when the window has not passed, ' +
        '`not_share_sale` for a note or other non-share deal). Filter by deal type, date range, ticker or company ' +
        'text (`query`, or `ticker`), placement agent (`agent`, a name or slug), discount bucket and view; sort by date, size, price, ' +
        'discount or any return window. `summary` gives the count and median of each return over the matched ' +
        'deals, each with the number measured. Without Signal8 Pro the result is a delayed preview: the 10 most ' +
        'recent deals at least 14 days old (within the selected deal types when `dealType` is set), with ' +
        '`entitled` false, `summaryScope` "preview" (the summary covers only those rows) and `preview` giving the ' +
        'delay and `totalRows`, the full count of matching deals in the catalog. With Pro every deal is returned and ' +
        '`summaryScope` is "all". Non-cash events (exchanges, non-cash issuances) are left out unless `nonCash` is ' +
        'true. A null value means not measured, not zero. ' +
        'An unavailable feature is an HTTP 503 error (FEATURE_DISABLED or BUILDING), never an empty list.',
      inputSchema: z.object({
        dealType: z
          .array(z.enum(DEAL_TYPES))
          .optional()
          .describe('Deal types: public (public / underwritten offering), registered_direct, pipe (private placement), atm_block, other.'),
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Earliest deal date, YYYY-MM-DD.'),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Latest deal date, YYYY-MM-DD.'),
        query: z.string().max(80).optional().describe('Ticker or company-name text (e.g. "NSPR").'),
        ticker: z
          .string()
          .max(80)
          .optional()
          .describe('Same as `query`, for callers that pass a ticker under this name. `query` wins when both are set.'),
        agent: z
          .string()
          .max(120)
          .optional()
          .describe('Placement agent or underwriter: a name, part of a name or slug (e.g. "Maxim", "h-c-wainwright").'),
        discount: z
          .array(z.enum(DISCOUNT_BUCKETS))
          .optional()
          .describe('Price vs prior close: deep (20%+ discount), moderate (10-20%), small (0-10%), flat (0-5% premium), premium (5%+ premium).'),
        view: z
          .enum(VIEWS)
          .optional()
          .describe('all (default); offerings (public offerings and registered directs); premium_pp (private placements priced 5%+ above the reference close).'),
        sort: z.enum(SORTS).optional().describe('Sort key (default date).'),
        dir: z.enum(['asc', 'desc']).optional().describe('Sort direction (default desc).'),
        nonCash: z.boolean().optional().describe('Include non-cash events (default false).'),
        limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe(`Deals returned (default ${DEFAULT_LIMIT}).`),
        offset: z.number().int().min(0).optional().describe('Deals to skip, for paging.'),
      })
      // Strict: an unknown argument is an InvalidParams error. A non-strict object dropped
      // it silently, so a misnamed filter returned the WHOLE catalog as if it were filtered.
      .strict(),
      annotations: { readOnlyHint: true },
    },
    async ({ dealType, from, to, query, ticker, agent, discount, view, sort, dir, nonCash, limit, offset }) =>
      toolHandler(async () => {
        const params: Record<string, string> = { limit: String(limit ?? DEFAULT_LIMIT), offset: String(offset ?? 0) };
        if (dealType && dealType.length > 0) params.dealType = dealType.join(',');
        if (from) params.from = from;
        if (to) params.to = to;
        const text = query && query.trim() !== '' ? query.trim() : (ticker ?? '').trim();
        if (text !== '') params.q = text;
        if (discount && discount.length > 0) params.discount = discount.join(',');
        if (view) params.view = view;
        if (sort) params.sort = sort;
        if (dir) params.dir = dir;
        if (nonCash === true) params.nonCash = '1';
        let matchedAgent: Rec | null = null;
        if (agent && agent.trim() !== '') {
          const league = dataOf(await client.get('/transactions/agents'));
          const agents = Array.isArray(league.agents) ? (league.agents as unknown[]).filter(isRecord) : [];
          const m = matchAgent(agents, agent);
          if (m.slug === null) return { found: false, agentQuery: agent, candidates: m.candidates };
          params.agent = m.slug;
          matchedAgent = { slug: m.slug };
        }
        const out = shapeOfferings(await client.get('/transactions', params));
        return matchedAgent ? { agent: matchedAgent, ...out } : out;
      }),
  );

  server.registerTool(
    'get_offering_statistics',
    {
      title: 'Get Stock Offering Statistics',
      description:
        'Medians over the Signal8 transactions catalog of small-cap cash financing deals (the figures on ' +
        'signal8.ai/stock-offering-statistics): for every deal, by deal type (public offering, registered direct, ' +
        'private placement, ATM block, other), by year, by discount bucket and with or without warrants, the median ' +
        'discount or premium to the prior close and the median return from the offer price after 10, 30 and 90 days, ' +
        'each with `n`, the deals measured, plus the share of deals below the offer price after 10 days and the firms ' +
        'with the most deals. SPAC unit sales and non-cash events are excluded (their counts are given). With `agent` ' +
        '(a placement agent or underwriter name, part of a name or slug): that firm\'s deal count, lead deals, date ' +
        'range, the same medians overall, by deal type and by year, its rank and the all-deals medians for ' +
        'comparison; when the name matches several firms or none, `found` is false and `candidates` lists matches. ' +
        'With `agents` true: the league of firms with 3 or more deals, most deals first. Aggregates are the same for ' +
        'every key. Percent figures are percent; a null median means not measured. Historical figures, not a rating ' +
        'of any firm. Deal rows are not included.',
      inputSchema: z.object({
        agent: z
          .string()
          .max(120)
          .optional()
          .describe('Placement agent or underwriter name, part of a name or slug (e.g. "Maxim", "h-c-wainwright").'),
        agents: z.boolean().optional().describe('Return the league of firms instead of the catalog-wide statistics.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_LIMIT)
          .optional()
          .describe(`With agents: firms returned, most deals first (default ${DEFAULT_LIMIT}).`),
      })
      // Strict, as above: `ticker` here would otherwise return the catalog-wide statistics.
      .strict(),
      annotations: { readOnlyHint: true },
    },
    async ({ agent, agents, limit }) =>
      toolHandler(async () => {
        const wantAgent = typeof agent === 'string' && agent.trim() !== '';
        if (!wantAgent && agents !== true) return dataOf(await client.get('/transactions/stats'));
        const league = dataOf(await client.get('/transactions/agents'));
        const rows = Array.isArray(league.agents) ? (league.agents as unknown[]).filter(isRecord) : [];
        if (!wantAgent) {
          const shown = rows.slice(0, limit ?? DEFAULT_LIMIT);
          return {
            minDeals: league.minDeals ?? null,
            dealsWithAgent: league.dealsWithAgent ?? null,
            deals: league.deals ?? null,
            totalFirms: rows.length,
            returned: shown.length,
            truncated: rows.length > shown.length,
            asOfSession: league.asOfSession ?? null,
            builtAt: league.builtAt ?? null,
            firms: shown.map(compactAgentRow),
          };
        }
        const m = matchAgent(rows, agent);
        if (m.slug === null) return { found: false, query: agent, candidates: m.candidates };
        const detail = dataOf(await client.get(`/transactions/agents/${encodeURIComponent(m.slug)}`));
        const firm = isRecord(detail.agent) ? compactAgentRow(detail.agent) : null;
        return {
          found: true,
          firm,
          rank: detail.rank ?? null,
          firms: detail.firms ?? null,
          byType: detail.byType ?? null,
          byYear: detail.byYear ?? null,
          allDeals: detail.all ?? null,
          asOfSession: detail.asOfSession ?? null,
          builtAt: detail.builtAt ?? null,
        };
      }),
  );
}
