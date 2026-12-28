/**
 * Bulk bar download MCP tool (2026-12-27).
 *
 *   - get_bulk_minute_bars   GET /bars/bulk/link
 *
 * Returns a short-lived signed download URL (about 15 minutes, a few
 * downloads, bound to the caller's API key) plus a size estimate. It never
 * returns the bars inline: a backtest pulls a whole file with plain HTTP
 * instead of thousands of per-symbol calls. The backend validates, prices and
 * charges the request; this tool mirrors its limits so an obviously invalid
 * call fails before a round trip.
 *
 * NOTE: `Signal8ApiClient.baseUrl` already includes `/api/v1/public`.
 */

import { z } from 'zod/v4';
import { type McpServer } from '@modelcontextprotocol/server';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

/** Mirrors backend/src/services/bulk-bars/params.ts BULK_CAPS. */
export const BULK_MAX_TICKERS = { '1m': 100, '5m': 100, '1d': 500 } as const;

const TICKER_RE = /^[A-Za-z0-9][A-Za-z0-9.\-]{0,11}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const bulkBarsInputSchema = z
  .object({
    tickers: z
      .array(z.string().regex(TICKER_RE, 'ticker symbol'))
      .min(1)
      .max(500)
      .describe(
        'Ticker symbols as traded, e.g. ["AAPL","MSFT"]. Up to 100 for 1m / 5m, 500 for 1d. Delisted and former ' +
          'symbols return the bars stored under that symbol; renames are not stitched, so list each symbol a company used.',
      ),
    from: z.string().regex(DATE_RE).describe('First date, YYYY-MM-DD (America/New_York), inclusive.'),
    to: z
      .string()
      .regex(DATE_RE)
      .describe(
        'Last date, YYYY-MM-DD, inclusive. Tickers x weekdays in the range may not exceed 5,000 for 1m / 5m ' +
          '(e.g. 20 tickers x 1 year) or 500,000 for 1d; split larger pulls into several calls.',
      ),
    timeframe: z
      .enum(['1m', '5m', '1d'])
      .default('1m')
      .optional()
      .describe('Bar size: 1m (default), 5m (09:30 ET-anchored buckets) or 1d. Minute bars are held from 2024-10-15.'),
    adjusted: z
      .boolean()
      .default(true)
      .optional()
      .describe('Split-adjust prices and volume to the latest share basis (default true). false returns prices as traded.'),
    session: z
      .enum(['all', 'regular'])
      .default('all')
      .optional()
      .describe('1m / 5m only: all (default: overnight, premarket, regular and after-hours bars) or regular (09:30-16:00 ET).'),
    format: z
      .enum(['csv', 'ndjson'])
      .default('csv')
      .optional()
      .describe(
        'File format, always gzip-compressed: csv (columns ticker,ts,open,high,low,close,volume, plus flag when suspect-print ' +
          'flags are enabled) or ndjson (a meta line with per-ticker coverage, one line per bar, and an end line with the row ' +
          'count). An empty field / null is not measured, never zero.',
      ),
    excludeSuspect: z
      .boolean()
      .default(false)
      .optional()
      .describe(
        'Drop bars flagged as suspect prints (default false: flagged bars are kept and marked in the flag column). For 5m the ' +
          'flagged minutes are dropped before aggregating. Has no effect while flags are not enabled.',
      ),
  });

export type BulkBarsInput = z.infer<typeof bulkBarsInputSchema>;

/**
 * Cross-field checks the backend also makes, answered locally (null = ok).
 * Kept out of the schema so `inputSchema` stays a plain object for clients.
 */
export function checkBulkBarsInput(v: BulkBarsInput): string | null {
  const tf = v.timeframe ?? '1m';
  if (new Set(v.tickers.map((t) => t.toUpperCase())).size > BULK_MAX_TICKERS[tf]) {
    return `At most ${BULK_MAX_TICKERS[tf]} tickers for timeframe ${tf}; split the request.`;
  }
  if (v.from > v.to) return '"from" must be on or before "to".';
  if (tf === '1d' && v.session === 'regular') return 'session applies to 1m and 5m only; omit it for 1d.';
  return null;
}

/** Query parameters for GET /bars/bulk/link. */
export function bulkBarsParams(input: BulkBarsInput): Record<string, string> {
  const params: Record<string, string> = {
    tickers: [...new Set(input.tickers.map((t) => t.toUpperCase()))].join(','),
    from: input.from,
    to: input.to,
    timeframe: input.timeframe ?? '1m',
    adjusted: String(input.adjusted ?? true),
    format: input.format ?? 'csv',
  };
  if (input.excludeSuspect) params.excludeSuspect = 'true';
  if ((input.timeframe ?? '1m') !== '1d') params.session = input.session ?? 'all';
  return params;
}

export function registerBulkBarsTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'get_bulk_minute_bars',
    {
      title: 'Get Bulk Minute Bars (Download Link)',
      description:
        'Create a download link for many symbols of historical 1-minute, 5-minute or daily OHLCV bars in one ' +
        'gzip-compressed CSV or NDJSON file, for backtests that need whole price histories instead of one call per ' +
        'symbol. Returns a signed URL that works without an API key for about 15 minutes (a few downloads), a size ' +
        'estimate, the amount drawn from the daily bulk download allowance and coverage notes; the bars themselves are not in the reply, so fetch the URL ' +
        'with an HTTP client (e.g. curl -o bars.csv.gz "<url>"). Each request draws on a daily bulk ' +
        'download allowance sized in ticker-days (250 ticker-days of minute data count as one unit). Minute bars are held from 2024-10-15. ' +
        'When suspect-print flags are enabled each row has a flag column: empty = not flagged, else isolated_spike (the close ' +
        'sits far off a level the stock traded at both before and after, on thin volume) or isolated_wick (only the high or low ' +
        'does). Halt-resume gaps, runners and moves that hold are not flagged, and bars are never changed.',
      inputSchema: bulkBarsInputSchema,
      annotations: { readOnlyHint: true },
    },
    async (input: BulkBarsInput) => {
      const problem = checkBulkBarsInput(input);
      if (problem) {
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ error: problem, code: 'INVALID_INPUT' }) }],
          isError: true,
        };
      }
      return toolHandler(() => client.get('/bars/bulk/link', bulkBarsParams(input)));
    },
  );
}
