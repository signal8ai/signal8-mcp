/**
 * Macro series tools (2026-12-28):
 * - list_macro_series   GET /macro/series?search=
 * - get_macro_series    GET /macro/series/:series?from&to&as_of&limit
 *
 * Stored US government series (Treasury, BLS, BEA, Federal Reserve Board,
 * Department of Labor), point in time. Both routes are fail-closed on the
 * backend `api_macro_series` toggle (503 FEATURE_DISABLED while off).
 */

import { type McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';

import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

export function registerMacroSeriesTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'list_macro_series',
    {
      title: 'List Macro Series',
      description:
        'Catalogue of the US government macro time series Signal8 stores: Treasury yields (1-month to 30-year, ' +
        '10-year TIPS), the 10y-2y and 10y-3m spreads and 10-year breakeven (computed from the Treasury yields), ' +
        'the federal funds effective rate, CPI and core CPI (BLS), PCE and core PCE price indexes and GDP (BEA), ' +
        'unemployment rate and nonfarm payrolls (BLS), initial jobless claims (Department of Labor), M2, the Fed ' +
        'balance sheet, reverse repos, the Treasury General Account and the broad trade-weighted dollar index ' +
        '(Federal Reserve Board). Each entry has id, title, units, frequency (daily, weekly, monthly, quarterly), ' +
        'source (the issuing agency), release, aliases and derivedFrom for computed series. search matches id, ' +
        'title, alias, agency or release (every word must match); omit it to list all. The id or any alias names the ' +
        'series when requesting its observations. HTTP 503 FEATURE_DISABLED means the endpoint is switched off.',
      inputSchema: z.object({
        search: z.string().max(100).optional().describe('Words to match, e.g. "treasury", "inflation", "bls". Omit to list every series.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ search }) => toolHandler(() => client.get('/macro/series', search ? { search } : {})),
  );

  server.registerTool(
    'get_macro_series',
    {
      title: 'Get Macro Series',
      description:
        'Observations of one US government macro series, oldest first. "series" is an id from the macro series catalogue ' +
        '(DGS10, CPIAUCSL, UNRATE ...) or an alias such as "10y yield", "2y yield", "yield curve", "cpi", ' +
        '"core pce", "fed funds", "unemployment", "payrolls", "initial claims", "gdp", "m2", "fed balance sheet", ' +
        '"tga", "dollar index". Each observation has date, value and realtimeStart: the first day that value was ' +
        'on record (its release or revision date). as_of=YYYY-MM-DD returns the series as it was known on that ' +
        'day: each observation is the version on record then, and observations not yet released are absent, so a ' +
        'backtest can avoid look-ahead (observations dated before vintage records begin for a series first ' +
        'appear at their earliest recorded vintage). Without as_of, the latest revised values. from and to filter ' +
        'by observation date (to defaults to as_of or today). At most "limit" observations are returned (default ' +
        '1000, max 10000), the most recent ones in the window, with truncated true when more exist. value null ' +
        'means the agency published that observation as missing: not measured, which is different from zero. ' +
        'available false with reason "not_yet_loaded" means nothing is stored for the series yet. series.source ' +
        'names the issuing agency and series.units the units (percent, index level, thousands of persons ...); ' +
        'monthly and quarterly series are levels dated by the first day of the period, so compute changes from ' +
        'consecutive values. An unknown series is HTTP 404 SERIES_NOT_FOUND. HTTP 503 FEATURE_DISABLED means the ' +
        'endpoint is switched off.',
      inputSchema: z.object({
        series: z.string().min(1).max(100).describe('Series id (e.g. "DGS10") or alias (e.g. "10y yield", "cpi", "fed funds").'),
        from: isoDay.optional().describe('Earliest observation date, YYYY-MM-DD.'),
        to: isoDay.optional().describe('Latest observation date, YYYY-MM-DD (default: as_of, else today).'),
        as_of: isoDay.optional().describe('Point-in-time date, YYYY-MM-DD: return the values as they were known on this day.'),
        limit: z.number().int().min(1).max(10000).optional().describe('Maximum observations (default 1000, max 10000); the most recent in the window.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ series, from, to, as_of, limit }) => {
      const params: Record<string, string> = {};
      if (from) params.from = from;
      if (to) params.to = to;
      if (as_of) params.as_of = as_of;
      if (limit !== undefined) params.limit = String(limit);
      return toolHandler(() => client.get(`/macro/series/${encodeURIComponent(series)}`, params));
    },
  );
}
