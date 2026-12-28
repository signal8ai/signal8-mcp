/**
 * CFTC Commitments of Traders tools (2026-12-28):
 * - get_cot_positions  GET /cot/positions
 * - get_cot_markets    GET /cot/markets
 *
 * Both routes are fail-closed on the backend `api_cot` toggle (503
 * FEATURE_DISABLED while off) and need a paid API plan.
 */

import { z } from 'zod/v4';
import { type McpServer } from '@modelcontextprotocol/server';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const reportType = z.enum(['legacy', 'disaggregated', 'tff']);

export function registerCotTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'get_cot_positions',
    {
      title: 'Get Commitments of Traders Positions',
      description:
        'CFTC Commitments of Traders: weekly futures positioning for one market by trader category, oldest ' +
        'first. Positions are in contracts as of each Tuesday (reportDate) and are released by the CFTC the ' +
        'following Friday afternoon (later after a federal holiday). "market" takes a common name (S&P 500 ' +
        'E-mini, Nasdaq-100, Dow, Russell 2000, VIX, gold, silver, copper, crude/WTI, natural gas, 2Y/5Y/10Y ' +
        'note, bond, SOFR, EUR, JPY, GBP, CHF, CAD, AUD, MXN, Bitcoin CME, Ether, corn, soybeans, wheat), a ' +
        'CFTC contract code such as 088691, or a name to search; if several markets match, available is ' +
        'false with reason "ambiguous_market" and a candidates list. report_type: "legacy" (commercial, ' +
        'noncommercial, nonreportable; every market), "disaggregated" (producer_merchant, swap_dealer, ' +
        'managed_money, other_reportable; physical commodities) or "tff" (Traders in Financial Futures: ' +
        'dealer, asset_manager, leveraged_funds, other_reportable; financial futures). Default: tff for ' +
        'financial markets, disaggregated for commodities. Each week carries openInterest and per category ' +
        'long, short, spread, the CFTC\'s week-over-week changeLong/changeShort/changeSpread, trader counts, ' +
        'net (long - short) and netChange (changeLong - changeShort). "latest" summarizes the newest week. ' +
        'null means the CFTC did not publish that figure, never zero; notReportedWeeks lists report weeks in ' +
        'the window with no row for the market (not measured, not zero positions). coverage.stale true means ' +
        'the newest stored week is more than 13 days old. Window defaults to the 52 weeks ending at the ' +
        'newest report. The Commitments of Traders market catalogue lists every contract code. HTTP 503 FEATURE_DISABLED means the ' +
        'endpoint is switched off.',
      inputSchema: z.object({
        market: z
          .string()
          .min(1)
          .max(80)
          .describe('Common name ("gold", "S&P 500", "10Y note", "EUR", "Bitcoin CME"), contract code ("088691") or search text.'),
        report_type: reportType.optional().describe('legacy | disaggregated | tff (default: best report for the market).'),
        from: isoDay.optional().describe('Earliest report date, YYYY-MM-DD (default: 52 weeks before "to").'),
        to: isoDay.optional().describe('Latest report date, YYYY-MM-DD (default: the newest report).'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ market, report_type, from, to }) =>
      toolHandler(() => {
        const params: Record<string, string> = { market };
        if (report_type) params.report_type = report_type;
        if (from) params.from = from;
        if (to) params.to = to;
        return client.get('/cot/positions', params);
      }),
  );

  server.registerTool(
    'get_cot_markets',
    {
      title: 'Search Commitments of Traders Markets',
      description:
        'Find CFTC Commitments of Traders markets and their contract codes. "search" matches the market and ' +
        'exchange name, commodity, subgroup or contract code (e.g. "crude", "yen", "treasury", "CME"). Each ' +
        'market lists the reports that carry it (legacy, disaggregated, tff) with first and last report date ' +
        'and weeks reported; a lastReportDate older than the newest report means the market is no longer ' +
        'reported. commonMarkets maps common names (S&P 500 E-mini, Nasdaq-100, gold, crude, 10Y note, EUR, ' +
        'JPY, Bitcoin CME and more) to their contract codes; with no search it returns that whole list. A ' +
        'contractCode identifies the market for its weekly positioning history. HTTP 503 FEATURE_DISABLED means the endpoint is switched off.',
      inputSchema: z.object({
        search: z.string().max(80).optional().describe('Name, commodity or contract code to search (omit for the common-name list).'),
        report_type: reportType.optional().describe('Only markets carried by this report.'),
        limit: z.number().int().min(1).max(100).optional().describe('Most markets to return (default 25).'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ search, report_type, limit }) =>
      toolHandler(() => {
        const params: Record<string, string> = {};
        if (search) params.search = search;
        if (report_type) params.report_type = report_type;
        if (limit !== undefined) params.limit = String(limit);
        return client.get('/cot/markets', params);
      }),
  );
}
