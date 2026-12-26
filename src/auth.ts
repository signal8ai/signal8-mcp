/**
 * Authentication Module
 *
 * Validates Signal8 API keys by calling the backend REST API.
 * Used by both HTTP and stdio transports to establish user context.
 */

import { Signal8ApiClient, Signal8ApiError, type ApiClientConfig } from './api-client.js';
import { type EntitlementResponse } from './pro-gate.js';

/**
 * @deprecated Shape of the never-mounted `/auth/validate` endpoint. Kept only so
 * existing type imports from `@signal8ai/mcp` still compile; nothing returns it.
 * `authenticateApiKey` now validates against `GET /account/entitlement`
 * (see `EntitlementResponse` in pro-gate.ts).
 */
export interface AuthValidationResponse {
  valid: boolean;
  userId?: string;
  tier?: string;
}

/** Resolved user context after successful authentication */
export interface AuthContext {
  apiKey: string;
  client: Signal8ApiClient;
}

/** Default backend API URL; overridable via SIGNAL8_API_URL env var */
const DEFAULT_API_BASE_URL = 'https://api.signal8.ai/api/v1/public';

/**
 * Resolve the backend API base URL from environment or use default.
 */
export function getApiBaseUrl(): string {
  return process.env.SIGNAL8_API_URL ?? DEFAULT_API_BASE_URL;
}

/**
 * Create an authenticated API client from an API key.
 * Validates the key by calling the backend; throws if invalid.
 *
 * This answers "is this key real", not "does it have an API plan": a valid key
 * on a free account resolves (each tool call then meets its own gate, and the
 * free taster admits some of them).
 *
 * @param apiKey - Signal8 API key (sk_live_xxx or sk_test_xxx)
 * @returns A configured Signal8ApiClient ready for use
 * @throws {Signal8ApiError} `INVALID_API_KEY` (401) for a malformed key,
 *   `UNAUTHORIZED` (401) when the API rejects the key as missing, bad, revoked
 *   or expired. A 429, 5xx or network error is re-thrown unchanged, because it
 *   says nothing about whether the key is valid.
 */
export async function authenticateApiKey(apiKey: string): Promise<Signal8ApiClient> {
  if (!apiKey || !apiKey.startsWith('sk_')) {
    throw new Signal8ApiError(
      'Invalid API key format. Keys must start with sk_live_ or sk_test_',
      'INVALID_API_KEY',
      401,
    );
  }

  const config: ApiClientConfig = {
    baseUrl: getApiBaseUrl(),
    apiKey,
  };

  const client = new Signal8ApiClient(config);

  // Validate the key with GET /account/entitlement (backend
  // routes/api/v1/account.ts), the same call the Pro gate makes. Until
  // 2026-12-25 this called `/auth/validate`, which the backend never mounted,
  // so every call failed with a 404 and no key could ever pass.
  //
  // How the answer maps (backend middleware/api-key-auth.ts):
  //   401 - the ONLY status it sends for a missing, bad, revoked or expired
  //         key (or a key whose owner row is gone) => UNAUTHORIZED.
  //   403 - every 403 it sends (PRO_REQUIRED for an account with no API plan,
  //         or a free-taster refusal) comes AFTER the key validated, and so do
  //         the later public-router gates. A 403 therefore proves the key is
  //         real: hand back the client.
  //   429 / 5xx / network - re-thrown. An IP limiter or an outage can send
  //         them, so they prove nothing about the key.
  //
  // ⚠️ For a free key this call is answered 403 PRO_REQUIRED, and api-key-auth
  // records that as one `api_gate_denials` row (feature_gate/api_access), which
  // counts toward the API refusal nudge email's threshold (50 refusals in 7
  // days). There is no validation route or header the gate exempts (the rows
  // carry no path), and the taster routes would spend one of the user's 10
  // free daily calls instead, so one denial row per validation is accepted.
  try {
    await client.get<EntitlementResponse>('/account/entitlement');
  } catch (error: unknown) {
    if (error instanceof Signal8ApiError && error.statusCode === 401) {
      throw new Signal8ApiError(
        'Invalid or expired API key',
        'UNAUTHORIZED',
        401,
      );
    }
    if (error instanceof Signal8ApiError && error.statusCode === 403) {
      return client;
    }
    throw error;
  }

  return client;
}

/**
 * Create an API client from an API key without upfront validation.
 * Use this when you want to defer validation to the first actual API call,
 * or when you trust the key is valid (e.g., after prior authentication).
 *
 * @param apiKey - Signal8 API key
 * @returns A configured Signal8ApiClient
 */
export function createApiClient(apiKey: string, brand?: string, clientKind?: string): Signal8ApiClient {
  return new Signal8ApiClient({
    baseUrl: getApiBaseUrl(),
    apiKey,
    ...(brand ? { brand } : {}),
    ...(clientKind ? { clientKind } : {}),
  });
}

/**
 * Resolve API key from SIGNAL8_API_KEY environment variable (stdio transport).
 *
 * @returns The API key string
 * @throws {Error} if the environment variable is not set
 */
export function getApiKeyFromEnv(): string {
  const apiKey = process.env.SIGNAL8_API_KEY;
  if (!apiKey) {
    throw new Error(
      'SIGNAL8_API_KEY environment variable is required. ' +
      'Get your API key (Signal8 Pro) at https://signal8.ai/developer/api-keys',
    );
  }
  return apiKey;
}

/**
 * Extract Bearer token from an HTTP Authorization header (HTTP transport).
 *
 * @param authHeader - The value of the Authorization header
 * @returns The extracted API key
 * @throws {Signal8ApiError} if the header is missing or malformed
 */
export function extractBearerToken(authHeader: string | undefined): string {
  if (!authHeader) {
    throw new Signal8ApiError(
      'Missing Authorization header. Use: Authorization: Bearer sk_live_xxx',
      'MISSING_AUTH',
      401,
    );
  }

  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match?.[1]) {
    throw new Signal8ApiError(
      'Invalid Authorization header format. Use: Authorization: Bearer sk_live_xxx',
      'INVALID_AUTH_FORMAT',
      401,
    );
  }

  return match[1];
}
