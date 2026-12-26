import { describe, it, expect, vi } from 'vitest';
import { registerCryptoPaymentTools } from '../crypto-payment.js';
import { Signal8ApiError, type Signal8ApiClient } from '../../api-client.js';
import { CapturingServer } from '../../__tests__/helpers.js';
import { policyViolations } from '../../__tests__/description-policy.test.js';

const ORDER = 's8c_' + 'a'.repeat(32);

function setup() {
  const post = vi.fn();
  const get = vi.fn();
  const server = new CapturingServer();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registerCryptoPaymentTools(server as any, { post, get } as unknown as Signal8ApiClient);
  const tool = (name: string) => server.tools.find((t) => t.name === name)!;
  return { post, get, tool, server };
}

describe('create_pro_crypto_payment', () => {
  it('posts plan + pay_currency (lower-cased) to the payment route and returns the payload', async () => {
    const { post, tool } = setup();
    const payload = {
      orderId: ORDER, payAddress: 'TXabc', payAmount: 29.512345, payCurrency: 'usdttrc20',
      network: 'Tron (TRC-20)', memo: null, expiresAt: '2026-12-27T12:00:00.000Z', plan: 'monthly', priceUsd: 29.5,
    };
    post.mockResolvedValue(payload);
    const res = (await tool('create_pro_crypto_payment').handler({ plan: 'monthly', pay_currency: 'USDTTRC20' })) as {
      structuredContent: { data: unknown };
      isError?: boolean;
    };
    expect(post).toHaveBeenCalledWith('/billing/crypto/payment', { plan: 'monthly', pay_currency: 'usdttrc20' });
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent.data).toEqual(payload);
  });

  it('surfaces backend refusals as errors (disabled, already_subscribed, amount_below_minimum)', async () => {
    const { post, tool } = setup();
    for (const [code, status] of [['disabled', 404], ['already_subscribed', 409], ['amount_below_minimum', 422]] as const) {
      post.mockRejectedValueOnce(new Signal8ApiError('no', code, status));
      const res = (await tool('create_pro_crypto_payment').handler({ plan: 'yearly', pay_currency: 'btc' })) as {
        isError?: boolean;
        content: Array<{ text: string }>;
      };
      expect(res.isError).toBe(true);
      expect(JSON.parse(res.content[0]!.text)).toMatchObject({ code, statusCode: status });
    }
  });

  it('is marked NOT read-only, non-destructive, open-world', () => {
    const { tool } = setup();
    expect(tool('create_pro_crypto_payment').config.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: true,
    });
    expect(tool('get_crypto_payment_status').config.annotations).toMatchObject({ readOnlyHint: true });
  });

  it('says the exact amount, network, expiry, no partial activation and no auto-renew; names no processor', () => {
    const { server } = setup();
    for (const t of server.tools) {
      const text = `${t.config.title} ${t.config.description} ${JSON.stringify(t.config.inputSchema)}`;
      expect(text).not.toMatch(/nowpayments|now payments/i);
      expect(policyViolations(t.name, String(t.config.description))).toEqual([]);
    }
    const d = String(setup().tool('create_pro_crypto_payment').config.description);
    expect(d).toContain('exact payAmount');
    expect(d).toContain('stated network before expiresAt');
    expect(d).toContain('less than the full amount');
    expect(d).toContain('does not renew automatically');
  });
});

describe('get_crypto_payment_status', () => {
  it('reads the caller\'s order by id', async () => {
    const { get, tool } = setup();
    get.mockResolvedValue({ status: 'finished', plan: 'yearly', proUntil: '2027-12-26T00:00:00.000Z' });
    const res = (await tool('get_crypto_payment_status').handler({ order_id: ORDER })) as { structuredContent: { data: unknown } };
    expect(get).toHaveBeenCalledWith(`/billing/crypto/orders/${ORDER}`);
    expect(res.structuredContent.data).toEqual({ status: 'finished', plan: 'yearly', proUntil: '2027-12-26T00:00:00.000Z' });
  });
});
