/**
 * `get_stock_offerings` / `get_offering_statistics` (2026-12-01): the call
 * mapping onto the public transactions routes, the shaping (compact rows, the
 * preview meta passed through untouched) and the firm resolution.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CapturingServer, type CapturedTool } from '../../__tests__/helpers.js';
import { compactDealRow, matchAgent, registerTransactionsTools } from '../transactions.js';

import type { Signal8ApiClient } from '../../api-client.js';

const cell = (pct: number | null, reason: string | null = null) => ({ pct, reason, date: null });
const ROW = {
  id: 'NSPR:0',
  ticker: 'NSPR',
  companyName: 'InspireMD, Inc.',
  exchange: 'NASDAQ',
  dealType: 'public',
  eventKind: 'cash',
  instruments: ['common', 'warrant'],
  date: '2026-11-13',
  pricePerShare: 0.65,
  sharesIssued: null,
  grossProceedsDollars: 37494965,
  warrantCoverage: '75%',
  placementAgent: 'Lake Street Capital Markets, LLC',
  referenceClose: 0.7741,
  notes: 'a long paragraph',
  returns: { discount: cell(-16.02), offerDay: cell(1), d10: cell(-25.18), d30: cell(null, 'not_yet'), d90: cell(null, 'not_yet'), current: cell(-3) },
  citation: { accession: '0001493152-26-051993', formType: '424B4', filingDate: '2026-11-14', quote: 'q', cik: '1433607' },
  agentLinks: [{ slug: 'lake-street', name: 'Lake Street' }],
};
const LIST = (entitled: boolean) => ({
  success: true,
  data: {
    rows: [ROW],
    tickerStats: { NSPR: { deals: 1 } },
    totalCount: 1,
    offset: 0,
    limit: 25,
    summary: { count: 1 },
    summaryScope: entitled ? 'all' : 'preview',
    groups: null,
    entitled,
    preview: entitled ? null : { delayedDays: 14, rowLimit: 10, newestDate: '2026-11-17', totalRows: 455 },
    builtAt: 'b',
    asOfSession: '2026-11-30',
  },
});
const AGENTS = {
  success: true,
  data: {
    agents: [
      { key: 'maxim-group', slug: 'maxim-group', name: 'Maxim Group LLC', label: 'Maxim Group LLC', deals: 110, leadDeals: 108, cells: { d10: { median: -12, n: 76 } } },
      { key: 'h-c-wainwright', slug: 'h-c-wainwright', name: 'H.C. Wainwright & Co., LLC', deals: 137, leadDeals: 119, cells: {} },
      { key: 'maxim-two', slug: 'maxim-two', name: 'Maxim Two LLC', deals: 3, cells: {} },
    ],
    minDeals: 3,
    deals: 2887,
    dealsWithAgent: 1200,
  },
};

describe('transactions tools', () => {
  let server: CapturingServer;
  let get: ReturnType<typeof vi.fn>;
  let offerings: CapturedTool;
  let stats: CapturedTool;

  const call = async (tool: CapturedTool, args: Record<string, unknown>) => JSON.parse((await tool.handler(args)).content[0].text);

  beforeEach(() => {
    server = new CapturingServer();
    get = vi.fn(async (path: string, params?: Record<string, string>) => {
      if (path === '/transactions') return LIST(params?.entitled === 'x');
      if (path === '/transactions/agents') return AGENTS;
      if (path === '/transactions/agents/maxim-group') return { success: true, data: { agent: AGENTS.data.agents[0], byType: [], byYear: [], all: { deals: 2887 }, rank: 2, firms: 92 } };
      if (path === '/transactions/stats') return { success: true, data: { deals: 2887, byType: [{ key: 'public', deals: 435 }] } };
      throw new Error(`unexpected ${path}`);
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    registerTransactionsTools(server as any, { get, post: vi.fn() } as unknown as Signal8ApiClient);
    [offerings, stats] = server.tools as [CapturedTool, CapturedTool];
  });

  it('registers two read-only tools', () => {
    expect(server.tools.map((t) => t.name)).toEqual(['get_stock_offerings', 'get_offering_statistics']);
  });

  it('accepts `ticker` as the same filter as `query`, and `query` wins when both are set', async () => {
    await call(offerings, { ticker: ' NSPR ' });
    expect(get).toHaveBeenLastCalledWith('/transactions', { limit: '25', offset: '0', q: 'NSPR' });
    await call(offerings, { query: 'inspire', ticker: 'NSPR' });
    expect(get).toHaveBeenLastCalledWith('/transactions', { limit: '25', offset: '0', q: 'inspire' });
  });

  it('rejects an unknown argument instead of dropping it (a dropped filter returned the whole catalog)', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const schemaOf = (t: CapturedTool) => (t.config as any).inputSchema;
    expect(schemaOf(offerings).safeParse({ symbol: 'NSPR' }).success).toBe(false);
    expect(schemaOf(offerings).safeParse({ ticker: 'NSPR' }).success).toBe(true);
    expect(schemaOf(stats).safeParse({ ticker: 'NSPR' }).success).toBe(false);
    expect(schemaOf(stats).safeParse({ agent: 'Maxim' }).success).toBe(true);
  });

  it('maps filters onto the route params and passes the preview meta through', async () => {
    const out = await call(offerings, { dealType: ['public', 'registered_direct'], from: '2026-01-01', query: ' nspr ', discount: ['deep'], sort: 'd10', dir: 'asc', nonCash: true, limit: 5 });
    expect(get).toHaveBeenCalledWith('/transactions', {
      limit: '5',
      offset: '0',
      dealType: 'public,registered_direct',
      from: '2026-01-01',
      q: 'nspr',
      discount: 'deep',
      sort: 'd10',
      dir: 'asc',
      nonCash: '1',
    });
    expect(out.entitled).toBe(false);
    expect(out.summaryScope).toBe('preview');
    expect(out.preview).toEqual({ delayedDays: 14, rowLimit: 10, newestDate: '2026-11-17', totalRows: 455 });
    expect(out.deals).toHaveLength(1);
    expect(out).not.toHaveProperty('tickerStats');
  });

  it('compact rows drop notes and links, keep nulls as null with their reason', () => {
    const r = compactDealRow(ROW);
    expect(r).not.toHaveProperty('notes');
    expect(r).not.toHaveProperty('agentLinks');
    expect(r.sharesIssued).toBeNull();
    expect((r.returns as Record<string, unknown>).d30).toEqual({ pct: null, reason: 'not_yet' });
    expect((r.returns as Record<string, unknown>).discount).toEqual({ pct: -16.02, reason: null });
    expect(r.filing).toEqual({ accession: '0001493152-26-051993', formType: '424B4', filingDate: '2026-11-14' });
  });

  it('resolves an agent name to its slug before listing; ambiguous text returns candidates', async () => {
    const out = await call(offerings, { agent: 'Wainwright' });
    expect(get).toHaveBeenCalledWith('/transactions', expect.objectContaining({ agent: 'h-c-wainwright' }));
    expect(out.agent).toEqual({ slug: 'h-c-wainwright' });
    const amb = await call(offerings, { agent: 'maxim' });
    expect(amb.found).toBe(false);
    expect(amb.candidates.map((c: { slug: string }) => c.slug)).toEqual(['maxim-group', 'maxim-two']);
  });

  it('matchAgent: slug, then exact name, then a unique partial', () => {
    const rows = AGENTS.data.agents;
    expect(matchAgent(rows, 'maxim-group').slug).toBe('maxim-group');
    expect(matchAgent(rows, 'Maxim Group LLC').slug).toBe('maxim-group');
    expect(matchAgent(rows, 'HC Wainwright').slug).toBe('h-c-wainwright');
    expect(matchAgent(rows, 'nobody').candidates).toEqual([]);
  });

  it('statistics: catalog-wide by default, league with agents, firm detail with agent', async () => {
    expect((await call(stats, {})).deals).toBe(2887);
    const league = await call(stats, { agents: true, limit: 2 });
    expect(league.firms.map((f: { slug: string }) => f.slug)).toEqual(['maxim-group', 'h-c-wainwright']);
    expect(league.truncated).toBe(true);
    const firm = await call(stats, { agent: 'Maxim Group' });
    expect(firm.found).toBe(true);
    expect(firm.firm.slug).toBe('maxim-group');
    expect(firm.rank).toBe(2);
    expect(firm.allDeals).toEqual({ deals: 2887 });
  });
});
