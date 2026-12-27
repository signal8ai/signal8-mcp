/**
 * Per-client MCP tool policy (client-policy.ts, founder 2026-12-26).
 *
 *   - detection from clientInfo, User-Agent and the OAuth token's client claims
 *     (the real prod values: ChatGPT "ChatGPT" + chatgpt.com/connector/oauth/...,
 *     Claude "Claude" + claude.ai/api/mcp/auth_callback), strictest wins
 *   - the tool list per client, over a real MCP client, and the server-side
 *     refusal of a hidden tool
 *   - ChatGPT wording: no "$", no "Upgrade", no checkout link, on the Octo
 *     limit, the free taster, the Pro gate and any backend refusal
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';

import { Signal8ApiClient } from '../api-client.js';
import { DILUTIONSCAN_BRAND, SIGNAL8_BRAND, type McpBrand } from '../brand.js';
import {
  CHATGPT_HIDDEN_TOOLS,
  CLAUDE_HIDDEN_TOOLS,
  CLIENT_POLICIES,
  STRICTNESS,
  NEUTRAL_PLAN_MESSAGE,
  classifyClientInfoName,
  classifyOAuthClient,
  classifyUserAgent,
  detectClient,
  detectClientFromRequest,
  initializeClientName,
  instructionsFor,
  neutralizeMessage,
  neutralizeToolResult,
  oauthClientClaims,
  type McpClientKind,
} from '../client-policy.js';
import { freeTasterNotice } from '../free-taster.js';
import { clearEntitlementCache, createProGate } from '../pro-gate.js';
import { createMcpServer, withOctoInstructions } from '../server.js';
import { END_TRIAL_TOOLS_ENV } from '../tools/billing.js';

/** An unsigned-looking mcp_at_ token with the given payload (the policy never verifies it). */
function token(payload: Record<string, unknown>): string {
  const b = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `mcp_at_${b({ alg: 'HS256', typ: 'JWT' })}.${b(payload)}.sig`;
}

const CHATGPT_TOKEN = token({ sub: '1', cid: 'x', cn: 'ChatGPT', crh: ['chatgpt.com'] });
const CLAUDE_TOKEN = token({ sub: '1', cid: 'y', cn: 'Claude', crh: ['claude.ai'] });

/** Money / selling copy ChatGPT must never see. */
function assertNeutral(text: string): void {
  expect(text).not.toMatch(/\$/);
  expect(text).not.toMatch(/upgrade/i);
  expect(text).not.toMatch(/checkout/i);
  expect(text).not.toMatch(/free for \d+ days|octo plan/i);
}

describe('detection', () => {
  it('clientInfo: openai-mcp is ChatGPT, claude-ai is Claude, Claude Code and others are other', () => {
    expect(classifyClientInfoName('openai-mcp')).toBe('chatgpt');
    expect(classifyClientInfoName('ChatGPT')).toBe('chatgpt');
    expect(classifyClientInfoName('claude-ai')).toBe('claude');
    expect(classifyClientInfoName('claude-code')).toBe('other');
    expect(classifyClientInfoName('cursor-vscode')).toBe('other');
    expect(classifyClientInfoName(undefined)).toBe('other');
  });

  it('client name: legacy initialize clientInfo and the modern (2026-07-28) _meta clientInfo', () => {
    expect(initializeClientName({ method: 'initialize', params: { clientInfo: { name: 'openai-mcp' } } })).toBe('openai-mcp');
    const modern = { method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/clientInfo': { name: 'claude-ai', version: '1' } } } };
    expect(initializeClientName(modern)).toBe('claude-ai');
    expect(initializeClientName([{ method: 'ping' }, modern])).toBe('claude-ai');
    expect(initializeClientName({ method: 'tools/list', params: {} })).toBeNull();
    expect(detectClientFromRequest({}, modern, '')).toBe('claude');
  });

  it('User-Agent: openai-mcp/1.0.0 is ChatGPT, Claude-User is Claude, claude-cli is other', () => {
    expect(classifyUserAgent('openai-mcp/1.0.0')).toBe('chatgpt');
    expect(classifyUserAgent('Claude-User')).toBe('claude');
    expect(classifyUserAgent('claude-cli/2.1.0 (external, cli)')).toBe('other');
    expect(classifyUserAgent('node')).toBe('other');
  });

  it('OAuth client: the DCR records seen on prod', () => {
    expect(classifyOAuthClient('ChatGPT', ['chatgpt.com'])).toBe('chatgpt');
    expect(classifyOAuthClient('Anything', ['chatgpt-staging.com'])).toBe('chatgpt');
    expect(classifyOAuthClient('Claude', ['claude.ai'])).toBe('claude');
    expect(classifyOAuthClient('Some app', ['www.claude.com'])).toBe('claude');
    expect(classifyOAuthClient('Claude Code (signal8)', ['localhost'])).toBe('other');
    expect(classifyOAuthClient('Cursor', ['www.cursor.com'])).toBe('other');
    expect(classifyOAuthClient('Codex', ['127.0.0.1'])).toBe('other');
    expect(classifyOAuthClient(null, null)).toBe('other');
    expect(classifyOAuthClient('Google', ['oauth-redirect.googleusercontent.com'])).toBe('gemini');
    expect(classifyOAuthClient('Perplexity', ['n.perplexity.ai'])).toBe('perplexity');
    expect(classifyOAuthClient('Toffu - Signal8', ['api.toffu.ai'])).toBe('other');
    expect(classifyOAuthClient('Grok', ['grok.com'])).toBe('grok');
    expect(classifyUserAgent('grok-connectors-manager/0.1.0')).toBe('grok');
  });

  it('the policy table is monotonic: each family hides at least what the next, laxer one hides', () => {
    for (let i = 0; i + 1 < STRICTNESS.length; i++) {
      const strict = CLIENT_POLICIES[STRICTNESS[i]!].hiddenTools;
      for (const t of CLIENT_POLICIES[STRICTNESS[i + 1]!].hiddenTools) expect(strict.has(t), `${STRICTNESS[i]} ${t}`).toBe(true);
    }
    for (const k of ['chatgpt', 'gemini', 'perplexity', 'grok', 'claude'] as const) expect(CLIENT_POLICIES[k].neutralCommerce).toBe(true);
    expect(CLIENT_POLICIES.other.neutralCommerce).toBe(false);
    expect(CLIENT_POLICIES.other.hiddenTools.size).toBe(0);
  });

  it('the strictest signal wins, so a spoof can only remove tools', () => {
    expect(detectClient({ clientInfoName: 'claude-ai', userAgent: 'openai-mcp/1.0.0' })).toBe('chatgpt');
    expect(detectClient({ clientInfoName: 'cursor', oauthClientName: 'Claude', oauthRedirectHosts: ['claude.ai'] })).toBe('claude');
    expect(detectClient({ userAgent: 'Claude-User', oauthClientName: 'ChatGPT' })).toBe('chatgpt');
    expect(detectClient({})).toBe('other');
  });

  it('reads the token client claims without verifying, and ignores anything malformed', () => {
    expect(oauthClientClaims(CHATGPT_TOKEN)).toEqual({ name: 'ChatGPT', redirectHosts: ['chatgpt.com'] });
    expect(oauthClientClaims('sk_live_abc')).toBeNull();
    expect(oauthClientClaims('mcp_at_not.a-json.token')).toBeNull();
    expect(oauthClientClaims(token({ sub: '1' }))).toEqual({ name: null, redirectHosts: [] });
  });

  it('classifies a request from body + headers + bearer (tools/list carries no clientInfo)', () => {
    const list = { jsonrpc: '2.0', id: 2, method: 'tools/list' };
    expect(detectClientFromRequest({}, list, CHATGPT_TOKEN)).toBe('chatgpt');
    expect(detectClientFromRequest({}, list, CLAUDE_TOKEN)).toBe('claude');
    expect(detectClientFromRequest({ 'user-agent': 'openai-mcp/1.0.0' }, list, '')).toBe('chatgpt');
    const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'claude-ai', version: '0.1.0' } } };
    expect(detectClientFromRequest({}, init, '')).toBe('claude');
    expect(detectClientFromRequest({ 'user-agent': 'node' }, list, 'sk_live_abc')).toBe('other');
  });
});

/* ── Over a real MCP client ───────────────────────────────────────── */

function api(fetchImpl?: () => Response): Signal8ApiClient {
  if (fetchImpl) vi.stubGlobal('fetch', vi.fn(async () => fetchImpl()));
  return new Signal8ApiClient({ baseUrl: 'http://backend.test/api/v1/public', apiKey: 'mcp_at_x', brand: 'signal8' });
}

async function connect(kind: McpClientKind, brand: McpBrand = SIGNAL8_BRAND, client: Signal8ApiClient = api()) {
  const server = createMcpServer(client, brand, kind);
  const c = new Client({ name: 'test', version: '0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), c.connect(b)]);
  return c;
}

async function toolNames(kind: McpClientKind, brand: McpBrand = SIGNAL8_BRAND): Promise<string[]> {
  return (await (await connect(kind, brand)).listTools()).tools.map((t) => t.name);
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

function texts(res: { content?: unknown }): string {
  return ((res.content ?? []) as Array<{ text: string }>).map((c) => c.text).join('\n');
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env[END_TRIAL_TOOLS_ENV];
  clearEntitlementCache();
});

describe('tools/list per client', () => {
  // Counts are relative to the default list (pinned by the catalog test), so this
  // file holds on any branch whatever the total tool count is.
  it('generic clients keep the full default list (unchanged)', async () => {
    const all = await toolNames('other');
    expect(new Set(all).size).toBe(all.length);
    for (const t of ['draft_order', 'create_pro_crypto_payment', 'get_crypto_payment_status', 'ask_octo']) expect(all).toContain(t);
  });

  it('ChatGPT: no draft_order, no crypto tools (default minus 3); ask_octo stays', async () => {
    const names = await toolNames('chatgpt');
    expect(names).toHaveLength((await toolNames('other')).length - 3);
    for (const t of CHATGPT_HIDDEN_TOOLS) expect(names).not.toContain(t);
    expect(names).toContain('ask_octo');
    expect(names).toContain('get_octo_answer');
  });

  it('Gemini, Perplexity and Grok get the ChatGPT set (default minus 3)', async () => {
    const expected = (await toolNames('chatgpt')).sort();
    for (const kind of ['gemini', 'perplexity', 'grok'] as const) {
      const names = await toolNames(kind);
      expect([...names].sort()).toEqual(expected);
      expect(names).not.toContain('draft_order');
      expect(names).not.toContain('create_pro_crypto_payment');
    }
  });

  it('Claude: no crypto tools (default minus 2); draft_order and ask_octo stay', async () => {
    const names = await toolNames('claude');
    expect(names).toHaveLength((await toolNames('other')).length - 2);
    for (const t of CLAUDE_HIDDEN_TOOLS) expect(names).not.toContain(t);
    expect(names).toContain('draft_order');
    expect(names).toContain('ask_octo');
  });

  it('end-trial tools (when switched on) are hidden from every directory client, kept for generic', async () => {
    process.env[END_TRIAL_TOOLS_ENV] = 'true';
    expect(await toolNames('other')).toContain('end_trial_confirm');
    for (const kind of ['chatgpt', 'claude', 'gemini', 'perplexity'] as const) {
      const names = await toolNames(kind);
      expect(names, kind).not.toContain('end_trial_preview');
      expect(names, kind).not.toContain('end_trial_confirm');
    }
  });

  it('DilutionScan on a directory client drops the Signal8 Pro cross-sell tool', async () => {
    expect(await toolNames('other', DILUTIONSCAN_BRAND)).toContain('get_signal8_pro_coverage');
    expect(await toolNames('chatgpt', DILUTIONSCAN_BRAND)).not.toContain('get_signal8_pro_coverage');
    expect(await toolNames('claude', DILUTIONSCAN_BRAND)).not.toContain('get_signal8_pro_coverage');
  });

  it('every tool a directory client sees states all three behaviour hints and a title', async () => {
    for (const kind of ['chatgpt', 'claude'] as const) {
      for (const t of (await (await connect(kind)).listTools()).tools) {
        const a = t.annotations ?? {};
        expect(typeof a.readOnlyHint, `${kind} ${t.name}`).toBe('boolean');
        expect(typeof a.destructiveHint, `${kind} ${t.name}`).toBe('boolean');
        expect(typeof a.openWorldHint, `${kind} ${t.name}`).toBe('boolean');
        expect(typeof a.title, `${kind} ${t.name}`).toBe('string');
      }
    }
  });

  it('instructions never name a hidden tool', () => {
    const base = withOctoInstructions(SIGNAL8_BRAND);
    expect(base).toContain('`create_pro_crypto_payment`');
    for (const kind of ['chatgpt', 'claude', 'gemini', 'perplexity'] as const) {
      expect(instructionsFor(kind, base)).not.toContain('crypto_payment');
      expect(instructionsFor(kind, base)).not.toMatch(/upgrade/i);
    }
    expect(instructionsFor('other', base)).toBe(base);
  });
});

describe('hidden tools are refused server-side', () => {
  it('ChatGPT cannot call draft_order or the crypto tools, and the backend is never asked', async () => {
    const fetchSpy = vi.fn(async () => json(200, { data: { drafted: true } }));
    vi.stubGlobal('fetch', fetchSpy);
    const c = await connect('chatgpt');
    for (const name of ['draft_order', 'create_pro_crypto_payment', 'get_crypto_payment_status']) {
      const res = await c
        .callTool({ name, arguments: { ticker: 'AAPL', side: 'buy', quantity: 1, plan: 'monthly', pay_currency: 'btc', order_id: `s8c_${'a'.repeat(32)}` } })
        .then((r) => ({ isError: r.isError === true, text: texts(r) }))
        .catch((error: unknown) => ({ isError: true, text: String(error) }));
      expect(res.isError, name).toBe(true);
      expect(res.text).toMatch(/not found/i);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('Claude cannot call the crypto tools but can still draft', async () => {
    const fetchSpy = vi.fn(async () => json(200, { data: { drafted: true, confirmUrl: 'https://signal8.ai/trade/confirm/x' } }));
    vi.stubGlobal('fetch', fetchSpy);
    const c = await connect('claude');
    const crypto = await c
      .callTool({ name: 'create_pro_crypto_payment', arguments: { plan: 'monthly', pay_currency: 'btc' } })
      .then((r) => ({ isError: r.isError === true, text: texts(r) }))
      .catch((error: unknown) => ({ isError: true, text: String(error) }));
    expect(crypto.isError).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    const draft = await c.callTool({ name: 'draft_order', arguments: { ticker: 'AAPL', side: 'buy', quantity: 1 } });
    expect(draft.isError).toBeFalsy();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

/* ── ChatGPT wording ──────────────────────────────────────────────── */

const OCTO_LIMIT_BEFORE =
  "You've used your free Octo question for today. Signal8 Pro gives you much more Octo. Resets in 3 hr 12 min. " +
  'Upgrade to Pro: https://signal8.ai/checkout/start?t=p1.abc.sig Or get the Octo plan ($14.99/mo, about 100 questions a month): https://signal8.ai/octo/usage';

describe('neutral wording for directory clients', () => {
  it.each(['chatgpt', 'claude'] as const)('the ask_octo limit refusal (%s): facts and reset kept, selling removed', async (kind) => {
    const client = api(() =>
      json(429, {
        error: {
          code: 'USAGE_LIMIT',
          message: OCTO_LIMIT_BEFORE,
          details: { window: 'day', upgradeUrl: 'https://signal8.ai/checkout/start?t=p1.abc.sig', octoPlanUrl: 'https://signal8.ai/octo/usage' },
        },
      }),
    );
    const c = await connect(kind, SIGNAL8_BRAND, client);
    const res = await c.callTool({ name: 'ask_octo', arguments: { question: 'Is ABCD diluting?' } });
    const t = texts(res);
    expect(res.isError).toBe(true);
    assertNeutral(t);
    expect(t).toContain("You've used your free Octo question for today.");
    expect(t).toContain('Resets in 3 hr 12 min.');
    expect(t).toContain(NEUTRAL_PLAN_MESSAGE);
    expect(t).not.toContain('octoPlanUrl');
  });

  it('a generic client still gets the backend wording verbatim', async () => {
    const client = api(() => json(429, { error: { code: 'USAGE_LIMIT', message: OCTO_LIMIT_BEFORE } }));
    const c = await connect('other', SIGNAL8_BRAND, client);
    expect(texts(await c.callTool({ name: 'ask_octo', arguments: { question: 'q' } }))).toContain('Upgrade to Pro');
  });

  it('the free-taster line has the count only', async () => {
    const client = api(() =>
      json(200, { data: { ticker: 'AAPL', price: 1 } }, {
        'X-Signal8-Free-Calls-Remaining': '7',
        'X-Signal8-Free-Calls-Limit': '10',
        'X-Signal8-Free-Calls-Upgrade-Url': 'https://signal8.ai/checkout/start?t=p1.abc.sig',
      }),
    );
    const c = await connect('chatgpt', SIGNAL8_BRAND, client);
    const t = texts(await c.callTool({ name: 'get_quote', arguments: { ticker: 'AAPL' } }));
    expect(t).toContain('Free Signal8 calls left today: 7 of 10 (resets at midnight ET).');
    expect(t).not.toMatch(/unlocks|signal8\.ai\/pro|checkout/i);
    expect(freeTasterNotice({ remaining: 7, limit: 10, resetsAt: null, upgradeUrl: null }, { neutral: true })).toBe(
      'Free Signal8 calls left today: 7 of 10 (resets at midnight ET).',
    );
  });

  it('a backend PRO_REQUIRED / taster refusal loses its pitch, trial offer and upgradeUrl', async () => {
    const client = api(() =>
      json(403, {
        error: {
          code: 'PRO_REQUIRED',
          message:
            "You have used today's 10 free Signal8 calls. They reset at midnight ET (in about 3 hours). Try Signal8 Pro free for 7 days at https://signal8.ai/pro to unlock every tool with no daily cap. An existing connection starts working within a few minutes of upgrading; there is no need to reconnect.",
          details: { upgradeUrl: 'https://signal8.ai/pro', trialDays: 7, resetsAt: '2026-12-27T05:00:00Z' },
        },
      }),
    );
    const c = await connect('chatgpt', SIGNAL8_BRAND, client);
    const res = await c.callTool({ name: 'get_quote', arguments: { ticker: 'AAPL' } });
    const t = texts(res);
    assertNeutral(t);
    expect(t).toContain("You have used today's 10 free Signal8 calls.");
    expect(t).toContain(NEUTRAL_PLAN_MESSAGE);
    expect(t).not.toContain('trialDays');
    expect(t).toContain('resetsAt');
  });

  it('the Enterprise rate-limit pitch with a price is removed', () => {
    const out = neutralizeMessage(
      'Daily request limit reached. The Enterprise plan is $199 a month for 100,000 requests a day, and you can start it yourself at https://signal8.ai/checkout/enterprise now.',
    );
    assertNeutral(out);
    expect(out).toBe(`Daily request limit reached. ${NEUTRAL_PLAN_MESSAGE}`);
  });

  it('the DilutionScan Pro gate says the plan does not include it, with no upgrade', async () => {
    const client = new Signal8ApiClient({ baseUrl: 'http://backend.test/api/v1/public', apiKey: 'sk_live_x', brand: 'dilutionscan' });
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { tier: 'free', proAccess: false, sandbox: false })));
    const denial = await createProGate(client, DILUTIONSCAN_BRAND, Date.now, 'chatgpt')();
    const t = texts(denial!);
    assertNeutral(t);
    expect(t).toContain('This needs a DilutionScan plan that includes it. Plans: https://dilutionscan.com/pricing');
    expect(t).not.toContain('upgradeUrl');
    clearEntitlementCache();
    const generic = await createProGate(client, DILUTIONSCAN_BRAND, Date.now, 'other')();
    expect(texts(generic!)).toContain('Upgrade at');
  });

  it('success data is untouched apart from purchase fields and the taster note', () => {
    const data = {
      rows: [{ ticker: 'AAPL', price: 190.5, note: 'Analyst upgrade to Buy, $250 target' }],
      meta: { freeTaster: { rowsShown: 5, note: 'Free accounts see the top 5 rows. Signal8 Pro shows the full board: https://signal8.ai/pro' } },
      upgradeUrl: 'https://signal8.ai/pro',
    };
    const out = neutralizeToolResult({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: { data } });
    const parsed = JSON.parse(out.content[0]!.text) as typeof data;
    expect(parsed.rows[0]).toEqual(data.rows[0]);
    expect(parsed.meta.freeTaster.note).toBe(`Free accounts see the top 5 rows. ${NEUTRAL_PLAN_MESSAGE}`);
    expect('upgradeUrl' in parsed).toBe(false);
    expect((out.structuredContent as { data: Record<string, unknown> }).data.upgradeUrl).toBeUndefined();
  });

  it('the ask_octo description does not advertise the upgrade', async () => {
    const tools = (await (await connect('chatgpt')).listTools()).tools;
    const octo = tools.find((t) => t.name === 'ask_octo')!;
    expect(octo.description).not.toMatch(/upgrade|octo plan/i);
  });
});
