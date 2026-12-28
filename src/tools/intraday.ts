/**
 * Intraday Analysis MCP Tools
 *
 * Per-ticker intraday analysis tools wrapping the v1 public company routes:
 *   - get_intraday_bars           GET /companies/:ticker/candles (minute-level)
 *   - get_volume_profile          GET /companies/:ticker/volume-profile
 *   - get_accumulation_snapshot   GET /companies/:ticker/accumulation
 *
 * NOTE: `Signal8ApiClient.baseUrl` already includes `/api/v1/public`, so
 * paths here are relative (e.g. `/companies/...`, NOT `/public/companies/...`).
 */

import { z } from 'zod/v4';
import { companyIdSchema } from './company-identifier.js';
import { type McpServer } from '@modelcontextprotocol/server';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

/**
 * Register all 3 intraday analysis tools on the MCP server.
 */
export function registerIntradayTools(server: McpServer, client: Signal8ApiClient): void {

  // ── Intraday Bars ────────────────────────────────────────────
  server.registerTool(
    'get_intraday_bars',
    {
      title: 'Get Intraday Price Bars',
      description:
        'Get intraday OHLCV candles at 1, 5, 15, 30 or 60-minute resolution for intraday price action, ' +
        'volume patterns and short-term technical analysis. Each bar has open, high, low, close and ' +
        'volume. `extended: true` includes overnight (21:00 the previous evening to 04:00 ET, Sunday to ' +
        'Thursday nights), premarket (04:00 to 09:30 ET) and after-hours (16:00 to 20:00 ET) bars. ' +
        'Each bar can carry a suspect-print flag (when enabled: `suspect` true plus `suspectReason`; a candle is suspect when it contains a flagged 1-minute bar): a bar whose close (isolated_spike) or high/low (isolated_wick) sits far off a ' +
        'level the stock traded at both before and after it, on thin volume, with no nearby bar reaching that price. ' +
        'Halt-resume gaps, runners and moves that hold are not flagged, and flagged bars are never changed or removed. ' +
        'Completeness: the reply is checked against the sessions the stock traded in the window; a session with no bars is ' +
        're-fetched, and any still missing is listed in `sessionsMissing`. `complete` is true only when nothing was cut, no ' +
        'session is missing and the check ran (`sessionCheck.measured: false` means not checked, not "nothing missing"). ' +
        'Without `extended` every resolution, 1-minute included, holds regular-session bars only (09:30 to the close). ' +
        'A daily bar\'s high/low (get_historical_prices) covers 04:00-20:00 ET trading and some prints minute bars leave out, ' +
        'so it can sit outside the regular-session intraday max/min.',
      inputSchema: z.object({
        ticker: companyIdSchema,
        resolution: z
          .enum(['1', '5', '15', '30', '60'])
          .describe('Bar resolution in minutes'),
        from: z.number().int().describe('Start time as a UNIX timestamp in SECONDS; must be before to'),
        to: z.number().int().describe(
          'End time as a UNIX timestamp in SECONDS. At most 5,000 bars are returned per call (about 12 regular ' +
            'sessions of 1-minute bars). A longer window keeps the most recent 5,000 unless keep is "earliest"; ' +
            'then truncated is true, cut describes the bars left out, and nextTo (keep latest: same from, to=nextTo) ' +
            'or nextFrom (keep earliest: from=nextFrom, same to) continues without skipping or repeating a bar.',
        ),
        keep: z
          .enum(['latest', 'earliest'])
          .optional()
          .describe(
            'Which end of a window over the 5,000-bar cap to return (default latest). Use earliest to page forward ' +
              'through a long backtest range with nextFrom.',
          ),
        extended: z
          .boolean()
          .optional()
          .describe(
            'Include extended-hours bars: overnight (21:00 ET the previous evening to 04:00 ET), ' +
            'premarket (04:00 to 09:30 ET) and after-hours (16:00 to 20:00 ET), so one trade date ' +
            'spans 21:00 the evening before to 20:00. Works at every resolution; bars are anchored at ' +
            'the trade date\'s 21:00 ET overnight start (04:00 ET for trade dates before 2026-12-07, ' +
            'when there was no overnight session). ' +
            'Overnight bars are thin (often under 1% of daily volume, wide spreads).',
          ),
        excludeSuspect: z
          .boolean()
          .optional()
          .describe('Drop candles flagged as suspect prints (default false: they are kept with suspect: true).'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker, resolution, from, to, extended, excludeSuspect, keep }) => {
      const params: Record<string, string> = {
        resolution,
        from: String(from),
        to: String(to),
      };
      if (extended) params.extended = 'true';
      if (keep) params.keep = keep;
      if (excludeSuspect) params.excludeSuspect = 'true';
      return toolHandler(() =>
        client.get(`/companies/${encodeURIComponent(ticker)}/candles`, params),
      );
    },
  );

  // ── Volume Profile ───────────────────────────────────────────
  server.registerTool(
    'get_volume_profile',
    {
      title: 'Get Volume Profile',
      description:
        'Get the volume distribution across price levels for a single trading day: price buckets with ' +
        'volume, the Point of Control (highest-volume level) and the Value Area (the price range ' +
        'containing 70% of volume), which locate support, resistance and high-volume price nodes.',
      inputSchema: z.object({
        ticker: companyIdSchema,
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .describe(
            'Trading day (YYYY-MM-DD), not in the future. A weekend, holiday or a day the ticker did not trade ' +
              'returns NO_DATA rather than a profile.',
          ),
        bucketSize: z
          .number()
          .min(0.01)
          .max(100)
          .default(1.0)
          .optional()
          .describe('Price bucket width in dollars (default $1.00)'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker, date, bucketSize }) => {
      const params: Record<string, string> = { date };
      if (bucketSize !== undefined) params.bucketSize = String(bucketSize);
      return toolHandler(() =>
        client.get(`/companies/${encodeURIComponent(ticker)}/volume-profile`, params),
      );
    },
  );

  // ── Accumulation Snapshot ────────────────────────────────────
  server.registerTool(
    'get_accumulation_snapshot',
    {
      title: 'Get Accumulation Snapshot',
      description:
        'Get intraday accumulation/distribution metrics for the current or most recent trading session: ' +
        'session VWAP, volume above and below VWAP, estimated buy vs sell volume (tick rule), volume by ' +
        'time period (morning/midday/afternoon) and comparison to average volume, as a measure of ' +
        'real-time buying and selling pressure.',
      inputSchema: z.object({
        ticker: companyIdSchema,
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker }) =>
      toolHandler(() =>
        client.get(`/companies/${encodeURIComponent(ticker)}/accumulation`),
      ),
  );
}
