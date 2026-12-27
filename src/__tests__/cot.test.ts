/**
 * get_cot_positions / get_cot_markets (2026-12-28): route wiring, optional
 * params, schema bounds, and descriptions that state the not-published rule.
 */
import { describe, expect, it, vi } from 'vitest';
import { registerCotTools } from '../tools/cot.js';
import { CapturingServer, createMockClient } from './helpers.js';

function setup(name: string) {
  const server = new CapturingServer();
  const client = createMockClient();
  const get = vi.spyOn(client, 'get').mockResolvedValue({ weeks: [] } as never);
  registerCotTools(server as never, client);
  const tool = server.tools.find((t) => t.name === name);
  if (!tool) throw new Error(`${name} not registered`);
  return { tool, get };
}

describe('get_cot_positions', () => {
  it('calls /cot/positions with only the given params', async () => {
    const { tool, get } = setup('get_cot_positions');
    await tool.handler({ market: 'gold' });
    expect(get).toHaveBeenCalledWith('/cot/positions', { market: 'gold' });
    await tool.handler({ market: '13874A', report_type: 'tff', from: '2025-01-01', to: '2025-06-30' });
    expect(get).toHaveBeenLastCalledWith('/cot/positions', {
      market: '13874A',
      report_type: 'tff',
      from: '2025-01-01',
      to: '2025-06-30',
    });
  });

  it('rejects an unknown report type and a free-text date', () => {
    const shape = setup('get_cot_positions').tool.config.inputSchema as { safeParse: (v: unknown) => { success: boolean } };
    expect(shape.safeParse({ market: 'gold', report_type: 'disaggregated' }).success).toBe(true);
    expect(shape.safeParse({ market: 'gold', report_type: 'combined' }).success).toBe(false);
    expect(shape.safeParse({ market: 'gold', to: 'last week' }).success).toBe(false);
  });

  it('states that null is not published and missing weeks are not zero', () => {
    const d = String(setup('get_cot_positions').tool.config.description);
    expect(d).toMatch(/null means the CFTC did not publish that figure, never zero/);
    expect(d).toMatch(/notReportedWeeks/);
    expect(d).toMatch(/ambiguous_market/);
  });
});

describe('get_cot_markets', () => {
  it('calls /cot/markets and stringifies limit', async () => {
    const { tool, get } = setup('get_cot_markets');
    await tool.handler({});
    expect(get).toHaveBeenCalledWith('/cot/markets', {});
    await tool.handler({ search: 'crude', report_type: 'disaggregated', limit: 5 });
    expect(get).toHaveBeenLastCalledWith('/cot/markets', { search: 'crude', report_type: 'disaggregated', limit: '5' });
  });
});
