import React, { useEffect, useState } from 'react';
import {
  CalendarCheck2,
  CheckCircle2,
  Clock,
  DollarSign,
  Flame,
  History,
  Sparkles,
  X,
} from 'lucide-react';
import { DailyCheckInSummary, RewardCreditStatus } from '../types';
import { formatCurrency, formatDateTime } from '../lib/api';
import {
  ExtendedTrustPremiumOverview,
  performCustomerDailyCheckIn,
} from '../lib/firestoreTrustPremium';

interface DailyCheckInWidgetProps {
  uid: string;
  overview: ExtendedTrustPremiumOverview;
  summary: DailyCheckInSummary;
  orbitXpBalance: number;
  accountStatus: 'active' | 'suspended';
  onCheckInSuccess: () => Promise<void>;
}

function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatCreditStatus(status: RewardCreditStatus): { label: string; cls: string } {
  switch (status) {
    case 'credited':
      return { label: 'Credited', cls: 'text-emerald-300' };
    case 'pending_authorization':
      return { label: 'Pending Credit', cls: 'text-amber-300' };
    case 'declined':
      return { label: 'Declined', cls: 'text-rose-300' };
    default:
      return { label: '$0 Reward', cls: 'text-slate-400' };
  }
}

export function DailyCheckInWidget({
  uid,
  overview,
  summary,
  accountStatus,
  onCheckInSuccess,
}: DailyCheckInWidgetProps) {
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [remainingSec, setRemainingSec] = useState(summary.nextAvailableInSeconds);

  useEffect(() => {
    setRemainingSec(summary.nextAvailableInSeconds);
  }, [summary.nextAvailableInSeconds, summary.checkedInToday]);

  useEffect(() => {
    if (!summary.checkedInToday || remainingSec <= 0) return;
    const id = window.setInterval(() => {
      setRemainingSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [summary.checkedInToday, remainingSec]);

  const handleCheckIn = async () => {
    setSubmitting(true);
    setFeedback('');
    setErrMsg('');
    try {
      const res = await performCustomerDailyCheckIn(uid, overview);
      if (res.totalCashCents > 0) {
        setFeedback(
          `Daily check-in verified! +${formatCurrency(res.totalCashCents / 100)} cash benefit${
            res.bonusCashCents > 0
              ? ` (incl. +${formatCurrency(res.bonusCashCents / 100)} streak bonus)`
              : ''
          } recorded for Super Admin credit authorization · Streak: ${res.streakCount}d.`
        );
      } else {
        setFeedback(
          `Daily check-in recorded! Streak: ${res.streakCount}d (current cash reward is set to $0.00 by administration).`
        );
      }
      await onCheckInSuccess();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to complete daily check-in.');
    } finally {
      setSubmitting(false);
    }
  };

  const recentSet = new Set(summary.history.map((h) => h.checkin_date));
  const daySlots = Array.from({ length: 7 }).map((_, idx) => {
    const dt = new Date(`${summary.todayDate}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() - (6 - idx));
    const dateIso = dt.toISOString().slice(0, 10);
    const label = dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    return {
      dateIso,
      label,
      done: recentSet.has(dateIso),
      isToday: dateIso === summary.todayDate,
    };
  });

  const canCheckIn =
    summary.enabled && !summary.checkedInToday && accountStatus === 'active' && !submitting;

  return (
    <section
      aria-label="Daily Check-In Cash Benefits"
      className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-400">
            Independent Daily Cash Benefit · Separate From Membership Tiers
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <CalendarCheck2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <h3 className="font-display text-base font-bold text-white">
              Daily Check-In Cash Benefit
            </h3>
            <span className="text-slate-600">·</span>
            <span className="font-mono tabular-nums text-xs text-emerald-300 font-semibold inline-flex items-center gap-0.5">
              <DollarSign className="h-3.5 w-3.5" />
              {summary.cashRewardEnabled && summary.dailyCashRewardCents > 0
                ? `${formatCurrency(summary.dailyCashRewardCents / 100)} / day`
                : '$0.00 (Cash Reward Paused)'}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            {summary.cashRewardEnabled && summary.dailyCashRewardCents > 0 ? (
              <>
                Check in daily ({summary.timezone}) to earn{' '}
                <strong className="font-mono tabular-nums text-emerald-300">
                  +{formatCurrency(summary.dailyCashRewardCents / 100)}
                </strong>
                {summary.streakBonusCashCents > 0 && (
                  <>
                    {' '}
                    plus{' '}
                    <strong className="font-mono tabular-nums text-amber-300">
                      +{formatCurrency(summary.streakBonusCashCents / 100)}
                    </strong>{' '}
                    every {summary.streakBonusEveryDays}-day streak
                  </>
                )}
                .
              </>
            ) : (
              <>Daily cash benefit is currently set to $0.00 or paused by Super Admin.</>
            )}{' '}
            <span className="text-slate-400">
              Daily check-ins operate independently and never qualify for or automatically upgrade Bronze, Silver, or Gold membership.
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="min-h-[44px] px-3.5 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] hover:border-amber-400/50 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <History className="h-3.5 w-3.5 text-slate-400" />
            History
          </button>

          {!summary.enabled ? (
            <div className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-700 bg-[#060D1F] flex items-center text-xs text-slate-400">
              Paused by Super Admin
            </div>
          ) : summary.checkedInToday ? (
            <div className="min-h-[44px] px-4 py-2 rounded-lg border border-emerald-500/35 bg-emerald-950/25 flex items-center gap-2 text-xs">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              <div className="leading-tight">
                <span className="block font-semibold text-emerald-300">Checked in today</span>
                <span className="block font-mono tabular-nums text-[11px] text-slate-300 flex items-center gap-1">
                  <Clock className="h-3 w-3 text-slate-400" />
                  Next in {formatCountdown(remainingSec)}
                </span>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={!canCheckIn}
              onClick={handleCheckIn}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 disabled:opacity-50 text-[#060D1F] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              {submitting ? 'Verifying Server Day...' : 'Check In & Claim'}
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-lg border border-emerald-500/40 bg-emerald-950/40 text-xs text-emerald-200">
          {feedback}
        </div>
      )}
      {errMsg && (
        <div className="p-3 rounded-lg border border-red-500/40 bg-red-950/40 text-xs text-red-200">
          {errMsg}
        </div>
      )}

      {/* Cash Benefit & Streak KPI Strip + Last 7 Calendar Days */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-3 border-t border-[#1E3158] items-center">
        <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <span className="text-slate-400 block text-[11px]">Current Streak</span>
            <span className="font-mono tabular-nums text-base font-bold text-amber-300 inline-flex items-center gap-1 mt-0.5">
              <Flame className="h-4 w-4 text-amber-400" />
              {summary.currentStreak}d
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[11px]">Cash Earned</span>
            <span className="font-mono tabular-nums text-base font-bold text-emerald-300 block mt-0.5">
              {formatCurrency(summary.totalCashEarnedCents / 100)}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[11px]">Pending Credit</span>
            <span className="font-mono tabular-nums text-sm font-bold text-amber-300 block mt-0.5">
              {formatCurrency(summary.pendingCashCents / 100)}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[11px]">Credited Cash</span>
            <span className="font-mono tabular-nums text-sm font-bold text-white block mt-0.5">
              {formatCurrency(summary.creditedCashCents / 100)}
            </span>
          </div>
        </div>

        <div className="lg:col-span-6 grid grid-cols-7 gap-1.5">
          {daySlots.map((slot) => (
            <div
              key={slot.dateIso}
              className={`rounded-lg border px-1.5 py-2 text-center ${
                slot.done
                  ? 'border-emerald-500/45 bg-emerald-950/25 text-emerald-200'
                  : slot.isToday
                  ? 'border-amber-400/50 bg-[#081125] text-amber-200'
                  : 'border-[#1E3158] bg-[#060D1F] text-slate-500'
              }`}
            >
              <span className="block text-[10px] font-semibold uppercase">{slot.label}</span>
              <span className="block font-mono tabular-nums text-[10px] mt-0.5">
                {slot.done ? '✓' : slot.dateIso.slice(8)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Check-in Cash Benefit History Modal */}
      {historyOpen && (
        <div className="fixed inset-0 z-50 bg-[#060D1F]/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-xl border border-[#24385E] bg-[#0B152C] overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 bg-[#081125] border-b border-[#1E3158] flex items-center justify-between">
              <span className="font-display text-sm font-bold text-white">
                Daily Check-In Cash Benefit Ledger ({summary.timezone})
              </span>
              <button
                type="button"
                aria-label="Close check-in history"
                onClick={() => setHistoryOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 max-h-[65vh] overflow-y-auto">
              {summary.history.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">
                  No check-ins recorded yet. Complete your first server-verified check-in today.
                </p>
              ) : (
                <table className="w-full text-xs text-start">
                  <thead className="text-[11px] uppercase text-slate-400 border-b border-[#1E3158]">
                    <tr>
                      <th className="py-2 text-start">Calendar Day</th>
                      <th className="py-2 text-start">Streak</th>
                      <th className="py-2 text-end">Cash Benefit</th>
                      <th className="py-2 text-end">Status</th>
                      <th className="py-2 text-end">Recorded UTC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#162647]">
                    {summary.history.map((item) => {
                      const totalCents = item.cash_reward_cents + item.bonus_cash_cents;
                      const st = formatCreditStatus(item.credit_status);
                      return (
                        <tr key={item.docId || item.id}>
                          <td className="py-2.5 font-mono tabular-nums text-white">
                            {item.checkin_date}
                          </td>
                          <td className="py-2.5 font-mono tabular-nums text-amber-300">
                            {item.streak_count}d
                          </td>
                          <td className="py-2.5 font-mono tabular-nums text-end text-emerald-300 font-semibold">
                            +{formatCurrency(totalCents / 100)}
                          </td>
                          <td className={`py-2.5 text-end font-semibold ${st.cls}`}>{st.label}</td>
                          <td className="py-2.5 font-mono tabular-nums text-end text-slate-400">
                            {formatDateTime(item.server_utc_at)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
