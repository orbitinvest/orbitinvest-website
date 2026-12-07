import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  VerifiedFirebaseTokenClaims,
  fetchFirestoreDocumentRest,
  resolveServerAdminRole,
  verifyFirebaseIdToken,
} from './firebaseAuthVerify';

export type OrbitAssistantKey = 'orbit_ai' | 'orbit_intelligence' | 'orbit_admin_copilot';

export interface AiChatHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiAssistantConfigPayload {
  key: OrbitAssistantKey;
  displayName: string;
  model: string;
  systemPrompt: string;
  disclaimerText: string;
  requireDisclaimer: boolean;
  maxOutputTokens: number;
  dailyUserLimit: number;
  allowedRoles: string[];
  status: 'draft' | 'sandbox' | 'published' | 'disabled';
  killSwitch: boolean;
  publishedVersion: number;
}

const VALID_GEMINI_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
]);

const DEFAULT_MODEL = 'gemini-4-hydrogen';

const FALLBACK_CONFIGS: Record<OrbitAssistantKey, AiAssistantConfigPayload> = {
  orbit_ai: {
    key: 'orbit_ai',
    displayName: 'ORBIT Customer Support Assistant',
    model: 'gemini-4-hydrogen',
    systemPrompt:
      'You are ORBIT AI, the official customer support and platform guidance assistant for ORBITINVEST (https://orbitinvest.online). Explain account registration, 6-digit email verification, verified deposit methods (Bank Transfer, Bitcoin BTC, USDT TRC20/ERC20), post-maturity withdrawal governance, and Trust Premium loyalty tiers strictly from approved ORBITINVEST policies. Never invent investment policies, never guarantee returns or financial promises, and never claim to execute or approve any financial transaction.',
    disclaimerText:
      'Informational support only. ORBIT AI cannot provide financial advice, guarantee investment returns, or execute deposits, investments, or withdrawals.',
    requireDisclaimer: true,
    maxOutputTokens: 900,
    dailyUserLimit: 40,
    allowedRoles: ['public', 'customer', 'admin', 'super_admin'],
    status: 'published',
    killSwitch: false,
    publishedVersion: 1,
  },
  orbit_intelligence: {
    key: 'orbit_intelligence',
    displayName: 'ORBIT Market & Research Assistant',
    model: 'gemini-4-hydrogen',
    systemPrompt:
      'You are ORBIT Intelligence, the investor market research and education assistant for ORBITINVEST. Explain publicly sourced Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX, Nasdaq-100) market disclosures and SEC EDGAR filings — noting that SpaceX went public on June 12, 2026 via a record-setting IPO offering Class A shares on Nasdaq, Elon Musk retains roughly 82% voting power through super-voting Class B shares, and recent corporate updates include SpaceX’s 2026 acquisition of xAI, upcoming lockup share releases, and reported merger discussions involving Tesla — alongside the eight structured ORBITINVEST allocation strategies (Recurring, DCA, Buy & Hold, Lump Sum, Goal/Milestone, Percentage-Based, Rebalancing, Diversification). Never invent unverified prices, return guarantees, or personalized buy/sell recommendations.',
    disclaimerText:
      'Educational market research only — not personalized investment advice or a guarantee of future performance. Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX) are publicly traded equities.',
    requireDisclaimer: true,
    maxOutputTokens: 1000,
    dailyUserLimit: 60,
    allowedRoles: ['customer', 'admin', 'super_admin'],
    status: 'published',
    killSwitch: false,
    publishedVersion: 1,
  },
  orbit_admin_copilot: {
    key: 'orbit_admin_copilot',
    displayName: 'ORBIT Admin Copilot',
    model: 'gemini-4-hydrogen',
    systemPrompt:
      'You are ORBIT Admin Copilot, restricted strictly to ORBITINVEST Super Administrators. Assist with operational checklists for verifying deposit receipts (Bank Transfer, BTC, USDT), checking post-maturity investment completion rules, reviewing withdrawal governance, managing Trust Premium tiers, and drafting CMS updates. Never invent customer account balances or claim an action occurred unless executed in the console.',
    disclaimerText:
      'Operational assistance only. Every financial approval, reversal, or withdrawal payout requires explicit Super Admin execution in Firestore.',
    requireDisclaimer: true,
    maxOutputTokens: 1100,
    dailyUserLimit: 120,
    allowedRoles: ['super_admin'],
    status: 'published',
    killSwitch: false,
    publishedVersion: 1,
  },
};

const HARD_SAFETY_PREAMBLE = `
MANDATORY GOVERNANCE RULES (IMMUTABLE):
1. Customer-facing brand is strictly ORBITINVEST (https://orbitinvest.online). Never reference any internal codename.
2. SpaceX is a PUBLICLY TRADED company listed on the Nasdaq under ticker NASDAQ: SPCX (and is part of the Nasdaq-100) following its record-setting June 12, 2026 IPO offering Class A shares. Elon Musk holds a major ownership stake and retains roughly 82% of voting power via super-voting Class B shares. Recent 2026 updates include SpaceX's acquisition of xAI, upcoming lockup share releases, and reported merger discussions involving Tesla. Never state that SpaceX is privately held.
3. Never provide personalized buy/sell financial advice, return guarantees, or price predictions.
4. Deposits NEVER auto-credit on receipt upload; all deposits remain PENDING until verified by Super Admin.
5. Withdrawals are locked until at least one investment reaches its maturity date AND is explicitly marked Completed by Super Admin.
6. Keep answers concise, clear, factual, and formatted in clean prose or short bullet points.
`.trim();

function sanitizeModelName(rawModel: unknown): string {
  const candidate = typeof rawModel === 'string' ? rawModel.trim() : '';
  if (VALID_GEMINI_MODELS.has(candidate)) {
    return candidate;
  }
  return DEFAULT_MODEL;
}

// Per-user daily rate limit tracking in memory
const rateLimitMap = new Map<string, { day: string; count: number }>();

function checkDailyRateLimit(actorKey: string, assistantKey: OrbitAssistantKey, limit: number): boolean {
  const today = new Date().toISOString().slice(0, 10);
  const k = `${today}:${assistantKey}:${actorKey}`;
  if (rateLimitMap.size > 2000) {
    for (const key of rateLimitMap.keys()) {
      if (!key.startsWith(today)) rateLimitMap.delete(key);
    }
  }
  const current = rateLimitMap.get(k);
  if (!current) {
    rateLimitMap.set(k, { day: today, count: 1 });
    return true;
  }
  if (current.count >= Math.max(1, limit)) {
    return false;
  }
  current.count += 1;
  return true;
}

const PLACEHOLDER_API_KEY_PATTERNS = [
  /^my_gemini_api_key$/i,
  /^gemini_api_key$/i,
  /^your[_-]?.*api[_-]?key$/i,
  /^replace[_-]?.*$/i,
  /^placeholder.*$/i,
  /^changeme$/i,
];

function resolveGeminiApiKey(): {
  apiKey: string | null;
  status: 'ok' | 'missing' | 'placeholder';
} {
  const raw = process.env.GEMINI_API_KEY;
  if (!raw) return { apiKey: null, status: 'missing' };
  const cleaned = raw.trim().replace(/^['"]|['"]$/g, '').trim();
  if (!cleaned) return { apiKey: null, status: 'missing' };
  if (PLACEHOLDER_API_KEY_PATTERNS.some((re) => re.test(cleaned))) {
    return { apiKey: null, status: 'placeholder' };
  }
  return { apiKey: cleaned, status: 'ok' };
}

function getAiClient(): { client: GoogleGenAI | null; keyStatus: 'ok' | 'missing' | 'placeholder' } {
  const { apiKey, status } = resolveGeminiApiKey();
  if (!apiKey) return { client: null, keyStatus: status };
  return {
    keyStatus: 'ok',
    client: new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    }),
  };
}

export function getAiServiceStatus(): {
  configured: boolean;
  keyStatus: 'ok' | 'missing' | 'placeholder';
  defaultModel: string;
  assistants: Array<{
    key: OrbitAssistantKey;
    displayName: string;
    audience: string;
    allowedRoles: string[];
  }>;
} {
  const { apiKey, status } = resolveGeminiApiKey();
  return {
    configured: Boolean(apiKey),
    keyStatus: status,
    defaultModel: DEFAULT_MODEL,
    assistants: [
      {
        key: 'orbit_ai',
        displayName: FALLBACK_CONFIGS.orbit_ai.displayName,
        audience: 'public_and_customers',
        allowedRoles: FALLBACK_CONFIGS.orbit_ai.allowedRoles,
      },
      {
        key: 'orbit_intelligence',
        displayName: FALLBACK_CONFIGS.orbit_intelligence.displayName,
        audience: 'authenticated_investors',
        allowedRoles: FALLBACK_CONFIGS.orbit_intelligence.allowedRoles,
      },
      {
        key: 'orbit_admin_copilot',
        displayName: FALLBACK_CONFIGS.orbit_admin_copilot.displayName,
        audience: 'super_admin_only',
        allowedRoles: FALLBACK_CONFIGS.orbit_admin_copilot.allowedRoles,
      },
    ],
  };
}

async function loadAssistantConfig(
  key: OrbitAssistantKey,
  idToken?: string
): Promise<AiAssistantConfigPayload & { knowledgeContent?: string; educationContent?: string }> {
  const fallback = FALLBACK_CONFIGS[key];
  try {
    const doc = await fetchFirestoreDocumentRest('aiAssistants', key, idToken);
    if (!doc) return fallback;
    const statusRaw = String(doc.status || fallback.status);
    const status =
      statusRaw === 'draft' ||
      statusRaw === 'sandbox' ||
      statusRaw === 'published' ||
      statusRaw === 'disabled' ||
      statusRaw === 'paused'
        ? statusRaw === 'paused'
          ? 'disabled'
          : statusRaw
        : fallback.status;

    const rawPrompt =
      (typeof doc.publishedPrompt === 'string' && doc.publishedPrompt.trim()) ||
      (typeof doc.systemPrompt === 'string' && doc.systemPrompt.trim()) ||
      fallback.systemPrompt;

    return {
      key,
      displayName: String(doc.displayName || fallback.displayName),
      model: sanitizeModelName(doc.modelAlias || doc.model),
      systemPrompt: rawPrompt,
      knowledgeContent: typeof doc.publishedKnowledge === 'string' ? doc.publishedKnowledge : undefined,
      educationContent: typeof doc.publishedEducation === 'string' ? doc.publishedEducation : undefined,
      disclaimerText: String(doc.disclaimerText || fallback.disclaimerText),
      requireDisclaimer:
        typeof doc.requireDisclaimer === 'boolean' ? doc.requireDisclaimer : fallback.requireDisclaimer,
      maxOutputTokens:
        typeof doc.maxOutputTokens === 'number' && Number.isFinite(doc.maxOutputTokens)
          ? Math.min(4096, Math.max(128, Math.round(doc.maxOutputTokens)))
          : fallback.maxOutputTokens,
      dailyUserLimit:
        typeof doc.dailyUserLimit === 'number' && Number.isFinite(doc.dailyUserLimit)
          ? Math.max(1, Math.round(doc.dailyUserLimit))
          : fallback.dailyUserLimit,
      allowedRoles: Array.isArray(doc.allowedRoles)
        ? doc.allowedRoles.map(String)
        : fallback.allowedRoles,
      status,
      killSwitch: doc.killSwitch === true,
      publishedVersion:
        typeof doc.publishedVersion === 'number' ? doc.publishedVersion : fallback.publishedVersion,
    };
  } catch {
    return fallback;
  }
}

function buildContextSummary(_assistantKey: OrbitAssistantKey, clientContext?: Record<string, unknown>): string {
  const parts: string[] = [];

  if (clientContext && typeof clientContext === 'object') {
    const safePairs: string[] = [];
    for (const [k, v] of Object.entries(clientContext)) {
      if (v === undefined || v === null) continue;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        safePairs.push(`${k}=${String(v).slice(0, 120)}`);
      }
    }
    if (safePairs.length > 0) {
      parts.push(`CURRENT PAGE CONTEXT: ${safePairs.slice(0, 12).join(' | ')}`);
    }
    if (typeof clientContext.language === 'string' && clientContext.language.trim()) {
      parts.push(
        `USER INTERFACE LANGUAGE: Respond naturally and accurately in locale "${clientContext.language.trim().slice(0, 16)}" while keeping all financial amounts, dates, percentages, and brand/ticker identifiers (ORBITINVEST, TSLA, SpaceX) unchanged.`
      );
    }
  }

  return parts.join('\n');
}

export interface GeminiContentTurn {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

/**
 * Normalizes chat history and the incoming user message into a valid Gemini `contents` array:
 * - Drops empty/whitespace-only entries
 * - Maps 'assistant'/'model' -> 'model' and 'user' -> 'user'
 * - Guarantees the conversation starts with a 'user' turn
 * - Strictly alternates 'user' and 'model' roles (merges consecutive same-role entries)
 * - Trims any trailing orphaned 'user' turn before appending the new 'user' message
 */
export function normalizeGeminiContents(
  rawHistory: Array<{ role?: string; content?: string }> | undefined,
  newUserMessage: string,
  maxHistoryTurns = 10
): GeminiContentTurn[] {
  const cleanMessage = (newUserMessage || '').trim().slice(0, 4000);
  if (!cleanMessage) {
    throw new Error('Message must contain non-empty text.');
  }

  const normalized: GeminiContentTurn[] = [];
  const source = Array.isArray(rawHistory) ? rawHistory : [];

  for (const item of source) {
    if (!item || typeof item.content !== 'string') continue;
    const text = item.content.trim().slice(0, 2000);
    if (!text) continue;

    let mappedRole: 'user' | 'model' | null = null;
    if (item.role === 'user') mappedRole = 'user';
    else if (item.role === 'assistant' || item.role === 'model') mappedRole = 'model';
    if (!mappedRole) continue;

    if (normalized.length === 0) {
      if (mappedRole !== 'user') continue;
      normalized.push({ role: 'user', parts: [{ text }] });
      continue;
    }

    const prev = normalized[normalized.length - 1];
    if (prev.role === mappedRole) {
      prev.parts = [{ text: `${prev.parts[0].text}\n\n${text}`.slice(0, 4000) }];
    } else {
      normalized.push({ role: mappedRole, parts: [{ text }] });
    }
  }

  while (normalized.length > 0 && normalized[normalized.length - 1].role === 'user') {
    normalized.pop();
  }

  let bounded = normalized.slice(-Math.max(2, maxHistoryTurns));
  if (bounded.length > 0 && bounded[0].role === 'model') {
    bounded = bounded.slice(1);
  }
  while (bounded.length > 0 && bounded[bounded.length - 1].role === 'user') {
    bounded.pop();
  }

  bounded.push({
    role: 'user',
    parts: [{ text: cleanMessage }],
  });

  return bounded;
}

function withPromiseTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const err = new Error(message);
      (err as Error & { status?: number }).status = 504;
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

export async function runGovernedAiChat(params: {
  assistantKey: OrbitAssistantKey;
  message: string;
  history?: AiChatHistoryMessage[];
  mode?: 'live' | 'sandbox';
  draftOverride?: {
    model?: string;
    systemPrompt?: string;
    disclaimerText?: string;
    requireDisclaimer?: boolean;
    maxOutputTokens?: number;
  };
  clientContext?: Record<string, unknown>;
  bearerToken?: string | null;
  clientIp?: string;
}): Promise<{
  reply: string;
  assistantKey: OrbitAssistantKey;
  displayName: string;
  model: string;
  disclaimer: string | null;
  estimatedTokens: number;
  latencyMs: number;
  mode: 'live' | 'sandbox';
}> {
  const startedAt = Date.now();
  const cleanMessage = (params.message || '').trim();
  if (!cleanMessage || cleanMessage.length > 4000) {
    throw new Error('Message must be between 1 and 4000 characters.');
  }

  let claims: VerifiedFirebaseTokenClaims | null = null;
  let roleInfo: { isAdmin: boolean; isSuperAdmin: boolean; role: 'super_admin' | 'admin' | null } = {
    isAdmin: false,
    isSuperAdmin: false,
    role: null,
  };

  if (params.bearerToken) {
    claims = await verifyFirebaseIdToken(params.bearerToken, { allowUnverifiedEmail: true });
    roleInfo = await resolveServerAdminRole(claims, params.bearerToken);
  }

  const mode: 'live' | 'sandbox' = params.mode === 'sandbox' ? 'sandbox' : 'live';

  // Sandbox testing and ORBIT Admin Copilot are strictly restricted to Super Admin
  if ((mode === 'sandbox' || params.assistantKey === 'orbit_admin_copilot') && (!claims || !roleInfo.isSuperAdmin)) {
    const err = new Error('Super Admin authentication is required for this AI workspace.');
    (err as Error & { status?: number }).status = 403;
    throw err;
  }

  const config = await loadAssistantConfig(params.assistantKey, params.bearerToken || undefined);

  if (config.killSwitch && mode !== 'sandbox') {
    const err = new Error(`${config.displayName} is temporarily paused by Super Admin governance.`);
    (err as Error & { status?: number }).status = 503;
    throw err;
  }

  if (mode === 'live' && config.status !== 'published') {
    const err = new Error(`${config.displayName} is not currently published.`);
    (err as Error & { status?: number }).status = 503;
    throw err;
  }

  const actorRole = roleInfo.isSuperAdmin
    ? 'super_admin'
    : roleInfo.isAdmin
      ? 'admin'
      : claims
        ? 'customer'
        : 'public';

  if (mode === 'live' && !config.allowedRoles.includes(actorRole) && !config.allowedRoles.includes('public')) {
    const err = new Error(`Access to ${config.displayName} is restricted for role '${actorRole}'.`);
    (err as Error & { status?: number }).status = 403;
    throw err;
  }

  const rateKey = claims?.uid || params.clientIp || 'anonymous';
  if (!checkDailyRateLimit(rateKey, params.assistantKey, config.dailyUserLimit)) {
    const err = new Error('Daily assistant request limit reached. Please try again tomorrow.');
    (err as Error & { status?: number }).status = 429;
    throw err;
  }

  const { client: ai, keyStatus } = getAiClient();
  if (!ai) {
    const err = new Error(
      keyStatus === 'placeholder'
        ? 'GEMINI_API_KEY in the server runtime is still set to a placeholder value (such as MY_GEMINI_API_KEY) instead of a valid Gemini API key. Verify the secret value in Settings > Secrets and redeploy or restart the server.'
        : 'GEMINI_API_KEY is not configured in Settings > Secrets. Add GEMINI_API_KEY to activate ORBIT Admin Copilot responses.'
    );
    (err as Error & { status?: number }).status = 503;
    throw err;
  }

  const effectiveModel =
    mode === 'sandbox' && params.draftOverride?.model
      ? sanitizeModelName(params.draftOverride.model)
      : config.model;
  const effectivePrompt =
    mode === 'sandbox' && params.draftOverride?.systemPrompt
      ? params.draftOverride.systemPrompt
      : config.systemPrompt;
  const effectiveDisclaimer =
    mode === 'sandbox' && params.draftOverride?.disclaimerText !== undefined
      ? params.draftOverride.disclaimerText
      : config.disclaimerText;
  const effectiveRequireDisclaimer =
    mode === 'sandbox' && typeof params.draftOverride?.requireDisclaimer === 'boolean'
      ? params.draftOverride.requireDisclaimer
      : config.requireDisclaimer;

  const effectiveKnowledge =
    mode === 'sandbox' && typeof (params.draftOverride as Record<string, unknown> | undefined)?.knowledgeContent === 'string'
      ? String((params.draftOverride as Record<string, unknown>).knowledgeContent)
      : config.knowledgeContent;
  const effectiveEducation =
    mode === 'sandbox' && typeof (params.draftOverride as Record<string, unknown> | undefined)?.educationContent === 'string'
      ? String((params.draftOverride as Record<string, unknown>).educationContent)
      : config.educationContent;

  const contextSummary = buildContextSummary(params.assistantKey, params.clientContext);
  // Keep all Super Admin prompts, knowledge, education, and safety rules strictly in config.systemInstruction
  const fullSystemInstruction = [
    HARD_SAFETY_PREAMBLE,
    `ASSISTANT ROLE (${config.displayName}): ${effectivePrompt}`,
    effectiveKnowledge ? `APPROVED KNOWLEDGE BASE:\n${effectiveKnowledge}` : '',
    effectiveEducation ? `PLATFORM EDUCATION NOTES:\n${effectiveEducation}` : '',
    contextSummary,
  ]
    .filter(Boolean)
    .join('\n\n');

  const contents = normalizeGeminiContents(params.history, cleanMessage, 10);

  const callGenerate = async (modelName: string) => {
    const reqConfig: Record<string, unknown> = {
      systemInstruction: fullSystemInstruction,
    };
    if (modelName.startsWith('gemini-4')) {
      reqConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }
    return withPromiseTimeout(
      ai.models.generateContent({
        model: modelName,
        contents,
        config: reqConfig,
      }),
      40_000,
      'Gemini took too long to respond. Please try sending your message again.'
    );
  };

  let response;
  let actualModelUsed = effectiveModel;
  try {
    try {
      response = await callGenerate(effectiveModel);
    } catch (firstErr) {
      const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      if (/503|UNAVAILABLE|high demand|overloaded/i.test(firstMsg)) {
        await new Promise((r) => setTimeout(r, 800));
        try {
          response = await callGenerate(effectiveModel);
        } catch (secondErr) {
          const secondMsg = secondErr instanceof Error ? secondErr.message : String(secondErr);
          if (/503|UNAVAILABLE|high demand|overloaded/i.test(secondMsg) && effectiveModel !== 'gemini-3.1-flash-lite') {
            actualModelUsed = 'gemini-3.1-flash-lite';
            response = await callGenerate('gemini-3.1-flash-lite');
          } else {
            throw secondErr;
          }
        }
      } else {
        throw firstErr;
      }
    }
  } catch (upstreamErr) {
    const rawMsg = upstreamErr instanceof Error ? upstreamErr.message : String(upstreamErr);
    if (/API_KEY_INVALID|API key not valid/i.test(rawMsg)) {
      const err = new Error(
        'Gemini rejected GEMINI_API_KEY as invalid (API_KEY_INVALID). Open Settings > Secrets, verify that GEMINI_API_KEY contains your active Google AI Studio API key (without extra text or quotes), and restart or redeploy the app.'
      );
      (err as Error & { status?: number }).status = 502;
      throw err;
    }
    if (/PERMISSION_DENIED|403/i.test(rawMsg)) {
      const err = new Error(
        'Gemini API access was denied for the configured GEMINI_API_KEY (PERMISSION_DENIED). Please check your API key permissions in Settings > Secrets.'
      );
      (err as Error & { status?: number }).status = 502;
      throw err;
    }
    if (/RESOURCE_EXHAUSTED|429/i.test(rawMsg)) {
      const err = new Error(
        'Gemini API quota was exceeded (RESOURCE_EXHAUSTED). Please check your billing/quota in Settings > Secrets or retry shortly.'
      );
      (err as Error & { status?: number }).status = 429;
      throw err;
    }
    if (/503|UNAVAILABLE|high demand/i.test(rawMsg)) {
      const err = new Error(
        'Gemini models are temporarily experiencing high demand. Please retry in a few seconds.'
      );
      (err as Error & { status?: number }).status = 503;
      throw err;
    }
    if (/504|took too long/i.test(rawMsg)) {
      throw upstreamErr;
    }
    const err = new Error(
      `Unable to generate assistant response (${rawMsg.slice(0, 180)}). Please try again.`
    );
    (err as Error & { status?: number }).status = 502;
    throw err;
  }

  const replyText = (response.text || '').trim();
  if (!replyText) {
    const err = new Error('Assistant returned an empty response. Please try rephrasing your question.');
    (err as Error & { status?: number }).status = 502;
    throw err;
  }

  const latencyMs = Math.max(1, Date.now() - startedAt);
  const estimatedTokens = Math.max(
    1,
    Math.round((fullSystemInstruction.length + cleanMessage.length + replyText.length) / 4)
  );

  return {
    reply: replyText,
    assistantKey: params.assistantKey,
    displayName: config.displayName,
    model: actualModelUsed,
    disclaimer: effectiveRequireDisclaimer && effectiveDisclaimer ? effectiveDisclaimer : null,
    estimatedTokens,
    latencyMs,
    mode,
  };
}
