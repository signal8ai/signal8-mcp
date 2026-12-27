/**
 * Crypto Fear & Greed tool (2026-12-27):
 * - get_crypto_fear_greed   GET /crypto/fear-greed
 *
 * Fail-closed on the backend `api_crypto_fear_greed` toggle. The source's
 * licence requires attribution next to any display; the payload carries it and
 * the description tells the model to show it.
 */

import { z } from 'zod/v4';
import { type McpServer } from '@modelcontextprotocol/server';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

export function registerCryptoFearGreedTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'get_crypto_fear_greed',
    {
      title: 'Get Crypto Fear & Greed Index',
      description:
        'The daily Crypto Fear & Greed index: crypto market sentiment from 0 (extreme fear) to 100 (extreme greed), ' +
        'with its classification (Extreme Fear, Fear, Neutral, Greed, Extreme Greed), one value per UTC day, history ' +
        'from 2018-02-01. It describes the crypto market as a whole, not one asset. Each entry in "days" has a date ' +
        'and a status: "reported" (value, classification), "not_published" (inside the stored range, but no value was ' +
        'published for that day) or "not_measured" (before the first stored day or after the newest); the last two ' +
        'have null value, never zero. coverage gives coverageStart, latestDate and stale. ATTRIBUTION REQUIRED: the ' +
        'data comes from Alternative.me, whose terms require the "attribution" text and link from the payload to be ' +
        'shown right next to any value or chart you display, without presenting it as their service. Window ' +
        'defaults to the 30 days ending today (UTC), at most 4000 days. HTTP 503 FEATURE_DISABLED means the endpoint ' +
        'is switched off.',
      inputSchema: z.object({
        from: isoDay.optional().describe('First day, YYYY-MM-DD UTC (default 30 days before "to").'),
        to: isoDay.optional().describe('Last day, YYYY-MM-DD UTC (default today).'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ from, to }) => {
      const query: Record<string, string> = {};
      if (from) query.from = from;
      if (to) query.to = to;
      return toolHandler(() => client.get('/crypto/fear-greed', query));
    },
  );
}
