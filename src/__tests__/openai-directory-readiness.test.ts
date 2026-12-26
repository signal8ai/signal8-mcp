/**
 * OpenAI plugin portal readiness: every exposed tool carries all three
 * behaviour hints, and the domain-verification token route is inert unless set.
 */
import { describe, it, expect } from 'vitest';
import { openAiChallengeFor } from '../http-transport.js';
import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAllTools } from '../tools/index.js';
import { DILUTIONSCAN_BRAND } from '../brand.js';
import { join } from 'node:path';


/** Mirrors OPEN_WORLD_TOOLS in tools/index.ts: tools that read SEC EDGAR live. */
const OPEN_WORLD = new Set(['lookup_accession_number', 'get_cash_history', 'get_dilution_history', 'get_octo_answer']);
/**
 * The ONLY tools that are not read-only (2026-12-26), with their open-world
 * hint. Creating a crypto payment for Signal8 Pro creates an order and a
 * deposit address on a payment network (open world). draft_order stores a
 * draft in Signal8 only and never reaches a broker (closed world): the user
 * places it on Signal8. draft_order states destructiveHint TRUE since
 * 2026-12-27 so clients ask the user before running it (it starts a financial
 * transaction; Google Connected Apps policy names those); the others false.
 */
const DESTRUCTIVE = new Set(['draft_order']);
const WRITE_TOOLS = new Map<string, boolean>([
  ['create_pro_crypto_payment', true],
  ['draft_order', false],
  // ask_octo starts a metered research run and saves a chat; its answer can
  // draw on web search (open world) (2026-12-26).
  ['ask_octo', true],
]);

describe('OpenAI directory readiness', () => {
  it('defaults the destructive and open-world hints for read-only tools in the registration wrapper', () => {
    const src = readFileSync(join(__dirname, '../tools/index.ts'), 'utf8');
    expect(src).toMatch(/readOnlyHint === true/);
    expect(src).toMatch(/destructiveHint = false/);
    expect(src).toMatch(/openWorldHint = OPEN_WORLD_TOOLS\.has\(name\)/);
  });

  it('serves a challenge token only when set and well-formed', () => {
    expect(openAiChallengeFor('signal8', {})).toBeNull();
    expect(openAiChallengeFor('signal8', { OPENAI_APPS_CHALLENGE_SIGNAL8: 'abc' })).toBeNull();
    expect(openAiChallengeFor('signal8', { OPENAI_APPS_CHALLENGE_SIGNAL8: '<script>alert(1)</script>' })).toBeNull();
    expect(openAiChallengeFor('signal8', { OPENAI_APPS_CHALLENGE_SIGNAL8: 'tok_ABCdef123456' })).toBe('tok_ABCdef123456');
    expect(openAiChallengeFor('dilutionscan', { OPENAI_APPS_CHALLENGE_SIGNAL8: 'tok_ABCdef123456' })).toBeNull();
  });

  it.each([['signal8', undefined], ['dilutionscan', DILUTIONSCAN_BRAND]] as const)(
    'every %s tool is read-only, closed-world and non-destructive after registration (except the named payment tool)',
    (_name, brand) => {
      const server = new McpServer({ name: 't', version: '1' });
      const seen: Array<[string, { annotations?: Record<string, unknown> }]> = [];
      const orig = (server as unknown as { registerTool: (...a: unknown[]) => unknown }).registerTool.bind(server);
      (server as unknown as { registerTool: (...a: unknown[]) => unknown }).registerTool = (n: unknown, c: unknown, ...r: unknown[]) => {
        seen.push([n as string, c as { annotations?: Record<string, unknown> }]);
        return orig(n, c, ...r);
      };
      registerAllTools(server, {} as never, brand);
      expect(seen.length).toBeGreaterThan(20);
      const bad = seen
        .filter(([n, c]) =>
          WRITE_TOOLS.has(n)
            ? c.annotations?.readOnlyHint !== false || c.annotations?.destructiveHint !== DESTRUCTIVE.has(n) || c.annotations?.openWorldHint !== WRITE_TOOLS.get(n)
            : c.annotations?.readOnlyHint !== true || c.annotations?.destructiveHint !== false || c.annotations?.openWorldHint !== OPEN_WORLD.has(n))
        .map(([n]) => n);
      expect(bad).toEqual([]);
    },
  );
});
