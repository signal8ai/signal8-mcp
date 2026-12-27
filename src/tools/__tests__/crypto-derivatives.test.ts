/**
 * Crypto / 24/7 perp MCP tools (2026-12-27): registration, routing, the stock
 * perp derivative label, and that no venue name appears in tool text.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CapturingServer, type CapturedTool } from '../../__tests__/helpers.js';
import { registerCryptoDerivativesTools } from '../crypto-derivatives.js';

import type { Signal8ApiClient } from '../../api-client.js';

describe('crypto derivatives tools', () => {
  let tools: Map<string, CapturedTool>;
  let get: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    const server = new CapturingServer();
    get = vi.fn(async (path: string) => {
      if (path.startsWith('/crypto/derivatives/stock/')) {
        return { success: true, data: { markets: [{ market: 'b1:TSLA', book: 'b1' }, { market: 'b3:TSLA', book: 'b3' }] } };
      }
      return { success: true, data: { ok: true } };
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    registerCryptoDerivativesTools(server as any, { get, post: vi.fn() } as unknown as Signal8ApiClient);
    tools = new Map(server.tools.map((t) => [t.name, t]));
  });

  it('registers six read-only tools without naming the venue', () => {
    expect([...tools.keys()].sort()).toEqual([
      'get_crypto_derivatives_snapshot',
      'get_crypto_funding',
      'get_crypto_open_interest_history',
      'get_crypto_perp_candles',
      'get_stock_perp_history',
      'get_stock_perp_snapshot',
    ]);
    for (const t of tools.values()) {
      expect(t.config.annotations?.readOnlyHint).toBe(true);
      expect(String(t.config.description)).not.toMatch(/hyperliquid|trade\.xyz|—/i);
      expect(String(t.config.description)).toMatch(/not measured|derivative/i);
    }
    expect(String(tools.get('get_stock_perp_snapshot')!.config.description)).toMatch(/not the stock's exchange price/);
  });

  it('funding forwards only the given params', async () => {
    await tools.get('get_crypto_funding')!.handler({ market: 'BTC', from: '2026-12-01' });
    expect(get).toHaveBeenCalledWith('/crypto/derivatives/funding', { market: 'BTC', from: '2026-12-01' });
  });

  it('stock history picks the busiest book, or the named one', async () => {
    await tools.get('get_stock_perp_history')!.handler({ ticker: 'tsla', kind: 'candles', interval: '1h' });
    expect(get).toHaveBeenLastCalledWith('/crypto/derivatives/candles', { market: 'b1:TSLA', interval: '1h' });
    await tools.get('get_stock_perp_history')!.handler({ ticker: 'TSLA', kind: 'open_interest', book: 'b3', interval: '5m' });
    expect(get).toHaveBeenLastCalledWith('/crypto/derivatives/open-interest', { market: 'b3:TSLA' });
    const res = (await tools.get('get_stock_perp_history')!.handler({ ticker: 'TSLA', kind: 'funding', book: 'b9' })) as { content: Array<{ text: string }> };
    expect(res.content[0]!.text).toContain('no_market_on_that_book');
  });
});
