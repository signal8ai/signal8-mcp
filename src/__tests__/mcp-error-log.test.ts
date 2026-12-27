/**
 * mcp-error-log.ts: every failed /mcp request leaves one stderr line with the reason, and a body that
 * is not JSON gets a JSON-RPC -32700 instead of Express's HTML page. Drives the REAL (v2, dual-era) SDK handler, so
 * the unsupported-protocol-version 400 is the SDK's own answer, not a fake.
 */

import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { mcpBodyParseErrorHandler, mcpErrorLogger, reasonOf, rpcMethodsOf } from '../mcp-error-log.js';

const lines: string[] = [];
let server: Server;
let base = '';

beforeAll(async () => {
  const node = toNodeHandler(createMcpHandler(() => new McpServer({ name: 't', version: '0' })));
  const app = express();
  app.use('/mcp', mcpErrorLogger((l) => lines.push(l)));
  app.use(express.json());
  app.use('/mcp', mcpBodyParseErrorHandler);
  app.post('/mcp', async (req, res) => {
    if (req.headers['x-test-401']) {
      res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Authentication required' }, id: null });
      return;
    }
    await node(req, res, req.body);
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  lines.length = 0;
});

const post = (body: string, headers: Record<string, string> = {}) =>
  fetch(base, {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      'user-agent': 'Claude-User/1.0',
      ...headers,
    },
    body,
  });

/** finish fires after the client has the response; give it a tick. */
const logged = async () => {
  await new Promise((r) => setTimeout(r, 20));
  return lines.map((l) => JSON.parse(l) as Record<string, unknown>);
};

describe('mcpErrorLogger', () => {
  it('logs the SDK unsupported-protocol-version 400 with the version the client sent', async () => {
    // A modern (per-request `_meta`) request naming a revision the server does
    // not implement: the SDK answers the spec's -32022 UnsupportedProtocolVersionError.
    const meta = {
      'io.modelcontextprotocol/protocolVersion': '2099-01-01',
      'io.modelcontextprotocol/clientCapabilities': {},
      'io.modelcontextprotocol/clientInfo': { name: 'claude-ai', version: '1' },
    };
    const res = await post(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: meta } }), {
      'mcp-protocol-version': '2099-01-01',
      'mcp-method': 'tools/list',
      authorization: 'Bearer sk_live_secret',
    });
    expect(res.status).toBe(400);
    const [line] = await logged();
    expect(line).toMatchObject({
      evt: 'mcp_http_error',
      status: 400,
      rpc: ['tools/list'],
      protocolVersion: '2099-01-01',
      ua: 'Claude-User/1.0',
      auth: true,
    });
    expect(line.reason).toMatch(/Unsupported protocol version: 2099-01-01/);
    expect(lines.join('')).not.toContain('sk_live_secret');
  });

  it('answers a body that is not JSON with JSON-RPC -32700 and logs it', async () => {
    const res = await post('{bad');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error: Invalid JSON' }, id: null });
    const [line] = await logged();
    expect(line).toMatchObject({ status: 400, rpc: ['(invalid)'], reason: 'Parse error: Invalid JSON', auth: false });
  });

  it('logs an invalid JSON-RPC message from the SDK', async () => {
    const res = await post('{"hello":1}');
    expect(res.status).toBe(400);
    const [line] = await logged();
    expect(line).toMatchObject({ rpc: ['(invalid)'], reason: 'Bad Request: the request body is not a valid JSON-RPC message' });
  });

  it('stays quiet for a success and for the 401 sign-in challenge', async () => {
    const init = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"c","version":"0"}}}';
    expect((await post(init)).status).toBe(200);
    expect((await post(init, { 'x-test-401': '1' })).status).toBe(401);
    expect(await logged()).toEqual([]);
  });
});

describe('helpers', () => {
  it('rpcMethodsOf names methods, client responses and junk', () => {
    expect(rpcMethodsOf(undefined)).toEqual([]);
    expect(rpcMethodsOf({ method: 'tools/call' })).toEqual(['tools/call']);
    expect(rpcMethodsOf([{ method: 'a' }, { id: 1, result: {} }, 7])).toEqual(['a', '(response)', '(invalid)']);
    expect(rpcMethodsOf({ method: 'x\ny"z' })).toEqual(['x?y?z']);
  });

  it('reasonOf reads a JSON-RPC message or strips an HTML page', () => {
    expect(reasonOf('{"error":{"message":"nope"}}')).toBe('nope');
    expect(reasonOf('<html><body><pre>Bad Request</pre></body></html>')).toBe('Bad Request');
    expect(reasonOf('')).toBeNull();
  });
});
