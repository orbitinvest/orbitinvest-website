import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bitcoin,
  CheckCircle2,
  Coins,
  Download,
  Eye,
  FileCheck2,
  Flag,
  History,
  Landmark,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Star,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import {
  BankDepositAccount,
  CryptoDepositNetwork,
  DepositRecord,
  DepositRules,
} from '../types';
import { formatCurrency, formatDateTime } from '../lib/api';
import { db, FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../lib/firebase';
import {
  superAdminApproveDeposit,
  superAdminDeleteBankAccount,
  superAdminFlagDeposit,
  superAdminRejectDeposit,
  superAdminReverseDeposit,
  superAdminSaveBankAccount,
  superAdminSaveCryptoNetwork,
  superAdminSaveDepositRules,
  superAdminUpdateBankAccountStatus,
  superAdminUpdateDepositLifecycle,
} from '../lib/firestoreAdmin';
import { timestampToIso } from '../lib/firestoreFinancials';
import {
  DEFAULT_DEPOSIT_RULES,
  seedPlatformDefaultsIfSuperAdmin,
  SuperAdminBootstrapSyncReport,
} from '../lib/firestoreBootstrap';
import { centsToDollars, OFFICIAL_USDT_CONTRACTS } from '../lib/orbitMath';

interface AdminDepositManagementPanelProps {
  adminUid: string;
  isSuperAdmin: boolean;
  onRefreshParent: () => Promise<void> | void;
  onViewReceipt: (dep: DepositRecord) => void;
}

type AdminDepositSubTab =
  | 'queue'
  | 'bank_settings'
  | 'btc_settings'
  | 'usdt_settings'
  | 'rules'
  | 'analytics'
  | 'audit';

interface FirestoreDepositItem {
  docId: string;
  depositReference: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  planCode: string;
  amountCents: number;
  amountUsd: number;
  paymentMethod: 'bank_transfer' | 'bitcoin' | 'usdt';
  networkCode: string | null;
  assetSymbol: string;
  transactionRef: string;
  senderWalletAddress: string | null;
  receivingTargetSnapshot: string | null;
  tokenContractAddress: string | null;
  receiptId: string;
  receiptOriginalName: string;
  receiptMime: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVERSED';
  lifecycleStatus: string;
  flaggedSuspicious: boolean;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

interface FirestoreBankRow extends BankDepositAccount {
  docId: string;
}

interface FirestoreCryptoRow extends CryptoDepositNetwork {
  docId: string;
}

interface AuditEntryRow {
  id: string;
  actor: string;
  actorRole: string;
  depositId: string | null;
  action: string;
  previousStatus: string | null;
  newStatus: string | null;
  reason: string | null;
  createdAt: string;
}

interface ConfigHistoryEntryRow {
  id: string;
  configType: string;
  configKey: string;
  actor: string;
  changeSummary: string;
  createdAt: string;
}

function MiniQrPreview({ value, label }: { value: string | null; label: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let mounted = true;
    if (!value) {
      setSrc('');
      return;
    }
    QRCode.toDataURL(value, { width: 130, margin: 1, color: { dark: '#060D1F', light: '#FFFFFF' } })
      .then((u) => mounted && setSrc(u))
      .catch(() => mounted && setSrc(''));
    return () => {
      mounted = false;
    };
  }, [value]);

  if (!src) {
    return (
      <div className="w-28 h-28 rounded-lg border border-[#24385E] bg-[#060D1F] flex flex-col items-center justify-center text-[10px] text-slate-500">
        <QrCode className="h-6 w-6 mb-1 opacity-50" />
        Unconfigured
      </div>
    );
  }
  return (
    <div className="inline-flex flex-col items-center gap-1 p-2 rounded-lg bg-white border border-amber-400/50">
      <img src={src} alt={label} className="w-24 h-24 rounded" />
      <span className="text-[9px] font-mono font-bold text-[#060D1F]">{label}</span>
    </div>
  );
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function AdminDepositManagementPanel({
  adminUid,
  isSuperAdmin,
  onRefreshParent,
  onViewReceipt,
}: AdminDepositManagementPanelProps) {
  const [subTab, setSubTab] = useState<AdminDepositSubTab>('queue');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [okMsg, setOkMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const [deposits, setDeposits] = useState<FirestoreDepositItem[]>([]);
  const [bankAccounts, setBankAccounts] = useState<FirestoreBankRow[]>([]);
  const [cryptoNetworks, setCryptoNetworks] = useState<FirestoreCryptoRow[]>([]);
  const [rules, setRules] = useState<DepositRules>(DEFAULT_DEPOSIT_RULES);
  const [auditLogs, setAuditLogs] = useState<AuditEntryRow[]>([]);
  const [configHistory, setConfigHistory] = useState<ConfigHistoryEntryRow[]>([]);
  const [channelDiagnostics, setChannelDiagnostics] = useState<{
    bankMethodExists: boolean;
    bankMethodEnabled: boolean;
    btcMethodExists: boolean;
    btcMethodEnabled: boolean;
    rulesDocExists: boolean;
    loadErrors: string[];
  }>({
    bankMethodExists: false,
    bankMethodEnabled: false,
    btcMethodExists: false,
    btcMethodEnabled: false,
    rulesDocExists: false,
    loadErrors: [],
  });
  const [syncReport, setSyncReport] = useState<SuperAdminBootstrapSyncReport | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [networkFilter, setNetworkFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Selected deposit drawer & action state
  const [selectedDep, setSelectedDep] = useState<FirestoreDepositItem | null>(null);
  const [actionNote, setActionNote] = useState('');

  // Bank Account Editor
  const [editingBank, setEditingBank] = useState<(Partial<FirestoreBankRow> & { docId?: string }) | null>(null);

  // Crypto Network Editor Drafts
  const [btcDraft, setBtcDraft] = useState({
    wallet: '',
    confirmations: '3',
    minUsd: '100',
    maxUsd: '1000000',
    processingTime: '30–90 Minutes',
    instructions: '',
    warning: '',
    isEnabled: false,
  });

  const [usdtDrafts, setUsdtDrafts] = useState<
    Record<
      string,
      {
        wallet: string;
        confirmations: string;
        minUsd: string;
        maxUsd: string;
        processingTime: string;
        instructions: string;
        warning: string;
        isEnabled: boolean;
      }
    >
  >({});

  // Rules Editor
  const [rulesDraft, setRulesDraft] = useState({
    minUsd: '100',
    maxUsd: '1000000',
    dailyUsd: '250000',
    monthlyUsd: '1000000',
    expiryMin: '120',
    requireReceipt: true,
    requireTxRef: true,
    btcConfirmations: '3',
    suspiciousThresholdUsd: '250000',
    additionalInfoAboveUsd: '500000',
    bankNote: '',
    btcNote: '',
    usdtNote: '',
  });

  const hydrateDrafts = useCallback(
    (netRows: FirestoreCryptoRow[], ruleRow: DepositRules) => {
      const btc = netRows.find((n) => n.id === 'BTC_MAINNET' || n.network_code === 'BTC_MAINNET');
      if (btc) {
        setBtcDraft({
          wallet: btc.receiving_wallet_address || '',
          confirmations: String(btc.confirmations_required || 3),
          minUsd: String(btc.min_amount ?? 100),
          maxUsd: String(btc.max_amount ?? 1000000),
          processingTime: btc.expected_processing_time || '30–90 Minutes',
          instructions: btc.instructions || '',
          warning: btc.warning_message || '',
          isEnabled: btc.is_enabled === 1,
        });
      }

      const nextUsdt: typeof usdtDrafts = {};
      (['USDT_TRC20', 'USDT_ERC20', 'USDT_BEP20'] as const).forEach((id) => {
        const net = netRows.find((n) => n.id === id);
        const code = id.replace('USDT_', '') as 'TRC20' | 'ERC20' | 'BEP20';
        nextUsdt[id] = {
          wallet: net?.receiving_wallet_address || '',
          confirmations: String(net?.confirmations_required || (code === 'ERC20' ? 12 : 20)),
          minUsd: String(net?.min_amount ?? 100),
          maxUsd: String(net?.max_amount ?? 1000000),
          processingTime: net?.expected_processing_time || '5–15 Minutes',
          instructions: net?.instructions || `Send USDT over ${code} to the configured ORBITINVEST custody address.`,
          warning: net?.warning_message || `Send ONLY USDT (${code}). Wrong-network transfers are permanently lost.`,
          isEnabled: net?.is_enabled === 1,
        };
      });
      setUsdtDrafts(nextUsdt);

      setRulesDraft({
        minUsd: String(Math.round((ruleRow.min_deposit_cents || 10000) / 100)),
        maxUsd: String(Math.round((ruleRow.max_deposit_cents || 100000000) / 100)),
        dailyUsd: ruleRow.daily_limit_cents ? String(Math.round(ruleRow.daily_limit_cents / 100)) : '250000',
        monthlyUsd: ruleRow.monthly_limit_cents ? String(Math.round(ruleRow.monthly_limit_cents / 100)) : '1000000',
        expiryMin: String(ruleRow.request_expiry_minutes || 120),
        requireReceipt: ruleRow.require_receipt_upload === 1,
        requireTxRef: ruleRow.require_tx_reference === 1,
        btcConfirmations: String(ruleRow.btc_confirmations_required || 3),
        suspiciousThresholdUsd: ruleRow.suspicious_threshold_cents
          ? String(Math.round(ruleRow.suspicious_threshold_cents / 100))
          : '250000',
        additionalInfoAboveUsd: ruleRow.require_additional_info_above_cents
          ? String(Math.round(ruleRow.require_additional_info_above_cents / 100))
          : '500000',
        bankNote: ruleRow.bank_processing_note || '',
        btcNote: ruleRow.btc_processing_note || '',
        usdtNote: ruleRow.usdt_processing_note || '',
      });
    },
    []
  );

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setErrMsg('');
    const loadErrors: string[] = [];
    const safeRead = async <T,>(label: string, fn: () => Promise<T>): Promise<T | null> => {
      try {
        return await fn();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        loadErrors.push(`${label}: ${msg}`);
        return null;
      }
    };
    try {
      const [
        depSnap,
        usersSnap,
        bankSnap,
        cryptoSnap,
        rulesSnap,
        auditSnap,
        histSnap,
        bankMethodSnap,
        btcMethodSnap,
      ] = await Promise.all([
        getDocs(collection(db, 'deposits')),
        safeRead('users', () => getDocs(collection(db, 'users'))),
        safeRead('bankDepositAccounts', () => getDocs(collection(db, 'bankDepositAccounts'))),
        safeRead('cryptoDepositNetworks', () => getDocs(collection(db, 'cryptoDepositNetworks'))),
        safeRead('depositRules/default', () => getDoc(doc(db, 'depositRules', 'default'))),
        safeRead('depositAuditLogs', () => getDocs(collection(db, 'depositAuditLogs'))),
        safeRead('depositConfigHistory', () => getDocs(collection(db, 'depositConfigHistory'))),
        safeRead('paymentMethods/bank_transfer', () => getDoc(doc(db, 'paymentMethods', 'bank_transfer'))),
        safeRead('paymentMethods/bitcoin', () => getDoc(doc(db, 'paymentMethods', 'bitcoin'))),
      ]);

      setChannelDiagnostics({
        bankMethodExists: Boolean(bankMethodSnap?.exists()),
        bankMethodEnabled: Boolean(bankMethodSnap?.exists() && bankMethodSnap.data()?.isEnabled === true),
        btcMethodExists: Boolean(btcMethodSnap?.exists()),
        btcMethodEnabled: Boolean(btcMethodSnap?.exists() && btcMethodSnap.data()?.isEnabled === true),
        rulesDocExists: Boolean(rulesSnap?.exists()),
        loadErrors,
      });
      if (loadErrors.length > 0) {
        setErrMsg(`Deposit configuration read reported ${loadErrors.length} error(s). See Payment Channel Readiness below.`);
      }

      const userMap = new Map<string, { fullName: string; email: string; phone: string }>();
      (usersSnap?.docs || []).forEach((u) => {
        const d = u.data();
        userMap.set(u.id, {
          fullName: String(d.fullName || 'Investor'),
          email: String(d.email || ''),
          phone: String(d.phone || ''),
        });
      });

      const depList: FirestoreDepositItem[] = depSnap.docs
        .map((d) => {
          const data = d.data();
          const u = userMap.get(String(data.userId || ''));
          const amountCents = Number(data.amountCents || 0);
          return {
            docId: d.id,
            depositReference: String(data.depositReference || d.id),
            userId: String(data.userId || ''),
            customerName: u?.fullName || String(data.customerEmail || data.userId || 'Investor'),
            customerEmail: u?.email || String(data.customerEmail || ''),
            customerPhone: u?.phone || '',
            planCode: String(data.planCode || 'GENERAL'),
            amountCents,
            amountUsd: centsToDollars(amountCents),
            paymentMethod: (data.paymentMethod || 'bank_transfer') as FirestoreDepositItem['paymentMethod'],
            networkCode: typeof data.networkCode === 'string' ? data.networkCode : null,
            assetSymbol: String(data.assetSymbol || (data.paymentMethod === 'bitcoin' ? 'BTC' : data.paymentMethod === 'usdt' ? 'USDT' : 'USD')),
            transactionRef: String(data.transactionRef || ''),
            senderWalletAddress: typeof data.senderWalletAddress === 'string' ? data.senderWalletAddress : null,
            receivingTargetSnapshot: typeof data.receivingTargetSnapshot === 'string' ? data.receivingTargetSnapshot : null,
            tokenContractAddress: typeof data.tokenContractAddress === 'string' ? data.tokenContractAddress : null,
            receiptId: String(data.receiptId || ''),
            receiptOriginalName: String(data.receiptOriginalName || 'receipt'),
            receiptMime: String(data.receiptMime || 'image/png'),
            status: (data.status || 'PENDING') as FirestoreDepositItem['status'],
            lifecycleStatus: String(data.lifecycleStatus || (data.status === 'APPROVED' ? 'CREDITED' : data.status || 'PENDING_VERIFICATION')),
            flaggedSuspicious: Boolean(data.flaggedSuspicious),
            rejectionReason: typeof data.rejectionReason === 'string' ? data.rejectionReason : null,
            createdAt: timestampToIso(data.createdAt),
            reviewedAt: data.reviewedAt ? timestampToIso(data.reviewedAt) : null,
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const banks: FirestoreBankRow[] = (bankSnap?.docs || []).map((d, idx) => {
        const b = d.data();
        return {
          docId: d.id,
          id: idx + 1,
          label: String(b.label || 'Institutional Escrow'),
          bank_name: String(b.bankName || ''),
          account_holder: String(b.accountHolder || ''),
          account_number: String(b.accountNumber || ''),
          routing_or_swift: typeof b.routingOrSwift === 'string' ? b.routingOrSwift : null,
          bank_country: String(b.bankCountry || 'United States'),
          account_type: String(b.accountType || 'Escrow'),
          currency: String(b.currency || 'USD'),
          min_amount_cents: typeof b.minAmountCents === 'number' ? b.minAmountCents : null,
          max_amount_cents: typeof b.maxAmountCents === 'number' ? b.maxAmountCents : null,
          processing_time_label: String(b.processingTimeLabel || '1–2 Business Days'),
          instructions: String(b.instructions || ''),
          is_active: b.isActive ? 1 : 0,
          is_default: b.isDefault ? 1 : 0,
          is_archived: b.isArchived ? 1 : 0,
          updated_at: String(b.updatedAt || ''),
        };
      });

      const cryptos: FirestoreCryptoRow[] = (cryptoSnap?.docs || []).map((d) => {
        const c = d.data();
        return {
          docId: d.id,
          id: String(c.id || d.id),
          method_type: (c.methodType === 'bitcoin' ? 'bitcoin' : 'usdt') as 'bitcoin' | 'usdt',
          asset_symbol: (c.assetSymbol === 'BTC' ? 'BTC' : 'USDT') as 'BTC' | 'USDT',
          network_code: (c.networkCode || 'BTC_MAINNET') as CryptoDepositNetwork['network_code'],
          display_name: String(c.networkLabel || d.id),
          receiving_wallet_address: typeof c.receivingWalletAddress === 'string' ? c.receivingWalletAddress : null,
          token_contract_address: typeof c.tokenContractAddress === 'string' ? c.tokenContractAddress : null,
          contract_verified: c.tokenContractAddress ? 1 : 0,
          min_amount: Math.round(Number(c.minAmountCents || 10000) / 100),
          max_amount: Math.round(Number(c.maxAmountCents || 100000000) / 100),
          confirmations_required: Number(c.requiredConfirmations || 3),
          expected_processing_time: String(c.processingTimeLabel || '15–60 Minutes'),
          instructions: String(c.instructions || ''),
          warning_message: String(c.networkWarning || ''),
          verification_mode: 'manual',
          is_enabled: c.isEnabled ? 1 : 0,
          config_version: 1,
          updated_at: String(c.updatedAt || ''),
        };
      });

      const rData = rulesSnap?.exists() ? rulesSnap.data() : null;
      const resolvedRules: DepositRules = rData
        ? {
            id: 1,
            min_deposit_cents: Number(rData.minDepositCents ?? DEFAULT_DEPOSIT_RULES.min_deposit_cents),
            max_deposit_cents: Number(rData.maxDepositCents ?? DEFAULT_DEPOSIT_RULES.max_deposit_cents),
            daily_limit_cents: typeof rData.dailyLimitCents === 'number' ? rData.dailyLimitCents : null,
            monthly_limit_cents: typeof rData.monthlyLimitCents === 'number' ? rData.monthlyLimitCents : null,
            request_expiry_minutes: Number(rData.requestExpiryMinutes ?? 120),
            require_receipt_upload: rData.requireReceiptUpload === false ? 0 : 1,
            require_tx_reference: rData.requireTxReference === false ? 0 : 1,
            btc_confirmations_required: Number(rData.btcConfirmationsRequired ?? 3),
            bank_processing_note: String(rData.bankProcessingNote || DEFAULT_DEPOSIT_RULES.bank_processing_note),
            btc_processing_note: String(rData.btcProcessingNote || DEFAULT_DEPOSIT_RULES.btc_processing_note),
            usdt_processing_note: String(rData.usdtProcessingNote || DEFAULT_DEPOSIT_RULES.usdt_processing_note),
            verification_mode: 'manual',
            suspicious_threshold_cents: typeof rData.suspiciousThresholdCents === 'number' ? rData.suspiciousThresholdCents : 25000000,
            require_additional_info_above_cents: typeof rData.requireAdditionalInfoAboveCents === 'number' ? rData.requireAdditionalInfoAboveCents : 50000000,
            auto_credit_enabled: 0,
          }
        : DEFAULT_DEPOSIT_RULES;

      const audits: AuditEntryRow[] = (auditSnap?.docs || [])
        .map((d) => {
          const x = d.data();
          return {
            id: String(x.id || d.id),
            actor: String(x.actor || ''),
            actorRole: String(x.actorRole || 'super_admin'),
            depositId: typeof x.depositId === 'string' ? x.depositId : null,
            action: String(x.action || ''),
            previousStatus: typeof x.previousStatus === 'string' ? x.previousStatus : null,
            newStatus: typeof x.newStatus === 'string' ? x.newStatus : null,
            reason: typeof x.reason === 'string' ? x.reason : null,
            createdAt: timestampToIso(x.createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const histories: ConfigHistoryEntryRow[] = (histSnap?.docs || [])
        .map((d) => {
          const x = d.data();
          return {
            id: String(x.id || d.id),
            configType: String(x.configType || ''),
            configKey: String(x.configKey || ''),
            actor: String(x.actor || ''),
            changeSummary: String(x.changeSummary || ''),
            createdAt: timestampToIso(x.createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      setDeposits(depList);
      setBankAccounts(banks);
      setCryptoNetworks(cryptos);
      setRules(resolvedRules);
      setAuditLogs(audits);
      setConfigHistory(histories);
      hydrateDrafts(cryptos, resolvedRules);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to load Deposit Center records from Firestore.');
    } finally {
      setLoading(false);
    }
  }, [hydrateDrafts]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const overview = useMemo(() => {
    const pendingList = deposits.filter((d) => d.status === 'PENDING');
    const approvedList = deposits.filter((d) => d.status === 'APPROVED');
    const rejectedList = deposits.filter((d) => d.status === 'REJECTED');
    const reversedList = deposits.filter((d) => d.status === 'REVERSED');
    const underReviewList = deposits.filter((d) => d.lifecycleStatus === 'UNDER_REVIEW');
    const flaggedList = deposits.filter((d) => d.flaggedSuspicious);

    const bankDeps = deposits.filter((d) => d.paymentMethod === 'bank_transfer');
    const btcDeps = deposits.filter((d) => d.paymentMethod === 'bitcoin');
    const usdtDeps = deposits.filter((d) => d.paymentMethod === 'usdt');

    const decided = approvedList.length + rejectedList.length;
    const verificationSuccessRate = decided > 0 ? Math.round((approvedList.length / decided) * 100) : 100;

    return {
      totalRequests: deposits.length,
      pendingVerificationCount: pendingList.length,
      pendingVerificationVolumeUsd: pendingList.reduce((s, d) => s + d.amountUsd, 0),
      underReviewCount: underReviewList.length,
      approvedCreditedCount: approvedList.length,
      verifiedVolumeUsd: approvedList.reduce((s, d) => s + d.amountUsd, 0),
      rejectedCount: rejectedList.length,
      reversedCount: reversedList.length,
      flaggedSuspiciousCount: flaggedList.length,
      verificationSuccessRate,
      methodBreakdown: {
        bank_transfer: {
          count: bankDeps.length,
          verifiedCount: bankDeps.filter((d) => d.status === 'APPROVED').length,
          verifiedVolumeUsd: bankDeps.filter((d) => d.status === 'APPROVED').reduce((s, d) => s + d.amountUsd, 0),
        },
        bitcoin: {
          count: btcDeps.length,
          verifiedCount: btcDeps.filter((d) => d.status === 'APPROVED').length,
          verifiedVolumeUsd: btcDeps.filter((d) => d.status === 'APPROVED').reduce((s, d) => s + d.amountUsd, 0),
        },
        usdt: {
          count: usdtDeps.length,
          verifiedCount: usdtDeps.filter((d) => d.status === 'APPROVED').length,
          verifiedVolumeUsd: usdtDeps.filter((d) => d.status === 'APPROVED').reduce((s, d) => s + d.amountUsd, 0),
          byNetwork: {
            TRC20: usdtDeps.filter((d) => d.networkCode === 'TRC20').length,
            ERC20: usdtDeps.filter((d) => d.networkCode === 'ERC20').length,
            BEP20: usdtDeps.filter((d) => d.networkCode === 'BEP20').length,
          },
        },
      },
      currencyBreakdown: {
        USD: deposits.filter((d) => d.assetSymbol === 'USD').reduce((s, d) => s + d.amountUsd, 0),
        BTC: deposits.filter((d) => d.assetSymbol === 'BTC').reduce((s, d) => s + d.amountUsd, 0),
        USDT: deposits.filter((d) => d.assetSymbol === 'USDT').reduce((s, d) => s + d.amountUsd, 0),
      },
    };
  }, [deposits]);

  const filteredDeposits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deposits.filter((d) => {
      if (statusFilter === 'PENDING' && d.status !== 'PENDING') return false;
      if (statusFilter === 'APPROVED' && d.status !== 'APPROVED') return false;
      if (statusFilter === 'REJECTED' && d.status !== 'REJECTED') return false;
      if (statusFilter === 'REVERSED' && d.status !== 'REVERSED') return false;
      if (statusFilter === 'FLAGGED' && !d.flaggedSuspicious) return false;
      if (methodFilter !== 'ALL' && d.paymentMethod !== methodFilter) return false;
      if (networkFilter !== 'ALL' && d.networkCode !== networkFilter) return false;
      if (q) {
        const hay = [
          d.depositReference,
          d.docId,
          d.customerName,
          d.customerEmail,
          d.transactionRef,
          d.senderWalletAddress || '',
          d.planCode,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [deposits, statusFilter, methodFilter, networkFilter, searchQuery]);

  const requireSuperAdmin = (): boolean => {
    if (!isSuperAdmin) {
      setErrMsg('Super Admin authorization is required for deposit approvals or configuration changes.');
      return false;
    }
    return true;
  };

  const handleDepositAction = async (
    dep: FirestoreDepositItem,
    action:
      | 'APPROVE_AND_CREDIT'
      | 'REJECT'
      | 'MARK_UNDER_REVIEW'
      | 'REQUEST_ADDITIONAL_INFO'
      | 'FLAG_SUSPICIOUS'
      | 'CLEAR_SUSPICIOUS'
      | 'REVERSE_DEPOSIT'
  ) => {
    if (!requireSuperAdmin()) return;
    setErrMsg('');
    setOkMsg('');
    setBusy(true);
    try {
      if (action === 'APPROVE_AND_CREDIT') {
        await superAdminApproveDeposit({
          adminUid,
          depositDocId: dep.docId,
          note: actionNote.trim() || undefined,
        });
        setOkMsg(`Deposit ${dep.depositReference} approved and credited to customer ledger.`);
      } else if (action === 'REJECT') {
        await superAdminRejectDeposit({
          adminUid,
          depositDocId: dep.docId,
          reason: actionNote,
        });
        setOkMsg(`Deposit ${dep.depositReference} rejected.`);
      } else if (action === 'REVERSE_DEPOSIT') {
        await superAdminReverseDeposit({
          adminUid,
          depositDocId: dep.docId,
          reason: actionNote,
        });
        setOkMsg(`Deposit ${dep.depositReference} reversed.`);
      } else if (action === 'MARK_UNDER_REVIEW' || action === 'REQUEST_ADDITIONAL_INFO') {
        await superAdminUpdateDepositLifecycle({
          adminUid,
          depositDocId: dep.docId,
          lifecycleStatus: action === 'MARK_UNDER_REVIEW' ? 'UNDER_REVIEW' : 'ADDITIONAL_INFO_REQUIRED',
          note: actionNote,
        });
        setOkMsg(`Updated ${dep.depositReference} lifecycle status.`);
      } else {
        await superAdminFlagDeposit({
          adminUid,
          depositDocId: dep.docId,
          flagged: action === 'FLAG_SUSPICIOUS',
          reason: actionNote,
        });
        setOkMsg(
          action === 'FLAG_SUSPICIOUS'
            ? `Deposit ${dep.depositReference} flagged for compliance review.`
            : `Suspicious flag cleared on ${dep.depositReference}.`
        );
      }
      setActionNote('');
      setSelectedDep(null);
      await loadWorkspace();
      await onRefreshParent();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to execute deposit action.');
    } finally {
      setBusy(false);
    }
  };

  const openReceiptPreview = (dep: FirestoreDepositItem) => {
    onViewReceipt({
      id: 0,
      deposit_reference: dep.depositReference,
      user_id: 0,
      plan_code: dep.planCode,
      amount: dep.amountUsd,
      amount_cents: dep.amountCents,
      payment_method: dep.paymentMethod,
      transaction_ref: dep.transactionRef,
      receipt_filename: dep.receiptId,
      receipt_original_name: dep.receiptOriginalName,
      receipt_mime: dep.receiptMime,
      status: dep.status,
      rejection_reason: dep.rejectionReason,
      created_at: dep.createdAt,
      reviewed_at: dep.reviewedAt,
      customer_name: dep.customerName,
    });
  };

  const handleSaveBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBank || !requireSuperAdmin()) return;
    setBusy(true);
    setErrMsg('');
    setOkMsg('');
    try {
      await superAdminSaveBankAccount({
        adminUid,
        docId: editingBank.docId || undefined,
        label: editingBank.label || 'Institutional Escrow',
        bankName: editingBank.bank_name || '',
        accountHolder: editingBank.account_holder || '',
        accountNumber: editingBank.account_number || '',
        routingOrSwift: editingBank.routing_or_swift || '',
        bankCountry: editingBank.bank_country || 'United States',
        accountType: editingBank.account_type || 'Escrow',
        currency: editingBank.currency || 'USD',
        processingTimeLabel: editingBank.processing_time_label || '1–2 Business Days',
        instructions: editingBank.instructions || '',
        isActive: editingBank.is_active !== 0,
        isDefault: editingBank.is_default === 1,
      });
      setOkMsg('Bank deposit account saved and synced to Deposit Center.');
      setEditingBank(null);
      await loadWorkspace();
      await onRefreshParent();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save bank account.');
    } finally {
      setBusy(false);
    }
  };

  const [confirmDeleteBankId, setConfirmDeleteBankId] = useState<string | null>(null);

  const handleBankAction = async (
    accountDocId: string,
    mode: 'toggle_active' | 'set_default' | 'archive'
  ) => {
    if (!requireSuperAdmin()) return;
    setBusy(true);
    setErrMsg('');
    setOkMsg('');
    try {
      await superAdminUpdateBankAccountStatus({ adminUid, accountDocId, mode });
      setOkMsg(`Updated bank account (${mode.replace(/_/g, ' ')}).`);
      await loadWorkspace();
      await onRefreshParent();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to update bank account.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBankAccount = async (accountDocId: string) => {
    if (!requireSuperAdmin()) return;
    setBusy(true);
    setErrMsg('');
    setOkMsg('');
    try {
      await superAdminDeleteBankAccount({ adminUid, accountDocId });
      setConfirmDeleteBankId(null);
      setOkMsg('Bank deposit account permanently deleted from Firestore.');
      await loadWorkspace();
      await onRefreshParent();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to delete bank account.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBtcNetwork = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSuperAdmin()) return;
    setBusy(true);
    setErrMsg('');
    setOkMsg('');
    try {
      if (btcDraft.isEnabled && btcDraft.wallet.trim().length < 26) {
        throw new Error('Bitcoin receiving wallet address must be at least 26 characters before enabling.');
      }
      await superAdminSaveCryptoNetwork({
        adminUid,
        networkId: 'BTC_MAINNET',
        receivingWalletAddress: btcDraft.wallet.trim(),
        requiredConfirmations: Number(btcDraft.confirmations || 3),
        minAmountUsd: Number(btcDraft.minUsd || 100),
        maxAmountUsd: Number(btcDraft.maxUsd || 1000000),
        processingTimeLabel: btcDraft.processingTime,
        instructions: btcDraft.instructions,
        networkWarning: btcDraft.warning || 'Send ONLY Bitcoin (BTC) over Bitcoin Mainnet.',
        isEnabled: btcDraft.isEnabled,
      });
      setOkMsg('Bitcoin (BTC) network configuration saved.');
      await loadWorkspace();
      await onRefreshParent();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save Bitcoin network settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveUsdtNetwork = async (networkId: 'USDT_TRC20' | 'USDT_ERC20' | 'USDT_BEP20') => {
    if (!requireSuperAdmin()) return;
    const d = usdtDrafts[networkId];
    if (!d) return;
    setBusy(true);
    setErrMsg('');
    setOkMsg('');
    try {
      if (d.isEnabled && d.wallet.trim().length < 26) {
        throw new Error(`${networkId} wallet address must be at least 26 characters before enabling.`);
      }
      await superAdminSaveCryptoNetwork({
        adminUid,
        networkId,
        receivingWalletAddress: d.wallet.trim(),
        requiredConfirmations: Number(d.confirmations || 12),
        minAmountUsd: Number(d.minUsd || 100),
        maxAmountUsd: Number(d.maxUsd || 1000000),
        processingTimeLabel: d.processingTime,
        instructions: d.instructions,
        networkWarning: d.warning,
        isEnabled: d.isEnabled,
      });
      setOkMsg(`${networkId} settings saved with official contract verification.`);
      await loadWorkspace();
      await onRefreshParent();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save USDT network settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSuperAdmin()) return;
    setBusy(true);
    setErrMsg('');
    setOkMsg('');
    try {
      await superAdminSaveDepositRules({
        adminUid,
        minDepositUsd: Number(rulesDraft.minUsd || 100),
        maxDepositUsd: Number(rulesDraft.maxUsd || 1000000),
        dailyLimitUsd: Number(rulesDraft.dailyUsd || 250000),
        monthlyLimitUsd: Number(rulesDraft.monthlyUsd || 1000000),
        requestExpiryMinutes: Number(rulesDraft.expiryMin || 120),
        requireReceiptUpload: rulesDraft.requireReceipt,
        requireTxReference: rulesDraft.requireTxRef,
        btcConfirmationsRequired: Number(rulesDraft.btcConfirmations || 3),
        suspiciousThresholdUsd: Number(rulesDraft.suspiciousThresholdUsd || 250000),
        requireAdditionalInfoAboveUsd: Number(rulesDraft.additionalInfoAboveUsd || 500000),
        bankProcessingNote: rulesDraft.bankNote,
        btcProcessingNote: rulesDraft.btcNote,
        usdtProcessingNote: rulesDraft.usdtNote,
      });
      setOkMsg('Global Deposit Center rules saved (autoCreditEnabled remains permanently locked to false).');
      await loadWorkspace();
      await onRefreshParent();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save deposit rules.');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = (format: 'csv' | 'json') => {
    if (format === 'json') {
      downloadTextFile(
        `orbitinvest-deposits-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(filteredDeposits, null, 2),
        'application/json'
      );
      return;
    }
    const headers = [
      'Deposit Reference',
      'Customer Name',
      'Customer Email',
      'Plan Code',
      'Method',
      'Network',
      'Asset',
      'Amount USD',
      'Transaction Reference',
      'Status',
      'Lifecycle Status',
      'Flagged Suspicious',
      'Created At',
    ];
    const rows = filteredDeposits.map((d) =>
      [
        d.depositReference,
        d.customerName,
        d.customerEmail,
        d.planCode,
        d.paymentMethod,
        d.networkCode || '',
        d.assetSymbol,
        d.amountUsd.toFixed(2),
        d.transactionRef,
        d.status,
        d.lifecycleStatus,
        d.flaggedSuspicious ? 'YES' : 'NO',
        d.createdAt,
      ]
        .map((val) => `"${String(val).replace(/"/g, '""')}"`)
        .join(',')
    );
    downloadTextFile(
      `orbitinvest-deposits-${new Date().toISOString().slice(0, 10)}.csv`,
      [headers.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8'
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl border border-[#1E3158] bg-gradient-to-r from-[#0B152C] to-[#0E1E42] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
            Super Admin Deposit Control Plane
          </div>
          <h2 className="text-xl font-bold text-white mt-0.5">
            ORBITINVEST DEPOSIT CENTER · Treasury & Verification
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Bank Transfer · Bitcoin (BTC) · USDT (TRC20 / ERC20 / BEP20). Zero auto-credit: Super Admin ledger verification required.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] px-3 py-2 text-xs text-slate-200 hover:bg-white/5"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] px-3 py-2 text-xs text-slate-200 hover:bg-white/5"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('json')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] px-3 py-2 text-xs text-slate-200 hover:bg-white/5"
          >
            <Download className="h-3.5 w-3.5" /> Export JSON
          </button>
        </div>
      </div>

      {!isSuperAdmin && (
        <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex items-center gap-2">
          <Lock className="h-4 w-4 text-amber-300 shrink-0" />
          Read-only compliance mode: Deposit approvals, reversals, bank account mutations, and network configuration are restricted to Super Admin.
        </div>
      )}

      {okMsg && (
        <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 text-xs text-emerald-200 flex items-center justify-between">
          <span>{okMsg}</span>
          <button type="button" onClick={() => setOkMsg('')} className="text-emerald-300">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {errMsg && (
        <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-center justify-between">
          <span>{errMsg}</span>
          <button type="button" onClick={() => setErrMsg('')} className="text-rose-300">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Firestore Payment Channel Readiness & Super Admin Baseline Sync */}
      {(() => {
        const activeBankCount = bankAccounts.filter((b) => b.is_active === 1 && b.is_archived === 0).length;
        const btcNet = cryptoNetworks.find((n) => n.docId === 'BTC_MAINNET' || n.network_code === 'BTC_MAINNET');
        const btcReady =
          channelDiagnostics.btcMethodEnabled &&
          Boolean(btcNet && btcNet.is_enabled === 1 && (btcNet.receiving_wallet_address || '').trim().length >= 26);
        const usdtActiveCount = cryptoNetworks.filter(
          (n) =>
            n.method_type === 'usdt' &&
            n.is_enabled === 1 &&
            (n.receiving_wallet_address || '').trim().length >= 26
        ).length;
        const bankStatus =
          channelDiagnostics.bankMethodEnabled && activeBankCount > 0
            ? 'ENABLED'
            : !channelDiagnostics.bankMethodExists
              ? 'UNINITIALIZED'
              : 'DISABLED';
        const btcStatus = btcReady
          ? 'ENABLED'
          : !channelDiagnostics.btcMethodExists && !btcNet
            ? 'UNINITIALIZED'
            : 'DISABLED';
        const usdtDocsCount = cryptoNetworks.filter((n) => n.method_type === 'usdt').length;
        const usdtStatus =
          usdtActiveCount > 0 ? 'ENABLED' : usdtDocsCount === 0 ? 'UNINITIALIZED' : 'DISABLED';
        const badgeStyle = (status: 'ENABLED' | 'DISABLED' | 'UNINITIALIZED') =>
          status === 'ENABLED'
            ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
            : status === 'UNINITIALIZED'
              ? 'border-rose-400/40 bg-rose-500/15 text-rose-300'
              : 'border-amber-400/40 bg-amber-500/15 text-amber-300';

        const handleInitBaseline = async () => {
          if (!isSuperAdmin) return;
          setBusy(true);
          setErrMsg('');
          setOkMsg('');
          try {
            const report = await seedPlatformDefaultsIfSuperAdmin(adminUid, { force: true });
            setSyncReport(report);
            if (report.errors.length > 0) {
              setErrMsg(
                `Baseline initialization completed with ${report.errors.length} error(s): ${report.errors
                  .map((e) => `${e.section} (${e.message})`)
                  .join('; ')}`
              );
            } else {
              setOkMsg(
                'Baseline Firestore deposit records initialized in DISABLED state (no bank details or wallet addresses invented). Configure real details in Bank Transfer, Bitcoin, or USDT tabs before enabling.'
              );
            }
            await loadWorkspace();
            await onRefreshParent();
          } catch (err) {
            setErrMsg(err instanceof Error ? err.message : 'Unable to initialize Firestore baseline records.');
          } finally {
            setBusy(false);
          }
        };

        return (
          <div className="rounded-xl border border-[#24385E] bg-[#0B152C] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <ShieldCheck className="h-4 w-4 text-amber-400" />
                  Firestore Payment Channel Readiness (Live Rules State)
                </div>
                <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                  Project: {FIREBASE_PROJECT_ID} · DB: {FIRESTORE_DATABASE_ID}
                </p>
              </div>
              {isSuperAdmin && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleInitBaseline()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/25 disabled:opacity-50"
                >
                  <Settings className="h-3.5 w-3.5" />
                  Initialize Baseline Records (Disabled)
                </button>
              )}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300 font-semibold">Bank Transfer</span>
                  <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${badgeStyle(bankStatus)}`}>
                    {bankStatus}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Doc: {channelDiagnostics.bankMethodExists ? (channelDiagnostics.bankMethodEnabled ? 'enabled' : 'disabled') : 'missing'} · Active banks: {activeBankCount}
                </p>
              </div>

              <div className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300 font-semibold">Bitcoin (BTC)</span>
                  <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${badgeStyle(btcStatus)}`}>
                    {btcStatus}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Doc: {channelDiagnostics.btcMethodExists ? (channelDiagnostics.btcMethodEnabled ? 'enabled' : 'disabled') : 'missing'} · Wallet: {btcNet?.receiving_wallet_address ? 'set' : 'not set'}
                </p>
              </div>

              <div className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300 font-semibold">USDT Networks</span>
                  <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${badgeStyle(usdtStatus)}`}>
                    {usdtStatus}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Active networks with wallet: {usdtActiveCount} / 3
                </p>
              </div>

              <div className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300 font-semibold">Deposit Rules</span>
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${badgeStyle(
                      channelDiagnostics.rulesDocExists ? 'ENABLED' : 'UNINITIALIZED'
                    )}`}
                  >
                    {channelDiagnostics.rulesDocExists ? 'CONFIGURED' : 'UNINITIALIZED'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Doc: depositRules/default {channelDiagnostics.rulesDocExists ? 'present' : 'missing'}
                </p>
              </div>
            </div>

            {bankStatus !== 'ENABLED' && btcStatus !== 'ENABLED' && usdtStatus !== 'ENABLED' && (
              <div className="rounded-lg border border-amber-400/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                No payment channel is currently enabled in Firestore. Customer deposit submissions will be blocked by Firestore security rules until Super Admin configures real bank details or custody wallet addresses and enables at least one channel.
              </div>
            )}

            {(channelDiagnostics.loadErrors.length > 0 || (syncReport && syncReport.errors.length > 0)) && (
              <div className="rounded-lg border border-rose-400/40 bg-rose-500/10 p-3 text-[11px] text-rose-200 space-y-1">
                <div className="font-semibold text-rose-300">Firestore Configuration / Synchronization Errors:</div>
                {channelDiagnostics.loadErrors.map((msg, i) => (
                  <div key={`load-${i}`} className="font-mono">• {msg}</div>
                ))}
                {syncReport?.errors.map((e, i) => (
                  <div key={`sync-${i}`} className="font-mono">• [{e.section}] {e.message}</div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* KPI Strip */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-3">
        {[
          { label: 'Pending Verification', value: `${overview.pendingVerificationCount}`, sub: formatCurrency(overview.pendingVerificationVolumeUsd), accent: 'text-amber-300' },
          { label: 'Approved Volume', value: formatCurrency(overview.verifiedVolumeUsd), sub: `${overview.approvedCreditedCount} Credited`, accent: 'text-emerald-300' },
          { label: 'Under Review', value: `${overview.underReviewCount}`, sub: `${overview.totalRequests} Total Requests`, accent: 'text-sky-300' },
          { label: 'Flagged Suspicious', value: `${overview.flaggedSuspiciousCount}`, sub: 'Compliance Queue', accent: 'text-rose-300' },
          { label: 'Approval Rate', value: `${overview.verificationSuccessRate}%`, sub: `${overview.rejectedCount} Rejected`, accent: 'text-white' },
          { label: 'Reversed Deposits', value: `${overview.reversedCount}`, sub: 'Audit Tracked', accent: 'text-slate-300' },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-3.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">{kpi.label}</div>
            <div className={`text-lg font-bold mt-1 ${kpi.accent}`}>{kpi.value}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 border-b border-[#1E3158] pb-3">
        {(
          [
            { id: 'queue', label: 'Verification Queue', icon: FileCheck2 },
            { id: 'bank_settings', label: 'Bank Transfer Accounts', icon: Landmark },
            { id: 'btc_settings', label: 'Bitcoin (BTC)', icon: Bitcoin },
            { id: 'usdt_settings', label: 'USDT (Tether)', icon: Coins },
            { id: 'rules', label: 'Limits & Governance', icon: Sliders },
            { id: 'analytics', label: 'Method Analytics', icon: BarChart3 },
            { id: 'audit', label: 'Audit & Config Trail', icon: History },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-amber-400 text-[#060D1F]'
                  : 'border border-[#24385E] bg-[#0B152C] text-slate-300 hover:bg-white/5'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {loading && (
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 text-xs text-slate-400">
          Synchronizing ORBITINVEST Deposit Center ledgers from Firestore...
        </div>
      )}

      {/* SUBTAB: QUEUE */}
      {!loading && subTab === 'queue' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ref, email, TXID, wallet..."
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] pl-9 pr-3 py-2 text-xs text-white"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="PENDING">Pending Verification</option>
              <option value="APPROVED">Approved & Credited</option>
              <option value="REJECTED">Rejected</option>
              <option value="REVERSED">Reversed</option>
              <option value="FLAGGED">Flagged Suspicious</option>
            </select>
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
            >
              <option value="ALL">All Payment Methods</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="bitcoin">Bitcoin (BTC)</option>
              <option value="usdt">USDT (Tether)</option>
            </select>
            <select
              value={networkFilter}
              onChange={(e) => setNetworkFilter(e.target.value)}
              className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
            >
              <option value="ALL">All Networks</option>
              <option value="BANK_WIRE">Bank Wire / ACH</option>
              <option value="BTC_MAINNET">BTC Mainnet</option>
              <option value="TRC20">USDT TRC20</option>
              <option value="ERC20">USDT ERC20</option>
              <option value="BEP20">USDT BEP20</option>
            </select>
          </div>

          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0E1B36] text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Reference / Date</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Method & Network</th>
                    <th className="px-4 py-3 font-medium">Amount</th>
                    <th className="px-4 py-3 font-medium">TXID / Ref</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E3158]">
                  {filteredDeposits.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                        No deposit submissions match the current filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredDeposits.map((dep) => (
                      <tr key={dep.docId} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-3">
                          <div className="font-mono font-bold text-white flex items-center gap-1.5">
                            {dep.depositReference}
                            {dep.flaggedSuspicious && (
                              <Flag className="h-3.5 w-3.5 text-rose-400" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400">{formatDateTime(dep.createdAt)}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-white">{dep.customerName}</div>
                          <div className="text-[11px] text-slate-400">{dep.customerEmail}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-slate-200 font-medium uppercase text-[11px]">
                            {dep.paymentMethod.replace(/_/g, ' ')} {dep.networkCode ? `· ${dep.networkCode}` : ''}
                          </div>
                          <div className="text-[11px] text-slate-400">Plan: {dep.planCode}</div>
                        </td>
                        <td className="px-4 py-3 font-bold text-white">
                          {formatCurrency(dep.amountUsd)}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-300 max-w-[180px] truncate">
                          {dep.transactionRef}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                              dep.status === 'APPROVED'
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                                : dep.status === 'REJECTED' || dep.status === 'REVERSED'
                                  ? 'bg-rose-500/15 text-rose-300 border border-rose-400/30'
                                  : 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                            }`}
                          >
                            {dep.lifecycleStatus || dep.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => openReceiptPreview(dep)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#24385E] px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/5"
                          >
                            <Eye className="h-3 w-3" /> Receipt
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDep(dep);
                              setActionNote('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1.5 text-[11px] font-bold text-[#060D1F] hover:bg-amber-300"
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB: BANK SETTINGS */}
      {!loading && subTab === 'bank_settings' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white">Institutional Bank Deposit Accounts</h3>
              <p className="text-xs text-slate-400">
                Active default bank account automatically synchronizes to customer Deposit Center instructions.
              </p>
            </div>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() =>
                  setEditingBank({
                    label: 'Primary Treasury Escrow',
                    bank_name: '',
                    account_holder: 'ORBITINVEST Custody Trust LLC',
                    account_number: '',
                    routing_or_swift: '',
                    bank_country: 'United States',
                    account_type: 'Escrow',
                    currency: 'USD',
                    processing_time_label: '1–2 Business Days',
                    instructions: 'Include your deposit reference code in the wire memo.',
                    is_active: 1,
                    is_default: bankAccounts.length === 0 ? 1 : 0,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-[#060D1F] hover:bg-amber-300"
              >
                <Plus className="h-3.5 w-3.5" /> Add Bank Account
              </button>
            )}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {bankAccounts.filter((b) => b.is_archived !== 1).map((b) => (
              <div key={b.docId} className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white text-sm">{b.label}</span>
                      {b.is_default === 1 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 border border-amber-400/30 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          <Star className="h-3 w-3" /> Default
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          b.is_active === 1
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-slate-700/50 text-slate-400'
                        }`}
                      >
                        {b.is_active === 1 ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-1">{b.bank_name} · {b.currency}</div>
                  </div>
                </div>
                <div className="text-xs space-y-1 text-slate-300 bg-[#060D1F] rounded-xl p-3 border border-[#1E3158]">
                  <div>Holder: <span className="text-white font-semibold">{b.account_holder}</span></div>
                  <div>Account #: <span className="font-mono text-white">{b.account_number}</span></div>
                  {b.routing_or_swift && <div>Routing / SWIFT: <span className="font-mono text-white">{b.routing_or_swift}</span></div>}
                  <div className="text-slate-400 pt-1">{b.instructions}</div>
                </div>
                {isSuperAdmin && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingBank(b)}
                      className="rounded-lg border border-[#24385E] px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/5"
                    >
                      Edit
                    </button>
                    {b.is_default !== 1 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleBankAction(b.docId, 'set_default')}
                        className="rounded-lg border border-amber-400/30 px-2.5 py-1.5 text-[11px] text-amber-300 hover:bg-amber-400/10"
                      >
                        Set Default
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleBankAction(b.docId, 'toggle_active')}
                      className="rounded-lg border border-[#24385E] px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/5"
                    >
                      {b.is_active === 1 ? 'Deactivate' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleBankAction(b.docId, 'archive')}
                      className="rounded-lg border border-amber-500/30 px-2.5 py-1.5 text-[11px] text-amber-300 hover:bg-amber-500/10 cursor-pointer"
                    >
                      Archive
                    </button>
                    {confirmDeleteBankId === b.docId ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteBankAccount(b.docId)}
                          className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteBankId(null)}
                          className="rounded-lg border border-[#24385E] px-2.5 py-1.5 text-[11px] text-slate-300 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDeleteBankId(b.docId)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1.5 text-[11px] text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" /> Delete
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          {editingBank && (
            <form onSubmit={handleSaveBankAccount} className="rounded-2xl border border-amber-400/40 bg-[#0B152C] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-white text-sm">
                  {editingBank.docId ? 'Update Bank Account' : 'Create Bank Account'}
                </h4>
                <button type="button" onClick={() => setEditingBank(null)} className="text-slate-400 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <input
                  required
                  value={editingBank.label || ''}
                  onChange={(e) => setEditingBank({ ...editingBank, label: e.target.value })}
                  placeholder="Account Label"
                  className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
                <input
                  required
                  value={editingBank.bank_name || ''}
                  onChange={(e) => setEditingBank({ ...editingBank, bank_name: e.target.value })}
                  placeholder="Bank Name"
                  className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
                <input
                  required
                  value={editingBank.account_holder || ''}
                  onChange={(e) => setEditingBank({ ...editingBank, account_holder: e.target.value })}
                  placeholder="Account Holder Name"
                  className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
                <input
                  required
                  value={editingBank.account_number || ''}
                  onChange={(e) => setEditingBank({ ...editingBank, account_number: e.target.value })}
                  placeholder="Account Number / IBAN"
                  className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white font-mono"
                />
                <input
                  value={editingBank.routing_or_swift || ''}
                  onChange={(e) => setEditingBank({ ...editingBank, routing_or_swift: e.target.value })}
                  placeholder="Routing / SWIFT BIC"
                  className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white font-mono"
                />
                <input
                  required
                  value={editingBank.currency || 'USD'}
                  onChange={(e) => setEditingBank({ ...editingBank, currency: e.target.value.toUpperCase() })}
                  placeholder="Currency (USD)"
                  className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
              <textarea
                rows={3}
                value={editingBank.instructions || ''}
                onChange={(e) => setEditingBank({ ...editingBank, instructions: e.target.value })}
                placeholder="Customer transfer instructions..."
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
              />
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingBank.is_active !== 0}
                    onChange={(e) => setEditingBank({ ...editingBank, is_active: e.target.checked ? 1 : 0 })}
                  />
                  Active for Customer Deposits
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingBank.is_default === 1}
                    onChange={(e) => setEditingBank({ ...editingBank, is_default: e.target.checked ? 1 : 0 })}
                  />
                  Primary Default Account
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="ml-auto rounded-lg bg-amber-400 px-4 py-2 font-bold text-[#060D1F] hover:bg-amber-300 disabled:opacity-50"
                >
                  Save Bank Account
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* SUBTAB: BITCOIN SETTINGS */}
      {!loading && subTab === 'btc_settings' && (
        <form onSubmit={handleSaveBtcNetwork} className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Bitcoin className="h-5 w-5 text-amber-400" /> Bitcoin (BTC) Custody Wallet
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Requires a valid mainnet BTC wallet address (26+ chars) before customers can submit BTC deposits.
              </p>
            </div>
            <MiniQrPreview value={btcDraft.wallet.trim() || null} label="BTC MAINNET" />
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="sm:col-span-2">
              <label className="block text-slate-400 mb-1">Receiving Bitcoin Address</label>
              <input
                value={btcDraft.wallet}
                onChange={(e) => setBtcDraft({ ...btcDraft, wallet: e.target.value })}
                placeholder="bc1q..."
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Confirmations Required</label>
              <input
                type="number"
                min={1}
                max={20}
                value={btcDraft.confirmations}
                onChange={(e) => setBtcDraft({ ...btcDraft, confirmations: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Processing SLA Label</label>
              <input
                value={btcDraft.processingTime}
                onChange={(e) => setBtcDraft({ ...btcDraft, processingTime: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Min Deposit (USD)</label>
              <input
                type="number"
                min={1}
                value={btcDraft.minUsd}
                onChange={(e) => setBtcDraft({ ...btcDraft, minUsd: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Max Deposit (USD)</label>
              <input
                type="number"
                min={1}
                value={btcDraft.maxUsd}
                onChange={(e) => setBtcDraft({ ...btcDraft, maxUsd: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Instructions</label>
              <textarea
                rows={3}
                value={btcDraft.instructions}
                onChange={(e) => setBtcDraft({ ...btcDraft, instructions: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Network Warning Banner</label>
              <textarea
                rows={3}
                value={btcDraft.warning}
                onChange={(e) => setBtcDraft({ ...btcDraft, warning: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
          </div>

          {isSuperAdmin && (
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={btcDraft.isEnabled}
                  onChange={(e) => setBtcDraft({ ...btcDraft, isEnabled: e.target.checked })}
                />
                Enable Bitcoin (BTC) in Customer Deposit Center
              </label>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-amber-400 px-5 py-2 text-xs font-bold text-[#060D1F] hover:bg-amber-300 disabled:opacity-50"
              >
                Save Bitcoin Configuration
              </button>
            </div>
          )}
        </form>
      )}

      {/* SUBTAB: USDT SETTINGS */}
      {!loading && subTab === 'usdt_settings' && (
        <div className="space-y-4">
          {(['USDT_TRC20', 'USDT_ERC20', 'USDT_BEP20'] as const).map((netId) => {
            const code = netId.replace('USDT_', '') as 'TRC20' | 'ERC20' | 'BEP20';
            const d = usdtDrafts[netId];
            if (!d) return null;
            return (
              <div key={netId} className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-white">USDT ({code}) Treasury Address</h3>
                    <div className="text-[11px] font-mono text-emerald-300 mt-1">
                      Official Verified Contract: {OFFICIAL_USDT_CONTRACTS[code]}
                    </div>
                  </div>
                  <MiniQrPreview value={d.wallet.trim() || null} label={`USDT ${code}`} />
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="sm:col-span-2">
                    <label className="block text-slate-400 mb-1">Receiving Wallet Address ({code})</label>
                    <input
                      value={d.wallet}
                      onChange={(e) =>
                        setUsdtDrafts({ ...usdtDrafts, [netId]: { ...d, wallet: e.target.value } })
                      }
                      disabled={!isSuperAdmin}
                      placeholder={code === 'TRC20' ? 'T...' : '0x...'}
                      className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Confirmations</label>
                    <input
                      type="number"
                      min={1}
                      value={d.confirmations}
                      onChange={(e) =>
                        setUsdtDrafts({ ...usdtDrafts, [netId]: { ...d, confirmations: e.target.value } })
                      }
                      disabled={!isSuperAdmin}
                      className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Min / Max (USD)</label>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        value={d.minUsd}
                        onChange={(e) =>
                          setUsdtDrafts({ ...usdtDrafts, [netId]: { ...d, minUsd: e.target.value } })
                        }
                        disabled={!isSuperAdmin}
                        className="w-1/2 rounded-lg border border-[#24385E] bg-[#060D1F] px-2 py-2 text-white"
                      />
                      <input
                        type="number"
                        value={d.maxUsd}
                        onChange={(e) =>
                          setUsdtDrafts({ ...usdtDrafts, [netId]: { ...d, maxUsd: e.target.value } })
                        }
                        disabled={!isSuperAdmin}
                        className="w-1/2 rounded-lg border border-[#24385E] bg-[#060D1F] px-2 py-2 text-white"
                      />
                    </div>
                  </div>
                </div>

                {isSuperAdmin && (
                  <div className="flex items-center justify-between pt-1">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-200">
                      <input
                        type="checkbox"
                        checked={d.isEnabled}
                        onChange={(e) =>
                          setUsdtDrafts({ ...usdtDrafts, [netId]: { ...d, isEnabled: e.target.checked } })
                        }
                      />
                      Enable USDT {code}
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveUsdtNetwork(netId)}
                      className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-[#060D1F] hover:bg-amber-300 disabled:opacity-50"
                    >
                      Save {code}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* SUBTAB: RULES */}
      {!loading && subTab === 'rules' && (
        <form onSubmit={handleSaveRules} className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Settings className="h-4 w-4 text-amber-400" /> Deposit Limits & Governance Rules
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Auto-credit is permanently disabled by Firestore security rules (<span className="font-mono text-amber-300">autoCreditEnabled == false</span>).
              </p>
            </div>
            <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-bold text-emerald-300">
              Manual Super Admin Verification Locked
            </span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Min Deposit (USD)</label>
              <input
                type="number"
                value={rulesDraft.minUsd}
                onChange={(e) => setRulesDraft({ ...rulesDraft, minUsd: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Max Deposit (USD)</label>
              <input
                type="number"
                value={rulesDraft.maxUsd}
                onChange={(e) => setRulesDraft({ ...rulesDraft, maxUsd: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Daily Limit (USD)</label>
              <input
                type="number"
                value={rulesDraft.dailyUsd}
                onChange={(e) => setRulesDraft({ ...rulesDraft, dailyUsd: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Monthly Limit (USD)</label>
              <input
                type="number"
                value={rulesDraft.monthlyUsd}
                onChange={(e) => setRulesDraft({ ...rulesDraft, monthlyUsd: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Suspicious Threshold (USD)</label>
              <input
                type="number"
                value={rulesDraft.suspiciousThresholdUsd}
                onChange={(e) => setRulesDraft({ ...rulesDraft, suspiciousThresholdUsd: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Additional Info Above (USD)</label>
              <input
                type="number"
                value={rulesDraft.additionalInfoAboveUsd}
                onChange={(e) => setRulesDraft({ ...rulesDraft, additionalInfoAboveUsd: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">BTC Confirmations Required</label>
              <input
                type="number"
                min={1}
                max={20}
                value={rulesDraft.btcConfirmations}
                onChange={(e) => setRulesDraft({ ...rulesDraft, btcConfirmations: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Request Expiry (Minutes)</label>
              <input
                type="number"
                min={15}
                value={rulesDraft.expiryMin}
                onChange={(e) => setRulesDraft({ ...rulesDraft, expiryMin: e.target.value })}
                disabled={!isSuperAdmin}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-3 text-xs">
            <input
              value={rulesDraft.bankNote}
              onChange={(e) => setRulesDraft({ ...rulesDraft, bankNote: e.target.value })}
              disabled={!isSuperAdmin}
              placeholder="Bank processing note"
              className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
            />
            <input
              value={rulesDraft.btcNote}
              onChange={(e) => setRulesDraft({ ...rulesDraft, btcNote: e.target.value })}
              disabled={!isSuperAdmin}
              placeholder="Bitcoin processing note"
              className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
            />
            <input
              value={rulesDraft.usdtNote}
              onChange={(e) => setRulesDraft({ ...rulesDraft, usdtNote: e.target.value })}
              disabled={!isSuperAdmin}
              placeholder="USDT processing note"
              className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
            />
          </div>

          {isSuperAdmin && (
            <div className="flex flex-wrap items-center gap-5 text-xs text-slate-200 pt-2">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={rulesDraft.requireReceipt}
                  onChange={(e) => setRulesDraft({ ...rulesDraft, requireReceipt: e.target.checked })}
                />
                Require Receipt Screenshot Upload
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={rulesDraft.requireTxRef}
                  onChange={(e) => setRulesDraft({ ...rulesDraft, requireTxRef: e.target.checked })}
                />
                Require Transaction Reference / TXID
              </label>
              <button
                type="submit"
                disabled={busy}
                className="ml-auto rounded-lg bg-amber-400 px-5 py-2 font-bold text-[#060D1F] hover:bg-amber-300 disabled:opacity-50"
              >
                Save Deposit Rules
              </button>
            </div>
          )}
        </form>
      )}

      {/* SUBTAB: ANALYTICS */}
      {!loading && subTab === 'analytics' && (
        <div className="grid md:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5">
            <div className="text-xs text-slate-400 flex items-center gap-2">
              <Landmark className="h-4 w-4 text-amber-400" /> Bank Transfer
            </div>
            <div className="text-xl font-bold text-white mt-2">
              {formatCurrency(overview.methodBreakdown.bank_transfer.verifiedVolumeUsd)}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              {overview.methodBreakdown.bank_transfer.verifiedCount} verified / {overview.methodBreakdown.bank_transfer.count} total
            </div>
          </div>
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5">
            <div className="text-xs text-slate-400 flex items-center gap-2">
              <Bitcoin className="h-4 w-4 text-amber-400" /> Bitcoin (BTC)
            </div>
            <div className="text-xl font-bold text-white mt-2">
              {formatCurrency(overview.methodBreakdown.bitcoin.verifiedVolumeUsd)}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              {overview.methodBreakdown.bitcoin.verifiedCount} verified / {overview.methodBreakdown.bitcoin.count} total
            </div>
          </div>
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5">
            <div className="text-xs text-slate-400 flex items-center gap-2">
              <Coins className="h-4 w-4 text-emerald-400" /> USDT (Tether)
            </div>
            <div className="text-xl font-bold text-white mt-2">
              {formatCurrency(overview.methodBreakdown.usdt.verifiedVolumeUsd)}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              TRC20: {overview.methodBreakdown.usdt.byNetwork.TRC20} · ERC20: {overview.methodBreakdown.usdt.byNetwork.ERC20} · BEP20: {overview.methodBreakdown.usdt.byNetwork.BEP20}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB: AUDIT */}
      {!loading && subTab === 'audit' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5">
            <h3 className="text-sm font-bold text-white mb-3 flex items-center gap-2">
              <Activity className="h-4 w-4 text-amber-400" /> Deposit Verification Audit Logs
            </h3>
            <div className="space-y-2 max-h-96 overflow-y-auto text-xs">
              {auditLogs.length === 0 ? (
                <div className="text-slate-400">No deposit audit entries recorded yet.</div>
              ) : (
                auditLogs.map((a) => (
                  <div key={a.id} className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-3">
                    <div className="flex justify-between font-semibold text-white">
                      <span>{a.action}</span>
                      <span className="text-slate-400 font-normal">{formatDateTime(a.createdAt)}</span>
                    </div>
                    <div className="text-slate-300 mt-1">{a.reason || '—'}</div>
                    <div className="text-[11px] text-slate-500 mt-1 font-mono">
                      Deposit: {a.depositId || '—'} · Actor: {a.actor}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5">
            <h3 className="text-sm font-bold text-white mb-3 flex items-center gap-2">
              <History className="h-4 w-4 text-sky-400" /> Configuration Change History
            </h3>
            <div className="space-y-2 max-h-96 overflow-y-auto text-xs">
              {configHistory.length === 0 ? (
                <div className="text-slate-400">No configuration history entries yet.</div>
              ) : (
                configHistory.map((h) => (
                  <div key={h.id} className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-3">
                    <div className="flex justify-between font-semibold text-white">
                      <span>{h.configType} · {h.configKey}</span>
                      <span className="text-slate-400 font-normal">{formatDateTime(h.createdAt)}</span>
                    </div>
                    <div className="text-slate-300 mt-1">{h.changeSummary}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* DEPOSIT INSPECTION MODAL */}
      {selectedDep && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[#24385E] bg-[#0B152C] p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                  Manual Verification Inspection
                </div>
                <h3 className="text-lg font-bold text-white font-mono">
                  {selectedDep.depositReference} · {formatCurrency(selectedDep.amountUsd)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDep(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs bg-[#060D1F] p-4 rounded-xl border border-[#1E3158]">
              <div><span className="text-slate-400">Customer:</span> <span className="text-white font-semibold">{selectedDep.customerName}</span></div>
              <div><span className="text-slate-400">Email:</span> <span className="text-white">{selectedDep.customerEmail}</span></div>
              <div><span className="text-slate-400">Method:</span> <span className="text-white uppercase">{selectedDep.paymentMethod}</span></div>
              <div><span className="text-slate-400">Network:</span> <span className="text-white">{selectedDep.networkCode || '—'}</span></div>
              <div className="sm:col-span-2"><span className="text-slate-400">TX Ref / Hash:</span> <span className="text-amber-300 font-mono break-all">{selectedDep.transactionRef}</span></div>
              {selectedDep.senderWalletAddress && (
                <div className="sm:col-span-2"><span className="text-slate-400">Sender Wallet:</span> <span className="text-slate-200 font-mono break-all">{selectedDep.senderWalletAddress}</span></div>
              )}
              {selectedDep.tokenContractAddress && (
                <div className="sm:col-span-2"><span className="text-slate-400">Token Contract:</span> <span className="text-emerald-300 font-mono">{selectedDep.tokenContractAddress}</span></div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => openReceiptPreview(selectedDep)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/20"
              >
                <Eye className="h-4 w-4" /> Open Payment Receipt ({selectedDep.receiptOriginalName})
              </button>
              <span className="text-xs font-semibold text-slate-300">
                Status: {selectedDep.status} ({selectedDep.lifecycleStatus})
              </span>
            </div>

            {isSuperAdmin && (
              <div className="space-y-3 border-t border-[#1E3158] pt-4">
                <textarea
                  rows={2}
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  placeholder="Enter audit note, additional info prompt, rejection reason, or reversal justification..."
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
                />
                <div className="flex flex-wrap gap-2">
                  {selectedDep.status === 'PENDING' && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDepositAction(selectedDep, 'APPROVE_AND_CREDIT')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-[#060D1F] hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Credit Ledger
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDepositAction(selectedDep, 'MARK_UNDER_REVIEW')}
                        className="rounded-lg border border-sky-400/40 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
                      >
                        Mark Under Review
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDepositAction(selectedDep, 'REQUEST_ADDITIONAL_INFO')}
                        className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                      >
                        Request Additional Info
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleDepositAction(
                            selectedDep,
                            selectedDep.flaggedSuspicious ? 'CLEAR_SUSPICIOUS' : 'FLAG_SUSPICIOUS'
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 px-3 py-2 text-xs text-amber-300 hover:bg-amber-500/10 disabled:opacity-50"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {selectedDep.flaggedSuspicious ? 'Clear Suspicious Flag' : 'Flag Suspicious'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDepositAction(selectedDep, 'REJECT')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject Deposit
                      </button>
                    </>
                  )}
                  {selectedDep.status === 'APPROVED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDepositAction(selectedDep, 'REVERSE_DEPOSIT')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/15 px-3.5 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Reverse Approved Deposit
                    </button>
                  )}
                </div>
              </div>
            )}

            {!isSuperAdmin && (
              <div className="text-xs text-amber-300 flex items-center gap-2 border-t border-[#1E3158] pt-3">
                <ShieldAlert className="h-4 w-4" /> Super Admin credentials required to approve, reject, or reverse deposits.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
