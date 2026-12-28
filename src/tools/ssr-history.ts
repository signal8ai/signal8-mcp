/**
 * Short sale restriction (SEC Rule 201) HISTORY tool (2026-12-28):
 * - get_ssr_history  GET /ssr/history
 *
 * Fail-closed on the backend `api_ssr_history` toggle (503 FEATURE_DISABLED
 * while off) and needs Signal8 Pro. Its own file (and one registry line) so
 * it never touches the live get_ssr_list tool.
 */

import { z } from 'zod/v4';
import { type McpServer } from '@modelcontextprotocol/server';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

export function registerSsrHistoryTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'get_ssr_history',
    {
      title: 'Get Short Sale Restriction (SSR) History',
      description:
        'Historical SEC Regulation SHO Rule 201 short sale restriction (SSR) days, for backtests: one row per ' +
        'stock and trigger date, oldest first. SSR triggers when a stock falls 10% or more below its prior close ' +
        'during regular hours and restricts short sales for the rest of that day and the whole next session, so ' +
        'each row has triggerDate, triggerTime (ISO, null when not stated), restrictedSessions [triggerDate, next ' +
        'trading session; weekends and holidays skipped], source, timeBasis, movePct (null = not measured), ' +
        'listingExchange and its own coverage (the exchange file that covers its listing and that file\'s read ' +
        'state for the date). source "exchange_list" is the listing exchange\'s own daily short sale restriction ' +
        'file with the exchange\'s trigger time (Nasdaq listings from 2011; NYSE, NYSE American and NYSE Arca ' +
        'listings from 2015-03-25); "exchange_flag" and "computed" come from the live feed (late 2026 onward). ' +
        'source "derived" is an APPROXIMATION from daily bars (day low at or below 90% of the prior close), used ' +
        'only where no exchange file was read (Cboe-listed stocks, or a date with no file): it has no trigger ' +
        'time, can include pre- or post-market dips that did not trigger Rule 201, and uses the current listing ' +
        'exchange; approximate is true on derived and computed rows. A stock with no row on a date was unrestricted ' +
        'ONLY if that date was measured for its listing: coverage gives per-source counts of trading days read, ' +
        'no file, error and not fetched, and with a ticker, coverage.ticker.notMeasured lists the dates that were ' +
        'not measured (not measured is not "no SSR"). Paginate with nextCursor. Signal8 Pro. HTTP 503 ' +
        'FEATURE_DISABLED means the endpoint is switched off.',
      inputSchema: z.object({
        ticker: z
          .string()
          .regex(/^\$?[A-Za-z0-9.\-]{1,12}$/)
          .optional()
          .describe('One symbol (e.g. "AAPL"; "AHTpD" keeps a preferred class letter). Omit for every stock.'),
        from: isoDay.describe('First trigger date, YYYY-MM-DD (history starts 2011-01-01).'),
        to: isoDay.describe('Last trigger date, YYYY-MM-DD.'),
        limit: z.number().int().min(1).max(1000).optional().describe('Rows per page (default 100, at most 1000).'),
        cursor: z.string().max(64).optional().describe('nextCursor from the previous page.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker, from, to, limit, cursor }) =>
      toolHandler(() => {
        const params: Record<string, string> = { from, to };
        if (ticker !== undefined) params.ticker = ticker;
        if (limit !== undefined) params.limit = String(limit);
        if (cursor !== undefined) params.cursor = cursor;
        return client.get('/ssr/history', params);
      }),
  );
}
