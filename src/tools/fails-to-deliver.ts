/**
 * SEC fails-to-deliver tools (2026-12-27):
 * - get_fails_to_deliver           GET /companies/:ticker/fails-to-deliver
 * - get_fails_to_deliver_leaders   GET /fails-to-deliver/leaders
 *
 * Both routes are fail-closed on the backend `api_fails_to_deliver` toggle (503
 * FEATURE_DISABLED while off). A date with no row is never zero fails.
 */

import { z } from 'zod/v4';
import { companyIdSchema } from './company-identifier.js';
import { type McpServer } from '@modelcontextprotocol/server';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

function params(values: Record<string, string | number | boolean | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) if (v !== undefined) out[k] = String(v);
  return out;
}

export function registerFailsToDeliverTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'get_fails_to_deliver',
    {
      title: 'Get Fails to Deliver',
      description:
        'SEC fails-to-deliver data for one company, per settlement date (public SEC data from NSCC\'s Continuous ' +
        'Net Settlement system, published in half-month files about two to four weeks after each half-month ends). ' +
        'quantity is the total balance of shares failing to deliver as of that settlement date, a cumulative balance ' +
        'of all outstanding fails, not new fails that day. price is the price the SEC file shows (the prior day\'s ' +
        'close) and value = quantity x price; both are null when the file printed no price, not zero. Each entry in ' +
        '"days" has a settlementDate and a status. "reported": the file lists the symbol that day (symbol, cusip, ' +
        'quantity, price, value, description). "not_in_files": the day\'s file was ingested and lists no fails for the ' +
        'symbol, so every figure is null, which is different from a measured zero. "not_measured": the half-month ' +
        'file covering that weekday is not ingested (not yet published or a gap). Weekdays that are no settlement date ' +
        'are omitted. coverage.coverageStart / coverageEnd are the first and last settlement dates of the ingested ' +
        'files, and coverage.notMeasured lists the window\'s uncovered spans. The window defaults to the 90 days ending ' +
        'on the newest ingested date and is at most 366 days. Rows are matched on the symbol the SEC file printed, ' +
        'including a former symbol of a renamed company. The SEC notes fails can occur for reasons other than short ' +
        'selling. HTTP 503 FEATURE_DISABLED means the endpoint is switched off.',
      inputSchema: z.object({
        ticker: companyIdSchema,
        from: isoDay.optional().describe('Earliest settlement date, YYYY-MM-DD (default 90 days before "to").'),
        to: isoDay.optional().describe('Latest settlement date, YYYY-MM-DD (default: the newest ingested date).'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker, from, to }) =>
      toolHandler(() => client.get(`/companies/${encodeURIComponent(ticker)}/fails-to-deliver`, params({ from, to }))),
  );

  server.registerTool(
    'get_fails_to_deliver_leaders',
    {
      title: 'Get Fails to Deliver Leaders',
      description:
        'Market-wide ranking of SEC fails-to-deliver over a window of settlement dates (default: the newest ingested ' +
        'half-month; at most 92 days). One row per CUSIP: symbol, description, type, totalFails (the SUM of each ' +
        'date\'s cumulative balance, so a fail open on several dates counts on each), datesPresent, maxDailyQuantity ' +
        'and its date, first/last date, lastPrice, and dollarValue (each date\'s balance x the SEC price, summed over ' +
        'priced dates; null when no date was priced, not zero; dollarValuePartial true when some dates were unpriced). ' +
        'minValue keeps securities with dollarValue at or above it (an unpriced security is left out and counted in ' +
        'totals.valueNotMeasured). minQuantity keeps securities whose largest single-date balance is at least that ' +
        'many shares. Funds, ETFs, trusts, warrants, rights and units are excluded unless includeFunds is true. ' +
        'sortBy dollar_value (default), quantity or days. limit default 50, max 200; totals.truncated true means more ' +
        'matched. A window with no ingested file answers available false, reason "not_measured". HTTP 503 ' +
        'FEATURE_DISABLED means the endpoint is switched off.',
      inputSchema: z.object({
        from: isoDay.optional().describe('Window start (settlement date), YYYY-MM-DD.'),
        to: isoDay.optional().describe('Window end (settlement date), YYYY-MM-DD. At most 92 days after "from".'),
        minValue: z.number().min(0).optional().describe('Minimum dollarValue over the window, USD.'),
        minQuantity: z.number().min(0).optional().describe('Minimum largest single-date fails balance, shares.'),
        sortBy: z.enum(['dollar_value', 'quantity', 'days']).optional().describe('Ranking key (default dollar_value).'),
        limit: z.number().int().min(1).max(200).optional().describe('Rows to return (default 50, max 200).'),
        includeFunds: z.boolean().optional().describe('Keep funds, ETFs, trusts, warrants, rights and units (default false).'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ from, to, minValue, minQuantity, sortBy, limit, includeFunds }) =>
      toolHandler(() =>
        client.get('/fails-to-deliver/leaders', params({ from, to, minValue, minQuantity, sortBy, limit, includeFunds })),
      ),
  );
}
