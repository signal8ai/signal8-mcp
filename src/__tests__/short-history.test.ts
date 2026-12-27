/**
 * get_short_interest_history / get_short_volume_history (2026-12-27): route
 * wiring, from/to pass-through, and descriptions that keep short interest and
 * short volume apart and state the absence rule.
 */
import { describe, expect, it, vi } from 'vitest';
import { registerShortHistoryTools } from '../tools/short-history.js';
import { CapturingServer, createMockClient } from './helpers.js';

function setup(name: string) {
  const server = new CapturingServer();
  const client = createMockClient();
  const get = vi.spyOn(client, 'get').mockResolvedValue({ days: [] } as never);
  registerShortHistoryTools(server as never, client);
  const tool = server.tools.find((t) => t.name === name);
  if (!tool) throw new Error(`${name} not registered`);
  return { tool, get };
}

describe('get_short_interest_history', () => {
  it('calls the history route, with from/to only when given', async () => {
    const { tool, get } = setup('get_short_interest_history');
    await tool.handler({ ticker: 'ABCD' });
    expect(get).toHaveBeenCalledWith('/companies/ABCD/short-interest/history', {});
    await tool.handler({ ticker: 'ABCD', from: '2026-01-01', to: '2026-06-30' });
    expect(get).toHaveBeenLastCalledWith('/companies/ABCD/short-interest/history', { from: '2026-01-01', to: '2026-06-30' });
  });

  it('describes the rebased series and the empty case', () => {
    const d = String(setup('get_short_interest_history').tool.config.description);
    expect(d).toMatch(/currentBasisHistory/);
    expect(d).toMatch(/no_settlements_on_record/);
    expect(d).toMatch(/different from zero short interest/);
  });
});

describe('get_short_volume_history', () => {
  it('calls the short volume route', async () => {
    const { tool, get } = setup('get_short_volume_history');
    await tool.handler({ ticker: 'ABCD', from: '2026-12-01' });
    expect(get).toHaveBeenCalledWith('/companies/ABCD/short-volume/history', { from: '2026-12-01' });
  });

  it('the schema rejects a free-text date', () => {
    const { tool } = setup('get_short_volume_history');
    const shape = tool.config.inputSchema as { safeParse: (v: unknown) => { success: boolean } };
    expect(shape.safeParse({ ticker: 'ABCD', to: '2026-12-01' }).success).toBe(true);
    expect(shape.safeParse({ ticker: 'ABCD', to: 'yesterday' }).success).toBe(false);
  });

  it('says it is daily trade volume, not short interest, and states the absence statuses', () => {
    const d = String(setup('get_short_volume_history').tool.config.description);
    expect(d).toMatch(/one day's trade volume, which is different from short interest/);
    expect(d).toMatch(/not_in_files/);
    expect(d).toMatch(/not_measured/);
    expect(d).toMatch(/different from zero short volume/);
  });
});
