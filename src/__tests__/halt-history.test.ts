/**
 * get_halt_history (2026-12-28): route wiring, optional params, schema bounds,
 * and a description that states the per-day coverage rule.
 */
import { describe, expect, it, vi } from 'vitest';
import { registerHaltHistoryTools } from '../tools/halt-history.js';
import { CapturingServer, createMockClient } from './helpers.js';

function setup() {
  const server = new CapturingServer();
  const client = createMockClient();
  const get = vi.spyOn(client, 'get').mockResolvedValue({ halts: [] } as never);
  registerHaltHistoryTools(server as never, client);
  const tool = server.tools.find((t) => t.name === 'get_halt_history');
  if (!tool) throw new Error('get_halt_history not registered');
  return { tool, get };
}

describe('get_halt_history', () => {
  it('calls /trading-halts/history with only the given params', async () => {
    const { tool, get } = setup();
    await tool.handler({ from: '2024-10-01', to: '2024-10-31' });
    expect(get).toHaveBeenCalledWith('/trading-halts/history', { from: '2024-10-01', to: '2024-10-31' });
    await tool.handler({ from: '2024-10-01', to: '2024-10-31', ticker: 'HOID', codes: ['LULD', 'T1'], limit: 500, cursor: 'abc' });
    expect(get).toHaveBeenLastCalledWith('/trading-halts/history', {
      from: '2024-10-01',
      to: '2024-10-31',
      ticker: 'HOID',
      codes: 'LULD,T1',
      limit: '500',
      cursor: 'abc',
    });
  });

  it('requires the window and bounds codes and limit', () => {
    const shape = setup().tool.config.inputSchema as { safeParse: (v: unknown) => { success: boolean } };
    expect(shape.safeParse({ from: '2024-10-01', to: '2024-10-31' }).success).toBe(true);
    expect(shape.safeParse({ from: '2024-10-01' }).success).toBe(false);
    expect(shape.safeParse({ from: 'last week', to: '2024-10-31' }).success).toBe(false);
    expect(shape.safeParse({ from: '2024-10-01', to: '2024-10-31', codes: ['T1;DROP'] }).success).toBe(false);
    expect(shape.safeParse({ from: '2024-10-01', to: '2024-10-31', limit: 1001 }).success).toBe(false);
  });

  it('states that unread days are not "no halts", names LULD, and names no data vendor', () => {
    const d = String(setup().tool.config.description);
    expect(d).toMatch(/notFetchedDays/);
    expect(d).toMatch(/not\s+"no halts"/);
    expect(d).toMatch(/LUDP/);
    expect(d).not.toMatch(/nasdaq\s*trader|nasdaqtrader/i);
  });
});
