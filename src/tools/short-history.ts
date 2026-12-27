/**
 * Short history tools (2026-12-27):
 * - get_short_interest_history  GET /companies/:ticker/short-interest/history
 * - get_short_volume_history    GET /companies/:ticker/short-volume/history
 *
 * Both routes are fail-closed on the backend `api_short_history` toggle (503
 * FEATURE_DISABLED while off). Short interest is a position on settlement
 * dates; short volume is one day's off-exchange trade flow. The descriptions
 * keep the two apart.
 */

import { z } from 'zod/v4';
import { companyIdSchema } from './company-identifier.js';
import { type McpServer } from '@modelcontextprotocol/server';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

function windowParams(from?: string, to?: string): Record<string, string> {
  const params: Record<string, string> = {};
  if (from) params.from = from;
  if (to) params.to = to;
  return params;
}

export function registerShortHistoryTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'get_short_interest_history',
    {
      title: 'Get Short Interest History',
      description:
        'Short interest history for one company: every twice-monthly settlement on record, oldest first. ' +
        'Short interest is a position (shares sold short and not yet covered as of the settlement date), ' +
        'published about two weeks after that date. "history" holds each settlement as published, on the ' +
        'share basis of its own date, so points either side of a stock split differ by the split ratio. ' +
        '"currentBasisHistory" holds the same settlements carried onto today\'s share basis, with ' +
        'changePercent between consecutive points; it is the comparable series. Settlements that could not ' +
        'be carried over are left out of it and counted in basisOmittedCount. basisUnresolved true means ' +
        'the split history could not be read, so no comparable series is given; it is no statement about ' +
        'short interest. spansSplit true means a split took effect between two returned settlements. ' +
        'daysToCover null means none was published for that settlement, not zero. available false with ' +
        'reason "no_settlements_on_record" means no settlement is on record for the symbol: not measured, ' +
        'which is different from zero short interest. coverage gives the first and latest settlement on ' +
        'record. from and to filter by settlement date (default: the whole series through today). A former ' +
        'or delisted symbol is accepted. HTTP 503 FEATURE_DISABLED means the endpoint is switched off.',
      inputSchema: z.object({
        ticker: companyIdSchema,
        from: isoDay.optional().describe('Earliest settlement date, YYYY-MM-DD (default: the first on record).'),
        to: isoDay.optional().describe('Latest settlement date, YYYY-MM-DD (default: today).'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker, from, to }) =>
      toolHandler(() =>
        client.get(`/companies/${encodeURIComponent(ticker)}/short-interest/history`, windowParams(from, to)),
      ),
  );

  server.registerTool(
    'get_short_volume_history',
    {
      title: 'Get Daily Short Volume History',
      description:
        'Daily short sale trade volume for one company from the FINRA Reg SHO daily files: for each ' +
        'trading day, the off-exchange (over-the-counter) volume and the part of it reported as short ' +
        'sales. This is one day\'s trade volume, which is different from short interest (the open short ' +
        'position on a settlement date). Exchange-executed volume is outside these files. Most reported ' +
        'short volume comes from wholesalers filling retail buy orders as principal, so a high ' +
        'reportedShortPct is characteristic of retail buying and is no measure of bearish positioning; the ' +
        '"interpretation" field carries this in full. Each entry in "days" has a date and a status. Status ' +
        '"reported": offExchangeShares, reportedShortShares, shortExemptShares (included in the short ' +
        'figure) and reportedShortPct (0-100). Status "not_in_files": the day\'s files were loaded and ' +
        'carry no off-exchange volume for the symbol, so every figure is null, which is different from zero ' +
        'short volume. Status "not_measured": no file loaded for that weekday (before coverage began, a ' +
        'holiday, not yet published, which normally happens the evening of the trade date, or an ingest ' +
        'gap). Weekends are ' +
        'omitted. coverage.coverageStart is the first loaded trade date, coverage.latestTradeDate the ' +
        'newest, and coverage.stale true means the newest is too old to be current. The window defaults to ' +
        'the 30 days ending today and is at most 366 days. A former or delisted symbol is accepted. HTTP ' +
        '503 FEATURE_DISABLED means the endpoint is switched off.',
      inputSchema: z.object({
        ticker: companyIdSchema,
        from: isoDay.optional().describe('Window start YYYY-MM-DD, US Eastern (default 30 days before "to").'),
        to: isoDay
          .optional()
          .describe('Window end YYYY-MM-DD, US Eastern (default today). At most 366 days after "from".'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker, from, to }) =>
      toolHandler(() =>
        client.get(`/companies/${encodeURIComponent(ticker)}/short-volume/history`, windowParams(from, to)),
      ),
  );
}
