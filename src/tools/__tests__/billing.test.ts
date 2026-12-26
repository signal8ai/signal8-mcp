/**
 * end_trial_preview / end_trial_confirm (2026-12-26): dark unless
 * SIGNAL8_MCP_END_TRIAL_TOOLS=true, Signal8 brand only, and their descriptions
 * ask for the user's explicit OK before the charge.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type Signal8ApiClient } from '../../api-client.js';
import { DILUTIONSCAN_BRAND, SIGNAL8_BRAND } from '../../brand.js';
import { CapturingServer, createMockClient } from '../../__tests__/helpers.js';
import { policyViolations } from '../../__tests__/description-policy.test.js';
import { askUserToApprove, END_TRIAL_TOOLS_ENV, endTrialToolsEnabled, registerBillingTools } from '../billing.js';
import { registerAllTools } from '../index.js';

const NAMES = ['end_trial_preview', 'end_trial_confirm'];

afterEach(() => {
  delete process.env[END_TRIAL_TOOLS_ENV];
});

function names(brand = SIGNAL8_BRAND): string[] {
  const server = new CapturingServer();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registerAllTools(server as any, createMockClient(), brand);
  return server.tools.map((t) => t.name);
}

describe('registration', () => {
  it('is dark by default: the public tool list is unchanged', () => {
    expect(endTrialToolsEnabled({})).toBe(false);
    expect(names().filter((n) => NAMES.includes(n))).toEqual([]);
  });

  it('the env flag adds both tools on Signal8 only', () => {
    process.env[END_TRIAL_TOOLS_ENV] = 'true';
    expect(names().filter((n) => NAMES.includes(n)).sort()).toEqual([...NAMES].sort());
    expect(names(DILUTIONSCAN_BRAND).filter((n) => NAMES.includes(n))).toEqual([]);
  });
});

describe('tools', () => {
  function setup() {
    const server = new CapturingServer();
    const post = vi.fn().mockResolvedValue({ data: { ok: true } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    registerBillingTools(server as any, { post } as unknown as Signal8ApiClient);
    return { server, post };
  }

  it('preview posts to the preview route; confirm passes the code unchanged', async () => {
    const { server, post } = setup();
    await server.tools.find((t) => t.name === 'end_trial_preview')!.handler({});
    expect(post).toHaveBeenCalledWith('/account/end-trial/preview', {});
    await server.tools.find((t) => t.name === 'end_trial_confirm')!.handler({ confirmCode: 'ABCD2345' });
    expect(post).toHaveBeenLastCalledWith('/account/end-trial/confirm', { confirmCode: 'ABCD2345' });
  });

  it('descriptions ask for the price to be shown and an explicit OK, and pass the directory policy', () => {
    const { server } = setup();
    for (const t of server.tools) {
      const d = String(t.config.description);
      expect(d).toMatch(/explicit/);
      expect(policyViolations(t.name, d)).toEqual([]);
    }
    const confirm = server.tools.find((t) => t.name === 'end_trial_confirm')!;
    expect((confirm.config.annotations as { destructiveHint?: boolean }).destructiveHint).toBe(true);
  });
});

describe('elicitation on end_trial_confirm (SDK elicitInput)', () => {
  function withElicit(result: { action: string; content?: Record<string, unknown> } | Error, capable = true) {
    const server = new CapturingServer() as CapturingServer & { server: unknown };
    const elicitInput = vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    });
    server.server = { getClientCapabilities: () => (capable ? { elicitation: {} } : {}), elicitInput };
    const post = vi.fn().mockResolvedValue({ data: { confirmCode: 'ABCD2345', amountDueTodayFormatted: '$29.50' } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    registerBillingTools(server as any, { post } as unknown as Signal8ApiClient);
    const tool = (n: string) => server.tools.find((t) => t.name === n)!;
    return { server, post, elicitInput, tool };
  }

  it('asks the user with the previewed amount; approve ⇒ confirm is posted', async () => {
    const h = withElicit({ action: 'accept', content: { approve: true } });
    await h.tool('end_trial_preview').handler({});
    await h.tool('end_trial_confirm').handler({ confirmCode: 'ABCD2345' });
    expect((h.elicitInput.mock.calls[0] as unknown[])[0]).toMatchObject({ message: expect.stringContaining('$29.50') });
    expect(h.post).toHaveBeenLastCalledWith('/account/end-trial/confirm', { confirmCode: 'ABCD2345' });
  });

  it.each([
    ['decline', { action: 'decline' }],
    ['cancel', { action: 'cancel' }],
    ['accept without approve', { action: 'accept', content: { approve: false } }],
  ])('%s ⇒ nothing posted, not charged', async (_l, r) => {
    const h = withElicit(r);
    const out = (await h.tool('end_trial_confirm').handler({ confirmCode: 'ABCD2345' })) as { content: Array<{ text: string }> };
    expect(h.post).not.toHaveBeenCalledWith('/account/end-trial/confirm', expect.anything());
    expect(out.content[0]!.text).toContain('nothing was charged');
  });

  it('no capability or an elicitation error ⇒ falls back to the current behaviour', async () => {
    const a = withElicit({ action: 'decline' }, false);
    expect(await askUserToApprove(a.server as never, 'ABCD2345')).toBe('unsupported');
    await a.tool('end_trial_confirm').handler({ confirmCode: 'ABCD2345' });
    expect(a.post).toHaveBeenCalledWith('/account/end-trial/confirm', { confirmCode: 'ABCD2345' });
    const b = withElicit(new Error('client gone'));
    expect(await askUserToApprove(b.server as never, 'ABCD2345')).toBe('unsupported');
  });
});
