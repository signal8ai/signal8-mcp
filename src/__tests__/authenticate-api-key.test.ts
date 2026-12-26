/**
 * `authenticateApiKey` (auth.ts), a public export of `@signal8ai/mcp`.
 *
 * Until 2026-12-25 it validated against `/auth/validate`, which the backend
 * never mounted, so every key failed with a 404. It now uses the real
 * `GET /account/entitlement` route the Pro gate already calls.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Signal8ApiClient, Signal8ApiError } from '../api-client.js';
import { authenticateApiKey } from '../auth.js';

const fetchMock = vi.fn();

function reply(status: number, body: unknown): void {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('SIGNAL8_API_URL', 'http://backend.test/api/v1/public');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('authenticateApiKey', () => {
  it('validates against the mounted /account/entitlement route and returns a client', async () => {
    reply(200, { tier: 'pro', proAccess: true, sandbox: false });
    const client = await authenticateApiKey('sk_live_abc');
    expect(client).toBeInstanceOf(Signal8ApiClient);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('http://backend.test/api/v1/public/account/entitlement');
    expect(String(url)).not.toContain('/auth/validate');
    expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer sk_live_abc' });
  });

  it('maps a 401 to UNAUTHORIZED', async () => {
    reply(401, { error: { code: 'INVALID_API_KEY', message: 'bad' } });
    await expect(authenticateApiKey('sk_live_bad')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      statusCode: 401,
    });
  });

  it('resolves to a client on 403 PRO_REQUIRED (valid free key, no API plan)', async () => {
    reply(403, { error: { code: 'PRO_REQUIRED', message: 'no plan' } });
    const client = await authenticateApiKey('sk_live_free');
    expect(client).toBeInstanceOf(Signal8ApiClient);
  });

  it('maps a 401 for a revoked key to UNAUTHORIZED, not a client', async () => {
    reply(401, { error: { code: 'INVALID_API_KEY', message: 'Invalid, revoked, or expired API key' } });
    const err = await authenticateApiKey('sk_live_revoked').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Signal8ApiError);
    expect(err).toMatchObject({ code: 'UNAUTHORIZED', statusCode: 401 });
  });

  it('re-throws a 429 unchanged (says nothing about the key)', async () => {
    reply(429, { error: { code: 'RATE_LIMIT_EXCEEDED', message: 'slow down' } });
    const err = await authenticateApiKey('sk_live_busy').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Signal8ApiError);
    expect((err as Signal8ApiError).statusCode).toBe(429);
  });

  it('refuses a malformed key without a network call', async () => {
    await expect(authenticateApiKey('nope')).rejects.toMatchObject({ code: 'INVALID_API_KEY' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
