/**
 * Company-related MCP Tools
 *
 * Tools for searching companies and retrieving comprehensive company bundles.
 * - search_companies: Find companies by name or ticker
 * - get_company_bundle: Get all available data for a company in one call
 * - get_company_profile: Get enriched company profile by ticker
 */

import { z } from 'zod/v3';
import { companyIdSchema } from './company-identifier.js';
import { type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

/**
 * Register company-related tools on the MCP server.
 *
 * @example
 * // search_companies: Find companies matching "Tesla"
 * // get_company_bundle: Get all data for TSLA in one call
 *
 * @param server - McpServer instance
 * @param client - Authenticated Signal8 API client
 */
export function registerCompanyTools(server: McpServer, client: Signal8ApiClient): void {
  // Tool 1: search_companies
  server.registerTool(
    'search_companies',
    {
      title: 'Search Companies',
      description:
        'Search for companies by name, ticker symbol or SEC CIK in the Signal8 database. ' +
        'Returns matching companies with their ticker, name, CIK, and exchange. ' +
        'A numeric query is matched as a CIK (`matchedBy: "cik"`). A ticker no company holds today ' +
        'is matched as a FORMER symbol of a renamed or delisted company (`matchedBy: "former_symbol"`, ' +
        'e.g. "MIGI" finds Big Digital Energy, now BGDE); a delisted company has `currentSymbol: null` ' +
        'and empty `tickers`.',
      inputSchema: z.object({
        query: z.string().trim().min(1).max(200).describe(
          'Search query - company name, ticker symbol or CIK (e.g., "Tesla", "TSLA", "1318605"); 1-200 characters',
        ),
        limit: z.number().min(1).max(50).optional().describe(
          'Maximum results to return (default: 10, max: 50)',
        ),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ query, limit }) =>
      toolHandler(() => client.get('/companies/search', {
        q: query,
        ...(limit !== undefined ? { limit: String(limit) } : {}),
      })),
  );

  // DISABLED (review 2026-06-13): bundle returns too much in one call — cheap-scrape vector.
  // Parked for now pending a decision on metering/limiting. Re-enable when scoped.
  /*
  // Tool 13: get_company_bundle
  server.registerTool(
    'get_company_bundle',
    {
      title: 'Get Company Bundle',
      description:
        'Get all available data for a company in a single call. Returns financials, earnings, ' +
        'holdings, ownership, insider trading, analyst data, and more. This is the most comprehensive ' +
        'but also the heaviest tool (largest response). Use targeted tools when you only need specific data.',
      inputSchema: z.object({
        ticker: z.string().describe('Stock ticker symbol (e.g., AAPL, TSLA)'),
        include: z.string().optional().describe(
          'Comma-separated list of data types to include. ' +
          'Available: earnings,holdings,financials,directors,executives,' +
          'insider-trading,analyst,ownership,profile,stock-summary',
        ),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker, include }) =>
      toolHandler(() => client.get(`/companies/${encodeURIComponent(ticker)}/bundle`, {
        ...(include ? { include } : {}),
      })),
  );
  */

  // Tool: get_company_profile
  server.registerTool(
    'get_company_profile',
    {
      title: 'Get Company Profile',
      description:
        'Get an enriched company profile by ticker symbol, former ticker or SEC CIK. Returns CIK, exchange, sector, ' +
        'industry, market cap, employee count, description, and other fundamental data in a ' +
        'lightweight response. Includes halted/haltCode/haltedAt trading-halt status on every call ' +
        '(false/null when trading normally, as are haltReason and resumptionAt); a halted-but-listed ticker ' +
        'reports delisted:false. ' +
        '`sharesOutstanding` is dated: `sharesOutstandingAsOf` + `sharesOutstandingAsOfKind` ("stated" = the ' +
        'issuer\'s statement date; "checked" = when it was last confirmed against a vendor; "none" = date not recorded) and a ' +
        'vendor-free `sharesOutstandingSource`. The count is only meaningful with its date. A null count means not measured; it does not mean zero. ' +
        '`cik: null` is a foreign issuer listed on US OTC that files nothing with the SEC (e.g. PGPHF): name, exchange ' +
        'and country come from reference data and every field Signal8 lacks is null. ' +
        '`country` / `businessCountry` {code, label, source} = where the company is HEADQUARTERED (source ' +
        '"company_profile", else "sec_address" from the address it files with the SEC); `incorporation` ' +
        '{code, label, group, offshore, usState, source} = where it is INCORPORATED (the same resolver as ' +
        'the domicile history data). They often differ (JEM: headquarters Hong Kong, incorporated Cayman). ' +
        'Null = not measured, never "US". Any other null field also means not measured, not zero.',
      inputSchema: z.object({
        ticker: companyIdSchema,
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker }) =>
      toolHandler(() => client.get(`/companies/${encodeURIComponent(ticker)}`)),
  );
}
