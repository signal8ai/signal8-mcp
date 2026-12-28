/**
 * Trading halt history tool (2026-12-28):
 * - get_halt_history  GET /trading-halts/history
 *
 * The route is fail-closed on the backend `api_halt_history` toggle (503
 * FEATURE_DISABLED while off) and needs a paid API plan. The active-halts
 * list stays on get_trading_halts (market.ts).
 */

import { z } from 'zod/v4';
import { type McpServer } from '@modelcontextprotocol/server';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const haltCode = z
  .string()
  .regex(/^[A-Za-z0-9]{1,6}$/, 'a halt code such as LUDP, T1, H10, or LULD');

export function registerHaltHistoryTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'get_halt_history',
    {
      title: 'Get Trading Halt History',
      description:
        'Historical US trading halts for backtests, oldest first, for a window of US Eastern calendar days, ' +
        'optionally one ticker and some halt codes. Includes limit up / limit down volatility pauses (LUDP ' +
        'for Nasdaq-listed issues, M for other listings), news halts (T1 news pending, T2 released, T3 news ' +
        'and resumption times, T12 information requested), regulatory halts (H4, H9, H10 SEC suspension, ' +
        'H11), circuit breakers (MWC1-3), M1 corporate action and D security deletion. codes ["LULD"] means ' +
        'every pause code (LUDP, LUDS, M, T5). Each halt has haltCode (the code as the halt ended: a T1 that ' +
        'resumed reads T3), initialHaltCode (first code seen live; null means not observed, true of every ' +
        'backfilled halt), reason, category (luld, news, other, none), isLuld, haltedAt, haltDate (ET), ' +
        'resumptionQuoteAt and resumptionTradeAt (quoting resumes about 5 minutes before trading; null = ' +
        'none published), durationSeconds (null without a trade resumption), isActive and recordedBy ' +
        '(live_feed or archive). History from 2019 comes from the exchange halt notices\' daily archive. ' +
        'coverage is per day: coverageStart / coverageEnd are the first and last days read in full, ' +
        'notFetchedDays lists the window\'s days that were not read (the latest 2 days always are), and ' +
        'complete is true only when every day was read. An empty list on days that were not read is not ' +
        '"no halts". Page with limit (default 100, max 1000) and cursor = the previous nextCursor (null = ' +
        'last page). HTTP 503 FEATURE_DISABLED means the endpoint is switched off.',
      inputSchema: z.object({
        from: isoDay.describe('First ET calendar day, YYYY-MM-DD.'),
        to: isoDay.describe('Last ET calendar day, YYYY-MM-DD.'),
        ticker: z.string().min(1).max(15).optional().describe('One symbol, e.g. "AAPL" (omit for every ticker).'),
        codes: z
          .array(haltCode)
          .min(1)
          .max(20)
          .optional()
          .describe('Halt codes to keep, e.g. ["LULD"], ["T1","T2","T3"], ["H10"]. Matches the final or the first code.'),
        limit: z.number().int().min(1).max(1000).optional().describe('Halts per page (default 100, max 1000).'),
        cursor: z.string().max(120).optional().describe('nextCursor from the previous page.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ from, to, ticker, codes, limit, cursor }) =>
      toolHandler(() => {
        const params: Record<string, string> = { from, to };
        if (ticker) params.ticker = ticker;
        if (codes && codes.length > 0) params.codes = codes.join(',');
        if (limit !== undefined) params.limit = String(limit);
        if (cursor) params.cursor = cursor;
        return client.get('/trading-halts/history', params);
      }),
  );
}
