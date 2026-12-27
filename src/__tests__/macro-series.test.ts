/**
 * list_macro_series / get_macro_series (2026-12-28): route wiring, parameter
 * pass-through, and descriptions that state point-in-time and null semantics
 * without naming a redistributor.
 */
import { describe, expect, it, vi } from 'vitest';
import { registerMacroSeriesTools } from '../tools/macro-series.js';
import { CapturingServer, createMockClient } from './helpers.js';

function setup(name: string) {
  const server = new CapturingServer();
  const client = createMockClient();
  const get = vi.spyOn(client, 'get').mockResolvedValue({ observations: [] } as never);
  registerMacroSeriesTools(server as never, client);
  const tool = server.tools.find((t) => t.name === name);
  if (!tool) throw new Error(`${name} not registered`);
  return { tool, get };
}

describe('list_macro_series', () => {
  it('passes search only when given', async () => {
    const { tool, get } = setup('list_macro_series');
    await tool.handler({});
    expect(get).toHaveBeenCalledWith('/macro/series', {});
    await tool.handler({ search: 'treasury' });
    expect(get).toHaveBeenLastCalledWith('/macro/series', { search: 'treasury' });
  });
});

describe('get_macro_series', () => {
  it('encodes an alias and forwards from/to/as_of/limit', async () => {
    const { tool, get } = setup('get_macro_series');
    await tool.handler({ series: '10y yield' });
    expect(get).toHaveBeenCalledWith('/macro/series/10y%20yield', {});
    await tool.handler({ series: 'CPIAUCSL', from: '2020-01-01', to: '2024-12-31', as_of: '2025-01-15', limit: 50 });
    expect(get).toHaveBeenLastCalledWith('/macro/series/CPIAUCSL', {
      from: '2020-01-01',
      to: '2024-12-31',
      as_of: '2025-01-15',
      limit: '50',
    });
  });

  it('the schema rejects a free-text date', () => {
    const { tool } = setup('get_macro_series');
    const shape = tool.config.inputSchema as { safeParse: (v: unknown) => { success: boolean } };
    expect(shape.safeParse({ series: 'cpi', as_of: '2025-01-15' }).success).toBe(true);
    expect(shape.safeParse({ series: 'cpi', as_of: 'last week' }).success).toBe(false);
  });

  it('describes point in time and null semantics, and names no redistributor', () => {
    const d = String(setup('get_macro_series').tool.config.description);
    expect(d).toMatch(/realtimeStart/);
    expect(d).toMatch(/as_of/);
    expect(d).toMatch(/different from zero/);
    const l = String(setup('list_macro_series').tool.config.description);
    for (const text of [d, l]) {
      expect(text).not.toMatch(/\bFRED\b|St\. Louis|ALFRED/);
    }
  });
});
