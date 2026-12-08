/**
 * 23/5 (2026-12-05): get_intraday_bars documents the overnight session in its
 * `extended` window and still forwards `extended=true` unchanged.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod/v4';
import { registerIntradayTools } from '../intraday.js';
import { CapturingServer, type CapturedTool } from '../../__tests__/helpers.js';
import type { Signal8ApiClient } from '../../api-client.js';

describe('intraday tools: overnight session', () => {
  let tool: CapturedTool;
  let get: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    const server = new CapturingServer();
    get = vi.fn().mockResolvedValue({ ok: true });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    registerIntradayTools(server as any, { get, post: vi.fn() } as unknown as Signal8ApiClient);
    tool = server.tools.find((t) => t.name === 'get_intraday_bars')!;
  });

  it('describes extended as overnight + premarket + after-hours, anchored at the 21:00 overnight start', () => {
    const schema = tool.config.inputSchema as z.ZodObject<z.ZodRawShape>;
    const ext = schema.shape.extended.description ?? '';
    expect(ext).toContain('overnight (21:00 ET the previous evening to 04:00 ET)');
    expect(ext).toContain("anchored at the trade date's 21:00 ET overnight start");
    expect(ext).not.toContain('anchored at 04:00 ET.');
    expect(String(tool.config.description)).toContain('overnight (21:00 the previous evening to 04:00 ET');
    for (const d of [ext, String(tool.config.description)]) expect(d).not.toContain('—');
  });

  it('forwards extended=true to the route', async () => {
    await tool.handler({ ticker: 'AAPL', resolution: '5', from: 1, to: 2, extended: true });
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][1]).toMatchObject({ resolution: '5', from: '1', to: '2', extended: 'true' });
  });
});
