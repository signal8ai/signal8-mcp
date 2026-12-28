/**
 * Crypto + 24/7 perpetual futures tools (2026-12-27):
 *
 *   get_crypto_derivatives_snapshot   GET /crypto/derivatives/snapshot
 *   get_crypto_funding                GET /crypto/derivatives/funding
 *   get_crypto_open_interest_history  GET /crypto/derivatives/open-interest
 *   get_crypto_perp_candles           GET /crypto/derivatives/candles
 *   get_stock_perp_snapshot           GET /crypto/derivatives/stock/:ticker
 *   get_stock_perp_history            stock/:ticker, then funding / open-interest / candles
 *
 * Source: a decentralized perpetual futures exchange. Never name it (the
 * provider-name guard scans this file). All routes are fail-closed on the
 * backend `api_crypto_derivatives` toggle (503 FEATURE_DISABLED while off).
 */

import { type McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';

import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

const MARKET_RE = /^[\dA-Za-z]{1,8}:[\w.-]{1,24}$|^[\w.-]{1,24}$/;
const TIME_RE = /^\d{4}-\d{2}-\d{2}([ T][\d.:]+(Z|[+-]\d{2}:?\d{2})?)?$/;

const marketSchema = z
  .string()
  .regex(MARKET_RE, 'market id, e.g. BTC or b1:TSLA')
  .describe(
    'Market id: the coin for the main crypto book (BTC, ETH, SOL, ...), or <book>:<coin> for another book ' +
      '(e.g. b1:TSLA, b2:10Y). get_crypto_derivatives_snapshot lists every id.',
  );
const fromSchema = z.string().regex(TIME_RE).optional().describe('Window start, YYYY-MM-DD or ISO 8601 date-time (UTC).');
const toSchema = z.string().regex(TIME_RE).optional().describe('Window end, YYYY-MM-DD (whole day) or ISO 8601 date-time (default now).');

const SOURCE_TEXT =
  'Data comes from a decentralized perpetual futures exchange (public on-chain market data), stored by Signal8 from ' +
  'the day coverage began (coverageStart in every reply). A gap is not measured: figures are null, never zero.';

function params(input: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(input)) if (v !== undefined && v !== '') out[k] = v;
  return out;
}

interface StockPerpMarkets {
  markets?: Array<{ market?: string; book?: string }>;
}
/** The API answers `{ success, data }`; accept a bare payload too. */
type StockPerpReply = StockPerpMarkets & { data?: StockPerpMarkets };

export function registerCryptoDerivativesTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'get_crypto_derivatives_snapshot',
    {
      title: 'Get Crypto Derivatives Snapshot',
      description:
        'Current (or as-of) perpetual futures snapshot for one market or all of them: mark price, oracle (index) ' +
        'price, mid, premium, open interest in contracts and in USD, 24h notional volume, the current hourly funding ' +
        'rate and its annualized percent, previous-day price and 24h change. Covers every main-book crypto perp (BTC, ' +
        'ETH, SOL and the rest) plus other books with 24/7 perps on single stocks, ETFs, commodities, FX, rates, ' +
        'crypto indices and private companies (type field); equity index markets are not carried. Without "at" the ' +
        'figures are live (freshness live, about a second old) or from the latest minute; with "at" the minute at or ' +
        'before that time (older than the minute retention: the hourly record). freshness not_measured means no ' +
        `observation. ${SOURCE_TEXT} HTTP 503 FEATURE_DISABLED means the endpoint is switched off.`,
      inputSchema: z.object({
        market: z
          .string()
          .regex(MARKET_RE)
          .optional()
          .describe('One market id (BTC, b1:TSLA) or "all" (default all live markets).'),
        type: z
          .enum(['crypto', 'stock', 'etf', 'commodity', 'fx', 'rate', 'crypto_index', 'private_company', 'other'])
          .optional()
          .describe('With all markets: only this market type.'),
        at: z.string().regex(TIME_RE).optional().describe('ISO 8601 time for a historical snapshot (default now).'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ market, type, at }) =>
      toolHandler(() => client.get('/crypto/derivatives/snapshot', params({ market, type, at }))),
  );

  server.registerTool(
    'get_crypto_funding',
    {
      title: 'Get Crypto Perp Funding History',
      description:
        'Hourly funding rates for one perpetual futures market, oldest first: each settled hour\'s rate (a fraction ' +
        'per hour; positive means longs pay shorts), the annualized percent (rate x 8,760 x 100) and the premium. ' +
        'The summary gives the average and cumulative rate, expected vs missing intervals, and gaps lists missing ' +
        'hour ranges (not measured, never a 0% rate). Default window the last 7 days, at most 92 days per call. ' +
        `${SOURCE_TEXT} HTTP 503 FEATURE_DISABLED means the endpoint is switched off.`,
      inputSchema: z.object({ market: marketSchema, from: fromSchema, to: toSchema }),
      annotations: { readOnlyHint: true },
    },
    async ({ market, from, to }) =>
      toolHandler(() => client.get('/crypto/derivatives/funding', params({ market, from, to }))),
  );

  server.registerTool(
    'get_crypto_open_interest_history',
    {
      title: 'Get Crypto Perp Open Interest History',
      description:
        'Open interest history for one perpetual futures market, one point per bucket (1m, 1h or 1d, UTC): the last ' +
        'open interest in the bucket in contracts and in USD (x mark price), the bucket high and low, the mark price ' +
        'and how many minute samples were seen. Every bucket in the window is listed; status not_measured means no ' +
        'observation (null figures, never zero open interest). 1m points exist only for the recent minute retention ' +
        '(see minuteRetentionDays); 1h and 1d go back to coverageStart. At most 2,000 points per call; defaults: 1m ' +
        `the last 6 hours, 1h the last 7 days, 1d the last 90 days. ${SOURCE_TEXT} HTTP 503 FEATURE_DISABLED means ` +
        'the endpoint is switched off.',
      inputSchema: z.object({
        market: marketSchema,
        from: fromSchema,
        to: toSchema,
        interval: z.enum(['1m', '1h', '1d']).optional().describe('Bucket size (default 1h).'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ market, from, to, interval }) =>
      toolHandler(() => client.get('/crypto/derivatives/open-interest', params({ market, from, to, interval }))),
  );

  server.registerTool(
    'get_crypto_perp_candles',
    {
      title: 'Get Crypto Perp Candles',
      description:
        'OHLCV candles for one perpetual futures market built from stored 1-minute candles: interval 1m, 5m, 15m, ' +
        '1h, 4h or 1d (UTC buckets), prices in USD, volume in the underlying. A bucket without any stored minute is ' +
        'omitted (not measured, never a zero-volume bar); barsExpected vs barsReturned shows the gap. At most 2,000 ' +
        'bars per call (default the last 200 bars). The last bar is live: it includes the current, still-open minute ' +
        '(updated every second) and is flagged partial: true, as is any bar whose bucket has not ended. ' +
        `${SOURCE_TEXT} HTTP 503 FEATURE_DISABLED means the endpoint is ` +
        'switched off.',
      inputSchema: z.object({
        market: marketSchema,
        from: fromSchema,
        to: toSchema,
        interval: z.enum(['1m', '5m', '15m', '1h', '4h', '1d']).optional().describe('Bar size (default 1h).'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ market, from, to, interval }) =>
      toolHandler(() => client.get('/crypto/derivatives/candles', params({ market, from, to, interval }))),
  );

  server.registerTool(
    'get_stock_perp_snapshot',
    {
      title: 'Get 24/7 Stock Perp Snapshot',
      description:
        'The 24/7 perpetual futures price of a US stock or ETF by ticker (e.g. TSLA, NVDA): one entry per book the ' +
        'stock trades on, busiest first, with mark and oracle price, premium, open interest, 24h notional volume and ' +
        'funding. This is a DERIVATIVE price on a decentralized exchange that trades around the clock, not the ' +
        'stock\'s exchange price or an official quote; it can differ from the stock, most of all while the stock ' +
        'market is closed (priceNote). available false means no perp market is mapped to the ticker. Each entry\'s ' +
        `book code selects that book for the stock perp funding, open interest and candle history. ${SOURCE_TEXT} HTTP 503 FEATURE_DISABLED ` +
        'means the endpoint is switched off.',
      inputSchema: z.object({
        ticker: z.string().regex(/^[A-Za-z][\d.A-Za-z]{0,9}$/).describe('US stock or ETF symbol, e.g. TSLA.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker }) =>
      toolHandler(() => client.get(`/crypto/derivatives/stock/${encodeURIComponent(ticker.toUpperCase())}`)),
  );

  server.registerTool(
    'get_stock_perp_history',
    {
      title: 'Get 24/7 Stock Perp History',
      description:
        'History of a US stock\'s 24/7 perpetual futures market by ticker: kind "candles" (OHLCV of the perp ' +
        'price), "funding" (hourly funding rates) or "open_interest". Picks the busiest book unless "book" names one ' +
        '(the book codes are listed in the stock perp snapshot). The perp is a derivative on a decentralized exchange, ' +
        'not the stock\'s exchange price. Windows, limits and gaps follow the crypto perp series: candles at most 2,000 ' +
        'bars per call (default the last 200), a bucket with no stored minute omitted (not measured), and the last bar ' +
        'live and flagged partial: true; funding hourly, default the last 7 days, at most 92 days per call, with missing ' +
        'hours listed in gaps (never a 0% rate); open interest at most 2,000 points per call, every bucket listed and ' +
        `status not_measured where nothing was observed. ${SOURCE_TEXT}`,
      inputSchema: z.object({
        ticker: z.string().regex(/^[A-Za-z][\d.A-Za-z]{0,9}$/).describe('US stock or ETF symbol, e.g. TSLA.'),
        kind: z.enum(['candles', 'funding', 'open_interest']).describe('Which series.'),
        book: z.string().regex(/^[\da-z]{1,8}$/).optional().describe('Book code from the stock perp snapshot (default the busiest).'),
        from: fromSchema,
        to: toSchema,
        interval: z
          .enum(['1m', '5m', '15m', '1h', '4h', '1d'])
          .optional()
          .describe('candles: 1m-1d (default 1h); open_interest: 1m, 1h or 1d (default 1h); ignored for funding.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker, kind, book, from, to, interval }) =>
      toolHandler(async () => {
        const snap = await client.get<StockPerpReply>(`/crypto/derivatives/stock/${encodeURIComponent(ticker.toUpperCase())}`);
        const markets = snap?.data?.markets ?? snap?.markets ?? [];
        const pick = book ? markets.find((m) => m.book === book) : markets[0];
        if (!pick?.market) {
          return {
            ticker: ticker.toUpperCase(),
            available: false,
            reason: book ? 'no_market_on_that_book' : 'no_perp_market_mapped',
            books: markets.map((m) => m.book),
          };
        }
        if (kind === 'funding') return client.get('/crypto/derivatives/funding', params({ market: pick.market, from, to }));
        if (kind === 'open_interest') {
          const oi = interval && ['1m', '1h', '1d'].includes(interval) ? interval : undefined;
          return client.get('/crypto/derivatives/open-interest', params({ market: pick.market, from, to, interval: oi }));
        }
        return client.get('/crypto/derivatives/candles', params({ market: pick.market, from, to, interval }));
      }),
  );
}
