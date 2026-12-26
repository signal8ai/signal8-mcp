/**
 * Signal8 Pro paid in crypto, from an MCP client (2026-12-26).
 *
 * - create_pro_crypto_payment: creates a one-off crypto payment for Signal8 Pro
 *   (monthly or yearly) and returns the deposit address, the exact amount, the
 *   network and the expiry. POST /billing/crypto/payment.
 * - get_crypto_payment_status: status of one of the caller's own orders.
 *   GET /billing/crypto/orders/:orderId.
 *
 * Authenticated only: the public API rejects a call without an API key / OAuth
 * token, and the backend reads only the caller's own orders. The price comes
 * from the server (the current Signal8 Pro list price), never from the tool
 * input. Backend toggle `crypto_payments` OFF ⇒ the call answers a clear
 * `disabled` error (tools/list is static per process, so the tools are listed
 * either way).
 *
 * 🔴 No processor name anywhere in a title, description, schema or payload
 * (provider-names rule): it is "a crypto payment".
 *
 * NOT read-only: creating a payment creates an order and a deposit address on
 * a payment network. Hints are stated here (the registration wrapper only fills
 * hints for read-only tools).
 */

import { z } from 'zod/v3';
import { type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

export const CRYPTO_PAYMENT_TOOLS = ['create_pro_crypto_payment', 'get_crypto_payment_status'] as const;

export function registerCryptoPaymentTools(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'create_pro_crypto_payment',
    {
      title: 'Create a Crypto Payment for Signal8 Pro (Monthly or Yearly)',
      description:
        'Creates a one-off crypto payment for Signal8 Pro on the signed-in account and returns where and how much ' +
        'to send. plan is monthly (30 days of Pro) or yearly (365 days); the price is the current Signal8 Pro ' +
        'monthly or yearly list price, set by the server and returned as priceUsd. pay_currency picks the coin and network, for example usdttrc20 ' +
        '(USDT on Tron), usdcsol (USDC on Solana), usdcbase (USDC on Base), btc, eth or sol. The response has ' +
        'orderId, payAddress, payAmount (the exact amount in that coin), payCurrency, network, memo (a tag the ' +
        'transfer has to carry; null when the coin needs none), expiresAt, plan and priceUsd. Pro is activated ' +
        'only after the exact payAmount arrives at payAddress on the stated network before expiresAt and the ' +
        'payment is final on chain, which can take minutes. A transfer of less than the full amount, on another ' +
        'network or after expiresAt does not activate Pro and leaves the order partially paid. It is a single ' +
        'payment: it does not renew automatically. Paying again while crypto Pro is active adds the new period to ' +
        'the current end date. An account that already has Signal8 Pro through a card or app store subscription ' +
        'gets the error already_subscribed. Progress is visible through the payment status tool with the orderId. ' +
        'Requires a signed-in Signal8 account (API key or connected account); a free account can use it.',
      inputSchema: z.object({
        plan: z.enum(['monthly', 'yearly']).describe('monthly (30 days of Pro) or yearly (365 days).'),
        pay_currency: z
          .string()
          .min(2)
          .max(20)
          .regex(/^[a-z0-9]+$/i)
          .describe('Coin and network code, e.g. "usdttrc20", "usdcsol", "usdcbase", "btc", "eth", "sol".'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (input) =>
      toolHandler(() =>
        client.post('/billing/crypto/payment', { plan: input.plan, pay_currency: input.pay_currency.toLowerCase() }),
      ),
  );

  server.registerTool(
    'get_crypto_payment_status',
    {
      title: 'Get the Status of a Signal8 Pro Crypto Payment',
      description:
        'Status of a crypto payment for Signal8 Pro created by this account, by orderId. Returns status, plan and ' +
        'proUntil. status is waiting (nothing received yet), confirming (funds seen, waiting for the network), ' +
        'finished (paid in full, Pro is active until proUntil), partially_paid (less than the full amount or a ' +
        'mismatched payment arrived; Pro is not active and Signal8 support resolves it), failed (no payment was ' +
        'completed), expired (nothing arrived before the payment window closed) or refunded. proUntil is the ISO ' +
        'end of the paid period and is null until the payment is finished. Only orders that belong to the ' +
        'signed-in account are returned.',
      inputSchema: z.object({
        order_id: z
          .string()
          .regex(/^s8c_[\da-f]{32}$/)
          .describe('The orderId returned when the payment was created.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async (input) => toolHandler(() => client.get(`/billing/crypto/orders/${input.order_id}`)),
  );
}
