import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Globe2,
  Languages,
  Mail,
  MessageSquare,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { LanguageCode } from '../types';
import { getLanguageDisplayLabel, getLanguageOption, SUPPORTED_LANGUAGES } from '../lib/i18n';
import {
  CustomerEmailTypeClient,
  DEFAULT_LANGUAGE_SETTINGS,
  LanguageSettingsDoc,
  loadLanguageSettings,
  loadTranslationLogs,
  previewLocalizedEmailViaServer,
  superAdminSaveLanguageSettings,
  translateTextsServerDirect,
  TranslationChannel,
  TranslationLogDoc,
  TranslationStatusClient,
} from '../lib/translationClient';
import type { AdminSupportTicketDoc } from '../lib/firestoreAdmin';

interface AdminTranslationManagerProps {
  adminUid: string;
  isSuperAdmin: boolean;
  tickets: AdminSupportTicketDoc[];
}

const EMAIL_TYPE_OPTIONS: Array<{ value: CustomerEmailTypeClient; label: string }> = [
  { value: 'verification', label: 'Account Verification OTP' },
  { value: 'password_reset', label: 'Password Recovery OTP' },
  { value: 'deposit_submitted', label: 'Deposit Proof Received' },
  { value: 'deposit_approved', label: 'Deposit Approved & Credited' },
  { value: 'deposit_rejected', label: 'Deposit Review Update (Rejected)' },
  { value: 'deposit_reversed', label: 'Deposit Reversal Notice' },
  { value: 'withdrawal_update', label: 'Withdrawal Status Update' },
  { value: 'investment_notification', label: 'Investment Allocation & Maturity Update' },
  { value: 'support_reply', label: 'Customer Support Reply' },
];

export const AdminTranslationManager: React.FC<AdminTranslationManagerProps> = ({
  adminUid,
  isSuperAdmin,
  tickets,
}) => {
  const [settings, setSettings] = useState<LanguageSettingsDoc>(DEFAULT_LANGUAGE_SETTINGS);
  const [logs, setLogs] = useState<TranslationLogDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [okMsg, setOkMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  // Audit review filters
  const [channelFilter, setChannelFilter] = useState<'all' | TranslationChannel>('all');
  const [langFilter, setLangFilter] = useState<'all' | LanguageCode>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Live tester state
  const [testerMode, setTesterMode] = useState<'text' | 'email'>('text');
  const [testTargetLang, setTestTargetLang] = useState<LanguageCode>('fr');
  const [testInputText, setTestInputText] = useState(
    'Your deposit of $12,450.75 (Reference DEP-2026-9912) on 2026-11-30 has been verified at 1.5% fee. Available balance updated in ORBITINVEST.'
  );
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<{
    originalText: string;
    translatedText: string;
    provider: string;
    status: string;
    financialIntegrityVerified: boolean;
  } | null>(null);

  // Email preview tester state
  const [previewEmailType, setPreviewEmailType] =
    useState<CustomerEmailTypeClient>('deposit_approved');
  const [previewEmailLang, setPreviewEmailLang] = useState<LanguageCode>('ar');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [emailPreview, setEmailPreview] = useState<{
    language: LanguageCode;
    rtl: boolean;
    originalSubject: string;
    translatedSubject: string;
    originalBody: string;
    translatedBody: string;
    html: string;
    translationStatus: string;
    provider: string;
    financialIntegrityVerified: boolean;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrMsg('');
    try {
      const [loadedSettings, loadedLogs] = await Promise.all([
        loadLanguageSettings(),
        loadTranslationLogs(150).catch(() => [] as TranslationLogDoc[]),
      ]);
      setSettings(loadedSettings);
      setLogs(loadedLogs);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to load translation configuration.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const toggleLanguageEnabled = (code: LanguageCode) => {
    if (!isSuperAdmin || code === 'en') return;
    setSettings((prev) => {
      const exists = prev.enabledLanguages.includes(code);
      const nextList = exists
        ? prev.enabledLanguages.filter((c) => c !== code)
        : [...prev.enabledLanguages, code];
      const nextDefault = nextList.includes(prev.defaultLanguage) ? prev.defaultLanguage : 'en';
      return {
        ...prev,
        enabledLanguages: nextList,
        defaultLanguage: nextDefault,
      };
    });
  };

  const handleSaveSettings = async () => {
    if (!isSuperAdmin) return;
    setSaving(true);
    setOkMsg('');
    setErrMsg('');
    try {
      const saved = await superAdminSaveLanguageSettings({
        adminUid,
        defaultLanguage: settings.defaultLanguage,
        enabledLanguages: settings.enabledLanguages,
        autoTranslatePlatform: settings.autoTranslatePlatform,
        autoTranslateSupport: settings.autoTranslateSupport,
        autoTranslateEmails: settings.autoTranslateEmails,
        autoTranslateNotifications: settings.autoTranslateNotifications,
      });
      setSettings(saved);
      setOkMsg('Multilingual settings saved to Firestore and applied live across ORBITINVEST.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save multilingual settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleRunTextTest = async () => {
    if (!testInputText.trim()) return;
    setTestBusy(true);
    setErrMsg('');
    try {
      const [res] = await translateTextsServerDirect({
        texts: [testInputText.trim()],
        targetLanguage: testTargetLang,
        sourceLanguage: 'en',
        context: 'financial',
      });
      setTestResult(res || null);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Translation test failed.');
    } finally {
      setTestBusy(false);
    }
  };

  const handlePreviewEmail = async () => {
    setPreviewBusy(true);
    setErrMsg('');
    try {
      const res = await previewLocalizedEmailViaServer({
        type: previewEmailType,
        language: previewEmailLang,
        recipientName: 'Elena Vance',
        code: '482913',
        amountFormatted: '$12,450.75',
        reference: 'DEP-2026-9912',
        statusLabel: 'Verified & Credited',
        dateFormatted: '2026-11-30',
        customSubject: 'Portfolio Settlement Inquiry',
        customMessage:
          'Your deposit of $12,450.75 (DEP-2026-9912) has been reconciled on 2026-11-30 and credited to your ORBITINVEST cash ledger.',
      });
      setEmailPreview(res);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Email preview failed.');
    } finally {
      setPreviewBusy(false);
    }
  };

  // Combine persisted translationLogs with any resolved tickets that have adminReplyOriginal
  const combinedAuditItems = useMemo(() => {
    const items: TranslationLogDoc[] = [...logs];
    const loggedRefs = new Set(logs.map((l) => l.referenceId).filter(Boolean));
    for (const tkt of tickets) {
      if (tkt.adminReply && !loggedRefs.has(tkt.docId)) {
        items.push({
          id: `tkt_${tkt.docId}`,
          channel: 'support',
          recipientUid: tkt.userId || undefined,
          recipientEmail: tkt.email,
          referenceId: tkt.docId,
          sourceLanguage: 'en',
          targetLanguage: tkt.adminReplyLanguage || tkt.customerLanguage || 'en',
          originalSubject: tkt.subject,
          translatedSubject: tkt.subject,
          originalText: tkt.adminReplyOriginal || tkt.adminReply,
          translatedText: tkt.adminReply,
          provider: tkt.translationProvider || 'support_desk',
          status: (tkt.translationStatus || 'translated') as TranslationStatusClient,
          financialIntegrityVerified: tkt.financialIntegrityVerified !== false,
          createdAt: tkt.translatedAt || tkt.createdAt,
        });
      }
    }
    return items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [logs, tickets]);

  const filteredAuditItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return combinedAuditItems.filter((item) => {
      if (channelFilter !== 'all' && item.channel !== channelFilter) return false;
      if (langFilter !== 'all' && item.targetLanguage !== langFilter) return false;
      if (!q) return true;
      return (
        item.originalText.toLowerCase().includes(q) ||
        item.translatedText.toLowerCase().includes(q) ||
        (item.recipientEmail || '').toLowerCase().includes(q) ||
        (item.referenceId || '').toLowerCase().includes(q) ||
        (item.originalSubject || '').toLowerCase().includes(q)
      );
    });
  }, [combinedAuditItems, channelFilter, langFilter, searchQuery]);

  const integrityVerifiedPct = useMemo(() => {
    if (combinedAuditItems.length === 0) return 100;
    const passed = combinedAuditItems.filter((i) => i.financialIntegrityVerified).length;
    return Math.round((passed / combinedAuditItems.length) * 100);
  }, [combinedAuditItems]);

  return (
    <div className="space-y-6 text-xs">
      {/* Header Banner */}
      <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-amber-400 font-bold uppercase tracking-wider text-[11px]">
            <Languages className="h-4 w-4" /> Multilingual Operations &amp; Audit
          </div>
          <h2 className="font-display text-xl font-bold text-white mt-1">
            Languages &amp; Translation Control Center
          </h2>
          <p className="text-slate-400 mt-1 max-w-2xl">
            Manage supported customer languages across the platform, control automatic support and
            email translation, verify financial-figure protection, and review original vs. translated
            customer communications.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] bg-[#060D1F] hover:border-amber-400/50 px-3.5 py-2 text-slate-200 font-semibold cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => void handleSaveSettings()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 px-4 py-2 font-bold text-[#060D1F] cursor-pointer disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Language Settings'}
            </button>
          )}
        </div>
      </div>

      {okMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-4 py-3 text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{okMsg}</span>
        </div>
      )}
      {errMsg && (
        <div className="rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-3 text-red-200">
          {errMsg}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
          <div className="text-slate-400 text-[11px] uppercase tracking-wider">Active Languages</div>
          <div className="text-2xl font-display font-bold text-white mt-1 font-mono">
            {settings.enabledLanguages.length} / {SUPPORTED_LANGUAGES.length}
          </div>
          <div className="text-[11px] text-emerald-300 mt-1">Synced live via Firestore</div>
        </div>
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
          <div className="text-slate-400 text-[11px] uppercase tracking-wider">Default Language</div>
          <div className="text-lg font-display font-bold text-amber-300 mt-1 truncate">
            {getLanguageDisplayLabel(settings.defaultLanguage)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Fallback for new visitors</div>
        </div>
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
          <div className="text-slate-400 text-[11px] uppercase tracking-wider">Translated Records</div>
          <div className="text-2xl font-display font-bold text-white mt-1 font-mono">
            {combinedAuditItems.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Support, notifications &amp; emails</div>
        </div>
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
          <div className="text-slate-400 text-[11px] uppercase tracking-wider">Financial Integrity Guard</div>
          <div className="text-2xl font-display font-bold text-emerald-400 mt-1 font-mono">
            {integrityVerifiedPct}%
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Amounts, dates, OTPs &amp; IDs locked</div>
        </div>
      </div>

      {/* Supported Languages & Automation Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Globe2 className="h-4 w-4 text-amber-400" /> Supported Customer Languages
              </h3>
              <p className="text-slate-400 mt-0.5">
                Enable or disable languages shown in website, dashboard, and auth language selectors.
              </p>
            </div>
            {isSuperAdmin ? (
              settings.enabledLanguages.length < SUPPORTED_LANGUAGES.length && (
                <button
                  type="button"
                  onClick={() =>
                    setSettings((prev) => ({
                      ...prev,
                      enabledLanguages: SUPPORTED_LANGUAGES.map((l) => l.code),
                    }))
                  }
                  className="rounded-md border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-2.5 py-1 text-[11px] text-emerald-300 font-semibold cursor-pointer"
                >
                  Enable All {SUPPORTED_LANGUAGES.length}
                </button>
              )
            ) : (
              <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-300 font-semibold">
                Super Admin Read-Only Mode
              </span>
            )}
          </div>

          <div data-no-translate="true" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {SUPPORTED_LANGUAGES.map((lang) => {
              const enabled = settings.enabledLanguages.includes(lang.code);
              const isBaseline = lang.code === 'en';
              return (
                <button
                  key={lang.code}
                  type="button"
                  disabled={!isSuperAdmin || isBaseline}
                  onClick={() => toggleLanguageEnabled(lang.code)}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-left transition-colors ${
                    enabled
                      ? 'border-emerald-500/40 bg-emerald-950/20 text-white'
                      : 'border-[#1E3158] bg-[#060D1F] text-slate-400 opacity-75'
                  } ${isSuperAdmin && !isBaseline ? 'cursor-pointer hover:border-amber-400/60' : 'cursor-default'}`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-xs truncate">{lang.nativeName}</div>
                    <div className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                      <span>{lang.englishName}</span>
                      <span className="font-mono text-[10px] text-slate-500">({lang.code})</span>
                      {lang.rtl && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                          RTL
                        </span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                      isBaseline
                        ? 'bg-amber-500/20 text-amber-300'
                        : enabled
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {isBaseline ? 'Base' : enabled ? 'On' : 'Off'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="xl:col-span-4 rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" /> Automation &amp; Default Policy
          </h3>

          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1.5">
              Default Platform Language
            </label>
            <select
              value={settings.defaultLanguage}
              disabled={!isSuperAdmin}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  defaultLanguage: e.target.value as LanguageCode,
                }))
              }
              className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
            >
              {SUPPORTED_LANGUAGES.filter((l) => settings.enabledLanguages.includes(l.code)).map(
                (l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} ({l.englishName})
                  </option>
                )
              )}
            </select>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-[#1E3158]">
            {(
              [
                {
                  key: 'autoTranslatePlatform',
                  label: 'Automatic Platform Translation',
                  desc: 'Auto-translate dynamic UI, CMS text & labels when customer switches language.',
                },
                {
                  key: 'autoTranslateSupport',
                  label: 'Customer Support Auto-Translation',
                  desc: 'Translate Support & Super Admin replies into the customer’s preferred language.',
                },
                {
                  key: 'autoTranslateEmails',
                  label: 'Transactional & OTP Email Translation',
                  desc: 'Deliver verification, deposit, withdrawal & support emails in customer language.',
                },
                {
                  key: 'autoTranslateNotifications',
                  label: 'Dashboard Notification Translation',
                  desc: 'Translate deposit, investment & withdrawal alerts before delivery.',
                },
              ] as const
            ).map((item) => {
              const checked = settings[item.key];
              return (
                <label
                  key={item.key}
                  className="flex items-start gap-3 rounded-xl border border-[#1E3158] bg-[#060D1F] p-3 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!isSuperAdmin}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="mt-0.5 accent-amber-400"
                  />
                  <div>
                    <div className="font-semibold text-white">{item.label}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{item.desc}</div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Financial Translation & Localized Email Preview Workbench */}
      <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-400" /> Live Translation &amp; Email Verification Workbench
            </h3>
            <p className="text-slate-400 mt-0.5">
              Verify financial-entity protection ($ amounts, percentages, dates, OTP codes, and reference IDs) and inspect localized customer emails including Arabic, Persian, Hebrew &amp; Urdu RTL.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTesterMode('text')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-semibold cursor-pointer ${
                testerMode === 'text'
                  ? 'bg-amber-400 text-[#060D1F]'
                  : 'border border-[#24385E] bg-[#060D1F] text-slate-300'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" /> Text &amp; Support Tester
            </button>
            <button
              type="button"
              onClick={() => setTesterMode('email')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-semibold cursor-pointer ${
                testerMode === 'email'
                  ? 'bg-amber-400 text-[#060D1F]'
                  : 'border border-[#24385E] bg-[#060D1F] text-slate-300'
              }`}
            >
              <Mail className="h-3.5 w-3.5" /> Localized Email Preview
            </button>
          </div>
        </div>

        {testerMode === 'text' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              <div className="lg:col-span-8">
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Sample Support / Financial Message (English)
                </label>
                <textarea
                  rows={3}
                  value={testInputText}
                  onChange={(e) => setTestInputText(e.target.value)}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
              <div className="lg:col-span-4 flex flex-col justify-between gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Target Customer Language
                  </label>
                  <select
                    value={testTargetLang}
                    onChange={(e) => setTestTargetLang(e.target.value as LanguageCode)}
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                  >
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.nativeName} ({l.englishName})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={testBusy}
                  onClick={() => void handleRunTextTest()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-4 py-2 font-bold text-[#060D1F] cursor-pointer disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" /> {testBusy ? 'Translating...' : 'Run Translation Test'}
                </button>
              </div>
            </div>

            {testResult && (
              <div data-no-translate="true" className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-4 space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Original Message (en)
                  </div>
                  <p className="text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {testResult.originalText}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                      Translated ({getLanguageDisplayLabel(testTargetLang)})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-[#0B152C] border border-[#24385E] px-2 py-0.5 text-[10px] font-mono text-slate-300">
                        {testResult.provider} · {testResult.status}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                          testResult.financialIntegrityVerified
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {testResult.financialIntegrityVerified
                          ? 'Figures Verified'
                          : 'Fallback Applied'}
                      </span>
                    </div>
                  </div>
                  <p
                    dir={getLanguageOption(testTargetLang).rtl ? 'rtl' : 'ltr'}
                    className="text-white leading-relaxed whitespace-pre-wrap"
                  >
                    {testResult.translatedText}
                  </p>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Customer Email Template
                </label>
                <select
                  value={previewEmailType}
                  onChange={(e) => setPreviewEmailType(e.target.value as CustomerEmailTypeClient)}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                >
                  {EMAIL_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Customer Language
                </label>
                <select
                  value={previewEmailLang}
                  onChange={(e) => setPreviewEmailLang(e.target.value as LanguageCode)}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.nativeName} ({l.englishName})
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <button
                  type="button"
                  disabled={previewBusy || !isSuperAdmin}
                  onClick={() => void handlePreviewEmail()}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 px-4 py-2 font-bold text-[#060D1F] cursor-pointer disabled:opacity-60"
                >
                  <Mail className="h-3.5 w-3.5" /> {previewBusy ? 'Rendering...' : 'Preview Email'}
                </button>
              </div>
            </div>

            {emailPreview && (
              <div data-no-translate="true" className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-3.5 space-y-1">
                    <div className="text-[10px] font-bold uppercase text-slate-400">
                      Original Subject &amp; Text (en)
                    </div>
                    <div className="font-bold text-white">{emailPreview.originalSubject}</div>
                    <p className="text-slate-300 whitespace-pre-wrap">{emailPreview.originalBody}</p>
                  </div>
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase text-emerald-300">
                        Localized Subject &amp; Text ({getLanguageDisplayLabel(emailPreview.language)})
                      </span>
                      <div className="flex items-center gap-1.5">
                        {emailPreview.rtl && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                            RTL HTML
                          </span>
                        )}
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          {emailPreview.financialIntegrityVerified ? 'Figures Verified' : 'Fallback'}
                        </span>
                      </div>
                    </div>
                    <div
                      dir={emailPreview.rtl ? 'rtl' : 'ltr'}
                      className="font-bold text-white"
                    >
                      {emailPreview.translatedSubject}
                    </div>
                    <p
                      dir={emailPreview.rtl ? 'rtl' : 'ltr'}
                      className="text-emerald-100 whitespace-pre-wrap"
                    >
                      {emailPreview.translatedBody}
                    </p>
                  </div>
                </div>
                <div className="rounded-xl border border-[#24385E] overflow-hidden bg-white">
                  <iframe
                    title="Localized Email Preview"
                    srcDoc={emailPreview.html}
                    sandbox=""
                    className="w-full h-80 border-0"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Side-by-Side Original vs Translated Audit Log */}
      <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-white">
              Original vs. Translated Customer Messages Audit Log
            </h3>
            <p className="text-slate-400 mt-0.5">
              Review every translated support reply, dashboard notification, and localized email sent to customers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute start-2.5 top-2.5" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search email, ref, or text..."
                className="rounded-lg border border-[#24385E] bg-[#060D1F] ps-8 pe-3 py-1.5 text-white w-52"
              />
            </div>
            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value as 'all' | TranslationChannel)}
              className="rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1.5 text-white"
            >
              <option value="all">All Channels</option>
              <option value="support">Support Replies</option>
              <option value="notification">Notifications</option>
              <option value="email">Emails</option>
            </select>
            <select
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value as 'all' | LanguageCode)}
              className="rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1.5 text-white"
            >
              <option value="all">All Languages</option>
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.englishName} ({l.code})
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredAuditItems.length === 0 ? (
          <div className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-6 text-center text-slate-400">
            No translated messages match the active filters yet. Resolve a support ticket, approve a deposit, or send a notification to populate this audit trail.
          </div>
        ) : (
          <div className="space-y-3 max-h-[540px] overflow-y-auto pe-1">
            {filteredAuditItems.map((entry) => (
              <div
                key={entry.id}
                className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 font-bold uppercase text-amber-300">
                      {entry.channel}
                    </span>
                    <span className="font-mono text-slate-300">
                      {entry.sourceLanguage} → {entry.targetLanguage}
                    </span>
                    {entry.recipientEmail && (
                      <span className="text-slate-300">{entry.recipientEmail}</span>
                    )}
                    {entry.referenceId && (
                      <span className="font-mono text-slate-500">Ref: {entry.referenceId}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-[#0B152C] border border-[#24385E] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                      {entry.provider} · {entry.status}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        entry.financialIntegrityVerified
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {entry.financialIntegrityVerified ? 'Figures Verified' : 'Fallback'}
                    </span>
                    {typeof entry.emailDelivered === 'boolean' && (
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                          entry.emailDelivered
                            ? 'bg-sky-500/15 text-sky-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {entry.emailDelivered ? 'Email Sent' : 'Email Logged'}
                      </span>
                    )}
                  </div>
                </div>

                <div data-no-translate="true" className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-lg border border-[#1E3158] bg-[#0B152C] p-3 space-y-1">
                    <div className="text-[10px] font-bold uppercase text-slate-400">
                      Original ({entry.sourceLanguage})
                    </div>
                    {entry.originalSubject && (
                      <div className="font-semibold text-white">{entry.originalSubject}</div>
                    )}
                    <p className="text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {entry.originalText}
                    </p>
                  </div>
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 space-y-1">
                    <div className="text-[10px] font-bold uppercase text-emerald-300">
                      Translated ({getLanguageDisplayLabel(entry.targetLanguage)})
                    </div>
                    {entry.translatedSubject && (
                      <div
                        dir={getLanguageOption(entry.targetLanguage).rtl ? 'rtl' : 'ltr'}
                        className="font-semibold text-white"
                      >
                        {entry.translatedSubject}
                      </div>
                    )}
                    <p
                      dir={getLanguageOption(entry.targetLanguage).rtl ? 'rtl' : 'ltr'}
                      className="text-emerald-100 leading-relaxed whitespace-pre-wrap"
                    >
                      {entry.translatedText}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
