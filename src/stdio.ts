#!/usr/bin/env node
/**
 * Signal8 MCP Server - stdio Transport
 *
 * Entry point for npm-distributed MCP server.
 * Reads API key from SIGNAL8_API_KEY environment variable. When it is unset the
 * server still starts in discovery-only mode (initialize / tools/list work; tool
 * calls return the backend's 401) — mirroring the HTTP transport's unauth
 * discovery. This lets keyless scanners (e.g. Glama's sandbox build test)
 * introspect the tool catalog without a credential.
 *
 * Usage:
 *   SIGNAL8_API_KEY=sk_live_xxx npx @signal8ai/mcp
 *
 * Claude Desktop config (claude_desktop_config.json):
 *   {
 *     "mcpServers": {
 *       "signal8": {
 *         "command": "npx",
 *         "args": ["-y", "@signal8ai/mcp"],
 *         "env": { "SIGNAL8_API_KEY": "sk_live_xxx" }
 *       }
 *     }
 *   }
 *
 * Cursor config (.cursor/mcp.json):
 *   {
 *     "mcpServers": {
 *       "signal8": {
 *         "command": "npx",
 *         "args": ["-y", "@signal8ai/mcp"],
 *         "env": { "SIGNAL8_API_KEY": "sk_live_xxx" }
 *       }
 *     }
 *   }
 */

import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createApiClient } from './auth.js';
import { resolveBrand } from './brand.js';
import { createMcpServer } from './server.js';

async function main(): Promise<void> {
  // MCP_BRAND=dilutionscan serves the DilutionScan tool set behind the Pro
  // gate (brand.ts). An unknown value throws before anything starts.
  const brand = resolveBrand();

  // Do NOT throw when the key is missing: start in discovery-only mode so
  // `tools/list` works without a credential (tool calls fail closed at the
  // backend with 401). Warn on stderr — stdout is reserved for MCP messages.
  const apiKey = process.env.SIGNAL8_API_KEY ?? '';
  if (!apiKey) {
    process.stderr.write(
      `${brand.displayName}: SIGNAL8_API_KEY is not set — starting in discovery-only mode ` +
        '(tool calls require a key). Get one (Signal8 Pro) at https://signal8.ai/developer/api-keys\n',
    );
  }

  const client = createApiClient(apiKey);
  // Dual-era (v2 SDK): a 2026-07-28 client's `server/discover` probe and a
  // 2025-era `initialize` are both served from this factory. The SDK calls it
  // once per connection, plus once for a discover probe instance it discards
  // if the client then falls back to `initialize`.
  const handle = serveStdio(() => createMcpServer(client, brand));

  // Log startup to stderr (stdout is reserved for MCP protocol messages)
  process.stderr.write(`${brand.displayName} server started (stdio transport)\n`);

  // Handle graceful shutdown
  process.on('SIGINT', async () => {
    await handle.close();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    await handle.close();
    process.exit(0);
  });
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Signal8 MCP Server error: ${message}\n`);
  process.exit(1);
});
