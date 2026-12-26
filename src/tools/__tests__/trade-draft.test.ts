/**
 * draft_order (tools/trade-draft.ts): posts the draft terms to the backend,
 * never places, passes a toggle-off refusal through as an error, and its
 * description states the safety boundary.
 */

import { describe, it, expect, vi } from 'vitest';
import { registerTradeDraftTools } from '../trade-draft.js';
import { Signal8ApiError, type Signal8ApiClient } from '../../api-client.js';
import { CapturingServer } from '../../__tests__/helpers.js';
import { policyViolations } from '../../__tests__/description-policy.test.js';

function setup() {
  const post = vi.fn();
  const get = vi.fn();
  const server = new CapturingServer();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registerTradeDraftTools(server as any, { post, get } as unknown as Signal8ApiClient);
  const tool = (name: string) => server.tools.find((t) => t.name === name)!;
  return { post, get, tool, server };
}

describe('draft_order', () => {
  it('registers exactly one tool, and nothing that reads or places orders', () => {
    const { server } = setup();
    expect(server.tools.map((t) => t.name)).toEqual(['draft_order']);
  });

  it('posts the terms to /trade/drafts (ticker upper-cased) and returns the draft link', async () => {
    const { post, get, tool } = setup();
    const draft = { drafted: true, placed: false, draftId: 'd', confirmUrl: 'https://dev.signal8.ai/trade/confirm/d' };
    post.mockResolvedValue({ data: draft });
    const res = (await tool('draft_order').handler({
      ticker: ' f ',
      side: 'buy',
      quantity: 1,
      order_type: 'limit',
      limit_price: 9.5,
      time_in_force: 'day',
      session: 'regular',
    })) as { structuredContent: { data: unknown }; isError?: boolean };
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/trade/drafts', {
      ticker: 'F',
      side: 'buy',
      quantity: 1,
      order_type: 'limit',
      limit_price: 9.5,
      time_in_force: 'day',
      session: 'regular',
    });
    expect(get).not.toHaveBeenCalled();
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent.data).toEqual({ data: draft });
  });

  it('leaves limit_price out of a market order body', async () => {
    const { post, tool } = setup();
    post.mockResolvedValue({ data: { drafted: true } });
    await tool('draft_order').handler({ ticker: 'AAPL', side: 'sell', quantity: 2, order_type: 'market', time_in_force: 'gtc', session: 'regular' });
    expect(post.mock.calls[0]![1]).not.toHaveProperty('limit_price');
  });

  it('toggle off: the backend FEATURE_DISABLED refusal comes back as an error, nothing drafted', async () => {
    const { post, tool } = setup();
    post.mockRejectedValue(new Signal8ApiError('Drafting brokerage orders from an AI assistant is not available right now.', 'FEATURE_DISABLED', 404));
    const res = (await tool('draft_order').handler({ ticker: 'F', side: 'buy', quantity: 1, order_type: 'market', time_in_force: 'day', session: 'regular' })) as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    expect(res.isError).toBe(true);
    expect(JSON.parse(res.content[0]!.text)).toMatchObject({ code: 'FEATURE_DISABLED', statusCode: 404 });
  });

  it('is not read-only, flagged destructive so clients ask before running it, closed world', () => {
    expect(setup().tool('draft_order').config.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
  });

  it('description: never places, confirm page is the check, explicit ask only, expiry; passes the description policy', () => {
    const { tool } = setup();
    const t = tool('draft_order');
    const d = String(t.config.description);
    expect(d).toContain('does not place, send or submit any order');
    expect(d).toContain('confirm page is the safety check');
    expect(d).toContain('a user who explicitly asks');
    expect(d).toContain('expires after 15');
    expect(d).toContain('nothing has been placed yet');
    expect(policyViolations(t.name, d)).toEqual([]);
  });
});
