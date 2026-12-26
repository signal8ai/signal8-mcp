import { describe, it, expect, vi } from 'vitest';
import { registerPremarketWatchlistTool, reverseSplitFor, complianceFor } from '../premarket-watchlist.js';
import { Signal8ApiError, type Signal8ApiClient } from '../../api-client.js';
import { CapturingServer } from '../../__tests__/helpers.js';

const NOW = new Date('2026-12-24T12:00:00Z');

function row(ticker: string, gap: number, extra: Record<string, unknown> = {}) {
  return { ticker, gapPercent: gap, price: 2, prevClose: 1, instrumentType: 'CS', exchange: 'NASDAQ', catalystHeadline: `${ticker} news`, ...extra };
}

function setup(routes: Record<string, unknown | Error>) {
  const get = vi.fn(async (path: string) => {
    const v = routes[path];
    if (v instanceof Error) throw v;
    if (v === undefined) throw new Signal8ApiError('nf', 'NOT_FOUND', 404);
    return v;
  });
  const server = new CapturingServer();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registerPremarketWatchlistTool(server as any, { get } as unknown as Signal8ApiClient);
  const tool = server.tools.find((t) => t.name === 'get_premarket_watchlist')!;
  const call = async (args: Record<string, unknown> = {}) => {
    const res = (await tool.handler(args)) as { structuredContent: { data: any } };
    return res.structuredContent.data;
  };
  return { get, call, tool };
}

describe('get_premarket_watchlist', () => {
  it('ranks measured gainers, skips non-common and null moves, and reads gross supply as the overhang', async () => {
    const { call, get } = setup({
      // The live client hands back the response envelope; both shapes must read the same.
      '/premarket/scanner': { success: true, data: {
        meta: { asOf: 'x', stale: false },
        rows: [row('AAA', 50), row('BBB', 80), row('WRT', 200, { instrumentType: 'WARRANT' }), row('NUL', 300, { gapPercent: null }), row('DN', -20)],
      } },
      '/dilution/BBB/risk': { data: { overall: 'high', details: { grossDilutiveSupplyPct: 82.5, dilutiveSharesPct: 0 } } },
      '/dilution/AAA/risk': { overall: 'low', details: { grossDilutiveSupplyPct: 20 } },
    });
    const d = await call();
    expect(d.rows.map((r: any) => r.ticker)).toEqual(['BBB', 'AAA']);
    expect(d.rows[0].dilution).toMatchObject({ status: 'measured', overhangPct: 82.5, overhangIsLowerBound: false, risk: 'high' });
    expect(get).toHaveBeenCalledWith('/premarket/scanner', { includePennyStocks: 'true' });
  });

  it('withheld gross: snapshot gives a lower bound, an unrebased share basis stays not measured, never 0', async () => {
    const { call } = setup({
      '/premarket/scanner': { meta: {}, rows: [row('LB', 90), row('NR', 80), row('PL', 70)] },
      '/dilution/LB/risk': { overall: 'high', details: { grossDilutiveSupplyPct: null } },
      '/dilution/LB/snapshot': { summary: { potentialDilutionPercent: 3411.3, unrebasableReasons: [] } },
      '/dilution/NR/risk': { overall: 'medium', details: { grossDilutiveSupplyPct: null } },
      '/dilution/NR/snapshot': { summary: { potentialDilutionPercent: null, unrebasableReasons: ['chain_missing_authoritative_split'] } },
      '/dilution/PL/risk': new Signal8ApiError('plan', 'FORBIDDEN', 403),
    });
    const [lb, nr, pl] = (await call()).rows.map((r: any) => r.dilution);
    expect(lb).toMatchObject({ status: 'measured', overhangPct: 3411.3, overhangIsLowerBound: true });
    expect(nr).toMatchObject({ status: 'not_measured', overhangPct: null, risk: 'medium', reason: 'share_basis_not_rebased_across_splits' });
    expect(pl).toMatchObject({ status: 'withheld', overhangPct: null, risk: null });
  });

  it('tickers keeps board order of the requested symbols and lists the rest as notOnBoard', async () => {
    const { call } = setup({
      '/premarket/scanner': { meta: {}, rows: [row('AAA', 50), row('BBB', 80)] },
      '/dilution/AAA/risk': { overall: 'low', details: { grossDilutiveSupplyPct: 1 } },
    });
    const d = await call({ tickers: ['aaa', 'ZZZ'] });
    expect(d.rows.map((r: any) => r.ticker)).toEqual(['AAA']);
    expect(d.notOnBoard).toEqual(['ZZZ']);
  });

  it('a withheld compliance block is withheld, never clean', () => {
    const r = row('X', 10, { compliance: null, complianceWithheld: 'pro_required' });
    expect(complianceFor(r, NOW)).toMatchObject({ status: 'withheld', notices: null, noBidPriceCurePeriod: null });
    expect(reverseSplitFor(r, NOW)).toMatchObject({ status: 'withheld', last: null });
  });

  it('compliance: labels notices, flags no cure period for a Nasdaq split within a year', () => {
    const r = row('X', 10, {
      compliance: {
        deficiencies: [{ type: 'listing_rule_deficiency', ruleCited: 'Listing Rule 5250(c)(1)', filedAt: '2026-12-23', graceEndsAt: null }],
        reverseSplit: { lastReverseSplit: { date: '2026-04-06', ratio: '1:20' }, cumulative2yFactor: 20 },
        goingConcern: { flagged: true },
      },
    });
    const c = complianceFor(r, NOW);
    // No exchangeLists / haltDelisting fields on this block: the delisting leg was not read.
    expect(c).toMatchObject({ status: 'partial', noBidPriceCurePeriod: true, goingConcern: true, pendingDelisting: 'not_measured' });
    expect((c.notices as any[])[0].label).toBe('Late periodic filing');
  });

  it('reverse split: upcoming date, pending vote, and a fresh split outranks a stale lifecycle state', () => {
    const up = reverseSplitFor(row('T', 1, { compliance: { upcomingReverseSplit: { effectiveDate: '2026-12-28', ratio: '1-for-100', daysUntil: 4 } } }), NOW);
    expect(up.upcoming).toMatchObject({ effectiveDate: '2026-12-28', ratio: '1-for-100' });
    const vote = reverseSplitFor(row('V', 1, { compliance: { reverseSplitLifecycle: { state: 'definitive', meetingDate: '2027-01-05' } } }), NOW);
    expect(vote.pending).toMatchObject({ label: 'Vote scheduled', meetingDate: '2027-01-05' });
    const fresh = reverseSplitFor(row('F', 1, { compliance: {
      reverseSplitLifecycle: { state: 'adjourned' }, reverseSplit: { lastReverseSplit: { date: '2026-12-14', ratio: '1:4' } } } }), NOW);
    expect(fresh.pending).toBeNull();
    expect(fresh.last).toMatchObject({ date: '2026-12-14' });
  });

  // Null sweep 2026-12-25, criticals #2 and #3: a failed source read must never
  // reach the model as "measured: no notices / not pending / no split".
  const FULL = {
    deficiencies: [],
    delistEvent: null,
    haltDelisting: null,
    exchangeLists: { nasdaqNoncompliant: null, nasdaqPendingDelisting: null },
    reverseSplitLifecycle: null,
    upcomingReverseSplit: null,
    reverseSplit: { lastReverseSplit: null, cumulative2yFactor: 1 },
    goingConcern: { flagged: false },
    bidPrice: { subDollarSessions: 0, ruleSet: 'NASDAQ_CAPITAL' },
  };

  it('every source read and empty: measured, with measured empties', () => {
    const r = row('OK', 1, { compliance: { ...FULL, unmeasuredSources: [] } });
    expect(complianceFor(r, NOW)).toMatchObject({ status: 'measured', notices: [], pendingDelisting: null, unmeasured: [] });
    expect(reverseSplitFor(r, NOW)).toMatchObject({ status: 'measured', upcoming: null, pending: null, last: null, unmeasured: [] });
  });

  it('failed deficiency and delisting reads: notices and pendingDelisting are not_measured, status partial', () => {
    const r = row('DF', 1, { compliance: { ...FULL, unmeasuredSources: ['deficiencies', 'exchange_lists'] } });
    const c = complianceFor(r, NOW);
    expect(c.status).toBe('partial');
    expect(c.notices).toBe('not_measured');
    expect(c.pendingDelisting).toBe('not_measured');
    expect(c.unmeasured).toEqual(['notices', 'pendingDelisting']);
  });

  it('a block without the optional exchangeLists / haltDelisting fields cannot say "not pending delisting"', () => {
    const { exchangeLists: _e, haltDelisting: _h, ...old } = FULL;
    const c = complianceFor(row('OLD', 1, { compliance: old }), NOW);
    expect(c.pendingDelisting).toBe('not_measured');
    expect(c.status).toBe('partial');
  });

  it('a positive delisting reading stands even when another delisting leg failed', () => {
    const ev = { form: '25-NSE', filedAt: '2026-12-20', daysAgo: 4 };
    const c = complianceFor(row('D25', 1, { compliance: { ...FULL, delistEvent: ev, unmeasuredSources: ['exchange_lists'] } }), NOW);
    expect(c.pendingDelisting).toEqual(ev);
    expect(c.unmeasured).toEqual([]);
  });

  it('failed bid price, going concern and splits reads are not_measured, never false or null', () => {
    const c = complianceFor(row('BP', 1, { compliance: { ...FULL, unmeasuredSources: ['bidPrice', 'goingConcern', 'splits'] } }), NOW);
    expect(c).toMatchObject({ bidPrice: 'not_measured', goingConcern: 'not_measured', noBidPriceCurePeriod: 'not_measured' });
  });

  it('failed split and upcoming reads: no "no split scheduled / recent" claim', () => {
    const rs = reverseSplitFor(row('RS', 1, { compliance: { ...FULL, unmeasuredSources: ['upcoming', 'splits'] } }), NOW);
    expect(rs).toMatchObject({ status: 'partial', upcoming: 'not_measured', last: 'not_measured', cumulative2yFactor: 'not_measured', pending: null });
    expect(rs.unmeasured).toEqual(['upcoming', 'last', 'cumulative2yFactor']);
  });

  it('every split leg unread: not_measured; an absent lifecycle field is not_measured', () => {
    const { reverseSplitLifecycle: _l, ...noLc } = FULL;
    const rs = reverseSplitFor(row('ALL', 1, { compliance: { ...noLc, unmeasuredSources: ['upcoming', 'splits'] } }), NOW);
    expect(rs.status).toBe('not_measured');
    expect(rs.pending).toBe('not_measured');
  });

  it('a scheduled split read before a failed source is still reported', () => {
    const up = { effectiveDate: '2026-12-28', ratio: '1-for-10', daysUntil: 4 };
    const rs = reverseSplitFor(row('UP', 1, { compliance: { ...FULL, upcomingReverseSplit: up, unmeasuredSources: ['upcoming'] } }), NOW);
    expect(rs.upcoming).toMatchObject({ effectiveDate: '2026-12-28' });
    expect(rs.status).toBe('measured');
  });
});
