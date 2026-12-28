/**
 * get_financing_restrictions / get_expiring_restrictions (2026-12-26): thin
 * proxies to the dilution financing-restrictions routes, with descriptions that
 * state the status model (not found is not measured, never "none"), that end
 * dates are code-computed from event anchors, that coverage is partial, and
 * that name no data provider.
 */
import { describe, expect, it, vi } from 'vitest';
import { registerDilutionTools } from '../tools/dilution.js';
import { CapturingServer, createMockClient } from './helpers.js';

function setup(name: string) {
  const server = new CapturingServer();
  const client = createMockClient();
  const get = vi.spyOn(client, 'get').mockResolvedValue({ available: true } as never);
  registerDilutionTools(server as never, client);
  const tool = server.tools.find((t) => t.name === name);
  if (!tool) throw new Error(`${name} not registered`);
  return { tool, get };
}

const PROVIDERS = /polygon|massive|financial modeling prep|\bfmp\b|databento|newsquawk|rtpr|coingecko|ibkr|interactive brokers|benzinga|alpaca|askedgar|dilutiontracker/i;

describe('get_financing_restrictions', () => {
  it('calls the per-issuer route with no params by default', async () => {
    const { tool, get } = setup('get_financing_restrictions');
    await tool.handler({ ticker: 'ABCD' });
    expect(get).toHaveBeenCalledWith('/dilution/ABCD/financing-restrictions', {});
  });

  it('passes one section through', async () => {
    const { tool, get } = setup('get_financing_restrictions');
    await tool.handler({ ticker: 'ABCD', section: 'rofr' });
    expect(get).toHaveBeenCalledWith('/dilution/ABCD/financing-restrictions', { section: 'rofr' });
  });

  it('the schema rejects an unknown section', () => {
    const { tool } = setup('get_financing_restrictions');
    const shape = tool.config.inputSchema as { safeParse: (v: unknown) => { success: boolean } };
    expect(shape.safeParse({ ticker: 'ABCD', section: 'registrationRights' }).success).toBe(true);
    expect(shape.safeParse({ ticker: 'ABCD', section: 'none' }).success).toBe(false);
  });

  it('the description spells out every status, the dates rule and partial coverage, and names no provider', () => {
    const { tool } = setup('get_financing_restrictions');
    const d = String(tool.config.description ?? '');
    expect(d).toMatch(/"not_found_in_docs_read" \(not measured/);
    expect(d).toMatch(/not a "none" or "no ROFR" finding/);
    expect(d).toMatch(/"governing_doc_unfiled".*never filed/);
    expect(d).toMatch(/"unconfirmed"/);
    expect(d).toMatch(/There is no "none" status/);
    expect(d).toMatch(/computed in code from an event anchor/);
    expect(d).toMatch(/Coverage and recall are partial/);
    expect(d).toMatch(/"not_extracted" means no offering of this company has been read yet, not that it has no restrictions/);
    expect(d).toMatch(/`carveOuts` \(the stated exceptions; null means not stated in what was read, not "no exceptions"\)/);
    expect(d).toMatch(/"defined_term_only"/);
    expect(d).toMatch(/carveOutsUnresolvedTerms/);
    expect(d).toMatch(/FEATURE_NOT_AVAILABLE/);
    expect(d).not.toMatch(PROVIDERS);
    expect(d).not.toMatch(/\u2014/);
  });

  it('says up front that it returns registration rights, in the title and the first sentence (2026-12-28)', () => {
    const { tool } = setup('get_financing_restrictions');
    expect(String(tool.config.title)).toMatch(/Registration Rights/);
    const first = String(tool.config.description ?? '').split('. ')[0];
    expect(first).toMatch(/resale registration rights/);
  });
});

describe('get_expiring_restrictions', () => {
  it('calls the expiring route with no params by default', async () => {
    const { tool, get } = setup('get_expiring_restrictions');
    await tool.handler({});
    expect(get).toHaveBeenCalledWith('/dilution/financing-restrictions/expiring', {});
  });

  it('passes days and kind as strings', async () => {
    const { tool, get } = setup('get_expiring_restrictions');
    await tool.handler({ days: 30, kind: 'lockup,vrt_ban' });
    expect(get).toHaveBeenCalledWith('/dilution/financing-restrictions/expiring', { days: '30', kind: 'lockup,vrt_ban' });
  });

  it('the schema bounds days and rejects an unknown kind', () => {
    const { tool } = setup('get_expiring_restrictions');
    const shape = tool.config.inputSchema as { safeParse: (v: unknown) => { success: boolean } };
    expect(shape.safeParse({ days: 365, kind: 'agent_rofr,tail' }).success).toBe(true);
    expect(shape.safeParse({ days: 0 }).success).toBe(false);
    expect(shape.safeParse({ days: 366 }).success).toBe(false);
    expect(shape.safeParse({ kind: 'none' }).success).toBe(false);
  });

  it('the description says it is for bank and fund firms only, with the bank_fund denial (2026-12-28)', () => {
    const { tool } = setup('get_expiring_restrictions');
    const d = String(tool.config.description ?? '');
    expect(d).toMatch(/Available to bank and fund firms and on Signal8 Enterprise/);
    expect(d).toMatch(/`upgradeUrl`/);
    expect(d).toMatch(/`requiredPlan: "bank_fund"`/);
    expect(d).toMatch(/`requiredTier: "pro"`/);
    expect(d).not.toMatch(/\u2014/);
  });

  it('the description states the not-measured coverage rule and names no provider', () => {
    const { tool } = setup('get_expiring_restrictions');
    const d = String(tool.config.description ?? '');
    expect(d).toMatch(/0 means not measured/);
    expect(d).toMatch(/not "nothing expiring"/);
    expect(d).toMatch(/computed in code from an event anchor/);
    expect(d).not.toMatch(PROVIDERS);
  });
});

describe('get_financing_offering_history (2026-12-28)', () => {
  it('calls the per-issuer offering-history route', async () => {
    const { tool, get } = setup('get_financing_offering_history');
    await tool.handler({ ticker: 'ABCD' });
    expect(get).toHaveBeenCalledWith('/dilution/ABCD/offering-history');
  });

  it('the description states that null is not measured, never 0 or none, and names no provider', () => {
    const { tool } = setup('get_financing_offering_history');
    const d = String(tool.config.description ?? '');
    expect(d).toMatch(/Null means not measured/);
    expect(d).toMatch(/never 0 and never "none"/);
    expect(d).toMatch(/`notMeasured`/);
    expect(d).toMatch(/always null \(not measured\)/);
    expect(d).toMatch(/"not_extracted" means no offering of this company has been read yet, not that it has never raised money/);
    expect(d).toMatch(/Signal8 Pro/);
    expect(d).not.toMatch(PROVIDERS);
    expect(d).not.toMatch(/\u2014/);
  });
});
