/**
 * MCP Server Factory
 *
 * Creates a configured McpServer instance with all Signal8 tools,
 * resources, and prompts registered. Shared between HTTP and stdio transports.
 *
 * The server `instructions` (routing guidance returned on initialize) live per
 * brand in brand.ts.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { type Signal8ApiClient } from './api-client.js';
import { SIGNAL8_BRAND, type McpBrand } from './brand.js';
import { VERSION } from './version.js';
import { registerAllTools } from './tools/index.js';
import { OCTO_INSTRUCTIONS, octoToolsEnabled } from './tools/octo.js';
import { registerAllResources } from './resources/index.js';
import { registerAllPrompts } from './prompts/index.js';
import { instructionsFor, type McpClientKind } from './client-policy.js';

/**
 * The brand's instructions, plus the Ask Octo workflow while those tools are
 * registered (tools/octo.ts; listed unless SIGNAL8_MCP_OCTO_TOOLS=false), so the
 * instructions never name a tool this process does not list.
 */
export function withOctoInstructions(brand: McpBrand, env: NodeJS.ProcessEnv = process.env): string {
  return brand.id === 'signal8' && octoToolsEnabled(env) ? `${brand.instructions}\n\n${OCTO_INSTRUCTIONS}` : brand.instructions;
}

/**
 * Create a fully configured MCP server instance.
 *
 * Both transports (stdio and HTTP) call this to get an identical server
 * with all tools, resources, and prompts registered. This ensures feature
 * parity regardless of how the server is accessed.
 *
 * The `brand` (default Signal8, see brand.ts) sets the server identity and
 * `instructions`, and filters which of the SAME tool / prompt / resource
 * registrations are exposed. The DilutionScan brand additionally wraps every
 * tool in the Pro entitlement gate (pro-gate.ts).
 *
 * @param client - Authenticated Signal8ApiClient for backend API calls
 * @param brand - Which product this process serves
 * @param clientKind - Which assistant is asking (client-policy.ts). Decides the
 *   hidden tools and, for ChatGPT, the neutral plan wording. Default `other`
 *   (the full catalogue): stdio and library callers.
 * @returns Configured McpServer ready to be connected to a transport
 */
export function createMcpServer(
  client: Signal8ApiClient,
  brand: McpBrand = SIGNAL8_BRAND,
  clientKind: McpClientKind = 'other',
): McpServer {
  const server = new McpServer(
    {
      name: brand.serverName,
      version: VERSION,
    },
    // Per-client policy (client-policy.ts): lines naming a tool this client
    // does not get are dropped, so the instructions never point at one.
    { instructions: instructionsFor(clientKind, withOctoInstructions(brand)) },
  );

  // Register the live tools (108 for Signal8; the brand allowlist for
  // DilutionScan). See tools/index.ts for the per-domain breakdown.
  registerAllTools(server, client, brand, clientKind);

  // Resources: company-profile (dynamic), extraction-types (static), learn-index
  // (static), learn-guide + learn-glossary-term (dynamic, Academy). Skipped for a
  // brand that turns them off: a resource READ never passes the tool Pro gate.
  if (brand.registerResources) {
    registerAllResources(server, client);
  }

  // Prompts: company_due_diligence, screening_workflow, institutional_analysis,
  // explain_dilution (filtered by the brand's allowlist).
  registerAllPrompts(withPromptAllowlist(server, brand.promptAllowlist), client);

  return server;
}

/**
 * A view of `server` whose `registerPrompt` drops names outside `allow`.
 * `null` means no filter (the server itself is returned).
 */
export function withPromptAllowlist<T extends { registerPrompt: unknown }>(
  server: T,
  allow: readonly string[] | null,
): T {
  if (!allow) return server;
  const allowed = new Set(allow);
  return new Proxy(server, {
    get(target, prop, receiver) {
      if (prop === 'registerPrompt') {
        return (name: string, ...rest: unknown[]): unknown =>
          allowed.has(name)
            ? (target.registerPrompt as (n: string, ...r: unknown[]) => unknown).call(target, name, ...rest)
            : undefined;
      }
      const value: unknown = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}
