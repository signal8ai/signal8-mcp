/**
 * get_premarket_watchlist (2026-12-24, founder request via a user who built the
 * same table in ChatGPT out of a dozen per-ticker calls and ran out of calls).
 *
 * ONE tool call returns the premarket "momentum watchlist" table: the top
 * measured premarket gainers with their catalyst, dilution overhang %, dilution
 * risk level, reverse-split status and listing-compliance notices.
 *
 * Composed here from existing public routes, so every existing gate applies to
 * every leg unchanged:
 *   - GET /premarket/scanner           board, catalyst, compliance block (Pro)
 *   - GET /dilution/:ticker/risk       overall level + gross dilutive supply %
 *   - GET /dilution/:ticker/snapshot   only when the gross % is withheld, for a
 *                                      lower bound over the sized rows
 *
 * 🔴 NULL MEANS NOT MEASURED. A missing overhang is `null` with a reason, never
 * 0; a compliance block the caller is not entitled to is "withheld", never "no
 * notices"; a leg that failed is "read_failed". `grossDilutiveSupplyPct` is the
 * overhang, NOT `dilutiveSharesPct` (the in-the-money slice, which reads 0 when
 * every strike is above the price).
 */

import { z } from 'zod/v3';
import { type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

const OK_TYPES = new Set([undefined, null, 'CS', 'ADR', 'ADRC']);
const ENVELOPE_KEYS = new Set(['success', 'data', 'meta', 'pagination']);
const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 20;
const CONCURRENCY = 6;

/** Plain label for a listing-rule citation (Nasdaq / NYSE American / NYSE). */
const RULE_LABELS: Array<[RegExp, string]> = [
  [/5250\(c\)/, 'Late periodic filing'],
  [/5550\(a\)\(2\)|5450\(a\)\(1\)/, 'Minimum bid price'],
  [/5550\(b\)|5450\(b\)/, 'Stockholders\u2019 equity / market value'],
  [/5550\(a\)\(4\)|5550\(a\)\(5\)|5450\(a\)\(2\)/, 'Publicly held shares / MVPHS'],
  [/5620/, 'Annual meeting'],
  [/5605/, 'Audit committee / board independence'],
  [/5635/, 'Shareholder approval'],
  [/802\.01C/, 'Average closing price'],
  [/802\.01B/, 'Market cap / equity'],
  [/1003/, 'Continued listing standards'],
];

const LIFECYCLE_LABELS: Record<string, string> = {
  precursor: 'Early filing',
  proposed: 'Proposed',
  definitive: 'Vote scheduled',
  revised: 'Proposal revised',
  postponed: 'Meeting postponed',
  adjourned: 'Meeting adjourned',
  consent_pending: 'Approved by written consent',
  voted_approved: 'Approved by shareholders',
  voted_failed: 'Not approved by shareholders',
  ratio_fixed: 'Ratio set',
  date_announced: 'Effective date announced',
  charter_filed: 'Charter amendment filed',
  market_effective: 'Scheduled date reached',
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** The API client returns the response envelope as-is (`{ success, data }` or `{ data }`); the payload is `data`. */
async function getData(client: Signal8ApiClient, path: string, params?: Record<string, string>): Promise<Obj> {
  const body = await client.get<unknown>(path, params);
  const envelope = isObj(body) && 'data' in body && Object.keys(body).every((k) => ENVELOPE_KEYS.has(k));
  const inner = envelope ? (body as Obj).data : body;
  return isObj(inner) ? inner : {};
}
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

function ruleLabel(rule: string | null, type: string | null): string {
  if (rule) for (const [re, label] of RULE_LABELS) if (re.test(rule)) return label;
  if (type === 'bid_price_deficiency') return 'Minimum bid price';
  if (type === 'late_filing') return 'Late periodic filing';
  return 'Listing deficiency';
}

function daysSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso.slice(0, 10));
  return Number.isNaN(t) ? null : Math.floor((now.getTime() - t) / 86_400_000);
}

/** Run `fn` over `items` with at most `n` in flight; results keep input order. */
async function mapLimited<T, R>(items: T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

export interface WatchlistDilution {
  status: 'measured' | 'not_measured' | 'withheld' | 'read_failed';
  overhangPct: number | null;
  overhangIsLowerBound: boolean;
  risk: string | null;
  levels: { offeringAbility: unknown; overheadSupply: unknown; historical: unknown; cashNeed: unknown } | null;
  reason: string | null;
}

export async function dilutionFor(client: Signal8ApiClient, ticker: string): Promise<WatchlistDilution> {
  const empty = { overhangPct: null, overhangIsLowerBound: false, risk: null, levels: null };
  let risk: Obj;
  try {
    risk = await getData(client, `/dilution/${encodeURIComponent(ticker)}/risk`);
  } catch (e) {
    const status = isObj(e) ? num(e.statusCode) : null;
    return status === 401 || status === 402 || status === 403
      ? { status: 'withheld', ...empty, reason: 'plan_required' }
      : { status: 'read_failed', ...empty, reason: 'dilution_risk_unavailable' };
  }
  const overall = str(risk.overall);
  const levels = overall
    ? { offeringAbility: risk.offeringAbility ?? null, overheadSupply: risk.overheadSupply ?? null, historical: risk.historical ?? null, cashNeed: risk.cashNeed ?? null }
    : null;
  const d = isObj(risk.details) ? risk.details : {};
  if (!overall) {
    return { status: 'not_measured', ...empty, reason: str(risk.levelsWithheldReason) ?? str(risk.scoreWithheldReason) ?? 'no_dilution_coverage' };
  }
  if (d.insufficientData === true) {
    return { status: 'not_measured', ...empty, risk: overall, levels, reason: 'insufficient_data' };
  }
  const gross = num(d.grossDilutiveSupplyPct);
  if (gross !== null) {
    return { status: 'measured', overhangPct: gross, overhangIsLowerBound: false, risk: overall, levels, reason: null };
  }
  // The risk engine withholds the gross figure when a live instrument states no
  // share count. The snapshot still sums the sized rows: that is a lower bound,
  // unless the share basis itself could not be rebased across reverse splits.
  try {
    const snap = await getData(client, `/dilution/${encodeURIComponent(ticker)}/snapshot`);
    const sm = isObj(snap.summary) ? snap.summary : {};
    const pct = num(sm.potentialDilutionPercent);
    const unrebasable = Array.isArray(sm.unrebasableReasons) && sm.unrebasableReasons.length > 0;
    if (unrebasable) {
      return { status: 'not_measured', ...empty, risk: overall, levels, reason: 'share_basis_not_rebased_across_splits' };
    }
    if (pct !== null) {
      return { status: 'measured', overhangPct: pct, overhangIsLowerBound: true, risk: overall, levels, reason: 'instrument_size_not_stated' };
    }
  } catch {
    // fall through: the level is known, the percentage is not
  }
  return { status: 'not_measured', ...empty, risk: overall, levels, reason: str(d.inTheMoneySupplyWithheldReason) ?? 'overhang_not_stated' };
}

/**
 * The value a leg carries when its source read failed on this block. The
 * scanner's compliance block lists failed reads in `unmeasuredSources`, and a
 * leg fed by a listed source reads `[]` / `null` even though nothing was
 * checked (`@signal8/shared/features/scanner-compliance` ABSENCE RULES; this
 * package does not depend on shared, so the two checks are copied below). A
 * bare null there would read "none scheduled / no notice", so the leg says so.
 */
export const NOT_MEASURED = 'not_measured' as const;

/** `isComplianceSourceUnmeasured`: the source is listed as a failed read. */
function sourceUnmeasured(c: Obj, source: string): boolean {
  return Array.isArray(c.unmeasuredSources) && c.unmeasuredSources.includes(source);
}

/**
 * `isComplianceFieldUnmeasured` for the optional fields: listed, OR the field
 * is absent (a block built before the field existed, or with its toggle off).
 */
function fieldUnmeasured(c: Obj, source: string, field: string): boolean {
  return sourceUnmeasured(c, source) || c[field] === undefined;
}

/** `measured` when every leg was read, `partial` when some were not, `not_measured` when none were. */
function blockStatus(unmeasured: string[], legs: number): 'measured' | 'partial' | 'not_measured' {
  if (unmeasured.length === 0) return 'measured';
  return unmeasured.length >= legs ? 'not_measured' : 'partial';
}

export function reverseSplitFor(row: Obj, now: Date): Obj {
  const c = isObj(row.compliance) ? row.compliance : null;
  if (!c) {
    return { status: row.complianceWithheld ? 'withheld' : 'not_measured', upcoming: null, pending: null, last: null, cumulative2yFactor: null, unmeasured: [] };
  }
  const upcomingOff = sourceUnmeasured(c, 'upcoming');
  const splitsOff = sourceUnmeasured(c, 'splits');
  // The lifecycle tracker field is optional: absent = not measured. A read
  // `null` is "not tracked", which the description already says is no
  // statement that no split is planned.
  const lifecycleOff = fieldUnmeasured(c, 'rsplit_lifecycle', 'reverseSplitLifecycle');
  const up = isObj(c.upcomingReverseSplit) ? c.upcomingReverseSplit : null;
  const lc = isObj(c.reverseSplitLifecycle) ? c.reverseSplitLifecycle : null;
  const rs = !splitsOff && isObj(c.reverseSplit) ? c.reverseSplit : null;
  const last = rs && isObj(rs.lastReverseSplit) ? rs.lastReverseSplit : null;
  const lastDate = last ? str(last.date) : null;
  const state = lc ? str(lc.state) : null;
  // A split that took effect in the last 30 days outranks a pre-effective
  // lifecycle state that has not caught up with it.
  const fresh = (daysSince(lastDate, now) ?? 99) <= 30;
  const pending = state && LIFECYCLE_LABELS[state] && !fresh
    ? { state, label: LIFECYCLE_LABELS[state], ratio: lc?.ratio ?? null, ratioRange: lc?.ratioRange ?? null, meetingDate: lc?.meetingDate ?? null, sourceUrl: lc?.sourceUrl ?? null }
    : null;
  const upcoming = up && str(up.effectiveDate) ? { effectiveDate: up.effectiveDate, ratio: up.ratio ?? null, daysUntil: up.daysUntil ?? null } : null;
  const unmeasured: string[] = [];
  // A positive reading stands even when its source is listed; only an empty
  // leg becomes "not_measured".
  if (upcomingOff && !upcoming) unmeasured.push('upcoming');
  if (lifecycleOff && !pending) unmeasured.push('pending');
  if (splitsOff) unmeasured.push('last', 'cumulative2yFactor');
  return {
    status: blockStatus(unmeasured, 4),
    upcoming: upcoming ?? (upcomingOff ? NOT_MEASURED : null),
    pending: pending ?? (lifecycleOff ? NOT_MEASURED : null),
    last: splitsOff ? NOT_MEASURED : lastDate ? { date: lastDate, ratio: last?.ratio ?? null } : null,
    cumulative2yFactor: splitsOff ? NOT_MEASURED : rs ? num(rs.cumulative2yFactor) : null,
    unmeasured,
  };
}

export function complianceFor(row: Obj, now: Date): Obj {
  const c = isObj(row.compliance) ? row.compliance : null;
  if (!c) {
    return { status: row.complianceWithheld ? 'withheld' : 'not_measured', notices: null, pendingDelisting: null, noBidPriceCurePeriod: null, goingConcern: null, bidPrice: null, unmeasured: [] };
  }
  const noticesOff = sourceUnmeasured(c, 'deficiencies');
  const notices = noticesOff ? NOT_MEASURED : (Array.isArray(c.deficiencies) ? c.deficiencies : []).filter(isObj).map((d) => ({
    label: ruleLabel(str(d.ruleCited), str(d.type)),
    ruleCited: d.ruleCited ?? null,
    filedAt: d.filedAt ?? null,
    cureDeadline: d.graceEndsAt ?? null,
    cureDeadlineBasis: d.deadlineBasis ?? null,
    accession: d.accession ?? null,
  }));
  const el = isObj(c.exchangeLists) ? c.exchangeLists : {};
  const delist = c.delistEvent ?? c.haltDelisting ?? el.nasdaqPendingDelisting ?? null;
  // "Not pending delisting" needs every leg that could say otherwise: the
  // Form 25 read, the halt-pending-delisting state (withheld when the listing
  // state could not be read) and Nasdaq's own pending-delisting list.
  const delistOff = sourceUnmeasured(c, 'delist')
    || sourceUnmeasured(c, 'listing_state')
    || fieldUnmeasured(c, 'halt_delisting', 'haltDelisting')
    || fieldUnmeasured(c, 'exchange_lists', 'exchangeLists');
  const splitsOff = sourceUnmeasured(c, 'splits');
  const rs = !splitsOff && isObj(c.reverseSplit) ? c.reverseSplit : null;
  const last = rs && isObj(rs.lastReverseSplit) ? str(rs.lastReverseSplit.date) : null;
  const age = daysSince(last, now);
  const isNasdaq = /nasdaq/i.test(String(row.exchange ?? ''));
  const bpOff = sourceUnmeasured(c, 'bidPrice');
  const gcOff = sourceUnmeasured(c, 'goingConcern');
  const bp = !bpOff && isObj(c.bidPrice) ? c.bidPrice : null;
  const gc = !gcOff && isObj(c.goingConcern) ? c.goingConcern : null;
  const unmeasured: string[] = [];
  if (noticesOff) unmeasured.push('notices');
  if (delistOff && delist === null) unmeasured.push('pendingDelisting');
  if (splitsOff && isNasdaq) unmeasured.push('noBidPriceCurePeriod');
  if (gcOff) unmeasured.push('goingConcern');
  if (bpOff) unmeasured.push('bidPrice');
  return {
    status: blockStatus(unmeasured, 5),
    notices,
    pendingDelisting: delist ?? (delistOff ? NOT_MEASURED : null),
    // Nasdaq Rule 5810(c)(3)(A)(iv): a bid-price failure within a year of a
    // reverse split gets no 180-day compliance period. Nasdaq listings only.
    noBidPriceCurePeriod: splitsOff && isNasdaq ? NOT_MEASURED : isNasdaq && age !== null ? age <= 365 : null,
    goingConcern: gcOff ? NOT_MEASURED : gc ? (gc.flagged ?? null) : null,
    bidPrice: bpOff ? NOT_MEASURED : bp ? { subDollarSessions: bp.subDollarSessions ?? null, ruleSet: bp.ruleSet ?? null } : null,
    unmeasured,
  };
}

export function registerPremarketWatchlistTool(server: McpServer, client: Signal8ApiClient): void {
  server.registerTool(
    'get_premarket_watchlist',
    {
      title: 'Get Premarket Watchlist',
      description:
        'The premarket momentum watchlist in one call: the top measured premarket gainers (common stock ' +
        'and ADRs) with, per row, the catalyst headline, the dilution overhang, the dilution risk level, ' +
        'the reverse-split status and the listing-compliance notices. "dilution.overhangPct" is the gross ' +
        'dilutive supply: shares that live warrants, convertibles, preferred and equity awards can still ' +
        'add, as a percent of shares outstanding (shelf and ATM capacity excluded); ' +
        '"overhangIsLowerBound" true means at least that much, because one instrument states no share ' +
        'count. "dilution.risk" is the Signal8 composite level (low, medium, high) with its four ' +
        'component levels. "reverseSplit" has "upcoming" (scheduled effective date and ratio), "pending" ' +
        '(a proposal or vote not yet effective, with its stage), "last" (the latest reverse split) and ' +
        '"cumulative2yFactor". "compliance.notices" are the open exchange deficiency notices with rule, ' +
        'filing date and cure deadline; "noBidPriceCurePeriod" true means a Nasdaq listing that reverse ' +
        'split within a year, which gets no 180-day compliance period if its bid price fails again. ' +
        'Every block carries "status": measured, partial, not_measured (null values are not measured, ' +
        'never zero and never clean), withheld (not included in the caller\'s plan) or read_failed, with ' +
        '"reason". In the reverseSplit and compliance blocks a field whose source could not be read this ' +
        'run holds the string "not_measured" and is named in "unmeasured" (status "partial"): that is ' +
        'a statement that the field was not checked, not "no notice", "not pending delisting" or "no split". ' +
        'Compliance and reverse-split blocks are Signal8 Pro. "tickers" restricts the table to those ' +
        'symbols when they are on the board; symbols not on the board are listed in "notOnBoard". ' +
        'meta carries the scanner as-of, the session the moves belong to, and "stale" when the board is ' +
        'not the current session.',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(MAX_LIMIT).optional()
          .describe(`Rows to return (1-${MAX_LIMIT}, default ${DEFAULT_LIMIT}).`),
        tickers: z.array(z.string().min(1).max(12)).max(MAX_LIMIT).optional()
          .describe('Optional symbols to keep, in board order, instead of the top gainers.'),
        includePennyStocks: z.boolean().optional()
          .describe('Include sub-$1 stocks. Default true, since most premarket runners are under $1.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ limit, tickers, includePennyStocks }) =>
      toolHandler(async () => {
        const now = new Date();
        const scan = await getData(client, '/premarket/scanner', {
          ...(includePennyStocks === false ? {} : { includePennyStocks: 'true' }),
        });
        const rows = (Array.isArray(scan.rows) ? scan.rows : []).filter(isObj);
        const measured = rows.filter((r) =>
          OK_TYPES.has(r.instrumentType as string | undefined) && num(r.gapPercent) !== null && num(r.prevClose) !== null && num(r.price) !== null);
        let picked: Obj[];
        let notOnBoard: string[] = [];
        if (tickers && tickers.length > 0) {
          const want = tickers.map((t) => t.trim().toUpperCase());
          const bySym = new Map(rows.map((r) => [String(r.ticker).toUpperCase(), r]));
          picked = want.map((t) => bySym.get(t)).filter((r): r is Obj => !!r);
          notOnBoard = want.filter((t) => !bySym.has(t));
        } else {
          picked = measured
            .filter((r) => (num(r.gapPercent) ?? 0) > 0)
            .sort((a, b) => (num(b.gapPercent) ?? 0) - (num(a.gapPercent) ?? 0))
            .slice(0, limit ?? DEFAULT_LIMIT);
        }
        const dil = await mapLimited(picked, CONCURRENCY, (r) => dilutionFor(client, String(r.ticker)));
        const table = picked.map((r, i) => ({
          ticker: r.ticker,
          companyName: r.companyName ?? null,
          exchange: r.exchange ?? null,
          price: r.price ?? null,
          prevClose: r.prevClose ?? null,
          changePct: num(r.gapPercent),
          volume: r.volume ?? null,
          marketCap: r.marketCap ?? null,
          floatShares: r.floatShares ?? null,
          catalyst: r.catalystHeadline
            ? { headline: r.catalystHeadline, publishedAt: r.catalystPublishedAt ?? null, category: r.catalystCategory ?? null }
            : null,
          dilution: dil[i],
          reverseSplit: reverseSplitFor(r, now),
          compliance: complianceFor(r, now),
        }));
        const meta = isObj(scan.meta) ? scan.meta : {};
        return {
          rows: table,
          notOnBoard,
          meta: {
            asOf: meta.asOf ?? null,
            session: meta.session ?? null,
            sessionDate: meta.sessionDate ?? null,
            marketSession: meta.marketSession ?? null,
            stale: meta.stale ?? null,
            rows: table.length,
          },
        };
      }),
  );
}
