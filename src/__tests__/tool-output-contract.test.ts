/**
 * Tool description / schema vs handler OUTPUT contract (2026-12-25).
 *
 * Paying API customers hand-check what a tool description promises against
 * what the tool returns, so the two must agree. For a few representative
 * tools this test replays RECORDED public-API responses (fixtures/tool-contract,
 * captured 2026-12-24 from the live endpoints the tools wrap; no network here)
 * through the real handler and checks:
 *
 *   1. the description + input JSON Schema match the committed snapshot, so a
 *      change to either is reviewed in the diff;
 *   2. the handler calls the documented route and passes the payload through;
 *   3. every field the description names (a quoted camelCase identifier, plus
 *      a curated list for prose-only mentions) exists in the recorded output,
 *      unless it is listed in `conditional` with the condition that produces
 *      it. A conditional field that DOES show up in a fixture must be moved
 *      out of the list, so the allowlist cannot go stale;
 *   4. NULL means NOT MEASURED: every field that is null in a recorded output
 *      is either named in the description or covered by a general statement
 *      that a null field means not measured.
 *
 * Adding a tool: record its endpoint's JSON into fixtures/tool-contract as
 * `<tool>.<label>.json` and add a CASES entry.
 */

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error -- SDK internal subpath, not in the package's public types
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error -- SDK internal subpath, not in the package's public types
import { normalizeObjectSchema } from '@modelcontextprotocol/sdk/server/zod-compat.js';

import { registerAllTools } from '../tools/index.js';
import { CapturingServer, createMockClient, type CapturedTool } from './helpers.js';

const FIXTURE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'tool-contract');

interface ContractCase {
  tool: string;
  /** Arguments the handler is called with. */
  args: Record<string, unknown>;
  /** The public-API route the handler must call for those arguments. */
  route: string;
  /** Fields the description promises in prose (not quoted), checked like quoted ones. */
  extraPromised?: string[];
  /** Named in the description but produced only under a condition no fixture shows. */
  conditional?: Record<string, string>;
}

const CASES: ContractCase[] = [
  {
    tool: 'get_float',
    args: { ticker: 'CPHC' },
    route: '/companies/CPHC/float',
    conditional: {
      snapshotFloatWithheldReason: 'only when a lower tier fills floatShares under a snapshot withhold',
      consistencyCheck: 'only on floatWithheldReason "failed_consistency_check"',
      basisKind: 'only on a floatEstimate of rung "best_estimate"',
      offBasis: 'only on an off-basis floatEstimate (pre-split, unconverted ordinary shares, stale count)',
      splitsAfter: 'only with offBasis "pre_split_as_filed"',
      countSource: 'only with offBasis "count_predates_issuances"',
      retrievedOn: 'only on a stored third-party figure with no stated date',
    },
  },
  {
    tool: 'get_float_history',
    args: { ticker: 'CPHC', days: 60 },
    route: '/companies/CPHC/float-history',
    extraPromised: ['rows', 'source', 'floatShares'],
    conditional: {
      floatRange: 'basis "filings" only; the recorded fixture is the daily series',
    },
  },
  {
    tool: 'get_split_history',
    args: { ticker: 'AIRI' },
    route: '/splits/AIRI',
    conditional: {
      supersededBy: 'only on an unconfirmed row inside an ADS issuer\'s dated ratio chain',
    },
  },
  {
    tool: 'get_company_profile',
    args: { ticker: 'CPHC' },
    route: '/companies/CPHC',
    extraPromised: ['cik', 'sector', 'industry', 'description', 'halted', 'haltCode', 'haltedAt', 'delisted'],
  },
];

/** A quoted camelCase identifier is a field name; snake_case quotes are enum values. */
const QUOTED_FIELD = /["`]([a-z][a-z0-9]*[A-Z][A-Za-z0-9]*)["`]/g;

/**
 * A GENERAL statement that a null field means not measured: it opens a
 * sentence and is about null fields as such, not about one named field.
 */
const NULL_MEANS_NOT_MEASURED =
  /(?:^|[.;]\s+)(?:Null(?:, absent or withheld)?|Any (?:other )?null (?:field|value)[^.]{0,40}?)(?: =| means?| also means?)[^.]{0,20}?not measured/;

function registerTools(): { server: CapturingServer; get: ReturnType<typeof vi.fn> } {
  const server = new CapturingServer();
  const client = createMockClient();
  const get = vi.fn();
  (client as unknown as { get: typeof get }).get = get;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registerAllTools(server as any, client);
  return { server, get };
}

function fixturesFor(tool: string): Array<{ label: string; body: unknown }> {
  return readdirSync(FIXTURE_DIR)
    .filter((f) => f.startsWith(`${tool}.`) && f.endsWith('.json'))
    .sort()
    .map((f) => ({
      label: f.slice(tool.length + 1, -'.json'.length),
      body: JSON.parse(readFileSync(path.join(FIXTURE_DIR, f), 'utf8')) as unknown,
    }));
}

function collectKeys(value: unknown, keys: Set<string>, nullKeys: Set<string>): void {
  if (Array.isArray(value)) {
    for (const v of value) collectKeys(v, keys, nullKeys);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      keys.add(k);
      if (v === null) nullKeys.add(k);
      collectKeys(v, keys, nullKeys);
    }
  }
}

function toolByName(server: CapturingServer, name: string): CapturedTool {
  const tool = server.tools.find((t) => t.name === name);
  if (!tool) throw new Error(`${name} is not registered`);
  return tool;
}

describe('tool description/schema vs recorded output', () => {
  const { server, get } = registerTools();

  describe.each(CASES)('$tool', (c) => {
    const tool = toolByName(server, c.tool);
    const description = String(tool.config.description ?? '');
    const fixtures = fixturesFor(c.tool);

    it('has at least one recorded fixture', () => {
      expect(fixtures.length).toBeGreaterThan(0);
    });

    it('description and input schema match the snapshot', () => {
      const inputSchema = toJsonSchemaCompat(normalizeObjectSchema(tool.config.inputSchema), {
        strictUnions: true,
        pipeStrategy: 'input',
      }) as unknown;
      expect({ description, inputSchema }).toMatchSnapshot();
    });

    it.each(fixtures.map((f) => [f.label, f.body] as const))(
      'calls the documented route and returns the %s payload unchanged',
      async (_label, body) => {
        get.mockReset();
        get.mockResolvedValue(body);
        const result = (await tool.handler(c.args)) as {
          isError?: boolean;
          structuredContent?: { data: unknown };
          content: Array<{ text: string }>;
        };
        expect(result.isError).toBeUndefined();
        expect(get).toHaveBeenCalledTimes(1);
        expect(get.mock.calls[0]?.[0]).toBe(c.route);
        expect(result.structuredContent?.data).toEqual(body);
        expect(JSON.parse(result.content[0]!.text)).toEqual(body);
      },
    );

    it('every field the description names exists in a recorded output', () => {
      const keys = new Set<string>();
      for (const f of fixtures) collectKeys(f.body, keys, new Set());

      const promised = new Set([...description.matchAll(QUOTED_FIELD)].map((m) => m[1]!));
      for (const extra of c.extraPromised ?? []) {
        expect(description, `extraPromised "${extra}" is not in the description`).toContain(extra);
        promised.add(extra);
      }
      const conditional = c.conditional ?? {};

      const missing = [...promised].filter((f) => !keys.has(f) && !(f in conditional));
      expect(missing, 'named in the description but absent from every recorded output').toEqual([]);

      const staleConditional = Object.keys(conditional).filter((f) => keys.has(f));
      expect(staleConditional, 'listed as conditional but present in a fixture').toEqual([]);
      const unnamedConditional = Object.keys(conditional).filter((f) => !description.includes(f));
      expect(unnamedConditional, 'listed as conditional but not named in the description').toEqual([]);
    });

    it('every null field is documented (null means not measured)', () => {
      const nullKeys = new Set<string>();
      for (const f of fixtures) collectKeys(f.body, new Set(), nullKeys);
      if (nullKeys.size === 0) return;

      const general = NULL_MEANS_NOT_MEASURED.test(description);
      const undocumented = [...nullKeys].filter((k) => !description.includes(k));
      if (!general) {
        expect(undocumented, 'null in a recorded output, not named, and no general null statement').toEqual([]);
      }
      expect(general || undocumented.length === 0).toBe(true);
    });
  });
});
