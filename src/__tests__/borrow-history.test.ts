/**
 * get_borrow_history (2026-12-04): GET /companies/:ticker/borrow with from /
 * to / intraday passed through, and a description that states the scope and
 * the absence rule without naming the broker.
 */
import { describe, expect, it, vi } from 'vitest';
import { registerCompanyDataTools } from '../tools/company-data.js';
import { CapturingServer, createMockClient } from './helpers.js';

function setup() {
  const server = new CapturingServer();
  const client = createMockClient();
  const get = vi.spyOn(client, 'get').mockResolvedValue({ days: [] } as never);
  registerCompanyDataTools(server as never, client);
  const tool = server.tools.find((t) => t.name === 'get_borrow_history');
  if (!tool) throw new Error('get_borrow_history not registered');
  return { tool, get };
}

describe('get_borrow_history', () => {
  it('calls the borrow route with no params by default', async () => {
    const { tool, get } = setup();
    await tool.handler({ ticker: 'ABCD' });
    expect(get).toHaveBeenCalledWith('/companies/ABCD/borrow', {});
  });

  it('passes from, to and intraday through as strings', async () => {
    const { tool, get } = setup();
    await tool.handler({ ticker: 'ABCD', from: '2026-11-12', to: '2026-11-20', intraday: true });
    expect(get).toHaveBeenCalledWith('/companies/ABCD/borrow', { from: '2026-11-12', to: '2026-11-20', intraday: 'true' });
  });

  it('the schema rejects a free-text date', () => {
    const { tool } = setup();
    const shape = tool.config.inputSchema as { safeParse: (v: unknown) => { success: boolean } };
    expect(shape.safeParse({ ticker: 'ABCD', from: '2026-11-12' }).success).toBe(true);
    expect(shape.safeParse({ ticker: 'ABCD', from: 'last week' }).success).toBe(false);
  });

  it('the description states the scope and the absence rule and names no provider', () => {
    const { tool } = setup();
    const d = String(tool.config.description ?? '');
    expect(d).toMatch(/one broker/);
    expect(d).toMatch(/no utilization/);
    expect(d).toMatch(/not_on_lendable_list/);
    expect(d).toMatch(/not a fee or share count of zero/);
    expect(d).toMatch(/asOf/);
    expect(d).not.toMatch(/ibkr|interactive brokers/i);
  });
});
