import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Bell,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  Clock,
  DollarSign,
  Info,
  Mail,
  MessageSquare,
  Shield,
  Sliders,
  Sparkles,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react';
import {
  CustomerNotificationPreferences,
  LanguageCode,
  NotificationActionTab,
  NotificationRecord,
} from '../types';
import {
  inferNotificationActionTab,
  inferNotificationCategory,
  matchesNotificationFilter,
  NotificationFilterTab,
} from '../lib/notificationCatalog';
import {
  fetchCustomerNotificationPreferences,
  requestBrowserPushPermission,
  saveCustomerNotificationPreferences,
} from '../lib/notificationService';
import { formatCurrency, formatDateTime } from '../lib/api';
import { AutoTranslate } from '../lib/i18n';

interface NotificationBellDrawerProps {
  open: boolean;
  uid: string;
  language: LanguageCode;
  notifications: NotificationRecord[];
  onClose: () => void;
  onMarkRead: (notif: NotificationRecord) => Promise<void> | void;
  onMarkAllRead: () => Promise<void> | void;
  onNavigateTab: (tab: NotificationActionTab) => void;
  onPreferencesChange?: (prefs: CustomerNotificationPreferences) => void;
}

const ACTION_TAB_LABELS: Record<NotificationActionTab, string> = {
  overview: 'Open Account Overview',
  deposit: 'Open Deposits & Funding',
  withdrawals: 'Open Withdrawals',
  investments: 'Open Investments & Portfolio',
  transactions: 'Open Transaction Ledger',
  trust_premium: 'Open Trust Premium & Rewards',
  support: 'Open Support Desk',
};

const CATEGORY_META: Record<
  string,
  { label: string; badgeClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  financial: {
    label: 'Financial',
    badgeClass: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
    Icon: DollarSign,
  },
  investments: {
    label: 'Investments',
    badgeClass: 'border-sky-500/35 bg-sky-500/10 text-sky-300',
    Icon: TrendingUp,
  },
  rewards: {
    label: 'Rewards & Tier',
    badgeClass: 'border-amber-400/35 bg-amber-400/10 text-amber-300',
    Icon: Award,
  },
  security: {
    label: 'Security',
    badgeClass: 'border-red-400/35 bg-red-500/10 text-red-300',
    Icon: Shield,
  },
  support: {
    label: 'Support',
    badgeClass: 'border-indigo-400/35 bg-indigo-500/10 text-indigo-300',
    Icon: MessageSquare,
  },
  announcement: {
    label: 'Announcement',
    badgeClass: 'border-amber-300/35 bg-amber-400/10 text-amber-200',
    Icon: Sparkles,
  },
  account: {
    label: 'Account',
    badgeClass: 'border-slate-500/40 bg-slate-500/10 text-slate-300',
    Icon: Info,
  },
};

export function NotificationBellDrawer({
  open,
  uid,
  language,
  notifications,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onNavigateTab,
  onPreferencesChange,
}: NotificationBellDrawerProps) {
  const [filter, setFilter] = useState<NotificationFilterTab>('all');
  const [selectedNotif, setSelectedNotif] = useState<NotificationRecord | null>(null);
  const [showPrefs, setShowPrefs] = useState(false);
  const [prefs, setPrefs] = useState<CustomerNotificationPreferences | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsFeedback, setPrefsFeedback] = useState('');
  const [pushPerm, setPushPerm] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? window.Notification.permission
      : 'unsupported',
  );

  useEffect(() => {
    if (!open || !uid) return;
    let active = true;
    void fetchCustomerNotificationPreferences(uid).then((loaded) => {
      if (active) {
        setPrefs(loaded);
        onPreferencesChange?.(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, [open, uid]);

  useEffect(() => {
    if (!open) {
      setSelectedNotif(null);
      setShowPrefs(false);
      setPrefsFeedback('');
    }
  }, [open]);

  const counts = useMemo(() => {
    let unread = 0;
    let financial = 0;
    let security = 0;
    for (const n of notifications) {
      if (!n.is_broadcast && !n.is_read) unread += 1;
      if (matchesNotificationFilter(n, 'financial')) financial += 1;
      if (matchesNotificationFilter(n, 'security')) security += 1;
    }
    return {
      all: notifications.length,
      unread,
      financial,
      security,
    };
  }, [notifications]);

  const filtered = useMemo(
    () => notifications.filter((n) => matchesNotificationFilter(n, filter)),
    [notifications, filter],
  );

  if (!open) return null;

  const handleOpenDetails = (n: NotificationRecord) => {
    setSelectedNotif(n);
    setShowPrefs(false);
    if (!n.is_broadcast && !n.is_read) {
      void onMarkRead(n);
    }
  };

  const handleNavigateFromNotification = (n: NotificationRecord) => {
    const tab = inferNotificationActionTab(n);
    if (!n.is_broadcast && !n.is_read) {
      void onMarkRead(n);
    }
    onClose();
    onNavigateTab(tab);
  };

  const handleTogglePush = async (nextVal: boolean) => {
    if (!prefs) return;
    if (nextVal) {
      const perm = await requestBrowserPushPermission();
      setPushPerm(perm);
      if (perm !== 'granted') {
        setPrefsFeedback(
          perm === 'unsupported'
            ? 'Browser push notifications are not supported on this device.'
            : 'Browser permission was denied. Enable notifications in your browser settings.',
        );
        return;
      }
    }
    setPrefs({ ...prefs, pushEnabled: nextVal });
  };

  const handleSavePrefs = async () => {
    if (!prefs) return;
    setSavingPrefs(true);
    setPrefsFeedback('');
    try {
      const saved = await saveCustomerNotificationPreferences(uid, {
        inAppEnabled: prefs.inAppEnabled,
        emailEnabled: prefs.emailEnabled,
        pushEnabled: prefs.pushEnabled,
        financialAlerts: prefs.financialAlerts,
        securityAlerts: true,
        rewardAlerts: prefs.rewardAlerts,
        marketingAnnouncements: prefs.marketingAnnouncements,
      });
      setPrefs(saved);
      onPreferencesChange?.(saved);
      setPrefsFeedback('Notification preferences saved.');
    } catch (err) {
      setPrefsFeedback(
        err instanceof Error ? err.message : 'Unable to save preferences right now.',
      );
    } finally {
      setSavingPrefs(false);
    }
  };

  const renderSeverityIcon = (sev: NotificationRecord['severity']) => {
    if (sev === 'success') return <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />;
    if (sev === 'warning') return <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />;
    if (sev === 'error') return <XCircle className="h-4 w-4 text-red-400 shrink-0" />;
    return <Info className="h-4 w-4 text-sky-400 shrink-0" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#060D1F]/80 backdrop-blur-sm flex items-start sm:items-center justify-center sm:justify-end p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Customer Notifications"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md sm:max-w-lg max-h-[88vh] flex flex-col rounded-2xl border border-[#24385E] bg-[#0B152C] shadow-2xl overflow-hidden mt-8 sm:mt-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-4 bg-[#081125] border-b border-[#1E3158] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {(selectedNotif || showPrefs) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedNotif(null);
                  setShowPrefs(false);
                }}
                aria-label="Back to notifications list"
                className="h-8 w-8 rounded-lg border border-[#24385E] bg-[#0B152C] hover:border-amber-400/60 inline-flex items-center justify-center text-slate-300 hover:text-white cursor-pointer shrink-0"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
            <div className="h-8 w-8 rounded-lg bg-amber-400/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
              <Bell className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">
                {showPrefs
                  ? 'Notification Preferences'
                  : selectedNotif
                    ? 'Notification Details'
                    : 'Notifications & Activity'}
              </h2>
              <p className="text-[11px] text-slate-400">
                {counts.unread > 0
                  ? `${counts.unread} unread · Live Firestore sync`
                  : `${counts.all} recorded · Live Firestore sync`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!selectedNotif && !showPrefs && counts.unread > 0 && (
              <button
                type="button"
                onClick={() => void onMarkAllRead()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-[11px] font-semibold text-emerald-300 transition-colors cursor-pointer"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span className="hidden xs:inline">Mark all read</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectedNotif(null);
                setShowPrefs((v) => !v);
              }}
              aria-label="Notification preferences"
              title="Delivery preferences"
              className={`h-8 w-8 rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer ${
                showPrefs
                  ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                  : 'border-[#24385E] bg-[#0B152C] text-slate-300 hover:border-amber-400/60 hover:text-white'
              }`}
            >
              <Sliders className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Close notifications"
              onClick={onClose}
              className="h-8 w-8 rounded-lg border border-[#24385E] bg-[#0B152C] hover:border-amber-400/60 inline-flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        {!selectedNotif && !showPrefs && (
          <div className="px-4 py-2.5 bg-[#0A1328] border-b border-[#1E3158] flex items-center gap-1.5 overflow-x-auto">
            {(
              [
                { id: 'all', label: 'All', count: counts.all },
                { id: 'unread', label: 'Unread', count: counts.unread },
                { id: 'financial', label: 'Financial', count: counts.financial },
                { id: 'security', label: 'Security', count: counts.security },
              ] as Array<{ id: NotificationFilterTab; label: string; count: number }>
            ).map((tabItem) => {
              const active = filter === tabItem.id;
              return (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setFilter(tabItem.id)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-amber-400 text-[#060D1F]'
                      : 'bg-[#081125] border border-[#1E3158] text-slate-300 hover:border-amber-400/50 hover:text-white'
                  }`}
                >
                  <span>{tabItem.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      active ? 'bg-[#060D1F]/20 text-[#060D1F]' : 'bg-[#132345] text-slate-300'
                    }`}
                  >
                    {tabItem.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {showPrefs && prefs ? (
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-300 leading-relaxed">
                Choose how ORBITINVEST delivers account alerts. Critical security alerts remain
                enabled to protect your account.
              </p>

              <div className="space-y-2.5">
                <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-white">In-App Real-Time Alerts</div>
                    <div className="text-[11px] text-slate-400">
                      Instant updates inside your dashboard bell
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.inAppEnabled}
                    onChange={(e) => setPrefs({ ...prefs, inAppEnabled: e.target.checked })}
                    className="h-4 w-4 accent-amber-400"
                  />
                </div>

                <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-white">Email Notifications</div>
                    <div className="text-[11px] text-slate-400">
                      Send transaction &amp; approval notices to your registered email
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.emailEnabled}
                    onChange={(e) => setPrefs({ ...prefs, emailEnabled: e.target.checked })}
                    className="h-4 w-4 accent-amber-400"
                  />
                </div>

                <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-white">Browser Push Alerts</div>
                    <div className="text-[11px] text-slate-400">
                      Status: <span className="capitalize text-amber-300">{pushPerm}</span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.pushEnabled && pushPerm === 'granted'}
                    onChange={(e) => void handleTogglePush(e.target.checked)}
                    className="h-4 w-4 accent-amber-400"
                  />
                </div>

                <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-3.5 space-y-2.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Alert Categories
                  </div>
                  <label className="flex items-center justify-between text-xs text-slate-200">
                    <span>Deposits, Withdrawals &amp; Investments</span>
                    <input
                      type="checkbox"
                      checked={prefs.financialAlerts}
                      onChange={(e) => setPrefs({ ...prefs, financialAlerts: e.target.checked })}
                      className="h-4 w-4 accent-amber-400"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-slate-200">
                    <span>Tier Rewards &amp; Trust Premium Updates</span>
                    <input
                      type="checkbox"
                      checked={prefs.rewardAlerts}
                      onChange={(e) => setPrefs({ ...prefs, rewardAlerts: e.target.checked })}
                      className="h-4 w-4 accent-amber-400"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-slate-200">
                    <span>Platform Announcements</span>
                    <input
                      type="checkbox"
                      checked={prefs.marketingAnnouncements}
                      onChange={(e) =>
                        setPrefs({ ...prefs, marketingAnnouncements: e.target.checked })
                      }
                      className="h-4 w-4 accent-amber-400"
                    />
                  </label>
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Security &amp; Verification Alerts (Always On)</span>
                    <span className="text-[10px] font-bold uppercase text-emerald-400">
                      Protected
                    </span>
                  </div>
                </div>
              </div>

              {prefsFeedback && (
                <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                  {prefsFeedback}
                </div>
              )}

              <button
                type="button"
                disabled={savingPrefs}
                onClick={() => void handleSavePrefs()}
                className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#060D1F] text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
              >
                {savingPrefs ? 'Saving Preferences...' : 'Save Notification Preferences'}
              </button>
            </div>
          ) : selectedNotif ? (
            <div className="p-5 space-y-4">
              {(() => {
                const cat = inferNotificationCategory(selectedNotif);
                const catInfo = CATEGORY_META[cat] || CATEGORY_META.account;
                const actionTab = inferNotificationActionTab(selectedNotif);
                const alreadyMatchesLang = selectedNotif.target_language === language;

                return (
                  <>
                    <div className="flex items-start gap-3">
                      {renderSeverityIcon(selectedNotif.severity)}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <h3 className="text-sm font-bold text-white leading-snug break-words">
                          {alreadyMatchesLang ? (
                            selectedNotif.title
                          ) : (
                            <AutoTranslate
                              text={selectedNotif.original_title || selectedNotif.title}
                              context="notification"
                            />
                          )}
                        </h3>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold ${catInfo.badgeClass}`}
                          >
                            <catInfo.Icon className="h-3 w-3" />
                            {catInfo.label}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                            <Clock className="h-3 w-3" />
                            {formatDateTime(selectedNotif.created_at)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-4 text-xs sm:text-[13px] text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                      {alreadyMatchesLang ? (
                        selectedNotif.message
                      ) : (
                        <AutoTranslate
                          text={selectedNotif.original_message || selectedNotif.message}
                          context="notification"
                        />
                      )}
                    </div>

                    {/* Structured Reference Metadata */}
                    <div className="rounded-xl border border-[#1E3158] bg-[#081125]/70 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                      {selectedNotif.transaction_reference && (
                        <div>
                          <div className="text-slate-400">Reference</div>
                          <div className="font-mono font-semibold text-white break-all">
                            {selectedNotif.transaction_reference}
                          </div>
                        </div>
                      )}
                      {typeof selectedNotif.amount_cents === 'number' &&
                        selectedNotif.amount_cents > 0 && (
                          <div>
                            <div className="text-slate-400">Amount</div>
                            <div className="font-bold text-emerald-300">
                              {formatCurrency(selectedNotif.amount_cents / 100)}
                            </div>
                          </div>
                        )}
                      {selectedNotif.event_type && (
                        <div>
                          <div className="text-slate-400">Event</div>
                          <div className="font-semibold text-slate-200 capitalize">
                            {selectedNotif.event_type.replace(/_/g, ' ')}
                          </div>
                        </div>
                      )}
                      <div>
                        <div className="text-slate-400">Delivery Channels</div>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-semibold">
                            In-App: Delivered
                          </span>
                          {selectedNotif.email_status && (
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                selectedNotif.email_status === 'delivered'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : selectedNotif.email_status === 'failed'
                                    ? 'bg-red-500/15 text-red-300'
                                    : 'bg-slate-700/50 text-slate-300'
                              }`}
                            >
                              <Mail className="h-2.5 w-2.5" />
                              Email: {selectedNotif.email_status.replace(/_/g, ' ')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleNavigateFromNotification(selectedNotif)}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#060D1F] text-xs font-bold transition-colors cursor-pointer"
                    >
                      <span>{ACTION_TAB_LABELS[actionTab]}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </>
                );
              })()}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center space-y-2.5">
              <div className="h-11 w-11 mx-auto rounded-full bg-[#081125] border border-[#1E3158] flex items-center justify-center text-slate-400">
                <Bell className="h-5 w-5" />
              </div>
              <p className="text-xs font-semibold text-slate-300">
                {filter === 'unread'
                  ? 'All caught up — no unread notifications.'
                  : filter === 'financial'
                    ? 'No financial notifications recorded yet.'
                    : filter === 'security'
                      ? 'No security alerts recorded yet.'
                      : 'No notifications yet.'}
              </p>
              <p className="text-[11px] text-slate-400">
                Deposits, withdrawals, investments, rewards, and security updates appear here in
                real time.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#162647]">
              {filtered.map((n) => {
                const alreadyMatchesLang = n.target_language === language;
                const isUnread = !n.is_broadcast && n.is_read === 0;
                const cat = inferNotificationCategory(n);
                const catInfo = CATEGORY_META[cat] || CATEGORY_META.account;
                const actionTab = inferNotificationActionTab(n);
                const severityAccent =
                  n.severity === 'success'
                    ? 'border-l-emerald-400'
                    : n.severity === 'warning'
                      ? 'border-l-amber-400'
                      : n.severity === 'error'
                        ? 'border-l-red-400'
                        : 'border-l-sky-400';

                return (
                  <div
                    key={n.docId || n.id}
                    className={`p-4 border-l-2 ${severityAccent} ${
                      isUnread ? 'bg-[#101F3F]/80' : 'bg-transparent hover:bg-[#0D1A35]/60'
                    } transition-colors space-y-2`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleOpenDetails(n)}
                        className="text-left min-w-0 flex-1 space-y-1 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          {isUnread && (
                            <span
                              className="h-2 w-2 rounded-full bg-amber-400 shrink-0"
                              aria-label="Unread"
                            />
                          )}
                          <span className="text-xs sm:text-sm font-bold text-white break-words">
                            {alreadyMatchesLang ? (
                              n.title
                            ) : (
                              <AutoTranslate
                                text={n.original_title || n.title}
                                context="notification"
                              />
                            )}
                          </span>
                        </div>

                        <p className="text-xs text-slate-300 leading-relaxed line-clamp-2 break-words">
                          {alreadyMatchesLang ? (
                            n.message
                          ) : (
                            <AutoTranslate
                              text={n.original_message || n.message}
                              context="notification"
                            />
                          )}
                        </p>

                        <div className="flex items-center gap-2 flex-wrap pt-0.5 text-[10px] text-slate-400">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-semibold ${catInfo.badgeClass}`}
                          >
                            {catInfo.label}
                          </span>
                          {n.is_broadcast && (
                            <span className="px-1.5 py-0.5 rounded bg-[#081125] border border-[#24385E] text-slate-300">
                              {n.target_tier && n.target_tier !== 'ALL'
                                ? `${n.target_tier} Notice`
                                : 'Platform Notice'}
                            </span>
                          )}
                          {n.transaction_reference && (
                            <span className="font-mono text-slate-400 truncate max-w-[140px]">
                              {n.transaction_reference}
                            </span>
                          )}
                          <span>{formatDateTime(n.created_at)}</span>
                        </div>
                      </button>

                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        {isUnread && (
                          <button
                            type="button"
                            onClick={() => void onMarkRead(n)}
                            className="px-2 py-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-[10px] font-semibold text-emerald-300 cursor-pointer"
                          >
                            Mark read
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleNavigateFromNotification(n)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#24385E] bg-[#081125] hover:border-amber-400/60 text-[10px] font-semibold text-amber-300 cursor-pointer"
                        >
                          <span>View</span>
                          <ArrowRight className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
