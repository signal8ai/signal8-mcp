/**
 * get_bulk_minute_bars (2026-12-27): validates locally, forwards canonical
 * params to GET /bars/bulk/link, returns the link (never bars inline) and
 * scrubs the result through the provider sanitizer like every tool.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerBulkBarsTools, bulkBarsInputSchema, checkBulkBarsInput, bulkBarsParams } from '../bulk-bars.js';
import { CapturingServer, type CapturedTool } from '../../__tests__/helpers.js';
import type { Signal8ApiClient } from '../../api-client.js';

describe('get_bulk_minute_bars', () => {
  let tool: CapturedTool;
  let get: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    const server = new CapturingServer();
    get = vi.fn().mockResolvedValue({ data: { url: 'https://api.signal8.ai/api/v1/public/bars/bulk/download?token=a.b', estimate: { tickerDays: 10 } } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    registerBulkBarsTools(server as any, { get, post: vi.fn() } as unknown as Signal8ApiClient);
    tool = server.tools.find((t) => t.name === 'get_bulk_minute_bars')!;
  });

  it('is read-only and says the bars are not inline', () => {
    expect(tool.config.annotations?.readOnlyHint).toBe(true);
    expect(String(tool.config.description)).toMatch(/bars themselves are not in the reply/);
    expect(String(tool.config.description)).not.toContain('—');
  });

  it('forwards canonical params to the link route', async () => {
    const res = (await tool.handler({ tickers: ['msft', 'AAPL', 'aapl'], from: '2026-01-05', to: '2026-01-09' })) as { content: Array<{ text: string }>; isError?: boolean };
    expect(res.isError).toBeUndefined();
    expect(get).toHaveBeenCalledWith('/bars/bulk/link', {
      tickers: 'MSFT,AAPL',
      from: '2026-01-05',
      to: '2026-01-09',
      timeframe: '1m',
      adjusted: 'true',
      format: 'csv',
      session: 'all',
    });
    expect(JSON.parse(res.content[0].text).data.url).toMatch(/bars\/bulk\/download\?token=/);
  });

  it('omits session for 1d', () => {
    expect(bulkBarsParams({ tickers: ['AAPL'], from: '2026-01-05', to: '2026-01-09', timeframe: '1d' })).not.toHaveProperty('session');
  });

  it('refuses invalid input before calling the API', async () => {
    const res = (await tool.handler({ tickers: ['AAPL'], from: '2026-01-09', to: '2026-01-05' })) as { isError?: boolean; content: Array<{ text: string }> };
    expect(res.isError).toBe(true);
    expect(JSON.parse(res.content[0].text).code).toBe('INVALID_INPUT');
    expect(get).not.toHaveBeenCalled();
  });

  it('caps tickers per timeframe', () => {
    const tickers = Array.from({ length: 101 }, (_, i) => `T${i}`);
    expect(checkBulkBarsInput({ tickers, from: '2026-01-05', to: '2026-01-09' })).toMatch(/At most 100/);
    expect(checkBulkBarsInput({ tickers, from: '2026-01-05', to: '2026-01-09', timeframe: '1d' })).toBeNull();
    expect(checkBulkBarsInput({ tickers: ['A'], from: '2026-01-05', to: '2026-01-09', timeframe: '1d', session: 'regular' })).toMatch(/1m and 5m/);
  });

  it('schema rejects bad symbols and dates', () => {
    expect(bulkBarsInputSchema.safeParse({ tickers: ['AA PL'], from: '2026-01-05', to: '2026-01-09' }).success).toBe(false);
    expect(bulkBarsInputSchema.safeParse({ tickers: ['AAPL'], from: '01/05/2026', to: '2026-01-09' }).success).toBe(false);
    expect(bulkBarsInputSchema.safeParse({ tickers: [], from: '2026-01-05', to: '2026-01-09' }).success).toBe(false);
  });

  it('results pass through the provider sanitizer', async () => {
    get.mockResolvedValueOnce({ data: { source: 'polygon', url: 'u' } });
    const res = (await tool.handler({ tickers: ['AAPL'], from: '2026-01-05', to: '2026-01-09' })) as { content: Array<{ text: string }> };
    expect(res.content[0].text).not.toMatch(/polygon/i);
  });
});
