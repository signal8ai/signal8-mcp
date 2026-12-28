/**
 * Point-in-time listing tools (2026-12-27), for backtests without
 * survivorship bias:
 *
 * - get_listing_universe  GET /listings/universe        symbols that traded on a date,
 *                                                        including since-delisted / renamed ones
 * - get_listing_status    GET /listings/status/:ticker  listed / renamed / delisted / unknown
 *
 * Its own file (and one registry line) so it never touches another tool file.
 * The backend toggle `listing_universe_api` (fail-closed) gates both routes.
 */

import { z } from 'zod/v4';
import { type McpServer } from '@modelcontextprotocol/server';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const symbolSchema = z.string().regex(/^\$?[\dA-Za-z][\d.A-Za-z\-]{0,11}$/);

export function registerListingTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'get_listing_universe',
    {
      title: 'Get Point-in-Time Listing Universe',
      description:
        'Every US exchange-listed symbol that traded on a date, including ones since delisted, acquired, renamed or ' +
        'moved to OTC: the survivorship-bias-free universe for a backtest. A symbol is included when it has an exchange ' +
        'daily bar in the lookbackSessions sessions (default 5) ending at sessionDate (the last session on or before date). ' +
        'Daily bars start 2003-09-10. Each row has lastBarDate, close and volume of its last bar in the window (as traded, ' +
        'not split-adjusted; close null = not measured) and what became of the company that traded under the symbol then: ' +
        'status listed | renamed (successorSymbol, verified same SEC registrant) | delisted (acquired, merged, bankrupt, ' +
        'exchange-delisted, or reason moved_to_otc; not a claim the company failed) | unknown, with reason, reasonText, ' +
        'runEnd (its last exchange bar) and resumedOn (the symbol restarted after a 30+ day gap: a long halt or a NEW ' +
        'company reusing it). Symbols get reused (GM, WM in 2008 are not today\'s), so type, exchange and currentHolder ' +
        'describe the CURRENT holder; cik is the registrant on the date only when unambiguous, else null with ' +
        'cikAmbiguous, cikCandidates and symbolReuse.signals. removalFiling is the Form 25 on record after the date ' +
        '(basis exchange = struck by the exchange; merger / redemption / extinguished = routine; voluntary = issuer), held ' +
        'from coverage.removalFilingsFrom; null means not measured. Sorted by ticker, paged with cursor = nextCursor ' +
        '(limit up to 500); total counts matching rows. exchange and types filter on the current holder\'s listing data. ' +
        'No index membership.',
      inputSchema: z.object({
        date: dateSchema.describe('The as-of date, YYYY-MM-DD (e.g. "2008-06-30").'),
        lookbackSessions: z.number().int().min(1).max(20).optional().describe('Sessions ending at the date a symbol must have printed in (1-20, default 5).'),
        exchange: z
          .array(z.enum(['XNAS', 'XNYS', 'XASE', 'ARCX', 'BATS']))
          .max(5)
          .optional()
          .describe('Primary-exchange codes to keep (current holder\'s listing data).'),
        types: z
          .array(z.string().regex(/^[A-Za-z]{1,8}$/))
          .max(12)
          .optional()
          .describe('Security type codes to keep, e.g. ["CS","ADRC"] for common stock and ADRs.'),
        minPrice: z.number().min(0).optional().describe('Minimum close on the last bar in the window (as traded).'),
        minVolume: z.number().min(0).optional().describe('Minimum share volume on the last bar in the window.'),
        cursor: symbolSchema.optional().describe('nextCursor from the previous page.'),
        limit: z.number().int().min(1).max(500).optional().describe('Rows per page (1-500, default 200).'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ date, lookbackSessions, exchange, types, minPrice, minVolume, cursor, limit }) => {
      const params: Record<string, string> = { date };
      if (lookbackSessions !== undefined) params.lookbackSessions = String(lookbackSessions);
      if (exchange && exchange.length > 0) params.exchange = exchange.join(',');
      if (types && types.length > 0) params.types = types.map((t) => t.toUpperCase()).join(',');
      if (minPrice !== undefined) params.minPrice = String(minPrice);
      if (minVolume !== undefined) params.minVolume = String(minVolume);
      if (cursor !== undefined) params.cursor = cursor.replace(/^\$/, '').toUpperCase();
      if (limit !== undefined) params.limit = String(limit);
      return toolHandler(() => client.get('/listings/universe', params));
    },
  );

  server.registerTool(
    'get_listing_status',
    {
      title: 'Get Listing Status',
      description:
        'Whether a symbol is listed, renamed (with successorSymbol, verified same SEC registrant), delisted or unknown. ' +
        'With date (YYYY-MM-DD): what became of the company that traded under the symbol on that date; a symbol that did ' +
        'not trade on an exchange in the 5 sessions on or before the date answers unknown / not_trading_on_date with the ' +
        'nearest bars, never the status of a later company that reused the symbol. Without date: the symbol\'s latest ' +
        'exchange listing. Same fields as a row of the listing universe (reason, runEnd, resumedOn, cik / cikAmbiguous, ' +
        'symbolReuse, rename, otc, removalFiling, currentHolder). delisted includes acquisitions, mergers and moves to ' +
        'OTC (reason moved_to_otc); an unverified symbol change reads unknown. Null means not measured.',
      inputSchema: z.object({
        ticker: symbolSchema.describe('Symbol, current or former (e.g. "AAPL").'),
        date: dateSchema.optional().describe('Date the symbol traded, YYYY-MM-DD. Omit for its latest listing.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker, date }) => {
      const sym = encodeURIComponent(ticker.replace(/^\$/, '').toUpperCase());
      const params: Record<string, string> = {};
      if (date !== undefined) params.date = date;
      return toolHandler(() => client.get(`/listings/status/${sym}`, params));
    },
  );
}
