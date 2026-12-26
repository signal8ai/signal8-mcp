/**
 * ask_octo / get_octo_answer (2026-12-26): listed by default, hidden by
 * SIGNAL8_MCP_OCTO_TOOLS=false, Signal8 brand only; the answer comes back as prose with numbered sources, a
 * limit refusal in the backend's own words (reset time + upgrade link), and a
 * caller with no account gets the sign-up message without a backend call.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Signal8ApiError, type Signal8ApiClient } from '../../api-client.js';
import { DILUTIONSCAN_BRAND, SIGNAL8_BRAND } from '../../brand.js';
import { CapturingServer, createMockClient } from '../../__tests__/helpers.js';
import { policyViolations } from '../../__tests__/description-policy.test.js';
import { withOctoInstructions } from '../../server.js';
import { registerAllTools } from '../index.js';
import {
  OCTO_SIGN_UP_MESSAGE,
  OCTO_TOOLS,
  OCTO_TOOLS_ENV,
  octoToolsEnabled,
  registerOctoTools,
  renderOctoText,
} from '../octo.js';

const NAMES: string[] = [...OCTO_TOOLS];
const THREAD = '11111111-2222-4333-8444-555555555555';

afterEach(() => {
  delete process.env[OCTO_TOOLS_ENV];
});

function names(brand = SIGNAL8_BRAND): string[] {
  const server = new CapturingServer();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registerAllTools(server as any, createMockClient(), brand);
  return server.tools.map((t) => t.name);
}

function setup(client: Partial<Signal8ApiClient>) {
  const server = new CapturingServer();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registerOctoTools(server as any, { hasCredential: () => true, ...client } as unknown as Signal8ApiClient);
  const tool = (n: string) => server.tools.find((t) => t.name === n)!;
  return { server, tool };
}

const ANSWER = {
  status: 'answered' as const,
  threadId: THREAD,
  messageId: '9',
  answer: 'ABCD has an active shelf [1].\n\n[table: Warrants (block b1)]',
  sources: [{ n: 1, label: 'S-3 filed 2026-11-02', url: 'https://www.sec.gov/Archives/edgar/data/1/000000000026000001/0000000000-26-000001-index.htm', asOf: '2026-11-02' }],
  blocks: [{ id: 'b1', kind: 'table', title: 'Warrants', data: { kind: 'table', rows: [{ v: null }] } }],
  followups: ['How much cash does ABCD have?'],
  url: `https://signal8.ai/octo/t/${THREAD}`,
};

describe('registration', () => {
  it('the kill switch hides both tools and their workflow', () => {
    process.env[OCTO_TOOLS_ENV] = 'false';
    expect(octoToolsEnabled()).toBe(false);
    expect(names().filter((n) => NAMES.includes(n))).toEqual([]);
    expect(withOctoInstructions(SIGNAL8_BRAND)).toBe(SIGNAL8_BRAND.instructions);
  });

  it('listed by default (no env), with their workflow, on Signal8 only', () => {
    expect(octoToolsEnabled({})).toBe(true);
    expect(names().filter((n) => NAMES.includes(n)).sort()).toEqual([...NAMES].sort());
    expect(names(DILUTIONSCAN_BRAND).filter((n) => NAMES.includes(n))).toEqual([]);
    expect(withOctoInstructions(SIGNAL8_BRAND)).toContain('`get_octo_answer`');
    expect(withOctoInstructions(DILUTIONSCAN_BRAND)).toBe(DILUTIONSCAN_BRAND.instructions);
  });

  it('descriptions say it is metered on the app allowance, pass the directory policy, and name no provider', () => {
    const { server } = setup({});
    for (const t of server.tools) {
      const d = String(t.config.description);
      expect(policyViolations(t.name, d), t.name).toEqual([]);
      expect(d).not.toMatch(/claude|anthropic|opus|sonnet|polygon|fmp|databento|benzinga/i);
    }
    const ask = String(server.tools.find((t) => t.name === 'ask_octo')!.config.description);
    expect(ask).toMatch(/metered/);
    expect(ask).toMatch(/same Octo allowance as the Signal8 app/);
    expect(server.tools.find((t) => t.name === 'ask_octo')!.config.annotations?.readOnlyHint).toBe(false);
    expect(server.tools.find((t) => t.name === 'get_octo_answer')!.config.annotations?.readOnlyHint).toBe(true);
  });
});

describe('ask_octo', () => {
  it('posts the question (follow-up thread, upper-cased ticker) and renders the answer with sources', async () => {
    const post = vi.fn().mockResolvedValue({ data: ANSWER });
    const { tool } = setup({ post });
    const r = await tool('ask_octo').handler({ question: 'Is ABCD diluting?', threadId: THREAD, ticker: 'abcd' });
    expect(post).toHaveBeenCalledWith('/octo/ask', { question: 'Is ABCD diluting?', threadId: THREAD, ticker: 'ABCD' });
    expect(r.isError).toBeUndefined();
    const text = r.content[0].text as string;
    expect(text).toContain('ABCD has an active shelf [1].');
    expect(text).toContain('[1] S-3 filed 2026-11-02 (as of 2026-11-02): https://www.sec.gov/');
    expect(text).toContain('a null figure means not measured, not zero');
    expect(text).toContain('"v":null');
    expect(text).toContain(`Open in Signal8: https://signal8.ai/octo/t/${THREAD}`);
    expect(r.structuredContent.data.threadId).toBe(THREAD);
  });

  it('a still-running answer returns the threadId to poll with', async () => {
    const post = vi.fn().mockResolvedValue({
      data: { status: 'running', threadId: THREAD, pollAfterSeconds: 15, message: 'Octo is still researching this question.', url: 'u' },
    });
    const { tool } = setup({ post });
    const r = await tool('ask_octo').handler({ question: 'Screen everything' });
    expect(r.content[0].text).toContain('Status: running');
    expect(r.content[0].text).toContain(`threadId: ${THREAD}`);
  });

  it('out of allowance: the backend wording with reset and upgrade link, as an error result', async () => {
    const message = "You've used your free Octo question for today. Signal8 Pro gives you much more Octo. Resets in 3 hr 12 min. Upgrade to Pro: https://signal8.ai/pro";
    const post = vi.fn().mockRejectedValue(
      new Signal8ApiError(message, 'RESEARCH_USAGE_LIMIT_REACHED', 429, { window: 'day', resetsAt: '2026-12-27T00:00:00.000Z', upgradeUrl: 'https://signal8.ai/pro' }),
    );
    const { tool } = setup({ post });
    const r = await tool('ask_octo').handler({ question: 'q' });
    expect(r.isError).toBe(true);
    expect(r.content[0].text.startsWith(message)).toBe(true);
    expect(r.content[0].text).toContain('"code":"RESEARCH_USAGE_LIMIT_REACHED"');
    expect(r.content[0].text).toContain('"resetsAt":"2026-12-27T00:00:00.000Z"');
  });

  it('no credential: the sign-up message, and the backend is never called', async () => {
    const post = vi.fn();
    const { tool } = setup({ post, hasCredential: () => false });
    const r = await tool('ask_octo').handler({ question: 'q' });
    expect(post).not.toHaveBeenCalled();
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toBe(OCTO_SIGN_UP_MESSAGE);
    expect(OCTO_SIGN_UP_MESSAGE).toMatch(/one Octo question a day/);
  });

  it('a 401 from the backend also reads as the sign-up message', async () => {
    const post = vi.fn().mockRejectedValue(new Signal8ApiError('bad key', 'INVALID_API_KEY', 401));
    const { tool } = setup({ post });
    expect((await tool('ask_octo').handler({ question: 'q' })).content[0].text).toContain(OCTO_SIGN_UP_MESSAGE);
  });
});

describe('get_octo_answer', () => {
  it('reads the thread answer route', async () => {
    const get = vi.fn().mockResolvedValue({ data: ANSWER });
    const { tool } = setup({ get });
    const r = await tool('get_octo_answer').handler({ threadId: THREAD });
    expect(get).toHaveBeenCalledWith(`/octo/answers/${THREAD}`);
    expect(r.content[0].text).toContain('ABCD has an active shelf [1].');
  });
});

describe('renderOctoText', () => {
  it('truncates a very large blocks payload but keeps the link', () => {
    const big = { ...ANSWER, blocks: [{ id: 'b1', kind: 'table', title: null, data: { s: 'x'.repeat(20_000) } }] };
    const text = renderOctoText(big);
    expect(text).toContain('(truncated;');
    expect(text).toContain('Open in Signal8:');
  });
});
