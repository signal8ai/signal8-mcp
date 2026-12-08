/**
 * Unit tests for market.ts MCP tools.
 *
 * Each tool is exercised against a CapturingServer + a duck-typed client
 * with vi.fn() spies on .get/.post. Assertions verify URL + params/body
 * shape (AC #12) and Zod input-schema rejection of bad input (AC #9).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod/v4';
import { registerMarketTools } from '../market.js';
import { CapturingServer, type CapturedTool } from '../../__tests__/helpers.js';
import type { Signal8ApiClient } from '../../api-client.js';

interface MockClient {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
}

function makeMockClient(): MockClient {
  return {
    get: vi.fn().mockResolvedValue({ ok: true }),
    post: vi.fn().mockResolvedValue({ ok: true }),
  };
}

describe('market tools', () => {
  let server: CapturingServer;
  let client: MockClient;
  let toolMap: Map<string, CapturedTool>;

  beforeEach(() => {
    server = new CapturingServer();
    client = makeMockClient();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    registerMarketTools(server as any, client as unknown as Signal8ApiClient);
    toolMap = new Map(server.tools.map((t) => [t.name, t]));
  });

  // The batch/universe/snapshot/top-performers tools were block-commented out
  // in the 2026-06-13 market-data licensing review; only these four actually
  // register. get_trading_halts was added in task-2286 (feature-2260), and
  // get_market_news with the public market-wide news endpoint.
  it('registers the 5 active market tools', () => {
    expect(server.tools.map((t) => t.name).sort()).toEqual(
      [
        'get_top_movers',
        'get_market_breadth',
        'get_market_news',
        'get_market_regime_history',
        'get_trading_halts',
      ].sort(),
    );
  });

  it('every tool has readOnlyHint, title, description, inputSchema', () => {
    for (const t of server.tools) {
      expect(t.config.annotations?.readOnlyHint).toBe(true);
      expect(typeof t.config.title).toBe('string');
      expect(typeof t.config.description).toBe('string');
      expect(t.config.inputSchema).toBeDefined();
    }
  });

  // NOTE: get_quotes_batch / get_quotes_universe / get_index_snapshot /
  // get_sector_etf_snapshot / get_top_performers are block-commented out in
  // market.ts (2026-06-13 market-data licensing review). Their tests were
  // removed in task-2286 — they had been silently masked by bail:1 behind the
  // stale "registers all 7" assertion and referenced tools that no longer
  // register. Re-add their coverage if/when those tools are re-enabled.

  it('get_top_movers builds path + stringified limit param', async () => {
    const tool = toolMap.get('get_top_movers')!;
    await tool.handler({ direction: 'gainers', limit: 25 });
    expect(client.get).toHaveBeenCalledWith('/market/movers/gainers', {
      limit: '25',
    });
  });

  it('get_top_movers omits limit when not provided', async () => {
    const tool = toolMap.get('get_top_movers')!;
    await tool.handler({ direction: 'losers' });
    expect(client.get).toHaveBeenCalledWith('/market/movers/losers', {});
  });

  it('get_top_movers schema rejects bad direction and out-of-range limits', () => {
    const schema = toolMap.get('get_top_movers')!.config.inputSchema as z.ZodSchema;
    expect(schema.safeParse({ direction: 'sideways' }).success).toBe(false);
    expect(schema.safeParse({ direction: 'gainers', limit: 0 }).success).toBe(false);
    expect(schema.safeParse({ direction: 'gainers', limit: 101 }).success).toBe(false);
    expect(schema.safeParse({ direction: 'active', limit: 50 }).success).toBe(true);
    expect(schema.safeParse({ direction: 'active' }).success).toBe(true);
  });

  // task-1860: session parameter
  it('get_top_movers schema accepts the four session values (23/5 overnight included) and rejects others', () => {
    const schema = toolMap.get('get_top_movers')!.config.inputSchema as z.ZodSchema;
    for (const session of ['overnight', 'premarket', 'regular', 'afterhours'] as const) {
      expect(
        schema.safeParse({ direction: 'gainers', session }).success,
        `accepts session=${session}`,
      ).toBe(true);
    }
    expect(
      schema.safeParse({ direction: 'gainers', session: 'lunch' }).success,
    ).toBe(false);
  });

  it('get_top_movers session is optional: omitted, the backend follows the clock (23/5)', () => {
    const schema = toolMap.get('get_top_movers')!.config.inputSchema as z.ZodSchema;
    const parsed = schema.parse({ direction: 'gainers' }) as {
      direction: string;
      session?: string;
    };
    expect(parsed.session).toBeUndefined();
  });

  it('get_top_movers sends no session when omitted, and an explicit "regular" as-is', async () => {
    const tool = toolMap.get('get_top_movers')!;
    await tool.handler({ direction: 'gainers' });
    expect(client.get).toHaveBeenLastCalledWith('/market/movers/gainers', {});
    await tool.handler({ direction: 'gainers', session: 'regular' });
    expect(client.get).toHaveBeenLastCalledWith('/market/movers/gainers', { session: 'regular' });
  });

  it('get_top_movers description warns that a stale regular board is not the current move', () => {
    const desc = toolMap.get('get_top_movers')!.config.description ?? '';
    expect(desc).toContain("stale=true");
    expect(desc).not.toContain('\u2014');
  });

  it('get_top_movers forwards ?session=premarket / afterhours through to the route', async () => {
    const tool = toolMap.get('get_top_movers')!;
    await tool.handler({ direction: 'gainers', session: 'premarket' });
    expect(client.get).toHaveBeenLastCalledWith('/market/movers/gainers', {
      session: 'premarket',
    });
    await tool.handler({ direction: 'losers', session: 'afterhours', limit: 5 });
    expect(client.get).toHaveBeenLastCalledWith('/market/movers/losers', {
      limit: '5',
      session: 'afterhours',
    });
  });

  it('get_top_movers forwards ?session=overnight and documents its window and basis', async () => {
    const tool = toolMap.get('get_top_movers')!;
    await tool.handler({ direction: 'gainers', session: 'overnight' });
    expect(client.get).toHaveBeenLastCalledWith('/market/movers/gainers', {
      session: 'overnight',
    });
    const schema = tool.config.inputSchema as z.ZodObject<z.ZodRawShape>;
    const desc = schema.shape.session.description ?? '';
    expect(desc).toContain('overnight (9:00 PM to 4:00 AM ET');
    expect(desc).toContain("previous trade date's regular-session close");
    expect(desc).not.toContain('\u2014');
  });

  it('get_top_movers omits includePennyStocks query param by default', async () => {
    const tool = toolMap.get('get_top_movers')!;
    await tool.handler({ direction: 'gainers' });
    expect(client.get).toHaveBeenLastCalledWith('/market/movers/gainers', {});
  });

  it('get_top_movers forwards includePennyStocks=true through to the route', async () => {
    const tool = toolMap.get('get_top_movers')!;
    await tool.handler({ direction: 'gainers', includePennyStocks: true });
    expect(client.get).toHaveBeenLastCalledWith('/market/movers/gainers', {
      includePennyStocks: 'true',
    });
  });

  it('get_top_movers schema accepts boolean includePennyStocks and rejects non-boolean', () => {
    const schema = toolMap.get('get_top_movers')!.config.inputSchema as z.ZodSchema;
    expect(
      schema.safeParse({ direction: 'gainers', includePennyStocks: true }).success,
    ).toBe(true);
    expect(
      schema.safeParse({ direction: 'gainers', includePennyStocks: false }).success,
    ).toBe(true);
    expect(
      schema.safeParse({ direction: 'gainers', includePennyStocks: 'yes' }).success,
    ).toBe(false);
  });

  // task-2303: optional historical ?date=YYYY-MM-DD
  it('get_top_movers omits date query param by default', async () => {
    const tool = toolMap.get('get_top_movers')!;
    await tool.handler({ direction: 'gainers' });
    expect(client.get).toHaveBeenLastCalledWith('/market/movers/gainers', {});
  });

  it('get_top_movers forwards ?date through to the route', async () => {
    const tool = toolMap.get('get_top_movers')!;
    await tool.handler({ direction: 'gainers', date: '2026-06-18' });
    expect(client.get).toHaveBeenLastCalledWith('/market/movers/gainers', {
      date: '2026-06-18',
    });
    await tool.handler({ direction: 'losers', date: '2026-06-18', limit: 5 });
    expect(client.get).toHaveBeenLastCalledWith('/market/movers/losers', {
      limit: '5',
      date: '2026-06-18',
    });
  });

  it('get_top_movers schema rejects a malformed date and accepts a well-formed one', () => {
    const schema = toolMap.get('get_top_movers')!.config.inputSchema as z.ZodSchema;
    expect(schema.safeParse({ direction: 'gainers', date: '2026-06-18' }).success).toBe(true);
    expect(schema.safeParse({ direction: 'gainers', date: 'nope' }).success).toBe(false);
    expect(schema.safeParse({ direction: 'gainers', date: '06/18/2026' }).success).toBe(false);
  });

  // ── get_market_regime_history (2026-12-04) ────────────────────
  it('get_market_regime_history GETs /market/regime/history with only the given params', async () => {
    const tool = toolMap.get('get_market_regime_history')!;
    await tool.handler({ score: 'roro', from: '2026-01-02', to: '2026-03-31' });
    expect(client.get).toHaveBeenCalledWith('/market/regime/history', {
      score: 'roro',
      from: '2026-01-02',
      to: '2026-03-31',
    });
    await tool.handler({});
    expect(client.get).toHaveBeenLastCalledWith('/market/regime/history', {});
  });

  it('get_market_regime_history schema rejects an unknown score and a malformed date', () => {
    const schema = toolMap.get('get_market_regime_history')!.config.inputSchema as z.ZodSchema;
    expect(schema.safeParse({ score: 'scbs', from: '2025-01-01' }).success).toBe(true);
    expect(schema.safeParse({ score: 'vix' }).success).toBe(false);
    expect(schema.safeParse({ from: '01/02/2026' }).success).toBe(false);
  });

  // ── get_market_breadth (task-1862) ────────────────────────────
  it('get_market_breadth GETs /market/breadth?universe=sp500', async () => {
    const tool = toolMap.get('get_market_breadth')!;
    await tool.handler({ universe: 'sp500' });
    expect(client.get).toHaveBeenCalledWith(
      '/market/breadth?universe=sp500',
    );
  });

  it.each(['sp500', 'ndx', 'all'] as const)(
    'get_market_breadth forwards universe=%s into the URL',
    async (universe) => {
      const tool = toolMap.get('get_market_breadth')!;
      await tool.handler({ universe });
      expect(client.get).toHaveBeenCalledWith(
        `/market/breadth?universe=${universe}`,
      );
    },
  );

  it('get_market_breadth schema rejects unknown universes and accepts the three valid ones', () => {
    const schema = toolMap.get('get_market_breadth')!.config
      .inputSchema as z.ZodSchema;
    expect(schema.safeParse({ universe: 'russell' }).success).toBe(false);
    expect(schema.safeParse({ universe: 'sp500' }).success).toBe(true);
    expect(schema.safeParse({ universe: 'ndx' }).success).toBe(true);
    expect(schema.safeParse({ universe: 'all' }).success).toBe(true);
    // Default value applied when universe is omitted.
    const parsed = schema.safeParse({});
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect((parsed.data as { universe: string }).universe).toBe('sp500');
    }
  });

  // ── get_trading_halts (task-2286, feature-2260) ───────────────
  it('get_trading_halts GETs /trading-halts with no params', async () => {
    const tool = toolMap.get('get_trading_halts')!;
    await tool.handler({});
    expect(client.get).toHaveBeenCalledWith('/trading-halts');
  });

  it('get_trading_halts: an empty halt list is a success result, not an error', async () => {
    client.get.mockResolvedValue({ success: true, data: { halts: [], count: 0 } });
    const result = await toolMap.get('get_trading_halts')!.handler({});
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent.data.data.halts).toEqual([]);
  });

  it('get_trading_halts keeps every API field on a recent halt row and adds haltAgeDays + asOf', async () => {
    const row = {
      ticker: 'INHD',
      market: 'NASDAQ',
      haltCode: 'T12',
      reason: 'Additional information requested by NASDAQ',
      haltedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      resumptionAt: null,
    };
    client.get.mockResolvedValue({ success: true, data: { halts: [row], count: 1 } });
    const result = await toolMap.get('get_trading_halts')!.handler({});
    const data = result.structuredContent.data.data;
    expect(data.halts[0]).toMatchObject(row);
    expect(data.halts[0].longRunning).toBe(false);
    expect(typeof data.halts[0].haltAgeDays).toBe('number');
    expect(typeof data.asOf).toBe('string');
    expect(data.count).toBe(1);
  });

  it('get_trading_halts moves a years-old halt out of `halts` into longRunningHalts', async () => {
    const old = {
      ticker: 'SVA', market: 'NASDAQ', haltCode: 'T12', reason: null,
      haltedAt: '2019-02-01T14:00:00.000Z', resumptionAt: null,
    };
    client.get.mockResolvedValue({ success: true, data: { halts: [old], count: 1 } });
    const result = await toolMap.get('get_trading_halts')!.handler({});
    const data = result.structuredContent.data.data;
    expect(data.halts).toEqual([]);
    expect(data.count).toBe(0);
    expect(data.longRunningCount).toBe(1);
    expect(data.longRunningHalts[0]).toMatchObject({ ticker: 'SVA', longRunning: true });
    expect(data.longRunningHalts[0].haltAgeDays).toBeGreaterThan(365);
  });
});
