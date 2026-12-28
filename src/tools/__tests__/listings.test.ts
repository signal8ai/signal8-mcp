/**
 * get_listing_universe + get_listing_status (2026-12-27): paths, query
 * params, input validation, and the honesty rules the descriptions carry
 * (symbol reuse, delisted is not failure, null = not measured).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CapturingServer, type CapturedTool } from '../../__tests__/helpers.js';
import { registerListingTools } from '../listings.js';

import type { Signal8ApiClient } from '../../api-client.js';

let server: CapturingServer;
let get: ReturnType<typeof vi.fn>;
const tool = (name: string): CapturedTool => server.tools.find((t) => t.name === name)!;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shape = (name: string): Record<string, any> => (tool(name).config.inputSchema as any).shape;

beforeEach(() => {
  server = new CapturingServer();
  get = vi.fn().mockResolvedValue({ data: { rows: [] } });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registerListingTools(server as any, { get } as unknown as Signal8ApiClient);
});

describe('get_listing_universe', () => {
  it('is registered read-only with these params', () => {
    expect(tool('get_listing_universe').config.annotations?.readOnlyHint).toBe(true);
    expect(Object.keys(shape('get_listing_universe')).sort()).toEqual(
      ['cursor', 'date', 'exchange', 'limit', 'lookbackSessions', 'minPrice', 'minVolume', 'types'],
    );
  });

  it('sends the date alone by default, and every filter as a string', async () => {
    await tool('get_listing_universe').handler({ date: '2008-06-27' });
    expect(get).toHaveBeenLastCalledWith('/listings/universe', { date: '2008-06-27' });
    await tool('get_listing_universe').handler({
      date: '2008-06-27', lookbackSessions: 3, exchange: ['XNYS', 'XNAS'], types: ['cs', 'ADRC'], minPrice: 1, minVolume: 1000, cursor: '$gm', limit: 100,
    });
    expect(get).toHaveBeenLastCalledWith('/listings/universe', {
      date: '2008-06-27', lookbackSessions: '3', exchange: 'XNYS,XNAS', types: 'CS,ADRC', minPrice: '1', minVolume: '1000', cursor: 'GM', limit: '100',
    });
  });

  it('validates the date, the exchange codes and the page size', () => {
    const s = shape('get_listing_universe');
    expect(s.date.safeParse('2008-6-27').success).toBe(false);
    expect(s.exchange.safeParse(['OTC']).success).toBe(false);
    expect(s.limit.safeParse(501).success).toBe(false);
  });

  it('the description says what a backtester must know', () => {
    const d = tool('get_listing_universe').config.description as string;
    expect(d).toMatch(/including ones since delisted/);
    expect(d).toMatch(/reused/);
    expect(d).toMatch(/not a claim the company failed/);
    expect(d).toMatch(/null means not measured/);
  });
});

describe('get_listing_status', () => {
  it('calls the per-ticker path, symbol normalised, date optional', async () => {
    await tool('get_listing_status').handler({ ticker: '$brk.b' });
    expect(get).toHaveBeenLastCalledWith('/listings/status/BRK.B', {});
    await tool('get_listing_status').handler({ ticker: 'LEH', date: '2008-06-27' });
    expect(get).toHaveBeenLastCalledWith('/listings/status/LEH', { date: '2008-06-27' });
  });

  it('refuses a symbol that could change the path', () => {
    expect(shape('get_listing_status').ticker.safeParse('../x').success).toBe(false);
    expect(shape('get_listing_status').ticker.safeParse('..').success).toBe(false);
  });
});
