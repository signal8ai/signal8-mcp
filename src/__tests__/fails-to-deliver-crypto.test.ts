/**
 * get_fails_to_deliver / get_fails_to_deliver_leaders / get_crypto_fear_greed
 * (2026-12-27): route wiring, parameter pass-through, the absence rule and the
 * attribution requirement in the descriptions.
 */
import { describe, expect, it, vi } from 'vitest';
import { registerFailsToDeliverTools } from '../tools/fails-to-deliver.js';
import { registerCryptoFearGreedTools } from '../tools/crypto-fear-greed.js';
import { CapturingServer, createMockClient } from './helpers.js';

function setup(name: string) {
  const server = new CapturingServer();
  const client = createMockClient();
  const get = vi.spyOn(client, 'get').mockResolvedValue({ days: [] } as never);
  registerFailsToDeliverTools(server as never, client);
  registerCryptoFearGreedTools(server as never, client);
  const tool = server.tools.find((t) => t.name === name);
  if (!tool) throw new Error(`${name} not registered`);
  return { tool, get };
}

describe('get_fails_to_deliver', () => {
  it('calls the per-company route, with from/to only when given', async () => {
    const { tool, get } = setup('get_fails_to_deliver');
    await tool.handler({ ticker: 'ABCD' });
    expect(get).toHaveBeenCalledWith('/companies/ABCD/fails-to-deliver', {});
    await tool.handler({ ticker: 'ABCD', from: '2026-01-01', to: '2026-03-31' });
    expect(get).toHaveBeenLastCalledWith('/companies/ABCD/fails-to-deliver', { from: '2026-01-01', to: '2026-03-31' });
  });

  it('states the balance basis and that a missing date is not zero', () => {
    const d = String(setup('get_fails_to_deliver').tool.config.description);
    expect(d).toMatch(/cumulative balance/);
    expect(d).toMatch(/not_in_files/);
    expect(d).toMatch(/not_measured/);
    expect(d).toMatch(/different from a measured zero/);
    expect(d).toMatch(/coverageStart/);
  });
});

describe('get_fails_to_deliver_leaders', () => {
  it('passes filters as strings', async () => {
    const { tool, get } = setup('get_fails_to_deliver_leaders');
    await tool.handler({ from: '2026-11-01', to: '2026-11-30', minValue: 1_000_000, sortBy: 'quantity', limit: 10, includeFunds: true });
    expect(get).toHaveBeenCalledWith('/fails-to-deliver/leaders', {
      from: '2026-11-01',
      to: '2026-11-30',
      minValue: '1000000',
      sortBy: 'quantity',
      limit: '10',
      includeFunds: 'true',
    });
  });

  it('rejects a limit above 200', () => {
    const { tool } = setup('get_fails_to_deliver_leaders');
    const shape = tool.config.inputSchema as { safeParse: (v: unknown) => { success: boolean } };
    expect(shape.safeParse({ limit: 200 }).success).toBe(true);
    expect(shape.safeParse({ limit: 201 }).success).toBe(false);
  });
});

describe('get_crypto_fear_greed', () => {
  it('calls the crypto route', async () => {
    const { tool, get } = setup('get_crypto_fear_greed');
    await tool.handler({});
    expect(get).toHaveBeenCalledWith('/crypto/fear-greed', {});
    await tool.handler({ from: '2026-12-01' });
    expect(get).toHaveBeenLastCalledWith('/crypto/fear-greed', { from: '2026-12-01' });
  });

  it('tells the model attribution must be shown next to the data', () => {
    const d = String(setup('get_crypto_fear_greed').tool.config.description);
    expect(d).toMatch(/ATTRIBUTION REQUIRED/);
    expect(d).toMatch(/Alternative\.me/);
    expect(d).toMatch(/right next to/);
    expect(d).toMatch(/never zero/);
  });
});
