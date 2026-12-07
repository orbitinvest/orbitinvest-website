import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  FileText,
  Mail,
  Megaphone,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Settings2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  LanguageCode,
  NotificationActionTab,
  NotificationCategory,
  NotificationDeliveryLogRecord,
  NotificationRecord,
  NotificationSettingsRecord,
  NotificationTargetTier,
  NotificationTemplateRecord,
} from '../types';
import {
  fetchAdminNotificationHistory,
  fetchNotificationDeliveryLogs,
  fetchNotificationSettings,
  fetchNotificationTemplates,
  retryFailedNotificationEmailLog,
  saveNotificationSettings,
  saveNotificationTemplate,
  sendTargetedPlatformAnnouncement,
} from '../lib/notificationService';
import { DEFAULT_NOTIFICATION_SETTINGS } from '../lib/notificationCatalog';
import { auth } from '../lib/firebase';
import { formatDateTime } from '../lib/api';

interface AdminCustomerTarget {
  uid: string;
  fullName: string;
  email: string;
  preferredLanguage?: string;
  tier?: string;
}

interface AdminNotificationCentreProps {
  adminEmail: string;
  isSuperAdmin: boolean;
  customers: AdminCustomerTarget[];
}

type SubTab = 'announcements' | 'templates' | 'settings' | 'logs';

export function AdminNotificationCentre({
  adminEmail,
  isSuperAdmin,
  customers,
}: AdminNotificationCentreProps) {
  const [subTab, setSubTab] = useState<SubTab>('announcements');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Settings & Diagnostics
  const [settings, setSettings] = useState<NotificationSettingsRecord>({
    ...DEFAULT_NOTIFICATION_SETTINGS,
  });
  const [diagnostics, setDiagnostics] = useState<{
    email?: { configured: boolean; provider: string; fromHeader: string };
  } | null>(null);

  // Templates
  const [templates, setTemplates] = useState<NotificationTemplateRecord[]>([]);
  const [editingTplId, setEditingTplId] = useState<string | null>(null);

  // History & Delivery Logs
  const [history, setHistory] = useState<NotificationRecord[]>([]);
  const [deliveryLogs, setDeliveryLogs] = useState<NotificationDeliveryLogRecord[]>([]);
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);

  // Announcement Composer
  const [targetMode, setTargetMode] = useState<'all' | 'tier' | 'user'>('all');
  const [targetTier, setTargetTier] = useState<NotificationTargetTier>('GOLD');
  const [targetUserUid, setTargetUserUid] = useState<string>('');
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annSeverity, setAnnSeverity] = useState<'info' | 'success' | 'warning' | 'error'>('info');
  const [annCategory, setAnnCategory] = useState<NotificationCategory>('announcement');
  const [annActionTab, setAnnActionTab] = useState<NotificationActionTab>('overview');
  const [annSendEmail, setAnnSendEmail] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, tpls, hist, logs] = await Promise.all([
        fetchNotificationSettings(),
        fetchNotificationTemplates(),
        fetchAdminNotificationHistory(100).catch(() => []),
        fetchNotificationDeliveryLogs(100).catch(() => []),
      ]);
      setSettings(cfg);
      setTemplates(tpls);
      setHistory(hist);
      setDeliveryLogs(logs);

      const user = auth.currentUser;
      if (user) {
        const token = await user.getIdToken();
        const res = await fetch('/api/notifications/delivery-diagnostics', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          setDiagnostics((await res.json()) as typeof diagnostics);
        }
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load Notification Centre data.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      setFeedback({ type: 'error', text: 'Super Admin privileges are required.' });
      return;
    }
    if (!annTitle.trim() || !annMessage.trim()) {
      setFeedback({ type: 'error', text: 'Enter both a title and message.' });
      return;
    }
    if (targetMode === 'user' && !targetUserUid) {
      setFeedback({ type: 'error', text: 'Select a target customer account.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const selectedCustomer = customers.find((c) => c.uid === targetUserUid);
      const emailRecipients =
        targetMode === 'all'
          ? customers.map((c) => ({
              uid: c.uid,
              email: c.email,
              fullName: c.fullName,
              language: (c.preferredLanguage as LanguageCode) || 'en',
            }))
          : targetMode === 'tier'
            ? customers
                .filter((c) => (c.tier || 'REGULAR').toUpperCase() === targetTier)
                .map((c) => ({
                  uid: c.uid,
                  email: c.email,
                  fullName: c.fullName,
                  language: (c.preferredLanguage as LanguageCode) || 'en',
                }))
            : [];

      const result = await sendTargetedPlatformAnnouncement({
        actorEmail: adminEmail,
        targetMode,
        targetTier: targetMode === 'tier' ? targetTier : 'ALL',
        targetUserUid: selectedCustomer?.uid,
        targetUserEmail: selectedCustomer?.email,
        targetUserName: selectedCustomer?.fullName,
        targetUserLanguage: (selectedCustomer?.preferredLanguage as LanguageCode) || 'en',
        title: annTitle.trim(),
        message: annMessage.trim(),
        severity: annSeverity,
        category: annCategory,
        actionTab: annActionTab,
        sendEmail: annSendEmail,
        recipientsForEmail: emailRecipients,
      });

      const emailNote = annSendEmail
        ? ` Email dispatch — Delivered: ${result.emailSummary.delivered}, Failed: ${result.emailSummary.failed}, Not Configured: ${result.emailSummary.notConfigured}, Skipped: ${result.emailSummary.skipped}.`
        : '';

      setFeedback({
        type: 'success',
        text: `Notification published in real time (ID: ${result.notificationId}).${emailNote}`,
      });
      setAnnTitle('');
      setAnnMessage('');
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to send notification.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!isSuperAdmin) return;
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveNotificationSettings(
        {
          inAppEnabled: settings.inAppEnabled,
          emailEnabled: settings.emailEnabled,
          pushEnabled: settings.pushEnabled,
          maxEmailRetries: settings.maxEmailRetries,
          financialEnabled: settings.financialEnabled,
          securityEnabled: settings.securityEnabled,
          rewardsEnabled: settings.rewardsEnabled,
          investmentsEnabled: settings.investmentsEnabled,
          supportEnabled: settings.supportEnabled,
          accountEnabled: settings.accountEnabled,
          announcementsEnabled: settings.announcementsEnabled,
        },
        adminEmail,
      );
      setSettings(saved);
      setFeedback({
        type: 'success',
        text: 'Global notification delivery settings saved to Firebase Firestore.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save notification settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTemplate = async (tpl: NotificationTemplateRecord) => {
    if (!isSuperAdmin) return;
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveNotificationTemplate(tpl, adminEmail);
      setTemplates((prev) => prev.map((t) => (t.id === saved.id ? saved : t)));
      setEditingTplId(null);
      setFeedback({
        type: 'success',
        text: `Template "${saved.label}" saved permanently to Firebase Firestore.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save notification template.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRetryLog = async (log: NotificationDeliveryLogRecord) => {
    if (!isSuperAdmin) return;
    setRetryingLogId(log.id);
    setFeedback(null);
    try {
      const outcome = await retryFailedNotificationEmailLog(log);
      setFeedback({
        type: outcome.status === 'delivered' ? 'success' : 'error',
        text:
          outcome.status === 'delivered'
            ? `Email retry succeeded via ${outcome.deliveredVia} (${outcome.attempts} attempt(s)).`
            : `Email retry status: ${outcome.status} (${outcome.reason || 'delivery unavailable'}).`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Retry failed.',
      });
    } finally {
      setRetryingLogId(null);
    }
  };

  const deliveredCount = deliveryLogs.filter((l) => l.status === 'delivered').length;
  const failedCount = deliveryLogs.filter((l) => l.status === 'failed').length;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-amber-400" />
            <h2 className="text-lg font-bold text-white">
              Notification &amp; Activity Management Centre
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Configure templates, global channels, targeted announcements, and inspect real-time
            Firestore &amp; email delivery logs.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-semibold ${
              diagnostics?.email?.configured
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-400/40 bg-amber-400/10 text-amber-300'
            }`}
          >
            <Mail className="h-3.5 w-3.5" />
            {diagnostics?.email?.configured
              ? `Email Ready (${diagnostics.email.provider.toUpperCase()})`
              : 'Email Transport Not Configured'}
          </span>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#24385E] bg-[#081125] hover:border-amber-400/60 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
          <div className="text-[11px] text-slate-400">Recent Notifications</div>
          <div className="text-xl font-bold text-white mt-1">{history.length}</div>
        </div>
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
          <div className="text-[11px] text-slate-400">Active Templates</div>
          <div className="text-xl font-bold text-amber-300 mt-1">
            {templates.filter((t) => t.isEnabled).length} / {templates.length}
          </div>
        </div>
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
          <div className="text-[11px] text-slate-400">Emails Delivered</div>
          <div className="text-xl font-bold text-emerald-400 mt-1">{deliveredCount}</div>
        </div>
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
          <div className="text-[11px] text-slate-400">Emails Failed</div>
          <div className="text-xl font-bold text-red-400 mt-1">{failedCount}</div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 border-b border-[#1E3158] pb-3">
        {(
          [
            { id: 'announcements', label: 'Targeted Announcements', Icon: Megaphone },
            { id: 'templates', label: 'Notification Templates', Icon: FileText },
            { id: 'settings', label: 'Categories & Delivery', Icon: Settings2 },
            { id: 'logs', label: 'History & Delivery Logs', Icon: ShieldCheck },
          ] as Array<{
            id: SubTab;
            label: string;
            Icon: React.ComponentType<{ className?: string }>;
          }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSubTab(item.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              subTab === item.id
                ? 'bg-amber-400 text-[#060D1F]'
                : 'border border-[#24385E] bg-[#0B152C] text-slate-300 hover:border-amber-400/50'
            }`}
          >
            <item.Icon className="h-3.5 w-3.5" />
            {item.label}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-red-500/40 bg-red-500/10 text-red-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* SUB-TAB 1: TARGETED ANNOUNCEMENTS */}
      {subTab === 'announcements' && (
        <form
          onSubmit={(e) => void handleSendAnnouncement(e)}
          className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white">Send Platform Notification / Announcement</h3>
            <span className="text-[11px] text-slate-400">Real-time Firestore broadcast</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Audience Targeting
              </label>
              <select
                value={targetMode}
                onChange={(e) => setTargetMode(e.target.value as 'all' | 'tier' | 'user')}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
              >
                <option value="all">All Registered Customers</option>
                <option value="tier">Specific Customer Tier</option>
                <option value="user">Individual Customer</option>
              </select>
            </div>

            {targetMode === 'tier' && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Target Tier
                </label>
                <select
                  value={targetTier}
                  onChange={(e) => setTargetTier(e.target.value as NotificationTargetTier)}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
                >
                  <option value="REGULAR">Regular Customers</option>
                  <option value="BRONZE">Bronze Customers</option>
                  <option value="SILVER">Silver Customers</option>
                  <option value="GOLD">Gold Customers</option>
                </select>
              </div>
            )}

            {targetMode === 'user' && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Select Customer
                </label>
                <select
                  value={targetUserUid}
                  onChange={(e) => setTargetUserUid(e.target.value)}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
                >
                  <option value="">-- Choose customer --</option>
                  {customers.map((c) => (
                    <option key={c.uid} value={c.uid}>
                      {c.fullName} ({c.email})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Severity &amp; Category
              </label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={annSeverity}
                  onChange={(e) =>
                    setAnnSeverity(e.target.value as 'info' | 'success' | 'warning' | 'error')
                  }
                  className="rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-2 text-xs text-white"
                >
                  <option value="info">Info</option>
                  <option value="success">Success</option>
                  <option value="warning">Warning</option>
                  <option value="error">Alert</option>
                </select>
                <select
                  value={annCategory}
                  onChange={(e) => setAnnCategory(e.target.value as NotificationCategory)}
                  className="rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-2 text-xs text-white"
                >
                  <option value="announcement">Announcement</option>
                  <option value="financial">Financial</option>
                  <option value="security">Security</option>
                  <option value="rewards">Rewards</option>
                  <option value="investments">Investments</option>
                  <option value="support">Support</option>
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Notification Title
              </label>
              <input
                type="text"
                maxLength={190}
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="e.g., Q4 Portfolio Settlement Window Open"
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Destination Link Tab
              </label>
              <select
                value={annActionTab}
                onChange={(e) => setAnnActionTab(e.target.value as NotificationActionTab)}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
              >
                <option value="overview">Account Overview</option>
                <option value="deposit">Deposits &amp; Funding</option>
                <option value="withdrawals">Withdrawals</option>
                <option value="investments">Investments &amp; Portfolio</option>
                <option value="transactions">Transaction Ledger</option>
                <option value="trust_premium">Trust Premium &amp; Rewards</option>
                <option value="support">Support Desk</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
              Message Body
            </label>
            <textarea
              rows={4}
              maxLength={1900}
              required
              value={annMessage}
              onChange={(e) => setAnnMessage(e.target.value)}
              placeholder="Write a clear announcement. Sensitive credentials or raw account numbers are automatically blocked."
              className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={annSendEmail}
                onChange={(e) => setAnnSendEmail(e.target.checked)}
                className="h-4 w-4 accent-amber-400"
              />
              <span>Also dispatch email copy (honest delivery tracking &amp; retry enabled)</span>
            </label>

            <button
              type="submit"
              disabled={saving || !isSuperAdmin}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#060D1F] text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              {saving ? 'Dispatching...' : 'Publish Notification'}
            </button>
          </div>
        </form>
      )}

      {/* SUB-TAB 2: TEMPLATES */}
      {subTab === 'templates' && (
        <div className="space-y-3">
          {templates.map((tpl) => {
            const isEditing = editingTplId === tpl.id;
            return (
              <div
                key={tpl.id}
                className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-white">{tpl.label}</span>
                      <span className="px-2 py-0.5 rounded bg-[#081125] border border-[#24385E] text-[10px] font-mono text-amber-300">
                        {tpl.eventType}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] uppercase text-slate-300">
                        {tpl.category}
                      </span>
                    </div>
                    {!isEditing && (
                      <p className="text-[11px] text-slate-400 mt-1">{tpl.titleTemplate}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                        tpl.isEnabled
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-slate-700 text-slate-400'
                      }`}
                    >
                      {tpl.isEnabled ? 'Enabled' : 'Paused'}
                    </span>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => setEditingTplId(isEditing ? null : tpl.id)}
                        className="px-3 py-1 rounded-lg border border-[#24385E] bg-[#081125] hover:border-amber-400/60 text-[11px] font-semibold text-amber-300 cursor-pointer"
                      >
                        {isEditing ? 'Cancel' : 'Edit Template'}
                      </button>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <div className="pt-2 border-t border-[#1E3158] space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          Title Template
                        </label>
                        <input
                          type="text"
                          value={tpl.titleTemplate}
                          onChange={(e) =>
                            setTemplates((prev) =>
                              prev.map((x) =>
                                x.id === tpl.id ? { ...x, titleTemplate: e.target.value } : x,
                              ),
                            )
                          }
                          className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Severity</label>
                        <select
                          value={tpl.severity}
                          onChange={(e) =>
                            setTemplates((prev) =>
                              prev.map((x) =>
                                x.id === tpl.id
                                  ? {
                                      ...x,
                                      severity: e.target
                                        .value as NotificationTemplateRecord['severity'],
                                    }
                                  : x,
                              ),
                            )
                          }
                          className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
                        >
                          <option value="info">Info</option>
                          <option value="success">Success</option>
                          <option value="warning">Warning</option>
                          <option value="error">Error</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Message Template (supports {'{{amount}}'}, {'{{reference}}'}, {'{{tier}}'},{' '}
                        {'{{reason}}'})
                      </label>
                      <textarea
                        rows={3}
                        value={tpl.messageTemplate}
                        onChange={(e) =>
                          setTemplates((prev) =>
                            prev.map((x) =>
                              x.id === tpl.id ? { ...x, messageTemplate: e.target.value } : x,
                            ),
                          )
                        }
                        className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-200">
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={tpl.isEnabled}
                            onChange={(e) =>
                              setTemplates((prev) =>
                                prev.map((x) =>
                                  x.id === tpl.id ? { ...x, isEnabled: e.target.checked } : x,
                                ),
                              )
                            }
                            className="accent-amber-400"
                          />
                          Enabled
                        </label>
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={tpl.inAppEnabled}
                            onChange={(e) =>
                              setTemplates((prev) =>
                                prev.map((x) =>
                                  x.id === tpl.id ? { ...x, inAppEnabled: e.target.checked } : x,
                                ),
                              )
                            }
                            className="accent-amber-400"
                          />
                          In-App
                        </label>
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={tpl.emailEnabled}
                            onChange={(e) =>
                              setTemplates((prev) =>
                                prev.map((x) =>
                                  x.id === tpl.id ? { ...x, emailEnabled: e.target.checked } : x,
                                ),
                              )
                            }
                            className="accent-amber-400"
                          />
                          Email
                        </label>
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={tpl.pushEnabled}
                            onChange={(e) =>
                              setTemplates((prev) =>
                                prev.map((x) =>
                                  x.id === tpl.id ? { ...x, pushEnabled: e.target.checked } : x,
                                ),
                              )
                            }
                            className="accent-amber-400"
                          />
                          Push
                        </label>
                      </div>

                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSaveTemplate(tpl)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#060D1F] text-xs font-bold cursor-pointer"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Save Template
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* SUB-TAB 3: CATEGORIES & DELIVERY SETTINGS */}
      {subTab === 'settings' && (
        <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Delivery Channels
              </h3>
              <label className="flex items-center justify-between text-xs text-slate-200">
                <span>In-App Real-Time Notifications (Firestore)</span>
                <input
                  type="checkbox"
                  checked={settings.inAppEnabled}
                  onChange={(e) => setSettings({ ...settings, inAppEnabled: e.target.checked })}
                  className="h-4 w-4 accent-amber-400"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-200">
                <span>Automated Email Notifications (Resend / SMTP)</span>
                <input
                  type="checkbox"
                  checked={settings.emailEnabled}
                  onChange={(e) => setSettings({ ...settings, emailEnabled: e.target.checked })}
                  className="h-4 w-4 accent-amber-400"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-200">
                <span>Optional Browser Push Notifications</span>
                <input
                  type="checkbox"
                  checked={settings.pushEnabled}
                  onChange={(e) => setSettings({ ...settings, pushEnabled: e.target.checked })}
                  className="h-4 w-4 accent-amber-400"
                />
              </label>
              <div className="pt-2 border-t border-[#1E3158] flex items-center justify-between gap-3">
                <span className="text-xs text-slate-300">Transient Email Retry Attempts (1–5)</span>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={settings.maxEmailRetries}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      maxEmailRetries: Math.min(5, Math.max(1, Number(e.target.value) || 3)),
                    })
                  }
                  className="w-20 rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1 text-xs text-white text-center"
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Notification Categories
              </h3>
              {(
                [
                  ['financialEnabled', 'Deposits, Credits & Withdrawals (Financial)'],
                  ['investmentsEnabled', 'Investment Orders & Maturities'],
                  ['rewardsEnabled', 'Customer Tier Rewards & Trust Premium'],
                  ['securityEnabled', 'Security, Verification & Account Status'],
                  ['supportEnabled', 'Customer Support Tickets & Replies'],
                  ['accountEnabled', 'Account Registration & Profile Updates'],
                  ['announcementsEnabled', 'Platform Announcements & Broadcasts'],
                ] as Array<[keyof NotificationSettingsRecord, string]>
              ).map(([field, label]) => (
                <label
                  key={String(field)}
                  className="flex items-center justify-between text-xs text-slate-200"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings[field])}
                    onChange={(e) =>
                      setSettings({ ...settings, [field]: e.target.checked })
                    }
                    className="h-4 w-4 accent-amber-400"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving || !isSuperAdmin}
              onClick={() => void handleSaveSettings()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#060D1F] text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save Global Notification Settings'}
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: HISTORY & DELIVERY LOGS */}
      {subTab === 'logs' && (
        <div className="space-y-5">
          {/* Email Delivery Logs */}
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E3158] bg-[#081125] flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Email Delivery Logs ({deliveryLogs.length})
              </h3>
              <span className="text-[11px] text-slate-400">
                Honest provider outcomes — failed sends can be retried
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#081125]/70 text-[10px] uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Recipient</th>
                    <th className="px-4 py-2.5">Event</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Provider / Attempts</th>
                    <th className="px-4 py-2.5">Details</th>
                    <th className="px-4 py-2.5">Time</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#162647]">
                  {deliveryLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                        No email delivery logs recorded yet.
                      </td>
                    </tr>
                  ) : (
                    deliveryLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#0D1A35]/50">
                        <td className="px-4 py-2.5 text-slate-200 font-mono text-[11px]">
                          {log.recipientEmail || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300 capitalize">
                          {log.eventType.replace(/_/g, ' ')}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              log.status === 'delivered'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : log.status === 'failed'
                                  ? 'bg-red-500/15 text-red-300'
                                  : 'bg-amber-400/15 text-amber-300'
                            }`}
                          >
                            {log.status === 'delivered' ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : log.status === 'failed' ? (
                              <XCircle className="h-3 w-3" />
                            ) : (
                              <AlertTriangle className="h-3 w-3" />
                            )}
                            {log.status.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">
                          {log.provider.toUpperCase()} · {log.attempts}x
                        </td>
                        <td className="px-4 py-2.5 text-slate-400 max-w-xs truncate">
                          {log.errorReason || log.titleSnapshot || 'OK'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap">
                          {formatDateTime(log.createdAt)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {isSuperAdmin &&
                            (log.status === 'failed' || log.status === 'not_configured') && (
                              <button
                                type="button"
                                disabled={retryingLogId === log.id}
                                onClick={() => void handleRetryLog(log)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-amber-400/40 bg-amber-400/10 hover:bg-amber-400/20 text-[10px] font-semibold text-amber-300 cursor-pointer"
                              >
                                <RotateCcw
                                  className={`h-3 w-3 ${retryingLogId === log.id ? 'animate-spin' : ''}`}
                                />
                                Retry
                              </button>
                            )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Notification History */}
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E3158] bg-[#081125]">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Recent Customer &amp; Broadcast Notifications ({history.length})
              </h3>
            </div>
            <div className="divide-y divide-[#162647] max-h-[420px] overflow-y-auto">
              {history.map((n) => (
                <div
                  key={n.docId || n.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-white">{n.title}</span>
                      {n.event_type && (
                        <span className="px-1.5 py-0.5 rounded bg-[#081125] border border-[#24385E] text-[10px] font-mono text-amber-300">
                          {n.event_type}
                        </span>
                      )}
                      {n.is_broadcast && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-semibold">
                          Broadcast ({n.target_tier || 'ALL'})
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-300 line-clamp-2">{n.message}</p>
                  </div>
                  <div className="text-[10px] text-slate-400 shrink-0 text-right space-y-0.5">
                    <div>{formatDateTime(n.created_at)}</div>
                    <div className={n.is_read ? 'text-emerald-400' : 'text-amber-300'}>
                      {n.is_broadcast ? 'Broadcast' : n.is_read ? 'Read' : 'Unread'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
