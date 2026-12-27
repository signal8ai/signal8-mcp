/**
 * Per-client MCP tool policy (founder 2026-12-26, widened 2026-12-27).
 *
 * WHY. The assistants that connect to this server each have a directory or
 * platform policy, and each bars something the full catalogue offers. The
 * rule set per client family is DATA ({@link CLIENT_POLICIES}); change it there.
 *
 * | family     | rule (source)                                                                                   | effect here |
 * |------------|-------------------------------------------------------------------------------------------------|-------------|
 * | ChatGPT    | App Developer Terms 1.6(h): no initiating/facilitating money, crypto or investment transactions,  | hide draft_order, crypto, end-trial, Pro cross-sell; neutral plan wording |
 * |            | covers dev-mode custom connectors (openai.com/policies/developer-apps-terms); 7.7: no digital-     |             |
 * |            | currency purchases; Plugin/App guidelines 5.1: no selling digital subscriptions, no plans, no      |             |
 * |            | upgrade prompts, no checkout links; MAY say a feature is not on the plan and link an info page     |             |
 * |            | (developers.openai.com/plugins/plugin-guidelines)                                                 |             |
 * | Claude     | Software Directory Policy 4.A: no financial transactions without human-in-the-loop; crypto        | hide crypto, end-trial, Pro cross-sell; keep draft_order (the user places it on Signal8); neutral wording (founder 2026-12-27) |
 * |            | software generally not allowed (support.claude.com/en/articles/13145358)                          |             |
 * | Gemini     | Connected Apps Platform policies: financial transactions need destructiveHint/HITL; only           | same as ChatGPT |
 * |            | operations of the registered vertical (we applied as Productivity); no unsolicited actions        |             |
 * |            | (developers.google.com/connected-apps/connected-apps-policy)                                      |             |
 * | Perplexity | No published connector content policy; proposals reviewed on value and security, listings without  | same as ChatGPT (founder: strictest set unless a policy clearly allows) |
 * |            | marketing superlatives (perplexity.ai/help-center/en/articles/2026092501)                          |             |
 * | Grok       | No published connector policy found (2026-12-27); founder strictest-set rule                       | same as ChatGPT |
 * | other      | Claude Code, Cursor, Codex, stdio, generic: no directory                                           | full catalogue, original wording |
 *
 * End-trial tools on Claude: end_trial_confirm charges the card. The user's
 * approval is a real MCP elicitation only where the client supports it; else it
 * rests on the model asking first. That does not CLEARLY meet 4.A's human-in-
 * the-loop bar, and it is an in-chat subscription sale, which the no-promotion
 * rule bars anyway, so it is hidden.
 *
 * WHAT. Every request is classified ({@link detectClient}) and the family
 * decides which tools are listed AND callable ({@link hiddenToolsFor}; a hidden
 * tool is never registered, so a tools/call for it is refused server-side with
 * "tool not found"), and whether results get the neutral plan wording
 * ({@link neutralizeToolResult}).
 *
 * HOW A CLIENT IS RECOGNISED. The HTTP transport is stateless, so a legacy
 * client's clientInfo (sent only on `initialize`) is not available on a later
 * tools/list or tools/call. Three signals are read on every request and the
 * STRICTEST family wins ({@link STRICTNESS}), because a spoofed signal can only
 * REMOVE tools:
 *   1. The client's self-reported name (ChatGPT `openai-mcp`, claude.ai
 *      `claude-ai`): `initialize` params.clientInfo.name on a legacy initialize,
 *      or, for a 2026-07-28 (modern) client, the
 *      `_meta["io.modelcontextprotocol/clientInfo"]` EVERY request carries.
 *   2. The User-Agent (ChatGPT `openai-mcp/1.0.0`, claude.ai `Claude-User`).
 *   3. For an OAuth access token (`mcp_at_<jwt>`), the client it was issued to:
 *      the backend embeds the DCR client_name (`cn`) and redirect hosts (`crh`)
 *      in the token (oauth-provider.ts). Read WITHOUT verifying the signature:
 *      the backend verifies every call, and a forged claim can only hide tools.
 *      Measured on prod 2026-12-26 (oauth_clients): "ChatGPT" with redirects on
 *      chatgpt.com/connector/oauth/... (and chatgpt-staging.com), 31 clients;
 *      "Claude" with https://claude.ai/api/mcp/auth_callback, 259; "Google" with
 *      oauth-redirect.googleusercontent.com/a/user_bound_custom-mcp-..., 36;
 *      "Perplexity" with *.perplexity.ai / .com /rest/connections/oauth_callback, 16.
 *
 * CLAUDE CODE IS `other`, deliberately. The Anthropic Software Directory Policy
 * governs the directory listing (claude.ai / Claude Desktop / mobile, all of
 * which register with the claude.ai callback and connect as `claude-ai`).
 * Claude Code is a developer CLI the user points at this server themselves,
 * with their own API key or a localhost OAuth callback, outside any directory;
 * it is the same case as Cursor, Codex and the stdio package, which keep the
 * full catalogue. So `claude-code` client names, `Claude Code (...)` DCR names
 * and `claude-cli/...` user agents are NOT matched as Claude.
 */

/** Which policy a request gets. */
export type McpClientKind = 'chatgpt' | 'gemini' | 'perplexity' | 'grok' | 'claude' | 'other';

/** Strictest first. Each family's hidden set must contain the next one's (tested). */
export const STRICTNESS: readonly McpClientKind[] = ['chatgpt', 'gemini', 'perplexity', 'grok', 'claude', 'other'];

/** Crypto payment tools. */
export const CRYPTO_TOOLS = ['create_pro_crypto_payment', 'get_crypto_payment_status'] as const;
/** In-chat subscription sale (charges the card). */
export const END_TRIAL_TOOLS = ['end_trial_preview', 'end_trial_confirm'] as const;
/** The curated brands' "what Signal8 Pro adds + upgrade link" tool (signal8-pro-catalog.ts): an upsell. */
export const PRO_CROSS_SELL_TOOL = 'get_signal8_pro_coverage';

interface Detect {
  /** clientInfo.name / DCR client_name: lower-case prefixes and substrings. */
  namePrefixes?: readonly string[];
  nameIncludes?: readonly string[];
  nameExact?: readonly string[];
  /** User-Agent: lower-case prefixes and substrings. */
  uaPrefixes?: readonly string[];
  uaIncludes?: readonly string[];
  /** OAuth redirect hosts (a subdomain matches too). */
  redirectDomains?: readonly string[];
}

export interface ClientPolicy {
  label: string;
  /** Tools neither listed nor callable for this family. */
  hiddenTools: ReadonlySet<string>;
  /** No prices, upgrade prompts, trial offers or checkout links; one neutral plan sentence instead. */
  neutralCommerce: boolean;
  detect: Detect;
}

const STRICT_HIDDEN: ReadonlySet<string> = new Set([...CRYPTO_TOOLS, ...END_TRIAL_TOOLS, PRO_CROSS_SELL_TOOL, 'draft_order']);

/** The policy table. One entry per client family; adjust here. */
export const CLIENT_POLICIES: Record<McpClientKind, ClientPolicy> = {
  chatgpt: {
    label: 'ChatGPT',
    hiddenTools: STRICT_HIDDEN,
    neutralCommerce: true,
    detect: {
      namePrefixes: ['openai'],
      nameIncludes: ['chatgpt'],
      uaPrefixes: ['openai-mcp'],
      uaIncludes: ['chatgpt'],
      redirectDomains: ['chatgpt.com', 'chatgpt-staging.com', 'openai.com'],
    },
  },
  gemini: {
    label: 'Gemini',
    hiddenTools: STRICT_HIDDEN,
    neutralCommerce: true,
    detect: {
      nameExact: ['google'],
      nameIncludes: ['gemini'],
      uaIncludes: ['gemini'],
      redirectDomains: ['oauth-redirect.googleusercontent.com', 'gemini.google.com'],
    },
  },
  perplexity: {
    label: 'Perplexity',
    hiddenTools: STRICT_HIDDEN,
    neutralCommerce: true,
    detect: {
      nameIncludes: ['perplexity'],
      uaIncludes: ['perplexity'],
      redirectDomains: ['perplexity.ai', 'perplexity.com'],
    },
  },
  grok: {
    label: 'Grok',
    hiddenTools: STRICT_HIDDEN,
    neutralCommerce: true,
    detect: {
      // grok.com connectors: UA grok-connectors-manager/0.1.0, clientInfo
      // connectors-manager / grok-validator (discovery-methods.ts); DCR "Grok"
      // with https://grok.com/connectors-oauth-exchange-code/ (prod 2026-12-25).
      nameExact: ['grok', 'connectors-manager'],
      namePrefixes: ['grok-'],
      uaPrefixes: ['grok-'],
      redirectDomains: ['grok.com', 'x.ai'],
    },
  },
  claude: {
    label: 'Claude',
    hiddenTools: new Set([...CRYPTO_TOOLS, ...END_TRIAL_TOOLS, PRO_CROSS_SELL_TOOL]),
    neutralCommerce: true,
    detect: {
      nameExact: ['claude', 'claude-ai', 'claude ai', 'claude.ai'],
      namePrefixes: ['claude-ai', 'claude-desktop', 'anthropic'],
      uaPrefixes: ['claude-user'],
      redirectDomains: ['claude.ai', 'claude.com', 'anthropic.com'],
    },
  },
  other: { label: 'Other', hiddenTools: new Set(), neutralCommerce: false, detect: {} },
};

/** The raw signals read off one request. All optional. */
export interface ClientSignals {
  clientInfoName?: string | null;
  userAgent?: string | null;
  oauthClientName?: string | null;
  oauthRedirectHosts?: readonly string[] | null;
}

/** The stricter of two kinds ({@link STRICTNESS}). */
export function stricter(a: McpClientKind, b: McpClientKind): McpClientKind {
  return STRICTNESS.indexOf(a) <= STRICTNESS.indexOf(b) ? a : b;
}

/** Developer CLIs are never a directory client, whatever else the name says. */
function isDeveloperCli(n: string): boolean {
  return n.startsWith('claude-code') || n.startsWith('claude code') || n.startsWith('claude-cli');
}

function strictestMatch(test: (d: Detect) => boolean): McpClientKind {
  for (const kind of STRICTNESS) {
    if (kind !== 'other' && test(CLIENT_POLICIES[kind].detect)) return kind;
  }
  return 'other';
}

function nameMatches(d: Detect, n: string): boolean {
  return (
    (d.nameExact ?? []).includes(n) ||
    (d.namePrefixes ?? []).some((p) => n.startsWith(p)) ||
    (d.nameIncludes ?? []).some((p) => n.includes(p))
  );
}

/** MCP `initialize` clientInfo.name, or an OAuth DCR client_name. */
export function classifyName(name: unknown): McpClientKind {
  if (typeof name !== 'string') return 'other';
  const n = name.trim().toLowerCase();
  if (n === '' || isDeveloperCli(n)) return 'other';
  return strictestMatch((d) => nameMatches(d, n));
}

/** clientInfo names follow the same rules as DCR client names. */
export const classifyClientInfoName = classifyName;

/** HTTP User-Agent of the request. */
export function classifyUserAgent(ua: unknown): McpClientKind {
  if (typeof ua !== 'string') return 'other';
  const u = ua.trim().toLowerCase();
  if (u === '' || isDeveloperCli(u)) return 'other';
  return strictestMatch((d) => (d.uaPrefixes ?? []).some((p) => u.startsWith(p)) || (d.uaIncludes ?? []).some((p) => u.includes(p)));
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** The OAuth client the access token was issued to (DCR client_name + redirect hosts). */
export function classifyOAuthClient(name: unknown, redirectHosts: readonly unknown[] | null | undefined): McpClientKind {
  const hosts = (redirectHosts ?? []).filter((h): h is string => typeof h === 'string').map((h) => h.trim().toLowerCase());
  const byHost = strictestMatch((d) => hosts.some((h) => (d.redirectDomains ?? []).some((dom) => hostMatches(h, dom))));
  return stricter(byHost, classifyName(name));
}

/** Combine every signal; the strictest wins. */
export function detectClient(s: ClientSignals): McpClientKind {
  let kind = classifyName(s.clientInfoName);
  kind = stricter(kind, classifyUserAgent(s.userAgent));
  kind = stricter(kind, classifyOAuthClient(s.oauthClientName, s.oauthRedirectHosts));
  return kind;
}

/**
 * The OAuth client claims (`cn`, `crh`) of an `mcp_at_` access token, decoded
 * WITHOUT signature verification (see the header). Anything malformed ⇒ null.
 */
export function oauthClientClaims(bearer: unknown): { name: string | null; redirectHosts: string[] } | null {
  if (typeof bearer !== 'string' || !bearer.startsWith('mcp_at_')) return null;
  const parts = bearer.slice('mcp_at_'.length).split('.');
  if (parts.length !== 3 || parts[1].length > 4096) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { cn?: unknown; crh?: unknown };
    const name = typeof payload.cn === 'string' ? payload.cn : null;
    const redirectHosts = Array.isArray(payload.crh) ? payload.crh.filter((h): h is string => typeof h === 'string').slice(0, 10) : [];
    return { name, redirectHosts };
  } catch {
    return null;
  }
}

/** The per-request `_meta` key a 2026-07-28 (modern) client names itself under. */
export const MODERN_CLIENT_INFO_META_KEY = 'io.modelcontextprotocol/clientInfo';

/**
 * The client's self-reported name in a single or batch body: a legacy
 * `initialize` message's `params.clientInfo.name`, or, for a modern
 * (2026-07-28) client that never sends `initialize`, the
 * `params._meta["io.modelcontextprotocol/clientInfo"].name` every one of its
 * requests carries. Without the second branch every modern ChatGPT / Claude
 * request would classify from User-Agent and OAuth claims alone.
 */
export function initializeClientName(body: unknown): string | null {
  const msgs = Array.isArray(body) ? body : [body];
  for (const m of msgs) {
    const msg = m as {
      method?: unknown;
      params?: { clientInfo?: { name?: unknown }; _meta?: Record<string, unknown> };
    } | null;
    if (msg?.method === 'initialize' && typeof msg.params?.clientInfo?.name === 'string') return msg.params.clientInfo.name;
    const modern = msg?.params?._meta?.[MODERN_CLIENT_INFO_META_KEY] as { name?: unknown } | undefined;
    if (typeof modern?.name === 'string') return modern.name;
  }
  return null;
}

/** Classify one HTTP request from its headers, JSON-RPC body and bearer credential. */
export function detectClientFromRequest(headers: Record<string, unknown>, body: unknown, bearer: string): McpClientKind {
  const claims = oauthClientClaims(bearer);
  return detectClient({
    clientInfoName: initializeClientName(body),
    userAgent: typeof headers['user-agent'] === 'string' ? headers['user-agent'] : null,
    oauthClientName: claims?.name ?? null,
    oauthRedirectHosts: claims?.redirectHosts ?? null,
  });
}

// ---------------------------------------------------------------------------
// Tools, instructions and descriptions per client
// ---------------------------------------------------------------------------

/** Per-family hidden sets, named for tests and docs. */
export const CHATGPT_HIDDEN_TOOLS = CLIENT_POLICIES.chatgpt.hiddenTools;
export const CLAUDE_HIDDEN_TOOLS = CLIENT_POLICIES.claude.hiddenTools;

export function hiddenToolsFor(kind: McpClientKind): ReadonlySet<string> {
  return CLIENT_POLICIES[kind].hiddenTools;
}

/** True when this family gets the neutral plan wording. */
export function neutralCommerceFor(kind: McpClientKind): boolean {
  return CLIENT_POLICIES[kind].neutralCommerce;
}

/**
 * Server instructions with every line that names a hidden tool removed, so the
 * instructions never point at a tool this client cannot call. Under the neutral
 * wording, the "upgrade link" mention in the Octo workflow is dropped too.
 */
export function instructionsFor(kind: McpClientKind, text: string): string {
  const hidden = hiddenToolsFor(kind);
  let out = text;
  if (hidden.size > 0) {
    out = out
      .split('\n')
      .filter((line) => ![...hidden].some((t) => line.includes(`\`${t}\``)))
      .join('\n');
  }
  if (neutralCommerceFor(kind)) {
    out = out.replace(' (it carries the reset time and the upgrade link)', ' (it carries the reset time)');
  }
  return out;
}

/** Descriptions that would otherwise advertise an upgrade, for neutral-wording clients. */
const NEUTRAL_DESCRIPTION_EDITS: Record<string, ReadonlyArray<[string, string]>> = {
  ask_octo: [
    [
      ' (a free account gets one question a day; Signal8 Pro and the Octo plan have 5-hour and weekly limits)',
      ' (a free account gets one question a day; other plans have 5-hour and weekly limits)',
    ],
    [
      'At the limit, the result is a refusal that says when the allowance resets and links to the upgrade.',
      'At the limit, the result is a refusal that says when the allowance resets.',
    ],
  ],
};

export function descriptionFor(kind: McpClientKind, tool: string, description: string): string {
  if (!neutralCommerceFor(kind)) return description;
  let out = description;
  for (const [from, to] of NEUTRAL_DESCRIPTION_EDITS[tool] ?? []) out = out.replace(from, to);
  return out;
}

// ---------------------------------------------------------------------------
// Neutral plan wording (every directory client: ChatGPT, Claude, Gemini, Perplexity)
// ---------------------------------------------------------------------------

export const SIGNAL8_PLANS_URL = 'https://signal8.ai/pro';

/** The one plan sentence ChatGPT may see (OpenAI 5.2: say it is not on the plan, link an informational page). */
export function neutralPlanMessage(productName = 'Signal8', plansUrl = SIGNAL8_PLANS_URL): string {
  return `This needs a ${productName} plan that includes it. Plans: ${plansUrl}`;
}

export const NEUTRAL_PLAN_MESSAGE = neutralPlanMessage();

/** Fields that carry a purchase path or offer; removed from anything ChatGPT sees. */
const PROMO_KEYS: ReadonlySet<string> = new Set([
  'upgradeUrl',
  'checkoutUrl',
  'checkout_url',
  'octoPlanUrl',
  'trialDays',
  'upgradeAvailable',
  'paymentUrl',
]);

/** A sentence that sells: a price, an upgrade / trial / checkout prompt, or a plan pitch with a link. */
const PROMO_SENTENCE =
  /\bupgrad|checkout|\$\s?\d|\/mo\b|per month|a month\b|free trial|\btry (?:it|signal8|\w+ pro)\b|\bunlock|gives you|octo plan|\bsubscrib|\bpricing\b|start pro|buy a new plan|pay the open invoice/i;
const URL_RE = /https?:\/\/\S+/i;
const PLAN_WORD = /\bpro\b|\bplan\b|\binvoice\b|\bbilling\b/i;

function isPromoSentence(s: string): boolean {
  return PROMO_SENTENCE.test(s) || (URL_RE.test(s) && PLAN_WORD.test(s));
}

/**
 * Drop every selling sentence from a message and, when one was dropped, end it
 * with the neutral plan sentence. Facts (counts, reset times) are kept.
 */
export function neutralizeMessage(text: string, neutral: string = NEUTRAL_PLAN_MESSAGE): string {
  // Split on sentence ends that are followed by whitespace (URLs keep their dots).
  const sentences = text.split(/(?<=[.!?])\s+/);
  const kept = sentences.filter((s) => s.trim() !== '' && !isPromoSentence(s));
  if (kept.length === sentences.length) return text;
  return [...kept, neutral].join(' ').trim();
}

function scrubValue(value: unknown, neutral: string, depth: number, inError: boolean, parentKey = ''): unknown {
  if (depth > 8 || value === null || typeof value !== 'object') {
    return inError && typeof value === 'string' ? neutralizeMessage(value, neutral) : value;
  }
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, neutral, depth + 1, inError));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (PROMO_KEYS.has(k)) continue;
    // The free-taster scanner note ("Signal8 Pro shows the full board: <url>")
    // rides on a SUCCESS payload (meta.freeTaster.note); no other data note is touched.
    if (parentKey === 'freeTaster' && k === 'note' && typeof v === 'string') {
      out[k] = neutralizeMessage(v, neutral);
      continue;
    }
    out[k] = scrubValue(v, neutral, depth + 1, inError, k);
  }
  return out;
}

/** One text item: JSON is scrubbed field by field; prose (blocks split on blank lines) sentence by sentence on errors. */
function scrubText(text: string, neutral: string, inError: boolean): string {
  const block = (b: string): string => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(b);
    } catch {
      return inError ? neutralizeMessage(b, neutral) : b;
    }
    if (parsed === null || typeof parsed !== 'object') return b;
    return JSON.stringify(scrubValue(parsed, neutral, 0, inError));
  };
  return text.split('\n\n').map(block).join('\n\n');
}

interface ResultLike {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
  isError?: boolean;
  [key: string]: unknown;
}

/**
 * The tool result a ChatGPT client sees. Error results: every string is
 * stripped of selling sentences and purchase fields are removed. Success
 * results: only purchase fields and the taster `note` are touched, so data
 * (prices of stocks, analyst "upgrades") is never altered.
 */
export function neutralizeToolResult<R>(result: R, neutral: string = NEUTRAL_PLAN_MESSAGE): R {
  if (!result || typeof result !== 'object') return result;
  const r = result as unknown as ResultLike;
  const inError = r.isError === true;
  const content = Array.isArray(r.content)
    ? r.content.map((item) =>
        item.type === 'text' && typeof item.text === 'string' ? { ...item, text: scrubText(item.text, neutral, inError) } : item,
      )
    : r.content;
  const out: ResultLike = { ...r, content };
  if (r.structuredContent !== undefined) out.structuredContent = scrubValue(r.structuredContent, neutral, 0, inError);
  return out as unknown as R;
}
