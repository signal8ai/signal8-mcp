/**
 * End-trial tools (2026-12-26, founder): a two-step way for a Signal8 Pro
 * TRIAL user to end the trial and start paying from inside their AI assistant.
 *
 *   - end_trial_preview: charges nothing; returns the exact amount charged
 *     today, the cadence, the next renewal and a one-time confirm code
 *     (10 minutes, single use).
 *   - end_trial_confirm: with that code, ends the trial and charges the card.
 *
 * All the rules live in the backend (routes/api/v1/account-end-trial.ts,
 * toggle `mcp_end_trial_tool`, fail-closed): the caller's own account only,
 * live trial only, atomic single-use code, refused when the price changed.
 *
 * ELICITATION (2026-12-26): when the connected client declares the MCP
 * `elicitation` capability (SDK ^1.26 has `elicitInput`), end_trial_confirm
 * first asks the USER directly, through the client's own UI, to approve the
 * charge (with the amount from this process's preview when it has it). A
 * decline or cancel charges nothing. A client without the capability, or an
 * elicitation error, falls back to the description-driven OK as before.
 *
 * REGISTERED ONLY when `SIGNAL8_MCP_END_TRIAL_TOOLS=true` on the MCP server, so
 * the public tool list, the generated catalog and the pinned tool count are
 * unchanged while it is dark. Signal8 brand only: the DilutionScan and
 * SplitScanner allowlists do not name these tools.
 */

import { z } from 'zod/v3';
import { type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

export const END_TRIAL_TOOLS_ENV = 'SIGNAL8_MCP_END_TRIAL_TOOLS';

export function endTrialToolsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[END_TRIAL_TOOLS_ENV] === 'true';
}

/** Preview summaries by confirm code, so the elicitation can name the amount (best effort, this process only). */
const previewByCode = new Map<string, { amount: string; at: number }>();
const PREVIEW_MEMO_MS = 10 * 60 * 1000;

function rememberPreview(result: unknown): void {
  const d = (result as { data?: { confirmCode?: unknown; amountDueTodayFormatted?: unknown } } | null)?.data;
  if (typeof d?.confirmCode !== 'string' || typeof d.amountDueTodayFormatted !== 'string') return;
  const now = Date.now();
  for (const [k, v] of previewByCode) if (now - v.at > PREVIEW_MEMO_MS) previewByCode.delete(k);
  previewByCode.set(d.confirmCode.toUpperCase(), { amount: d.amountDueTodayFormatted, at: now });
}

type ElicitOutcome = 'approved' | 'declined' | 'unsupported';

/**
 * Ask the user to approve the charge through MCP elicitation. Exported for
 * tests. Any missing capability or error ⇒ 'unsupported' (fall back).
 */
export async function askUserToApprove(server: McpServer, confirmCode: string): Promise<ElicitOutcome> {
  const inner = (server as unknown as {
    server?: {
      getClientCapabilities?: () => { elicitation?: unknown } | undefined;
      elicitInput?: (p: unknown) => Promise<{ action: string; content?: Record<string, unknown> }>;
    };
  }).server;
  if (!inner?.getClientCapabilities?.()?.elicitation || typeof inner.elicitInput !== 'function') return 'unsupported';
  const known = previewByCode.get(confirmCode.toUpperCase());
  const amount = known && Date.now() - known.at <= PREVIEW_MEMO_MS ? known.amount : null;
  try {
    const r = await inner.elicitInput({
      mode: 'form',
      message: amount
        ? `End your Signal8 Pro free trial now and charge ${amount} to the card on file?`
        : 'End your Signal8 Pro free trial now and charge the card on file the amount shown?',
      requestedSchema: {
        type: 'object',
        properties: { approve: { type: 'boolean', title: 'Yes, end my trial and charge my card now' } },
        required: ['approve'],
      },
    });
    return r.action === 'accept' && r.content?.approve === true ? 'approved' : 'declined';
  } catch {
    return 'unsupported';
  }
}

export function registerBillingTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'end_trial_preview',
    {
      title: 'Preview Ending My Signal8 Pro Trial (No Charge)',
      description:
        'First step of ending the signed-in user\'s own Signal8 Pro free trial early, for a user who asks to start ' +
        'paying now. This step charges nothing. It returns the exact amount the card on file would be charged today, ' +
        'the billing cadence (monthly or yearly), the next renewal date and a one-time confirmCode that expires in 10 ' +
        'minutes and works once. The assistant is expected to show the user that amount, cadence and renewal date in ' +
        'plain words and to get the user\'s explicit OK to be charged before the second step, which takes this ' +
        'confirmCode. Without that explicit OK the second step is not appropriate. Works only while the trial is active.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async () =>
      toolHandler(async () => {
        const r = await client.post('/account/end-trial/preview', {});
        rememberPreview(r);
        return r;
      }),
  );

  server.registerTool(
    'end_trial_confirm',
    {
      title: 'Confirm Ending My Signal8 Pro Trial (Charges the Card Now)',
      description:
        'Second step: ends the signed-in user\'s Signal8 Pro free trial and charges the card on file immediately. ' +
        'It takes the confirmCode from the first step, and it is meant to run only after the user saw the exact amount, ' +
        'cadence and renewal date from that step and explicitly agreed to be charged. A code works once and for 10 ' +
        'minutes. A used, expired or foreign code, or a price that changed since the first step, is refused and ' +
        'charges nothing; a fresh first step and a fresh OK from the user are then needed. A confirmation email ' +
        'follows a successful charge.',
      inputSchema: z.object({
        confirmCode: z
          .string()
          .regex(/^[A-Za-z0-9]{8}$/)
          .describe('The 8-character confirmCode returned by the preview, exactly as given.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    async ({ confirmCode }) => {
      if ((await askUserToApprove(server, confirmCode)) === 'declined') {
        return toolHandler(async () => ({
          data: { chargedNow: false, message: 'The user did not approve the charge, so the trial was not ended and nothing was charged.' },
        }));
      }
      return toolHandler(() => client.post('/account/end-trial/confirm', { confirmCode }));
    },
  );
}
