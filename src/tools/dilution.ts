/**
 * Dilution MCP Tools
 *
 * Exposes the Signal8 dilution product — LLM-extracted, per-field-cited current-state
 * dilution data generated from SEC filing text, as ten read-only tools:
 * - get_dilution_coverage:    cheap pre-check (is this ticker covered, how fresh, what tier)
 * - get_dilution_coverage_list: every covered company and when each was rebuilt (2026-11-23)
 * - get_dilution_risk:        0-100 pressure score, 4 levels, 7-component breakdown
 * - get_dilution_snapshot:    summary totals, cash position, float, meta/provenance
 * - get_dilution_instruments: one instrument family's rows with per-field SEC citations
 * - get_baby_shelf_capacity:  SEC Form S-3 Instruction I.B.6 raisable-now capacity
 * - get_dilution_performance: post-offering price performance
 * - get_dilution_history:     shares-outstanding + cash series with event overlays
 * - get_financing_restrictions: one issuer's deal terms (ROFR + tail, standstill / VRT ban /
 *                             lock-up, participation, registration rights), 2026-12-26
 * - get_expiring_restrictions: live deal terms across issuers ending within N days, 2026-12-26
 *                             (bank / fund firms only since 2026-12-28)
 * - get_financing_offering_history: one issuer's consolidated past offerings, 2026-12-28
 *
 * THE DESCRIPTIONS BELOW ARE THE ENTIRE PER-TOOL CONTRACT AN LLM CONSUMER SEES. There is no
 * banner, no tooltip and no colour on this surface — a model reading a null and
 * concluding "no dilution" about a named public company is the single defect class this
 * whole subsystem exists to prevent (sold copy about named issuers, Securities Act
 * §17(b)). Every description therefore states, as plain facts about the data: that absence
 * means not measured; that unavailable data still returns 200 with `available` / `reason`
 * saying why; and that the data is Signal8 Pro gated. Since 2026-11-05 descriptions are
 * DESCRIPTIVE only (Anthropic Connectors Directory policy: no instructions to the model,
 * no other tool names, no emoji); cross-tool workflow and reporting guidance lives in the
 * brand `instructions` (brand.ts). Pinned by `__tests__/description-policy.test.ts`. Do not "tighten" a
 * description by deleting one of those sentences — they are asserted by
 * `__tests__/dilution.test.ts`, which is the ONLY enforcement this surface has.
 *
 * No business logic lives here: every tool is a thin `toolHandler(() => client.get(...))`
 * proxy, matching every other file in this directory.
 */

import { z } from 'zod/v4';
import { companyIdSchema } from './company-identifier.js';
import { type McpServer } from '@modelcontextprotocol/server';
import { type Signal8ApiClient } from '../api-client.js';
import { toolHandler } from './tool-handler.js';

/**
 * The eleven instrument families the extraction produces, exactly as the backend's
 * `family` query parameter accepts them. `rights` (SPAC unit rights, 2026-11-04) is
 * absent from every snapshot stored before it and answers `examined: false` there. This tuple IS the wire contract — adding a
 * member here without the backend accepting it produces a tool that 400s, and dropping
 * one silently makes a whole class of dilution unreachable through this surface.
 */
export const DILUTION_INSTRUMENT_FAMILIES = [
  'warrants',
  'convertibles',
  'preferred',
  'shelfs',
  'atms',
  'elocs',
  's1_offerings',
  'equity_plans',
  'exchangeables',
  'recent_offerings',
  'rights',
] as const;

/* ── Shared description clauses ────────────────────────────────────────────────
 * Declared once so no tool can drift into a weaker phrasing of a rule that is the
 * same on every tool, and so the tests can assert on one string rather than seven
 * near-copies. Each clause corresponds to a defect that has actually been published.
 */

/** Absence is never a favourable claim. `0` defeats a null check — gate on the gate. */
const NOT_MEASURED =
  'A null, absent or withheld value means the figure was not measured; it does not mean ' +
  '"no dilution", "no warrants", "no shelf" or zero. A numeric 0 is a measured zero, so ' +
  'availability is carried by the availability, withheld and reason fields, not by the value.';

/** The transport always succeeds; the payload carries the verdict. */
const ALWAYS_200 =
  'Returns HTTP 200 for unavailable data; the `available` and `reason` fields say why. ' +
  '`not_covered` means this company has not been analysed yet, not that it has no ' +
  'dilution; an outage is a 5xx.';

/**
 * Entitlement is the Signal8 Pro TIER.
 *
 * ⚠️ CORRECTED 2026-09-21. This constant read "Requires the Dilution Snapshots
 * add-on — … 403 with code ADDON_REQUIRED, which is an add-on purchase
 * requirement and is DISTINCT from a subscription-tier upgrade", and it is
 * interpolated into SEVEN tool descriptions. Both halves became false at the
 * 2026-09-14 fold: Dilution Snapshots are part of Pro, the add-on is no longer
 * sold, and the routes behind these tools now answer FEATURE_NOT_AVAILABLE /
 * requiredTier 'pro'. A model reading the old text told a denied user to buy a
 * SKU that does not exist AND explicitly not to upgrade — the exact inversion
 * of the truth.
 */
const ADDON =
  'Included in Signal8 Pro: without it the call returns 403 FEATURE_NOT_AVAILABLE with ' +
  '`requiredTier: "pro"` (a tier upgrade; there is no add-on to buy).';

/**
 * Provenance and basis.
 *
 * 2026-11-17: this said "Share counts are on one split basis", flat, while
 * get_dilution_risk's own `osGrowthFacts` sentence (in the SAME description)
 * says `basis: "as_filed"` counts are on different split bases, and
 * get_dilution_history serves an as-filed series. What the code does
 * (routes/api/v1/dilution-snapshot.ts `rebaseFamilyRows`, summary.ts): row and
 * summary share counts and per-share prices are rebased onto today's basis; a
 * row that cannot be rebased keeps its row with those figures nulled
 * (`basis.withheld`) and the summary omits and counts it; ATM / equity-line
 * share subfields are as reported; historical series are as filed.
 */
const AS_OF =
  'Figures are as of `meta.asOfDate`, from filings read through `meta.filingsThrough` ' +
  '(a stale date predates anything filed since). Instrument and summary share counts and ' +
  'per-share prices are rebased onto the current split basis (each instrument row\'s `basis` ' +
  'gives the factor applied, `presentedBasis` ("as_of_<asOf>"), `splitsApplied` [{effectiveDate, ' +
  'ratio}] (the splits multiplied in) and `asFiled`, the as-filed value of every field that was ' +
  'rebased, so a rebased figure can be audited against the filing). Rebased share counts are ' +
  'rounded to whole shares in the output only; `asFiled` carries the unrounded filed figure. ' +
  'A withheld row has `asFiled: {}` and `splitsApplied: null` (not measured). A row that cannot be rebased is still returned, with its share ' +
  'and price figures null and `basis.withheld: true` plus a reason, and summary totals omit it ' +
  'and count it rather than mix split bases. ATM and equity-line share figures (sold-to-date, ' +
  'sales history) are as reported at the time of each sale, not rebased. Historical share-count ' +
  'and cash series, and `osGrowthFacts` with `basis: "as_filed"`, are as filed, not rebased.';

/* ── Financing restrictions (2026-12-26) ─────────────────────────────────────── */

/** The four sections get_financing_restrictions groups terms into. Wire contract with the backend `section` param. */
export const FINANCING_RESTRICTION_SECTIONS = ['rofr', 'shareIssuanceRestrictions', 'participation', 'registrationRights'] as const;

/**
 * The status model of every financing-restriction row. There is no "none"
 * status: the withdrawn 2026-09 ROFR data wrote "none" onto 7,464 companies,
 * and a clause missing from the documents read is not evidence it does not
 * exist (an unfiled engagement letter, a PIPE with no prospectus). Asserted
 * by `__tests__/financing-restrictions.test.ts`.
 */
const RESTRICTION_STATUS =
  'Each term row has a `status`: "present" (a clause was read and its quote matched the filing ' +
  'verbatim); "not_found_in_docs_read" (not measured: no verified clause in the documents read, ' +
  'which is not evidence the term is absent, so it is not a "none" or "no ROFR" finding); ' +
  '"governing_doc_unfiled" (no clause read, and the filings point at an agreement that would govern ' +
  'this term, such as an engagement letter, placement agency agreement or purchase agreement, that ' +
  'was never filed, so the term is unknown); "unconfirmed" (two readers disagreed or a document was ' +
  'not fetched; not measured either). There is no "none" status. `statusReason` says why a row has ' +
  'its status, including a read-time demotion ("demoted at read: ...").';

/** End dates are computed by code, coverage is partial. */
const RESTRICTION_DATES_AND_COVERAGE =
  '`ends` is computed in code from an event anchor (`anchorEvent`: closing, pricing, resale ' +
  'registration effective, stockholder approval, engagement termination and others; `anchorDate` ' +
  'when known) plus the `duration` {value, unit} stated in the quote; it is never a date a model ' +
  'wrote. `endDateEstimated: true` means the anchor date was not stated and `ends` is an estimate ' +
  '(`endDateEstimateKind` "about", or "no_earlier_than" for a term running from the later of two ' +
  'events, a floor). `ends` null means not computable from what was read, not "no end". ' +
  '`live` is true for a present, not superseded term whose end has not passed or is not measured. ' +
  '`superseded: true` means a later grant replaced the row; `suspect: true` with `suspectReason` ' +
  'flags a figure a read-time check doubted. Coverage and recall are partial: terms come from the ' +
  'offering documents Signal8 read (8-K exhibits, purchase and placement agreements, 424B ' +
  'prospectuses), not every deal is read, and a blind check measured about 96% precision and about ' +
  '61% recall, so an issuer can carry terms that are not listed here, and an end date does not mean ' +
  'the issuer is free to raise.';

/**
 * get_expiring_restrictions access (founder 2026-12-28): bank / fund firms only,
 * on top of Signal8 Pro. The backend gate is BANK_FUND_API_ROUTE_KEYS
 * (backend config/api-tier-gates.ts).
 */
const BANK_FUND_ONLY =
  'Available to bank and fund firms and on Signal8 Enterprise: the key\'s owner needs Signal8 Pro ' +
  '(without it the call returns 403 FEATURE_NOT_AVAILABLE with `requiredTier: "pro"`) and also an active ' +
  'membership of a bank or fund firm on Signal8 or an active Signal8 Enterprise plan; any other Pro key ' +
  'returns 403 FEATURE_NOT_AVAILABLE with `requiredPlan: "bank_fund"`, and `upgradeUrl` / `upgrade` ' +
  'name the Signal8 Enterprise checkout. One company\'s terms are available to any Signal8 Pro key.';

/** get_financing_offering_history (2026-12-28): what a null means on that tool. */
const OFFERING_HISTORY_NULLS =
  'Null means not measured: a figure the documents read did not state is null and is named in the ' +
  'row\'s `notMeasured`, never 0 and never "none"; an empty `agents` list means no agent was named in ' +
  'what was read, not that there was none. `pricePerShareUsd` and `shares` are not read into this data ' +
  'yet, so they are always null (not measured).';

/**
 * Register the dilution tools on the MCP server.
 *
 * @param server - McpServer instance
 * @param client - Authenticated Signal8 API client
 */
export function registerDilutionTools(server: McpServer, client: Signal8ApiClient): void {
  /* ── get_dilution_coverage ────────────────────────────────────────────────── */

  server.registerTool(
    'get_dilution_coverage',
    {
      title: 'Get Dilution Coverage Status',
      description:
        'Coverage pre-check for whether Signal8 holds a dilution analysis for a company (a lighter ' +
        'read than the full dilution payloads): coverage status (verified / stale / not_covered), ' +
        'extraction state (never_extracted / running / failed / timeout / complete), last attempt and' +
        ' last success timestamps, the coverage tier, and whether the ticker is out of scope. ' +
        '`outOfScope` is a statement about the product (dilution analysis covers small-cap issuers ' +
        'only) and says nothing about that company\'s dilution. `stale` means the analysis is real but' +
        ' predates recent filings; `statusDetail` refines it: `newer_filing_unread` (`unreadFilings` ' +
        'names the material filings since: new or amended instrument, 424B5 pricing, split, 10-K) or ' +
        '`delisting_filed` (`delistingFiled` names the Form 25/25-NSE/15). A stale analysis describes' +
        ' the company as it stood before that filing, not as of today. Where an entry carries ' +
        '`class: "routine"` (an S-3/F-3 shelf, 424B3, 10-Q share-count refresh) it is listed only so ' +
        'you can see the snapshot has not read it; it never makes the analysis stale. A null `unreadFilings` means ' +
        'not measured, not "nothing filed since". ' +
        ALWAYS_200 +
        ' ' +
        NOT_MEASURED +
        ' ' +
        ADDON,
      inputSchema: z.object({
        ticker: companyIdSchema,
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker }) =>
      toolHandler(() => client.get(`/dilution/${encodeURIComponent(ticker)}/coverage`)),
  );

  /* ── get_dilution_coverage_list ──────────────────────────────────────────── */

  // The rebuild LIST (2026-11-23): GET /dilution/coverage. One row per covered
  // company with the same build provenance the per-company `meta` carries.
  server.registerTool(
    'get_dilution_coverage_list',
    {
      title: 'List Dilution Analyses and When Each Was Rebuilt',
      description:
        'Paginated list of every company Signal8 holds a dilution analysis for, with when each was last ' +
        'rebuilt, so a re-pull can be timed without a per-company check. Each row: `ticker`, `cik`, ' +
        '`companyName`, `snapshotBuiltAt` (every instrument family was last extracted from filings at or ' +
        'after this instant), `snapshotBuiltPromptVersion` (under at least this extraction version), ' +
        '`lastUpdatedAt` (when the served answer last changed for any reason, including partial updates ' +
        'and float refreshes), `generatedAt` (the latest model pass of any kind, which a partial update ' +
        'moves without a rebuild), `available`, `unavailableReason`, `publication` (published / ' +
        'row_redacted / withheld) and `supersededBy` for a retired symbol. A null build time or version ' +
        'means not known. Filters: `builtSince` and `updatedSince` (ISO date or date-time, inclusive), ' +
        '`minPromptVersion` (numeric compare; rows with an unknown version are excluded), `tickers` ' +
        '(comma-separated, up to 200) and `includeRetired`. Sorted newest first by `sort` (lastUpdatedAt ' +
        'or snapshotBuiltAt), rows with no value last; `pagination.nextCursor` is the next page (null on ' +
        'the last one) and is valid only with the same `sort`. Retired symbols (renamed under the same SEC ' +
        'registrant) are left out unless `includeRetired` is true or the symbol is in `tickers`. A symbol in ' +
        '`tickers` with no analysis of its own (a former symbol, e.g. MULN for BINI) resolves as the ' +
        'per-company tools do: the current symbol\'s row is returned with `resolvedFrom` {symbol, cik, ' +
        'currentSymbol, via}, also listed in `meta.resolved`. The list ' +
        'carries no instrument data or figures, and is refreshed at most every 5 minutes ' +
        '(`meta.listBuiltAt`); whether a newer filing has been read since a snapshot is only in the ' +
        'per-company coverage check. Returns HTTP 200 for unavailable data: a withheld analysis is listed ' +
        'with `available: false` and its `unavailableReason`, and a company absent from the list ' +
        '(not_covered) has not been analysed yet, which is not the same as having no dilution; an outage ' +
        'is a 5xx. ' +
        NOT_MEASURED +
        ' ' +
        ADDON,
      inputSchema: z.object({
        builtSince: z
          .string()
          .optional()
          .describe('Only analyses whose snapshotBuiltAt is at or after this ISO 8601 date or date-time.'),
        updatedSince: z
          .string()
          .optional()
          .describe('Only analyses whose lastUpdatedAt is at or after this ISO 8601 date or date-time.'),
        minPromptVersion: z
          .string()
          .regex(/^\d+(?:\.\d+)*$/)
          .optional()
          .describe('Only analyses built under at least this extraction version, e.g. 2674.0.'),
        tickers: z
          .string()
          .optional()
          .describe('Comma-separated symbols, at most 200. A former symbol resolves to the current one (resolvedFrom).'),
        includeRetired: z.boolean().optional().describe('List retired symbols too (withheld, with supersededBy).'),
        sort: z.enum(['lastUpdatedAt', 'snapshotBuiltAt']).optional().describe('Sort key, newest first. Default lastUpdatedAt.'),
        limit: z.number().int().min(1).max(500).optional().describe('Rows per page, 1 to 500. Default 100.'),
        cursor: z.string().optional().describe('The previous page pagination.nextCursor.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ builtSince, updatedSince, minPromptVersion, tickers, includeRetired, sort, limit, cursor }) => {
      const params: Record<string, string> = {};
      if (builtSince) params.builtSince = builtSince;
      if (updatedSince) params.updatedSince = updatedSince;
      if (minPromptVersion) params.minPromptVersion = minPromptVersion;
      if (tickers) params.ticker = tickers;
      if (includeRetired !== undefined) params.includeRetired = String(includeRetired);
      if (sort) params.sort = sort;
      if (limit !== undefined) params.limit = String(limit);
      if (cursor) params.cursor = cursor;
      return toolHandler(() => client.get('/dilution/coverage', params));
    },
  );

  /* ── get_dilution_risk ───────────────────────────────────────────────────── */

  server.registerTool(
    'get_dilution_risk',
    {
      title: 'Get Dilution Pressure Score and Risk Levels',
      description:
        'Dilution pressure score: 0-100 with a seven-component breakdown (shelf capacity, ' +
        'ATM/equity-line capacity, warrants in the money, convertible proximity, cash burn urgency, ' +
        'historical dilution, toxic financing), plus four risk levels: overall, offering ability, ' +
        'overhead supply, cash need. Score: components whose inputs could not be measured are dropped' +
        ' from the denominator, so `score` is out of `scoreMaxMeasured`, not out of 100 (58 may be 58' +
        ' out of 85), and `scoreUnmeasuredComponents` names the excluded components. A low numerator ' +
        'over a reduced denominator is not a low-risk reading. `scoreDenominatorThin: true` (under 70' +
        ' measured points) marks a partial reading (N of M measured). A non-null ' +
        '`scoreWithheldReason` (e.g. `no_dilution_snapshot`) means there is no score, not a score of ' +
        'zero; `not_equity_security` means the listing is a note or other debt security, so no ' +
        'dilution assessment applies and every figure is withheld (not a finding about the issuer). With no filed share count, the share-count and market-cap components rest on ' +
        '`details.sharesOutstandingEstimate` {shares, kind, asOf, source}, and ' +
        '`details.marketCapSource` is `"derived_price_x_estimated_os"`: those components rest on an ' +
        'estimate. Levels: when `levelsAreLowerBound` (always present) is true, the levels named in ' +
        '`levelsLowerBoundScope` are a lower bound (floors), not measurements: "medium" means at ' +
        'least medium. Levels outside that scope are measured. `levelsLowerBoundReason` determines ' +
        'which levels are floored: `unquantified_live_instruments` floors overall and overheadSupply;' +
        ' `offering_capacity_unknown` and `market_cap_unmeasured` floor overall and offeringAbility, ' +
        'not `overheadSupply`; `os_growth_span_short`, `os_growth_issuance_floor` and ' +
        '`os_growth_rebased_partial` floor historical and overall; `overhead_capacity_unquantified` ' +
        'floors overheadSupply and overall. `details.levelBounds` per level: `floor` (unsized ' +
        'instruments at zero), `ceiling` (at filed maximum; null when some instrument has none), ' +
        '`exact`, `bestEstimate`, `estimated`, `estimateBasis`. An estimated level is a best estimate' +
        ' between its floor and ceiling, not a measurement. A null `overall` with a non-null ' +
        '`levelsWithheldReason` is withheld, not low. `offeringAbility` is a capability profile, not ' +
        'pressure today: a live ATM or equity line with a measured $0 drawable (e.g. clamped by the ' +
        'I.B.6 cap) reads medium while the score prices the $0, and it does not mean the company ' +
        'cannot raise. A primary S-1/F-1 filed but not yet effective per EDGAR counts in ' +
        '`offeringAbility` and the score (a pending registration is a near-term offering; ' +
        '`offeringAbilityBasis.registeredNotEffectiveRows`), unlike `overheadSupply`; a registration ' +
        'EDGAR shows withdrawn counts nowhere (`offeringAbilityBasis.registeredWithdrawnExcluded`). ' +
        '`atmRemainingBasis` / `elocRemainingBasis` values `total_minus_reported_sales`' +
        ' and `total_no_sales_reported` mark "up to" figures. `overheadSupply` is potential dilution ' +
        'excluding shelf as a % of shares outstanding: warrants, convertibles and preferred at gross ' +
        'counts, plus live ATM remaining (baby-shelf clamped) and equity-line remaining at the ' +
        'current price, plus EFFECTIVE S-1/F-1 shares, plus `details.registeredResaleOverhangShares`. Low up ' +
        'to 20%, Medium 20-50%, High over 50%. `details.overheadSupplyBasis` itemises the components ' +
        '(null = not measured) and `unquantified`; `atmCappedToZeroByBabyShelf: true` there means ' +
        'the ATM is live with $0 sellable now under the baby-shelf cap, so it adds no shares to the ' +
        'level today and a low `overheadSupply` can rise when the cap lifts. It is not the treasury-netted ' +
        '`inTheMoneySupplyPct` / `totalDilutiveShares`. The level counts only instruments that can ' +
        'become shares today; `details.overheadSupplyIfPending` (null = none pending) is a second ' +
        'figure that adds instruments waiting on a stockholder vote or a milestone / date, and S-1/F-1 ' +
        'registrations filed but not yet effective per EDGAR (condition "registration_not_effective", ' +
        'sized at maximum dollars / today\'s price; a filed registration whose EDGAR state could not be ' +
        'read stays in the level, `overheadSupplyBasis.registeredEffectivenessUnknownShares`), and notes ' +
        'with no contractual conversion price or formula that are swapped for shares only at negotiated ' +
        'prices (condition "negotiated_exchange", principal / today\'s price, `dollars` = principal; ' +
        'counted in `overheadSupplyBasis.negotiatedExchangeNotesExcluded`, not in the level): `pctOfOs` ' +
        'with `bound` "up_to" (every count stated), "about" (a registration or negotiated-swap note sized ' +
        'at today\'s price, an estimate) or "at_least" (`boundReasons`), and `items[]` ' +
        '{designation, condition, conditionDate, shares, sharesBasis, dollars?, offeringConditions?}; `shares` null is not measured, ' +
        'never zero. It is a scenario, not the level. When `details.osGrowthRate` is null, ' +
        '`details.osGrowthFacts` {fromShares, fromDate, toShares, toDate, splitsInWindow, basis} is a' +
        ' fact, not a rating; with `basis: "as_filed"` the two counts are on different split bases ' +
        'and are not a growth comparison. ' +
        ALWAYS_200 +
        ' ' +
        NOT_MEASURED +
        ' ' +
        AS_OF +
        ' ' +
        ADDON,
      inputSchema: z.object({
        ticker: companyIdSchema,
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker }) =>
      toolHandler(() => client.get(`/dilution/${encodeURIComponent(ticker)}/risk`)),
  );

  /* ── get_dilution_snapshot ──────────────────────────────────────────────── */

  server.registerTool(
    'get_dilution_snapshot',
    {
      title: 'Get Dilution Snapshot Summary',
      description:
        'Dilution snapshot header (the largest dilution payload): summary totals (potential new ' +
        'shares, their % of shares outstanding, per-family totals), the cash position (anchor cash, ' +
        'monthly burn, estimated current cash, runway months), the float block, and `meta` ' +
        'provenance. Instrument rows are not included. ' +
        '`summary.unrebasableAsFiled` (present only when a family total is null because some rows sit on a ' +
        'split basis that could not be reconciled) gives, per family, `rebasedShares` (the part that WAS ' +
        'moved onto today\'s basis) and `asFiled[]` groups {basisDate, shares, rows, variableRows}: each ' +
        'group is the filed count on its own basis date, never on today\'s basis, and groups must not be ' +
        'added to each other or to `rebasedShares`; `variableRows` > 0 (and `rebasedVariableRows` > 0) means ' +
        'the count depends on a price (a stated floor or an assumed price), so it is a maximum or a model, ' +
        'not a fixed count. For an issuer listed as ADSs, every share count is in ORDINARY shares, not ADSs: ' +
        '`meta.depositaryRatioChanges` / `float.depositaryRatioStated` give the ordinary shares per ADS. ' +
        'Cash is in the filer\'s reporting currency: ' +
        '`cashPosition.currency` is ISO 4217 (null = not determined), and ' +
        '`cashPosition.currencySource: "presumed_usd"` is a presumption, not a measurement. Runway ' +
        'months are currency-neutral. Float: a non-null `floatWithheldReason` means the tradeable ' +
        'float was not measured, and no float figure is stated. A declined float block (`available: ' +
        'false`) may carry `refusal.withheldReason`, the same value the standalone float data serves.' +
        ' `float.otherShareClasses[]` (present on both a published and a declined float block; null ' +
        '= not measured, [] = none stated) lists each other class of common equity: `sharesAsStated` ' +
        '(the filed count), `asOf`, `basis` ("as_stated" = no split since, "rebased" = ' +
        '`sharesCurrent` is the count moved onto today\'s basis by `splitsApplied`, "pre_split_statement" ' +
        '= a later split exists and the count was not moved, so `sharesCurrent` is null and the count is ' +
        'only what the filing stated on `asOf`, "not_stated"), `splitsSinceAsOf` and `source` ' +
        '{accession, formType, filingDate}. A pre_split_statement is not a current share count. ' +
        '`tradeableFloatCeiling` is an upper bound, not a float: the float is at most that figure, ' +
        'and the ceiling is not an input to a market capitalisation, percent-of-float, short-interest' +
        ' ratio or comparison. Bounded totals: a null total (`potentialNewShares`, ' +
        '`totalWarrantShares`, `totalConvertibleShares`, `totalEquityPlanShares`, ' +
        '`totalExchangeableShares`, `totalRightsShares`, `potentialDilutionPercent`) may sit beside ' +
        '`<key>Bound: "ceiling"`, `<key>Ceiling` and `<key>Floor`: the total is at most the ceiling, ' +
        'the floor is the measured part, and the ceiling is not the total. With ' +
        '`potentialDilutionPercentBoundReason: "stated_count_denominator"` there is no floor: the ' +
        'ceiling divides by the last stated share count (as of ' +
        '`potentialDilutionPercentCeilingShareCountAsOf`), so the figure is at most that percentage ' +
        'against the count stated as of that date. Approximate totals: `<total>Approximate: true` ' +
        '(e.g. `potentialNewSharesApproximate`, `potentialDilutionPercentApproximate`, ' +
        '`totalWarrantSharesApproximate`) means that total includes an issuer-stated approximate ' +
        'count ("approximately 16.1 million shares"): state it as approximately / ≈ that figure, never ' +
        'as exact. `statedCountSizedRows[]` lists every row sized from its own cited filing text ' +
        '(rule, shares, approximate, quote, accession). `notMeasuredReasons[]` ({field, code, text, ' +
        'detail, expected {form, dueDate, status}}) gives the reason a figure is null; it is an ' +
        'explanation, not a value. `expectedFilings[]` lists the next periodic report(s): `status: ' +
        '"late"` means due by `dueDate` with none on file as of `checkedOn` and carries no ' +
        'information about why; `dueDate: null` means not computed. A `kind: "annual_meeting"` row ' +
        '(Nasdaq 5620(a) / NYSE 302.00) with status "late" means no 8-K Item 5.07 vote results are on' +
        ' file, not that a meeting was missed. SPAC rights: `totalRightsShares` (present only when ' +
        'the snapshot examined rights) is the shares delivered to holders of SPAC unit rights on the ' +
        'initial business combination; it is included in `potentialNewShares`, and the rights lapse ' +
        'if no combination closes. `rightsOverlapWarrantRows` > 0 means a warrant row also names ' +
        'rights, so the rights total and the headline are withheld (null) rather than counted twice. ' +
        'A runway figure beside `goingConcern: true` is a contradiction the auditors flagged: the ' +
        'going-concern doubt qualifies the runway. ' +
        ALWAYS_200 +
        ' ' +
        NOT_MEASURED +
        ' ' +
        AS_OF +
        ' ' +
        ADDON,
      inputSchema: z.object({
        ticker: companyIdSchema,
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker }) =>
      toolHandler(() => client.get(`/dilution/${encodeURIComponent(ticker)}/snapshot`)),
  );

  /* ── get_dilution_instruments ───────────────────────────────────────────── */

  server.registerTool(
    'get_dilution_instruments',
    {
      title: 'Get Dilution Instrument Rows by Family',
      description:
        'One instrument family\'s rows with per-field SEC citations (accession number, filing date and' +
        ' the verbatim sentence each figure was read from). Families: warrants, convertibles, ' +
        'preferred, shelfs, atms, elocs, s1_offerings, equity_plans, exchangeables, recent_offerings,' +
        ' rights; each call returns one family. `withheldRows` / `withheldRowCount`: rows that could ' +
        'not be verified were blanked, so every family total is a lower bound. An empty rows array on' +
        ' a covered company is a measured "none found in the filings read"; an unavailable response ' +
        'is not. `disputed` status (warrants / convertibles / preferred / exchangeables): the ' +
        'issuer\'s latest filing disputes the instrument; it is shown and excluded from totals ' +
        '(`summary.disputedInstrumentCount` / `disputedInstrumentShares`), and it is a disputed ' +
        'claim, neither outstanding nor retired. `contingencyTrigger: "event_of_default"`: the ' +
        'instrument is still outstanding and counted; it converts only on an event of default, which ' +
        'does not make it non-dilutive. Convertibles with `principalBasis` `aggregate_only` / ' +
        '`fair_value_only` / `conflict` / `undisclosed_since_issue`: the current balance is not ' +
        'measured (`principalOutstanding` null), and `principalOriginal` is the original principal, ' +
        'not the current balance. `conversionBasis: "formula_unanchored"`: no share count is ' +
        'computable, so the share count is unquantified, not zero. Convertibles / preferred ' +
        '`sharesIssuableBasis: "conflict_upper_bound"`: `sharesIssuableIfConverted` is an upper bound' +
        ' (up to that many shares) and `sharesIssuableIssuerStated` is the issuer\'s own count; the ' +
        'higher figure is not the issuer\'s count. Warrants with null `sharesUnderlying` beside ' +
        '`aggregateExerciseValueDollars` / `exercisePriceFloor` / `sharesCeilingAsFiled` are ' +
        'dollar-denominated or capped: `summary.warrantSharesCeiling` is a ceiling, not a count, and ' +
        'is not in `potentialNewShares`. `warrantCount` counts warrants, not shares; it and the other ' +
        'warrant sizing inputs (`sharesPerWarrant`, `coverageBaseShares`, `exercisePriceFloor`, ' +
        '`sharesCeilingAsFiled`) are null when the filing does not state them, never 0. Shelfs: ' +
        '`babyShelfCurrentCapacityDollars` is a stored, dated figure, not today\'s headroom: it is as ' +
        'of `babyShelfCapacityAsOf` (null = undated, not current), `babyShelfCapacityBasis` names its' +
        ' float, and it is not the live raisable-now computation. When `babyShelfCapacityRangeHighDollars`' +
        ' is set the capacity is a RANGE: `babyShelfCurrentCapacityDollars` (the filings\' figure; null ' +
        'means "up to") to `babyShelfCapacityRangeHighDollars` (Signal8\'s recompute); quote both ends. ' +
        'Rights (SPAC unit rights): ' +
        '`rightsCount` counts rights, not shares; `sharesPerRight` is the printed fraction of a share' +
        ' per right; `sharesUnderlying` is the share count (null = unsized, not 0), delivered on the ' +
        'initial business combination and lapsing if none closes. A snapshot stored before this ' +
        'family existed returns `examined: false` for rights, meaning not analysed, not "no rights". ' +
        'Sources and dates: rows of recent_offerings, warrants, convertibles, preferred, atms, elocs, ' +
        'shelfs and s1_offerings carry `primarySource` {accession, formType, filingDate, url, ' +
        'sourceKind}, chosen from the row\'s own citations: offering prospectuses (424B4, 424B1, ' +
        '424B5, 424B2, 424B7) first, then 8-K / 6-K, then other 424Bs, then registration statements, ' +
        'then periodic reports, earliest filing within a rank (shelfs and s1_offerings rank the ' +
        'registration statement first). `sourceKind: "later_report"` means only a 10-Q / 10-K / ' +
        '20-F / 40-F cites the row, so its filingDate is when the row was reported, not when the deal ' +
        'was announced. `citations` is unchanged and its first entry is not the primary source. ' +
        'shelfs, s1_offerings and atms rows also carry `laterFilings` [{accession, form, filedAt, ' +
        'fileNumber, url}]: filings on the row\'s own SEC file number after it was filed (424B, ' +
        'S-1/A, S-3/A, POS AM, EFFECT), newest first, matched by file number and not read into the ' +
        'row; atms list the parent shelf\'s filings (`laterFilingsBasis`). No file number = no ' +
        '`laterFilings` key; `laterFilingsReason: "lookup_failed"` = not measured. ' +
        'recent_offerings rows that cite no 8-K / 6-K can carry `announcementFiling` {accession, form, ' +
        'filedAt, items, url, matchBasis, signal}: the issuer\'s only financing 8-K (item 1.01 / 3.02) or ' +
        '6-K filed within 1 (else 4) business days of the pricing or closing date, with no competing ' +
        'offering row; links only, not read into the row. Otherwise `announcementFilingReason` says why; ' +
        'none of the reasons means "no 8-K was filed". ' +
        'recent_offerings rows also carry `eventDate` (the closing date, else the pricing date, never ' +
        'a filing date) and `eventDateKind` ("closing", "pricing", or null when neither is stated). ' +
        'recent_offerings rows also carry `closingStatus` and `closingSource` {accession, formType, ' +
        'filingDate, url}: `closingSource` is the earliest citation on the row whose quote states, in ' +
        'the past tense, that the deal closed ("closed on", "completed", "consummated"); an "expected ' +
        'to close" sentence never qualifies, so it is not the announcement in `primarySource`. ' +
        '`closingStatus` is "confirmed" (a closingSource exists), "unconfirmed" (the row has a ' +
        '`closingDate` but no citation states a completed closing: the date is the extraction\'s ' +
        'reading, not corroborated by a cited sentence), "expected" (the only filing statement is ' +
        'forward-looking, so any `closingDate` is an expected date, even once it has passed; a filing ' +
        'dated on or after it that states the closing on that date turns it "confirmed") or ' +
        '"not_reported" (no `closingDate`). Since 2026-11-22 `closingSource` can also come from the ' +
        'text of a filing we read (`evidence` "cited_document" or "filing_document", with the sentence ' +
        'in `quote`; the sentence must give the row\'s own closing date), and a row with no ' +
        '`closingDate` is "confirmed" with `basis` "share_issuance" when a cited quote or the text of a ' +
        'filing we read says its exact share count was issued (the day is not stated). A sentence dating ' +
        'the closing to another day or month never confirms. ' +
        'recent_offerings rows also carry `heldBackClause`: "stated" (a filing states the delivered / ' +
        'held-back split), "abeyance_clause_present" (no split is stated, but the deal\'s own documents ' +
        'hold shares above a beneficial-ownership limitation in abeyance, so `sharesIssued` is the deal ' +
        'total and may exceed what was delivered at closing) or null (neither found; this is not a finding ' +
        'that no clause exists). The clause itself is in `heldBackClauseEvidence` {evidence, quote, accession, ' +
        'formType, filingDate, url}, set whenever `heldBackClause` is "abeyance_clause_present". ' +
        '`abeyanceClauseCitation` is only the extraction\'s own citation list: it is filled when the ' +
        'extraction cited the clause (`evidence` "extraction_citation") and stays [] when the clause was ' +
        'read from the deal\'s own filings (`evidence` "cited_document" or "same_accession_document", e.g. ' +
        'the inducement letter filed in the same accession). ' +
        'Since 2026-12-13 rows may also carry more filed terms, null when not stated: warrants, convertibles and ' +
        'preferred `registeredMaxSharesAtAssumedPrice` / `registeredMaxAssumedPrice` (a registration\'s maximum at ' +
        'an ASSUMED price, never the share count); warrants `earlierStatedExercisePrice` (an older filing\'s ' +
        'different figure; `exercisePrice` is the newest filing\'s); shelfs and s1_offerings ' +
        '`carriedForwardShareCount` (the Rule 429 part of the cover total); s1_offerings agent-warrant percents and ' +
        '`offeringPricePerShare`; elocs `initialAvailableDollars`; recent_offerings option terms (`optionHolder`, ' +
        '`optionShares`, `optionExerciseStatus` and more), `maxSharesOffered` / `maxDollarsOffered` for an ' +
        'offering sold over time, `priceRangeLow` / `priceRangeHigh`, `pricePerAds` / `adsIssued` and ' +
        '`nonCashConsiderationDollars` (`grossProceedsDollars` stays cash). `extraTerms` resolves them and adds ' +
        'computed figures: a remaining amount is "at most" with its as-of date. None enters any total. ' +
        'recent_offerings rows may carry `acquisitionConsideration`: "acquisition" means the filings state the ' +
        'shares were issued as consideration for an acquisition, merger or asset purchase (`acquisitionTarget` ' +
        'names what was acquired, "" when not named), so the row is not a capital raise; "none" means it is not ' +
        'such a row; absent means not classified. s1_offerings rows may carry `sharesOfferedBase` and ' +
        '`overAllotmentShares` (ordinary shares, the base offering and the underwriters\' option, which ' +
        '`sharesRegistered` may include) and, for a depositary-share offering, `adsOffered` (a count of ADSs, ' +
        'not shares) with `ordinarySharesPerAds` (the ratio that registration states); the two ADS terms are ' +
        'null with `adsTermsWithheldReason` when the row moved split basis. preferred rows carry ' +
        '`statedValuePerShare` and may carry `liquidationPreferencePerShare`, two different per-preferred-share ' +
        'terms. Each is null when the filings read leave it unstated, which is not a zero. ' +
        'warrants, convertibles and preferred rows carry `moneyness` (in_the_money, at_the_money, ' +
        'out_of_the_money): a market price no older than 7 days (`moneynessPrice`, `moneynessPriceAsOf`)' +
        ' against the row\'s exercise or conversion price on one split basis; at_the_money means within' +
        ' plus or minus 2% of the strike. `moneyness: null` is not measured, not out of the money, and ' +
        '`moneynessReason` says why (for example no_price, price_stale, split_basis_unproven, no_strike, ' +
        'variable_conversion_price). Equity plans are not classified. The optional `moneyness` filter ' +
        '(those three values plus not_measured, comma-separated) returns only matching rows. ' +
        'Rebased share counts, including tranche `sharesIssued`, are whole numbers; `basis.asFiled` keeps the ' +
        'as-filed figure. ' +
        'ATMs: `terminationBasis` is `terminated` (ended on `terminationDate`), `scheduled_end` (the ' +
        'agreement\'s own end date, `terminationDate`), `no_fixed_end` (runs until sold out or ' +
        'terminated), `not_stated` (the filings read state no end date) or `not_recorded` (extracted ' +
        'before this field existed, not "no end"); `terminationDate` is null unless a date was stated. ' +
        'A salesHistory point with `cumulativeSharesSoldStatus: "not_stated"` carries ' +
        '`cumulativeSharesSold: 0` as a placeholder, not a measured zero. A 0 with no status (older ' +
        'extractions) is also not a measured zero when the same point states dollars, an earlier point ' +
        'states shares or dollars, or (for the latest figure) `remainingCapacityDollars` is below ' +
        '`totalCapacityDollars`; the row\'s `soldToDateShares` 0 follows the same rule. ' +
        ALWAYS_200 +
        ' ' +
        NOT_MEASURED +
        ' ' +
        AS_OF +
        ' ' +
        ADDON,
      inputSchema: z.object({
        ticker: companyIdSchema,
        family: z.enum(DILUTION_INSTRUMENT_FAMILIES).describe(
          'Instrument family to return. One of: warrants, convertibles, preferred, shelfs, ' +
          'atms, elocs, s1_offerings, equity_plans, exchangeables, recent_offerings, rights.',
        ),
        moneyness: z
          .string()
          .regex(/^(in_the_money|at_the_money|out_of_the_money|not_measured)(,(in_the_money|at_the_money|out_of_the_money|not_measured))*$/)
          .optional()
          .describe(
            'warrants, convertibles and preferred only. Comma-separated: in_the_money, at_the_money, ' +
            'out_of_the_money, not_measured. Returns only rows with that moneyness.',
          ),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker, family, moneyness }) =>
      toolHandler(() =>
        client.get(
          `/dilution/${encodeURIComponent(ticker)}/instruments`,
          moneyness === undefined ? { family } : { family, moneyness },
        ),
      ),
  );

  /* ── get_baby_shelf_capacity ────────────────────────────────────────────── */

  server.registerTool(
    'get_baby_shelf_capacity',
    {
      title: 'Get Baby-Shelf (S-3 I.B.6) Raisable Capacity',
      description:
        'SEC Form S-3 General Instruction I.B.6 "baby shelf" capacity: how much the issuer may raise ' +
        'off an effective shelf now, under the one-third-of-public-float cap that applies below a ' +
        '$75M non-affiliate float, less trailing-twelve-month takedowns. Returns the float basis, the' +
        ' cap, takedowns counted and the remaining raisable amount. `constraintApplies: false`: the ' +
        'cap does not bind (float >= $75M, primary offerings unlimited under I.B.1); this is neither ' +
        '"no capacity" nor a favourable finding. `constraintApplies: null` with `suppressedReason: ' +
        '"float_unmeasured"`: the float value was not measured, so whether the cap binds is unknown; ' +
        'it does not mean the cap does not bind and does not mean unlimited. When only an upper bound ' +
        'on the non-affiliate float is known (`floatUpperBoundShares`) and it is worth under $75M, ' +
        '`constraintApplies` is true and `capacityUpperBoundDollars` is the most the issuer may raise. ' +
        'A `suppressed` figure is' +
        ' withheld (e.g. an issuer delisted to OTC cannot run an S-3 primary): the capacity is not ' +
        'stateable, which is not $0 raisable. `suppressedReason: "ib6_pool_unattributed"`: the cap ' +
        'applies but trailing sales could not all be attributed, so $0 is a lower bound; ' +
        '`remainingCapacity` is null and capacity lies between `capacityLowerBoundDollars` and ' +
        '`capacityUpperBoundDollars` (at most the upper bound). `remainingCapacityBasis: ' +
        '"lower_bound"`: the figure counts unattributed rows whole, so capacity is at least ' +
        '`remainingCapacity` and at most `capacityUpperBoundDollars`. `staleIssuerStatement`: the ' +
        'issuer\'s own $0 statement dated `asOf` was not used because sales its window counted have ' +
        'since left today\'s window; it is what the issuer stated as of that date, not today\'s ' +
        'capacity. `poolDerivations`: ATM periods split by differencing the issuer\'s own stated ' +
        'sub-periods, each with its accession. `suppressedReason: "issuer_not_ib6_limited"`: the ' +
        'issuer\'s current prospectus offers more than the cap with no I.B.6 limitation ' +
        '(`issuerUnlimitedOffer`); whether the cap applies is not measured, and is neither $0, ' +
        'constrained nor unlimited. `floatValueBasis: "issuer_stated"`: the issuer\'s own printed ' +
        'I.B.6 float (`issuerStatedFloat`, prospectus <= 60 days old) was lower than the live ' +
        'valuation and was used. `ib1ExcludedTakedowns`: trailing sales LEFT OUT of the pool because ' +
        'they were sold under I.B.1 (on every sale day the float reached $75M plus a margin within ' +
        'the prior 60 days); each gives `date`, `grossDollars`, the sale span `spanStart`..`spanEnd`, ' +
        '`minFloatFloorDollars` (a floor on that float, not the float) and, when cited, the ' +
        '`accession` and `formType` of the filing that stated the sale. Absent means no sale was ' +
        'excluded or the test did not run; it is never a statement that none qualified. ' +
        '`floatUpperBoundSource` / `floatUpperBoundAsOf` identify which upper bound `floatUpperBoundShares` is ' +
        '(`shares_outstanding`: shares outstanding on that date, since every non-affiliate share is ' +
        'outstanding; `affiliate_basis`: shares outstanding less a stated affiliate floor). ' +
        '`coverPublicFloat` is the issuer\'s 10-K cover public float as a dated statement (`asOf` = the ' +
        'second-quarter measurement date): not today\'s float, not a bound, never used in the figures. ' +
        '`raisableEstimate` is an ESTIMATE, labelled "estimated, if the baby-shelf rule applies": one ' +
        'third of (measured non-affiliate float x highest close in the last 60 days) minus the trailing ' +
        '12 months of I.B.6 sales, floored at 0, with every input and its date. Give it as "estimated ' +
        '$X if the baby-shelf rule applies", never as the measured limit or as remaining; it is present ' +
        'only when that float value is under $75M, and null (`raisableEstimateNullReason`) when an ' +
        'input is not measured. ' +
        'A null remaining capacity is not measured, not zero. ' +
        ALWAYS_200 +
        ' ' +
        NOT_MEASURED +
        ' ' +
        AS_OF +
        ' ' +
        ADDON,
      inputSchema: z.object({
        ticker: companyIdSchema,
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker }) =>
      toolHandler(() => client.get(`/dilution/${encodeURIComponent(ticker)}/ib6`)),
  );

  /* ── get_dilution_performance ───────────────────────────────────────────── */

  server.registerTool(
    'get_dilution_performance',
    {
      title: 'Get Post-Offering Price Performance',
      description:
        'Post-offering price performance: for each recorded offering, how the stock traded after it ' +
        'priced or closed, i.e. how the market absorbed this issuer\'s past financings. This is ' +
        'history, not a forecast: it describes what happened after prior offerings and is not an ' +
        'expectation, a price target or a prediction about the company. An empty or unavailable ' +
        'series means no offering performance was measured, not that offerings had no effect and not ' +
        'that there were no offerings. ' +
        ALWAYS_200 +
        ' ' +
        NOT_MEASURED +
        ' ' +
        AS_OF +
        ' ' +
        ADDON,
      inputSchema: z.object({
        ticker: companyIdSchema,
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker }) =>
      toolHandler(() => client.get(`/dilution/${encodeURIComponent(ticker)}/performance`)),
  );

  /* ── get_dilution_history ───────────────────────────────────────────────── */

  server.registerTool(
    'get_dilution_history',
    {
      title: 'Get Shares-Outstanding and Cash History',
      description:
        'Shares outstanding and cash over time for one company, from its SEC XBRL filings, with ' +
        'the offerings and cash events from its dilution snapshot so each raise can be lined up ' +
        'against the share count and cash around it. Response fields: `sharesOutstanding[]` and ' +
        '`cash[]` (SEC filing data, returned for any company with SEC filings); `fullyDiluted`, ' +
        '`cashEstimate`, `offerings[]` and `cashEvents[]` (from the dilution snapshot, null when ' +
        'the company has not been analysed yet, in which case `offeringMarkers` is "not-covered"); ' +
        '`coverage` (`available`, `unavailableReason`, `status`); and the withheld-row fields. ' +
        '`degraded: true` means an SEC request failed and the series may be incomplete. ' +
        'Each `sharesOutstanding` point is the count as filed, on the split basis in force when it ' +
        'was reported and not rebased to today, so a reverse split shows as a step and a growth ' +
        'rate measured across a split is not meaningful. Each point carries `asOf` (the date the ' +
        'count is stated as of; `periodEnd` is a deprecated alias), `dateKind` ("cover": the cover-' +
        'page date; "period_end": a balance-sheet date; "stated": a stored count, see below), ' +
        '`filedAt`, `form` (an amendment keeps its "/A"), `accession` and `source`: "sec_xbrl" (the ' +
        'class-less XBRL series), "xbrl_multiclass" (the filing\'s XBRL instance summed over its ' +
        'common share classes, for issuers that report shares per class), or "stored_count" (the ' +
        'newest count Signal8 holds that the issuer stated as of a date, appended only when newer ' +
        'than every XBRL point and read from a filing not already in the series; it carries that ' +
        'filing\'s `filedAt`, `form` and `accession`, and `storedSource` names its source), or ' +
        '"filing_text" (a count a 20-F states in its own text as of a date after its fiscal year ' +
        'end, with the sentence in `quote`; `dateKind` "stated" for a written date, "report_date" ' +
        'for "as of the date of this annual report", dated by the filing date). One point per date: ' +
        'when several filings state a count for the same date, the point is the EARLIEST filing, so ' +
        '`filedAt` is when that count first became public, and `laterFilings[]` lists the others ' +
        '(amendments, restatements, later reports) oldest first, each with its own `shares`, ' +
        '`filedAt`, `form`, `accession` and `source`. When an amendment of the point\'s own report ' +
        '(a 10-K/A of the 10-K, a 10-Q/A of the 10-Q, a 20-F/A of the 20-F) states a DIFFERENT count ' +
        'for the date, the point also carries `correction` (that amendment\'s `shares`, `filedAt`, ' +
        '`form`, `accession`): the original figure is what was public from the point\'s `filedAt`, ' +
        'and from `correction.filedAt` on the issuer\'s own figure for the date is `correction.shares`. ' +
        'Multi-class issuers: a point is the count of the class that trades under the requested ' +
        'ticker per the filing\'s cover listing (`classBasis` "listed_class", `shareClass`, the other ' +
        'classes in `otherClasses`); when the filing leaves unstated which class is listed, the sum ' +
        '(`classBasis` "all_classes", itemised in `classes`) or a lone unattributed count ' +
        '("class_not_stated"). A cover count with no class named is the listed class when the same ' +
        'filing or a same-date amendment attaches that exact figure to the listed class only. ' +
        'A fractional share count is a filer error and is not served. For a depositary listing the listed class is the class its ADS ' +
        'represents. Shares or ADSs: `shares` always counts shares of the class (ordinary or ' +
        'common), never ADSs; `unit` is "shares", or null with `unitReason` on a stored count on a ' +
        'depositary listing (it may be ADS-converted). `listing.security` says whether the ticker ' +
        'is an ADS or a share listing per a filing cover; on an ADS, `listing.adsRatio` is the ' +
        'ordinary shares per ADS the cover\'s listing title states, or when the title states none, ' +
        'the ratio the same filing\'s text states (`listing.adsRatioSource` "filing_text", the sentence ' +
        'in `listing.adsRatioQuote`); null when neither states one, never guessed) and ' +
        '`listing.adsEquivalentShares` = floor(shares / adsRatio), given only ' +
        'when the count is the class the ADS represents and the ratio held at `asOf`. ' +
        'A filing with a cover-page count contributes ' +
        'no balance-sheet count. A count Signal8 only confirmed against a market-data figure has ' +
        'no reported date and is not a point. A new 10-Q, 10-K, 20-F or 40-F appears on the next ' +
        'request once SEC\'s data API lists it, usually within minutes of the filing. A count dated more ' +
        'than about 400 days before its own filing is dropped as a stale recital. ' +
        '`sharesOutstandingCoverage` explains the series: `xbrlReason` is non-null when there is no ' +
        'XBRL point ("sec_unreachable", "no_share_facts_filed", "multiclass_periods_incomplete", ' +
        '"all_facts_before_window" for anything older than `windowStart`, or "all_facts_stale"), and ' +
        '`storedCount` says whether a stored count was appended and if not why. An empty series is ' +
        'not a count of zero. `offerings[]` rows carry `eventDate` (an offering\'s closing date, else ' +
        'its pricing date, never a filing date; `eventDateKind` says which) and `primarySource` ' +
        '{accession, formType, filingDate, url, sourceKind}, the offering prospectus or current ' +
        'report among the row\'s citations where one exists (`sourceKind: "later_report"` = only a ' +
        'periodic report cites it). Their `accessionNumber`, `formType` and `filingDate` are ' +
        'deprecated copies of `primarySource`. Offering share counts and prices are on the current ' +
        'split basis; ATM sales and note conversions are as reported. `fullyDiluted` is on the ' +
        'current split basis. A gap in the series means no filing covered that period, not that the ' +
        'count was unchanged. Returns HTTP 200 when the snapshot is unavailable (read `coverage`); ' +
        '404 only when the ticker maps to no SEC filer. ' +
        NOT_MEASURED +
        ' ' +
        ADDON,
      inputSchema: z.object({
        ticker: companyIdSchema,
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker }) =>
      toolHandler(() => client.get(`/dilution/${encodeURIComponent(ticker)}/history`)),
  );

  /* ── get_financing_restrictions ─────────────────────────────────────────── */

  server.registerTool(
    'get_financing_restrictions',
    {
      title: 'Get Financing Restrictions (ROFR, Tail, Standstill, Lock-up, Registration Rights)',
      description:
        'One company\'s financing terms from its offering documents, grouped into four sections, including ' +
        'the buyers\' resale registration rights (filing and effectiveness deadlines, liquidated damages, ' +
        'demand and piggyback rights) in `sections.registrationRights`. ' +
        '`sections.rofr`: one row per bank per deal pairing the placement agent\'s or underwriter\'s ' +
        'right of first refusal (`rofr`) with its tail fee period (`tail`); either side is null when ' +
        'no row of that kind was stored for that bank in that deal. `sections.shareIssuanceRestrictions`: ' +
        'the issuer\'s standstill on new issuances (`kind` "issuer_standstill"), its ban on variable rate ' +
        'transactions ("vrt_ban") and lock-ups ("lockup"), each with the exempt issuances: `carveOuts` (the ' +
        'stated exceptions; null means not stated in what was read, not "no exceptions"), `carveOutsStatus` ' +
        '("stated"; "defined_term_only": the agreement names its exceptions only by a defined label whose ' +
        'definition was not read, listed in `carveOutsUnresolvedTerms`; "not_stated") and ' +
        '`carveOutsDefinition` {term, text, accession, url} when a label was resolved from its definition, ' +
        'whose clauses are then the entries, verbatim). `sections.participation`: investors\' rights to take ' +
        'part in later financings. `sections.registrationRights`: per deal whose rights are the buyers\' ' +
        '(PIPE, convertible notes, warrant inducement, equity line, registered direct), the resale ' +
        'registration terms: `status`, filing and effectiveness deadlines (value, unit, anchor, the ' +
        'computed `date`, each with its quote), liquidated damages (`ratePct` null is not measured, not ' +
        '0), demand and piggyback rights, and a `statusLine` ("effective" with the date, or ' +
        '"deadline_passed" as of `checkedOn`); `registrationRights: null` on a deal means its ' +
        'registration terms were not read. `served: false` with `reason: "not_enabled"` means the ' +
        'section is switched off, not that the company has none. Every term row carries `kind`, ' +
        '`status`, `holder` (the bank or investor group; null when not named), `duration`, ' +
        '`anchorEvent`, `ends`, `quote` (the verbatim sentence), `accession`, `filingDate` (null when ' +
        'the accession is not one of the deal\'s own filings) and `url` (the EDGAR document), plus ' +
        '`deal` {primaryAccession, dealType, firstFiledAt, pricingDate, closingDate}. `offerings[]` lists ' +
        'each deal read with its agents, gross proceeds, `referencedUnfiledDocs` (agreements the filings ' +
        'cite that were never filed) and `documentsRead` (the filings read; empty means not recorded, ' +
        'not that nothing was read). The optional `section` returns one section. ' +
        RESTRICTION_STATUS +
        ' ' +
        RESTRICTION_DATES_AND_COVERAGE +
        ' Returns HTTP 200 for unavailable data: `available: false` with `reason` "not_extracted" means ' +
        'no offering of this company has been read yet, not that it has no restrictions; ' +
        '"lookup_failed" is a failed read. An empty section on a company whose offerings were read means ' +
        'no term of that kind was stored for those deals, which is not a finding that none exists. ' +
        'Returns 503 FEATURE_DISABLED while the endpoint is switched off. ' +
        ADDON,
      inputSchema: z.object({
        ticker: companyIdSchema,
        section: z
          .enum(FINANCING_RESTRICTION_SECTIONS)
          .optional()
          .describe('One section only: rofr, shareIssuanceRestrictions, participation or registrationRights. Omitted = all four.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker, section }) =>
      toolHandler(() =>
        client.get(
          `/dilution/${encodeURIComponent(ticker)}/financing-restrictions`,
          section === undefined ? {} : { section },
        ),
      ),
  );

  /* ── get_financing_offering_history ─────────────────────────────────────── */

  server.registerTool(
    'get_financing_offering_history',
    {
      title: 'Get Offering History (Past Financings, One Company)',
      description:
        'One company\'s past financings read from its offering documents (8-K exhibits, purchase and ' +
        'placement agreements, 424B prospectuses), one row per deal, newest first. A deal filed more than ' +
        'once (a 424B prospectus and the 8-K announcing the closing, or an S-1, its 424B and the closing ' +
        '8-K) is one row; `sourceFilings` lists every filing merged into it. It is the same deal list ' +
        'the financing restrictions read uses. Each row: `primaryAccession`, `dealType` ' +
        '(registered_direct, underwritten_public_offering, best_efforts_public_offering, pipe, ' +
        'warrant_inducement, convertible_notes, atm, equity_line, other, unknown), `date` (the pricing ' +
        'date, else the closing date, else the first filing date, named by `dateBasis`), `pricingDate`, ' +
        '`closingDate`, `firstFiledAt`, `grossProceedsUsd` (the gross size in USD), `agents` (placement ' +
        'agents or underwriters named), `agentFeePct` (the agent\'s or underwriter\'s fee, i.e. the ' +
        'underwriting discount, as a percent of gross), `pricePerShareUsd`, `shares`, `documentsRead` ' +
        '(the filings read, with EDGAR links) and `notMeasured`. ' +
        OFFERING_HISTORY_NULLS +
        ' Coverage is partial: not every deal is read, so a company can have raised money in deals not ' +
        'listed here. Returns HTTP 200 for unavailable data: `available: false` with `reason` ' +
        '"not_extracted" means no offering of this company has been read yet, not that it has never ' +
        'raised money; "lookup_failed" is a failed read. Returns 503 FEATURE_DISABLED while the endpoint ' +
        'is switched off. ' +
        ADDON,
      inputSchema: z.object({
        ticker: companyIdSchema,
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticker }) =>
      toolHandler(() => client.get(`/dilution/${encodeURIComponent(ticker)}/offering-history`)),
  );

  /* ── get_expiring_restrictions ──────────────────────────────────────────── */

  server.registerTool(
    'get_expiring_restrictions',
    {
      title: 'Get Financing Restrictions Ending Soon (All Companies)',
      description:
        'Financing terms across every company Signal8 has read that are present, not superseded and ' +
        'end within the next `days` days (1 to 365, default 90), soonest first: agent rights of first ' +
        'refusal ("agent_rofr"), tail periods ("tail"), participation rights ("participation"), issuer ' +
        'standstills ("issuer_standstill"), variable rate transaction bans ("vrt_ban") and lock-ups ' +
        '("lockup"); `kind` narrows the list (comma-separated). Each row: `ticker`, `kind`, `holder` ' +
        '(the bank or investor group; null when not named, and for issuer-bound terms), `ends`, ' +
        '`anchorEvent`, `suspect`, `primaryAccession` (the deal), `quote`, `accession` and `url` (the ' +
        'EDGAR filing index), and `sources` (every filing the same term was quoted from; one deal is ' +
        'often filed two or three times, and rows with the same company, kind, end date and holder are ' +
        'merged). Only terms with a computed end date are listed, so a term whose end is not measured ' +
        'is absent from this list. `coverage.extractedOfferings` is how many offerings were read across ' +
        'all companies; 0 means not measured, and an empty list then is not "nothing expiring". ' +
        RESTRICTION_DATES_AND_COVERAGE +
        ' Returns 503 FEATURE_DISABLED while the endpoint is switched off. ' +
        BANK_FUND_ONLY,
      inputSchema: z.object({
        days: z.number().int().min(1).max(365).optional().describe('Window in days from today, 1 to 365. Default 90.'),
        kind: z
          .string()
          .regex(/^(agent_rofr|tail|participation|issuer_standstill|vrt_ban|lockup)(,(agent_rofr|tail|participation|issuer_standstill|vrt_ban|lockup))*$/)
          .optional()
          .describe('Comma-separated: agent_rofr, tail, participation, issuer_standstill, vrt_ban, lockup. Omitted = all.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ days, kind }) => {
      const params: Record<string, string> = {};
      if (days !== undefined) params.days = String(days);
      if (kind !== undefined) params.kind = kind;
      return toolHandler(() => client.get('/dilution/financing-restrictions/expiring', params));
    },
  );
}
