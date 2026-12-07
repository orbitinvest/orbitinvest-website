import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Send, ShieldCheck, Sparkles, X } from 'lucide-react';
import { getFirebaseIdToken } from '../lib/firebaseAuth';
import { CmsBackgroundLayer } from './BrandMarks';

export type AssistantKey = 'orbit_ai' | 'orbit_intelligence' | 'orbit_admin_copilot';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  disclaimer?: string | null;
}

const ASSISTANT_META: Record<
  AssistantKey,
  {
    shortLabel: string;
    name: string;
    subtitle: string;
    notice: string;
    suggestions: string[];
  }
> = {
  orbit_ai: {
    shortLabel: 'Support Guide',
    name: 'ORBIT Customer Support Assistant',
    subtitle: 'Platform Guidance, Deposits, Withdrawals & Trust Premium',
    notice:
      'Informational guidance only. ORBIT AI cannot promise returns, provide personalized financial advice, or execute deposits or withdrawals.',
    suggestions: [
      'How do Bank Transfer, Bitcoin, and USDT deposits get verified?',
      'When does withdrawal access unlock on my account?',
      'How do Trust Premium Bronze, Silver, and Gold tiers work?',
    ],
  },
  orbit_intelligence: {
    shortLabel: 'Market Research',
    name: 'ORBIT Market & Research Assistant',
    subtitle: 'Tesla (NASDAQ: TSLA), SpaceX (NASDAQ: SPCX · Nasdaq-100) & Allocation Strategies',
    notice:
      'Educational research only — not personalized investment advice. SpaceX trades publicly on Nasdaq under ticker SPCX (Class A shares; IPO June 12, 2026).',
    suggestions: [
      'Explain SpaceX (NASDAQ: SPCX) Class A/B voting structure, xAI acquisition & lockup releases',
      'Compare Dollar-Cost Averaging vs Lump Sum allocation strategies',
      'Where can I inspect Tesla (TSLA) and SpaceX (SPCX) SEC EDGAR filings on ORBITINVEST?',
    ],
  },
  orbit_admin_copilot: {
    shortLabel: 'Admin Copilot',
    name: 'ORBIT Admin Copilot',
    subtitle: 'Super Admin Operations & Verification Checklist Assistant',
    notice:
      'Super Admin internal operational assistance only. Every deposit approval, investment execution, and withdrawal payout requires explicit Super Admin confirmation in Firestore.',
    suggestions: [
      'Checklist before approving a USDT TRC20 deposit receipt',
      'Verify post-maturity investment completion rules',
      'Draft a clear rejection explanation for an unreadable receipt',
    ],
  },
};

export function OrbitAssistantDrawer({
  isOpen,
  initialAssistant = 'orbit_ai',
  canUseIntelligence = false,
  canUseAdminCopilot = false,
  pageContext,
  onClose,
}: {
  isOpen: boolean;
  initialAssistant?: AssistantKey;
  canUseIntelligence?: boolean;
  canUseAdminCopilot?: boolean;
  pageContext?: Record<string, unknown>;
  onClose: () => void;
}) {
  const availableKeys = useMemo<AssistantKey[]>(() => {
    const list: AssistantKey[] = ['orbit_ai'];
    if (canUseIntelligence || canUseAdminCopilot) {
      list.push('orbit_intelligence');
    }
    if (canUseAdminCopilot) {
      list.push('orbit_admin_copilot');
    }
    return list;
  }, [canUseIntelligence, canUseAdminCopilot]);

  const [activeKey, setActiveKey] = useState<AssistantKey>(() =>
    availableKeys.includes(initialAssistant) ? initialAssistant : availableKeys[0]
  );
  const [messagesByKey, setMessagesByKey] = useState<Record<AssistantKey, ChatTurn[]>>({
    orbit_ai: [],
    orbit_intelligence: [],
    orbit_admin_copilot: [],
  });
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (availableKeys.includes(initialAssistant)) {
      setActiveKey(initialAssistant);
    } else if (!availableKeys.includes(activeKey)) {
      setActiveKey(availableKeys[0]);
    }
  }, [initialAssistant, availableKeys, isOpen]);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    setError('');
  }, [isOpen, activeKey]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const messages = messagesByKey[activeKey] || [];

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  if (!isOpen) return null;

  const meta = ASSISTANT_META[activeKey];

  const buildStrictAlternatingHistory = (
    turns: ChatTurn[]
  ): Array<{ role: 'user' | 'assistant'; content: string }> => {
    const cleaned: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    for (const turn of turns) {
      const text = typeof turn.content === 'string' ? turn.content.trim() : '';
      if (!text) continue;
      const role: 'user' | 'assistant' = turn.role === 'assistant' ? 'assistant' : 'user';
      if (cleaned.length === 0) {
        if (role !== 'user') continue;
        cleaned.push({ role, content: text });
      } else {
        const prev = cleaned[cleaned.length - 1];
        if (prev.role === role) {
          prev.content = text;
        } else {
          cleaned.push({ role, content: text });
        }
      }
    }
    while (cleaned.length > 0 && cleaned[cleaned.length - 1].role === 'user') {
      cleaned.pop();
    }
    const sliced = cleaned.slice(-8);
    if (sliced.length > 0 && sliced[0].role === 'assistant') {
      sliced.shift();
    }
    return sliced;
  };

  const sendMessage = async (text: string) => {
    const clean = text.trim();
    if (!clean || sending) return;

    const targetKey = activeKey;
    const priorHistory = buildStrictAlternatingHistory(messagesByKey[targetKey] || []);
    const userTurnId = `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const userTurn: ChatTurn = {
      id: userTurnId,
      role: 'user',
      content: clean,
    };

    setMessagesByKey((prev) => ({
      ...prev,
      [targetKey]: [...(prev[targetKey] || []), userTurn],
    }));
    setInput('');
    setSending(true);
    setError('');

    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 45_000);

    try {
      const token = await getFirebaseIdToken().catch(() => null);
      if ((targetKey === 'orbit_admin_copilot' || targetKey === 'orbit_intelligence') && !token) {
        throw new Error('Please sign in to access this ORBITINVEST assistant.');
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          assistantKey: targetKey,
          message: clean,
          mode: 'live',
          history: priorHistory,
          clientContext: pageContext,
        }),
      });

      const rawText = await res.text();
      let data: { reply?: string; disclaimer?: string | null; error?: string } = {};
      try {
        data = rawText ? (JSON.parse(rawText) as typeof data) : {};
      } catch {
        data = {
          error: res.ok
            ? 'Assistant returned an unreadable response. Please retry.'
            : `Assistant request failed (HTTP ${res.status}). Please retry.`,
        };
      }

      if (!res.ok) {
        throw new Error(data.error || `Assistant service error (HTTP ${res.status}).`);
      }

      const replyText = String(data.reply || '').trim();
      if (!replyText) {
        throw new Error('Assistant returned an empty reply. Please try again.');
      }

      setMessagesByKey((prev) => ({
        ...prev,
        [targetKey]: [
          ...(prev[targetKey] || []),
          {
            id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            role: 'assistant',
            content: replyText,
            disclaimer: typeof data.disclaimer === 'string' ? data.disclaimer : null,
          },
        ],
      }));
    } catch (err) {
      setMessagesByKey((prev) => ({
        ...prev,
        [targetKey]: (prev[targetKey] || []).filter((m) => m.id !== userTurnId),
      }));
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('The assistant took too long to respond. Please try sending your message again.');
      } else {
        setError(err instanceof Error ? err.message : `Unable to reach ${meta.name}. Please try again.`);
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-md bg-[#060D1F] border-s border-[#1E3158] flex flex-col h-full shadow-2xl">
        {/* Header */}
        <div className="relative overflow-hidden p-4 border-b border-[#1E3158] bg-[#0B152C]">
          <CmsBackgroundLayer slotKey="img_ai_drawer_banner" />
          <div className="relative z-10 flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-lg border border-amber-400/40 bg-amber-500/10 flex items-center justify-center shrink-0">
                <Sparkles className="h-4 w-4 text-amber-300" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-white">{meta.name}</h3>
                <p className="text-[11px] text-slate-400">{meta.subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI assistant drawer"
              className="p-1.5 rounded-lg border border-[#24385E] text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {availableKeys.length > 1 && (
            <div className="relative z-10 flex flex-wrap gap-1.5 mt-3">
              {availableKeys.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setActiveKey(k)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    activeKey === k
                      ? 'bg-amber-500 text-[#060D1F]'
                      : 'bg-[#060D1F]/80 border border-[#24385E] text-slate-300 hover:text-white'
                  }`}
                >
                  {ASSISTANT_META[k].shortLabel}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Governance Notice */}
        <div className="px-4 py-2.5 bg-[#081125] border-b border-[#162647] flex items-start gap-2 text-[11px] text-slate-300">
          <ShieldCheck className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
          <span>{meta.notice}</span>
        </div>

        {/* Chat Stream */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 && (
            <div className="space-y-3">
              <div className="p-4 rounded-xl border border-[#1E3158] bg-[#0B152C] text-xs text-slate-300 leading-relaxed flex items-start gap-2.5">
                <Bot className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Ask {meta.name} for clear, policy-aligned explanations governed by ORBITINVEST administration.
                </span>
              </div>
              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-slate-400 block">
                  Suggested Prompts
                </span>
                {meta.suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void sendMessage(s)}
                    className="w-full text-start p-2.5 rounded-lg border border-[#1E3158] bg-[#0B152C] hover:border-amber-400/50 text-xs text-amber-200 transition-colors cursor-pointer"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((turn) => (
            <div
              key={turn.id}
              className={`flex flex-col ${turn.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                  turn.role === 'user'
                    ? 'bg-amber-500 text-[#060D1F] font-medium'
                    : 'bg-[#0B152C] border border-[#1E3158] text-slate-200'
                }`}
              >
                {turn.content}
              </div>
              {turn.disclaimer && (
                <span className="text-[10px] text-slate-500 mt-1 max-w-[88%]">
                  {turn.disclaimer}
                </span>
              )}
            </div>
          ))}

          {sending && (
            <div className="text-xs text-amber-300 font-mono">
              {meta.name} is thinking…
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-200">
              {error}
            </div>
          )}
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="p-3 border-t border-[#1E3158] bg-[#0B152C] flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Message ${meta.name}...`}
            disabled={sending}
            className="flex-1 px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-xs text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="p-2.5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-50 text-[#060D1F] cursor-pointer"
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
