/**
 * Dual-era serving (v2 MCP SDK, 2026-12-27). Boots the REAL http-transport on
 * an ephemeral port and drives it over HTTP with both protocol eras:
 *
 *   - modern (2026-07-28): per-request `_meta` envelope plus the
 *     MCP-Protocol-Version / Mcp-Method / Mcp-Name headers, `server/discover`
 *   - legacy (2025-11-25, 2025-06-18, 2025-03-26): `initialize`, then plain
 *     requests, each one stateless
 *
 * Under the v1 SDK the modern `server/discover` probe got a 400 "Unsupported
 * protocol version: 2026-07-28". The auth gate (unauth discovery only, RFC 9728
 * 401 otherwise) must hold for both eras.
 */

import { request as httpRequest } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CRYPTO_TOOLS } from '../client-policy.js';

let port = 0;
let close: () => Promise<void> = async () => {};

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function call(host: string, body: unknown, extraHeaders: Record<string, string> = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: '/mcp',
        headers: {
          Host: host,
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          ...extraHeaders,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }),
        );
      },
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

/** A JSON body, or the one SSE `data:` frame a legacy stateless answer uses. */
function rpc(reply: Reply): { result?: Record<string, unknown>; error?: { code: number; message: string; data?: Record<string, unknown> } } {
  const text = reply.body.trim();
  const json = text.startsWith('{') ? text : (text.split('\n').find((l) => l.startsWith('data:')) ?? '').slice(5);
  return JSON.parse(json);
}

const MODERN = '2026-07-28';

function modernMeta(clientName = 'claude-ai', version = MODERN): Record<string, unknown> {
  return {
    'io.modelcontextprotocol/protocolVersion': version,
    'io.modelcontextprotocol/clientCapabilities': {},
    'io.modelcontextprotocol/clientInfo': { name: clientName, version: '1.0.0' },
  };
}

/** A modern request: envelope in `_meta`, mirrored in the required headers. */
function modern(
  host: string,
  method: string,
  params: Record<string, unknown> = {},
  opts: { clientName?: string; version?: string; headers?: Record<string, string> } = {},
): Promise<Reply> {
  const version = opts.version ?? MODERN;
  const headers: Record<string, string> = {
    'MCP-Protocol-Version': version,
    'Mcp-Method': method,
    ...(typeof params.name === 'string' ? { 'Mcp-Name': params.name } : {}),
    ...opts.headers,
  };
  return call(
    host,
    { jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: modernMeta(opts.clientName, version) } },
    headers,
  );
}

function initialize(host: string, protocolVersion: string, headers: Record<string, string> = {}): Promise<Reply> {
  return call(
    host,
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion, capabilities: {}, clientInfo: { name: 'legacy-test-client', version: '0.0.1' } },
    },
    headers,
  );
}

beforeAll(async () => {
  process.env.MCP_PORT = '0';
  process.env.MCP_PUBLIC_URL = 'https://mcp.signal8.ai/mcp';
  process.env.MCP_OAUTH_ISSUER = 'https://api.signal8.ai';
  process.env.MCP_BRAND_HOSTS = 'mcp.dilutionscan.com=dilutionscan';
  // A tool call must never reach a real backend from a unit test.
  process.env.SIGNAL8_API_URL = 'http://127.0.0.1:9/api/v1/public';
  delete process.env.MCP_BRAND;
  const mod = await import('../http-transport.js');
  const server = mod.httpServer;
  await new Promise<void>((r) => (server.listening ? r() : server.once('listening', () => r())));
  const addr = server.address();
  port = typeof addr === 'object' && addr ? addr.port : 0;
  close = () => new Promise<void>((r) => server.close(() => r()));
});

afterAll(async () => {
  await close();
  delete process.env.MCP_BRAND_HOSTS;
  delete process.env.SIGNAL8_API_URL;
});

describe('modern (2026-07-28) clients', () => {
  it('server/discover without a token returns a DiscoverResult with the brand identity', async () => {
    const r = await modern('mcp.signal8.ai', 'server/discover');
    expect(r.status).toBe(200);
    const result = rpc(r).result!;
    expect(result.supportedVersions).toContain(MODERN);
    expect(result.capabilities).toHaveProperty('tools');
    expect(String(result.instructions)).toMatch(/Signal8/);
    const meta = result._meta as Record<string, { name: string; version: string }>;
    expect(meta['io.modelcontextprotocol/serverInfo'].name).toBe('signal8-mcp');
  });

  it('server/discover follows the Host brand', async () => {
    const r = await modern('mcp.dilutionscan.com', 'server/discover');
    expect(r.status).toBe(200);
    const meta = rpc(r).result!._meta as Record<string, { name: string }>;
    expect(meta['io.modelcontextprotocol/serverInfo'].name).toBe('dilutionscan-mcp');
  });

  it('tools/list with a `_meta` envelope lists the tools, param descriptions included', async () => {
    const r = await modern('mcp.signal8.ai', 'tools/list');
    expect(r.status).toBe(200);
    const tools = rpc(r).result!.tools as Array<{ name: string; inputSchema: { properties?: Record<string, { description?: string }> } }>;
    expect(tools.length).toBeGreaterThan(50);
    const search = tools.find((t) => t.name === 'search_companies');
    expect(search?.inputSchema.properties?.query?.description).toMatch(/Search query/);
  });

  it('the modern clientInfo in `_meta` drives the client policy (ChatGPT hides the crypto tools)', async () => {
    const names = async (clientName: string) =>
      (rpc(await modern('mcp.signal8.ai', 'tools/list', {}, { clientName })).result!.tools as Array<{ name: string }>).map(
        (t) => t.name,
      );
    const other = await names('some-ide');
    const chatgpt = await names('openai-mcp');
    expect(other).toContain(CRYPTO_TOOLS[0]);
    expect(chatgpt).not.toContain(CRYPTO_TOOLS[0]);
  });

  it('an unknown protocol version gets the spec -32022 UnsupportedProtocolVersionError', async () => {
    const r = await modern('mcp.signal8.ai', 'server/discover', {}, { version: '2099-01-01' });
    expect(r.status).toBe(400);
    const { error } = rpc(r);
    expect(error?.code).toBe(-32022);
    expect(error?.data?.requested).toBe('2099-01-01');
    expect(error?.data?.supported).toContain(MODERN);
  });

  it('tools/call without a token still gets the RFC 9728 401 challenge', async () => {
    const r = await modern('mcp.signal8.ai', 'tools/call', { name: 'get_quote', arguments: { ticker: 'AAPL' } });
    expect(r.status).toBe(401);
    expect(r.headers['www-authenticate']).toBe(
      'Bearer resource_metadata="https://mcp.signal8.ai/.well-known/oauth-protected-resource/mcp"',
    );
  });

  it('tools/call WITH a token reaches the tool handler (a backend failure is an isError result, not a 4xx)', async () => {
    const r = await modern(
      'mcp.signal8.ai',
      'tools/call',
      { name: 'get_quote', arguments: { ticker: 'AAPL' } },
      { headers: { Authorization: 'Bearer sk_test_x' } },
    );
    expect(r.status).toBe(200);
    const result = rpc(r).result!;
    expect(result.isError).toBe(true);
    expect(Array.isArray(result.content)).toBe(true);
  });

  it('a modern Grok probe still gets the challenge up front (requiresUpfrontAuth)', async () => {
    const r = await modern('mcp.signal8.ai', 'server/discover', {}, { clientName: 'grok-validator' });
    expect(r.status).toBe(401);
  });
});

describe('legacy (initialize-era) clients', () => {
  it.each(['2025-11-25', '2025-06-18', '2025-03-26'])(
    'initialize at %s is answered at that version, then tools/list works statelessly',
    async (version) => {
      const init = await initialize('mcp.signal8.ai', version);
      expect(init.status).toBe(200);
      const result = rpc(init).result!;
      expect(result.protocolVersion).toBe(version);
      expect((result.serverInfo as { name: string }).name).toBe('signal8-mcp');
      expect(result.capabilities).toHaveProperty('tools');

      // A separate HTTP request with no session: answered by a fresh instance.
      const list = await call(
        'mcp.signal8.ai',
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        { 'MCP-Protocol-Version': version },
      );
      expect(list.status).toBe(200);
      const tools = rpc(list).result!.tools as Array<{ name: string }>;
      expect(tools.map((t) => t.name)).toContain('search_companies');
    },
  );

  it('notifications/initialized is accepted without a token', async () => {
    const r = await call('mcp.signal8.ai', { jsonrpc: '2.0', method: 'notifications/initialized' }, {
      'MCP-Protocol-Version': '2025-11-25',
    });
    expect(r.status).toBe(202);
  });

  it('legacy initialize follows the Host brand', async () => {
    const r = await initialize('mcp.dilutionscan.com', '2025-11-25');
    expect((rpc(r).result!.serverInfo as { name: string }).name).toBe('dilutionscan-mcp');
  });

  it('legacy tools/call without a token still 401s with WWW-Authenticate', async () => {
    const r = await call(
      'mcp.signal8.ai',
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_quote', arguments: { ticker: 'AAPL' } } },
      { 'MCP-Protocol-Version': '2025-11-25' },
    );
    expect(r.status).toBe(401);
    expect(r.headers['www-authenticate']).toMatch(/^Bearer resource_metadata="/);
  });

  it('legacy tools/call WITH a token reaches the tool handler', async () => {
    const r = await call(
      'mcp.signal8.ai',
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_quote', arguments: { ticker: 'AAPL' } } },
      { 'MCP-Protocol-Version': '2025-11-25', Authorization: 'Bearer sk_test_x' },
    );
    expect(r.status).toBe(200);
    expect(rpc(r).result!.isError).toBe(true);
  });
});
