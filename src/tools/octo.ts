/**
 * Ask Octo, Signal8's AI research chat, from an MCP client (2026-12-26, founder).
 *
 *   - ask_octo: asks a question (or a follow-up in an earlier conversation) and
 *     waits up to about 40 seconds for the answer. POST /octo/ask.
 *   - get_octo_answer: the answer to a conversation's latest question, waiting
 *     the same way while Octo is still researching. GET /octo/answers/:threadId.
 *
 * WHY TWO TOOLS. An Octo answer takes from ~20 seconds to 10 minutes (a large
 * market screen), while MCP clients time a tool call out at about 60 seconds
 * (the TypeScript SDK default) and Cloudflare cuts a request at 100. The turn
 * runs on the server detached from the request, so ask_octo hands back
 * `status: "running"` with a threadId when the answer is not ready in time,
 * and get_octo_answer picks it up. Each call stays under ~45 seconds.
 *
 * SAME LIMITS, SAME BUDGET. The backend asks through the app's own chat
 * endpoint as the caller (backend services/research-chat/mcp-ask.ts), so a
 * question here is metered by the SAME Octo allowance and usage windows as one
 * asked in the app: free accounts one question a rolling 24 hours, the Octo
 * plan and Signal8 Pro their 5-hour and weekly limits. Nothing here meters.
 *
 * SWITCHES (launched 2026-12-26, founder "yes turn all on"): the tools are
 * REGISTERED BY DEFAULT, so the generated catalog, the pinned tool count and
 * every website listing include them with no env setup on any box;
 * `SIGNAL8_MCP_OCTO_TOOLS=false` on the MCP server is a kill switch that hides
 * them from tools/list. The real gate is the backend toggle `mcp_octo_ask`
 * (fail-closed): while it is OFF both routes answer 404 FEATURE_DISABLED with
 * a clear "not available yet" message. Signal8 brand only (no brand allowlist
 * names them).
 *
 * Results are prose, not JSON: the answer in Markdown with numbered sources,
 * the same as the app shows, and refusals (out of allowance, maintenance, no
 * account) in the app's own words with the reset time and the upgrade link.
 * 🔴 No data-provider or model-vendor name in any title, description or
 * schema (provider-names rule).
 */

import { z } from 'zod/v3';
import { type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Signal8ApiError, type Signal8ApiClient } from '../api-client.js';
import { scrubProviderNames } from '../provider-sanitizer.js';
import { type McpToolResult } from './tool-handler.js';

export const OCTO_TOOLS_ENV = 'SIGNAL8_MCP_OCTO_TOOLS';
export const OCTO_TOOLS = ['ask_octo', 'get_octo_answer'] as const;

/** Cross-tool workflow for the two Octo tools (server instructions, not descriptions: description-policy.test.ts). */
export const OCTO_INSTRUCTIONS =
  'Asking Octo: `ask_octo` sends one plain-English research question to Octo, Signal8\'s AI research analyst, which ' +
  'looks the data up itself and answers with numbered sources. Each question uses the user\'s Octo allowance, shared ' +
  'with the Signal8 app (free accounts: one a day), so it suits a question that needs research across several data ' +
  'sets, not a single figure another tool returns. When it comes back with status running, call `get_octo_answer` ' +
  'with the threadId after pollAfterSeconds until the answer arrives; pass threadId to `ask_octo` for a follow-up. ' +
  'Relay the answer with its sources, and relay a limit refusal as given (it carries the reset time and the upgrade link).';

/** Listed by default (launched 2026-12-26); `SIGNAL8_MCP_OCTO_TOOLS=false` hides both tools (kill switch). */
export function octoToolsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[OCTO_TOOLS_ENV] !== 'false';
}

/** What a caller with no Signal8 account gets: what a signed-out visitor to /octo gets (a sign-up prompt). */
export const OCTO_SIGN_UP_MESSAGE =
  'Octo answers questions for signed-in Signal8 accounts only; signed-out visitors cannot ask it, on the website ' +
  'or here. A free Signal8 account gets one Octo question a day, and Signal8 Pro or the Octo plan get much more. ' +
  'Create a free account at https://signal8.ai/octo, then connect this assistant with that account (or an API key ' +
  'from https://signal8.ai/developer/api-keys).';

interface OctoSource {
  n: number;
  label: string | null;
  url: string | null;
  asOf: string | null;
}

interface OctoAnswerData {
  status: 'answered';
  threadId: string;
  answer: string;
  sources: OctoSource[];
  blocks: Array<{ id: string; kind: string; title: string | null; data: unknown }>;
  followups: string[];
  url: string;
  note?: string;
}

interface OctoPendingData {
  status: 'running';
  threadId: string;
  pollAfterSeconds: number;
  message: string;
  url: string;
}

type OctoData = OctoAnswerData | OctoPendingData;

/** Cap on the inline data-block JSON in the text result (the full blocks stay in structuredContent). */
const BLOCKS_TEXT_MAX = 12_000;

/** The answer as text an assistant can relay. Pure; exported for tests. */
export function renderOctoText(data: OctoData): string {
  if (data.status === 'running') {
    return `Status: running. ${data.message}\nthreadId: ${data.threadId}\nOpen in Signal8: ${data.url}`;
  }
  const out: string[] = [data.answer];
  if (data.note) out.push(`Note: ${data.note}`);
  if (data.sources.length > 0) {
    out.push(
      'Sources:\n' +
        data.sources
          .map((s) => `[${s.n}] ${s.label ?? 'Source'}${s.asOf ? ` (as of ${s.asOf})` : ''}${s.url ? `: ${s.url}` : ''}`)
          .join('\n'),
    );
  }
  if (data.blocks.length > 0) {
    const json = JSON.stringify(data.blocks.map((b) => ({ id: b.id, kind: b.kind, data: b.data })));
    out.push(
      'Data blocks referenced in the answer (JSON; a null figure means not measured, not zero):\n' +
        (json.length <= BLOCKS_TEXT_MAX ? json : `${json.slice(0, BLOCKS_TEXT_MAX)}... (truncated; the full answer with tables and charts is at the link below)`),
    );
  }
  if (data.followups.length > 0) out.push(`Suggested follow-up questions:\n${data.followups.map((f) => `- ${f}`).join('\n')}`);
  out.push(`threadId (for follow-up questions): ${data.threadId}\nOpen in Signal8: ${data.url}`);
  return out.join('\n\n');
}

/** A refusal in words: the backend's message (already the app's wording) plus the details a client can use. */
export function renderOctoError(error: Signal8ApiError): McpToolResult {
  const details = error.details && typeof error.details === 'object' ? (error.details as Record<string, unknown>) : null;
  const message = error.statusCode === 401 ? OCTO_SIGN_UP_MESSAGE : error.message;
  const text = details ? `${message}\n\n${JSON.stringify({ code: error.code, ...details })}` : `${message}\n\n${JSON.stringify({ code: error.code })}`;
  return { content: [{ type: 'text', text: scrubProviderNames(text) }], isError: true };
}

async function run(client: Signal8ApiClient, call: () => Promise<{ data: OctoData }>): Promise<McpToolResult> {
  if (!client.hasCredential()) {
    return { content: [{ type: 'text', text: OCTO_SIGN_UP_MESSAGE }], isError: true };
  }
  try {
    const body = await call();
    const data = scrubProviderNames(body.data);
    return { content: [{ type: 'text', text: renderOctoText(data) }], structuredContent: { data } };
  } catch (error: unknown) {
    if (error instanceof Signal8ApiError) return renderOctoError(error);
    return {
      content: [{ type: 'text', text: 'Octo could not be reached right now. Please try again in a minute.' }],
      isError: true,
    };
  }
}

const THREAD_ID = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

export function registerOctoTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'ask_octo',
    {
      title: 'Ask Octo (Signal8 AI Research)',
      description:
        'Asks Octo, Signal8\'s AI research analyst, a question in plain English and returns its written answer with ' +
        'numbered sources (SEC filings and Signal8 data). Octo looks up filings, dilution, float, short interest, ' +
        'insider and institutional trades, prices and news itself, so one question can replace many separate data ' +
        'lookups. Each question is metered: it uses the same Octo allowance as the Signal8 app and website, shared ' +
        'with them (a free account gets one question a day; Signal8 Pro and the Octo plan have 5-hour and weekly ' +
        'limits), and an answer here counts against the same window as one asked in the app. An answer usually takes ' +
        '20 seconds to 2 minutes and a large market screen up to 10 minutes; when it is not ready within about 40 ' +
        'seconds the result has status running and a threadId, and the finished answer is available from the ' +
        'answer tool with that threadId. Passing threadId asks a follow-up in the same conversation. The ' +
        'conversation is also saved in the user\'s Signal8 account, linked as url. At the limit, the result is a ' +
        'refusal that says when the allowance resets and links to the upgrade. Answers are research, not investment ' +
        'advice.',
      inputSchema: z.object({
        question: z.string().min(1).max(4000).describe('The question, in plain English (up to 4,000 characters).'),
        threadId: THREAD_ID.optional().describe('An earlier answer\'s threadId, to ask a follow-up in that conversation.'),
        ticker: z
          .string()
          .regex(/^[A-Za-z0-9][A-Za-z0-9.\-]{0,11}$/)
          .optional()
          .describe('Optional ticker the question is about (e.g. "AAPL"), as on a company page.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ question, threadId, ticker }) =>
      run(client, () =>
        client.post<{ data: OctoData }>('/octo/ask', {
          question,
          ...(threadId ? { threadId } : {}),
          ...(ticker ? { ticker: ticker.toUpperCase() } : {}),
        }),
      ),
  );

  server.registerTool(
    'get_octo_answer',
    {
      title: 'Get an Octo Answer',
      description:
        'Returns Octo\'s answer to the latest question in a conversation, by the threadId an Octo question returned. ' +
        'While Octo is still researching it waits up to about 40 seconds and then returns status running again ' +
        '(with pollAfterSeconds); once done it returns the answer in Markdown with numbered sources, any tables or ' +
        'charts as data (a null figure is not measured, not zero), suggested follow-up questions and the link to the ' +
        'conversation in Signal8. Reading an answer uses no allowance. Only the signed-in account\'s own ' +
        'conversations are readable.',
      inputSchema: z.object({
        threadId: THREAD_ID.describe('The threadId returned with the question.'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ threadId }) => run(client, () => client.get<{ data: OctoData }>(`/octo/answers/${threadId}`)),
  );
}
