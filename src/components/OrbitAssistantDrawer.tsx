import React, { useEffect, useRef, useState } from 'react';
import { Bot, Send, ShieldCheck, Sparkles, X } from 'lucide-react';
import { getFirebaseIdToken } from '../lib/firebaseAuth';
import { CmsBackgroundLayer } from './BrandMarks';

export type AssistantKey = 'orbit_admin_copilot';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  disclaimer?: string | null;
}

const COPILOT_META = {
  name: 'ORBIT Admin Copilot',
  subtitle: 'Super Admin Operations & Verification Checklist Assistant',
  suggestions: [
    'Checklist before approving a USDT TRC20 deposit receipt',
    'Verify post-maturity investment completion rules',
    'Draft a clear rejection explanation for an unreadable receipt',
  ],
};

export function OrbitAssistantDrawer({
  isOpen,
  canUseAdminCopilot = false,
  pageContext,
  onClose,
}: {
  isOpen: boolean;
  canUseAdminCopilot?: boolean;
  pageContext?: Record<string, unknown>;
  onClose: () => void;
}) {
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    setError('');
  }, [isOpen]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  if (!isOpen || !canUseAdminCopilot) return null;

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

    const priorHistory = buildStrictAlternatingHistory(messages);
    const userTurnId = `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const userTurn: ChatTurn = {
      id: userTurnId,
      role: 'user',
      content: clean,
    };

    setMessages((prev) => [...prev, userTurn]);
    setInput('');
    setSending(true);
    setError('');

    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 45_000);

    try {
      const token = await getFirebaseIdToken();
      if (!token) {
        throw new Error('Super Admin authentication token is required.');
      }

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          assistantKey: 'orbit_admin_copilot',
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

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          content: replyText,
          disclaimer: typeof data.disclaimer === 'string' ? data.disclaimer : null,
        },
      ]);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== userTurnId));
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('The assistant took too long to respond. Please try sending your message again.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to reach ORBIT Admin Copilot. Please try again.');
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
              <div className="h-9 w-9 rounded-lg border border-amber-400/40 bg-amber-500/10 flex items-center justify-center">
                <Sparkles className="h-4 w-4 text-amber-300" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-white">{COPILOT_META.name}</h3>
                <p className="text-[11px] text-slate-400">{COPILOT_META.subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Admin Copilot drawer"
              className="p-1.5 rounded-lg border border-[#24385E] text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Governance Notice */}
        <div className="px-4 py-2.5 bg-[#081125] border-b border-[#162647] flex items-start gap-2 text-[11px] text-slate-300">
          <ShieldCheck className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
          <span>
            Super Admin internal operational assistance only. Every deposit approval, investment execution, and withdrawal payout requires explicit Super Admin confirmation in Firestore.
          </span>
        </div>

        {/* Chat Stream */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 && (
            <div className="space-y-3">
              <div className="p-4 rounded-xl border border-[#1E3158] bg-[#0B152C] text-xs text-slate-300 leading-relaxed flex items-start gap-2.5">
                <Bot className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Ask {COPILOT_META.name} for operational checklists, reconciliation steps, or verification templates.
                </span>
              </div>
              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-slate-400 block">
                  Suggested Prompts
                </span>
                {COPILOT_META.suggestions.map((s) => (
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
              {COPILOT_META.name} is thinking…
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
            placeholder={`Message ${COPILOT_META.name}...`}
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
