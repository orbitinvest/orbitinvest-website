import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowRight,
  Bitcoin,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  Eye,
  FileCheck2,
  History,
  Landmark,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  BankDepositAccount,
  CryptoDepositNetwork,
  DepositCenterCustomerPayload,
  DepositRecord,
  InvestmentPlan,
  PaymentMethod,
} from '../types';
import { formatCurrency, formatDateTime } from '../lib/api';
import { fetchCustomerDepositCenter, submitCustomerDeposit } from '../lib/firestoreFinancials';
import { CryptoNetworkCodePure } from '../lib/orbitMath';
import { getLocalizedPlanCopy, useI18n } from '../lib/i18n';
import { useCms } from '../lib/cmsContext';
import { dispatchLocalizedCustomerEmail } from '../lib/translationClient';

interface CustomerDepositCenterProps {
  firebaseUser: User;
  plans: InvestmentPlan[];
  paymentMethods: PaymentMethod[];
  bankAccounts: BankDepositAccount[];
  cryptoNetworks: CryptoDepositNetwork[];
  btcUsdPrice?: number | null;
  initialPayload?: DepositCenterCustomerPayload | null;
  queuedPlan?: { planCode: string; amount: number } | null;
  onClearQueuedPlan: () => void;
  onRefreshDashboard: () => Promise<void> | void;
  onViewReceipt: (dep: DepositRecord) => void;
}

type SelectedMethodType = 'bank_transfer' | 'bitcoin' | 'usdt';

const LIFECYCLE_LABELS: Record<string, { label: string; cls: string }> = {
  INITIATED: { label: 'Initiated', cls: 'text-sky-300 border-sky-500/40 bg-sky-500/10' },
  AWAITING_PAYMENT: { label: 'Awaiting Payment', cls: 'text-amber-300 border-amber-400/50 bg-amber-500/10' },
  PAYMENT_SUBMITTED: { label: 'Payment Submitted', cls: 'text-amber-300 border-amber-400/50 bg-amber-500/10' },
  PENDING_VERIFICATION: { label: 'Pending Verification', cls: 'text-amber-300 border-amber-400/50 bg-amber-500/10' },
  PENDING_BLOCKCHAIN_CONFIRMATION: {
    label: 'Pending Chain Confirmations',
    cls: 'text-amber-300 border-amber-400/50 bg-amber-500/10',
  },
  UNDER_REVIEW: { label: 'Under Compliance Review', cls: 'text-indigo-300 border-indigo-400/50 bg-indigo-500/10' },
  ADDITIONAL_INFO_REQUIRED: {
    label: 'Action Required: Info Needed',
    cls: 'text-orange-300 border-orange-400/60 bg-orange-500/15',
  },
  VERIFIED: { label: 'Verified (Pending Credit)', cls: 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10' },
  APPROVED: { label: 'Approved', cls: 'text-emerald-300 border-emerald-400/50 bg-emerald-500/15' },
  CREDITED: { label: 'Verified & Credited', cls: 'text-emerald-300 border-emerald-400/50 bg-emerald-500/15' },
  REJECTED: { label: 'Rejected', cls: 'text-red-300 border-red-500/50 bg-red-500/15' },
  EXPIRED: { label: 'Expired', cls: 'text-slate-300 border-slate-500/50 bg-slate-500/15' },
  FAILED: { label: 'Failed', cls: 'text-red-300 border-red-500/50 bg-red-500/15' },
  REVERSED: { label: 'Reversed', cls: 'text-rose-300 border-rose-500/50 bg-rose-500/15' },
};

function QrBox({ value, caption }: { value: string; caption: string }) {
  const [dataUrl, setDataUrl] = useState<string>('');
  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return;
    }
    QRCode.toDataURL(value, {
      width: 220,
      margin: 2,
      color: { dark: '#060D1F', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value]);

  if (!dataUrl) {
    return (
      <div className="w-40 h-40 rounded-lg border border-[#24385E] bg-[#060D1F] flex flex-col items-center justify-center text-slate-400 text-[11px]">
        <QrCode className="h-8 w-8 mb-1 opacity-60" />
        Generating QR
      </div>
    );
  }
  return (
    <div className="inline-flex flex-col items-center gap-2 p-3 rounded-xl bg-white border border-amber-400/60 shadow-lg">
      <img src={dataUrl} alt={caption} className="w-40 h-40 rounded" />
      <span className="text-[10px] font-mono font-bold text-[#060D1F] uppercase tracking-wide">{caption}</span>
    </div>
  );
}

export function CustomerDepositCenter({
  firebaseUser,
  plans,
  paymentMethods,
  bankAccounts,
  cryptoNetworks,
  btcUsdPrice,
  initialPayload,
  queuedPlan,
  onClearQueuedPlan,
  onRefreshDashboard,
  onViewReceipt,
}: CustomerDepositCenterProps) {
  const { language, t } = useI18n();
  const cms = useCms();
  const [payload, setPayload] = useState<DepositCenterCustomerPayload | null>(initialPayload ?? null);
  const [loadingPayload, setLoadingPayload] = useState(!initialPayload);

  const [selectedPlan, setSelectedPlan] = useState<string>(queuedPlan?.planCode || 'CASH');
  const [amountInput, setAmountInput] = useState<string>(queuedPlan?.amount ? String(queuedPlan.amount) : '500');
  const [selectedMethod, setSelectedMethod] = useState<SelectedMethodType>('bank_transfer');
  const [selectedBankId, setSelectedBankId] = useState<number | null>(null);
  const [selectedUsdtNetwork, setSelectedUsdtNetwork] = useState<'TRC20' | 'ERC20' | 'BEP20' | null>(null);

  const [transactionRef, setTransactionRef] = useState('');
  const [senderWallet, setSenderWallet] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pendingBanner, setPendingBanner] = useState<{
    depositRef: string;
    txRef: string;
    amount: number;
    planCode: string;
    methodLabel: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [activeDepositDetail, setActiveDepositDetail] = useState<DepositRecord | null>(null);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'PENDING' | 'CREDITED' | 'REJECTED'>('ALL');

  const loadCenter = async () => {
    setLoadingPayload(true);
    try {
      const res = await fetchCustomerDepositCenter({
        uid: firebaseUser.uid,
        paymentMethods,
        bankAccounts,
        cryptoNetworks,
        btcUsdPrice,
      });
      setPayload(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Deposit Center.');
    } finally {
      setLoadingPayload(false);
    }
  };

  useEffect(() => {
    if (initialPayload) {
      setPayload(initialPayload);
      setLoadingPayload(false);
    } else {
      void loadCenter();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPayload, firebaseUser.uid]);

  useEffect(() => {
    if (queuedPlan) {
      setSelectedPlan(queuedPlan.planCode);
      setAmountInput(String(queuedPlan.amount || 500));
    }
  }, [queuedPlan]);

  // Keep defaults synchronized with admin-enabled methods & networks
  useEffect(() => {
    if (!payload) return;
    const bankOk = payload.supportedMethods.bankTransfer.enabled;
    const btcOk = payload.supportedMethods.bitcoin.enabled;
    const usdtNets = payload.supportedMethods.usdt.networks;
    const usdtOk = payload.supportedMethods.usdt.enabled && usdtNets.length > 0;

    if (selectedMethod === 'bank_transfer' && !bankOk) {
      if (btcOk) setSelectedMethod('bitcoin');
      else if (usdtOk) setSelectedMethod('usdt');
    } else if (selectedMethod === 'bitcoin' && !btcOk) {
      if (bankOk) setSelectedMethod('bank_transfer');
      else if (usdtOk) setSelectedMethod('usdt');
    } else if (selectedMethod === 'usdt' && !usdtOk) {
      if (bankOk) setSelectedMethod('bank_transfer');
      else if (btcOk) setSelectedMethod('bitcoin');
    }

    if (payload.supportedMethods.bankTransfer.accounts.length > 0) {
      const stillExists = payload.supportedMethods.bankTransfer.accounts.some((a) => a.id === selectedBankId);
      if (!stillExists) {
        const def =
          payload.supportedMethods.bankTransfer.accounts.find((a) => a.is_default === 1) ||
          payload.supportedMethods.bankTransfer.accounts[0];
        setSelectedBankId(def.id);
      }
    }

    if (usdtNets.length > 0) {
      const stillValid = usdtNets.some((n) => n.network_code === selectedUsdtNetwork);
      if (!stillValid) {
        setSelectedUsdtNetwork(usdtNets[0].network_code as 'TRC20' | 'ERC20' | 'BEP20');
      }
    } else {
      setSelectedUsdtNetwork(null);
    }
  }, [payload, selectedBankId, selectedMethod, selectedUsdtNetwork]);

  const sortedPlans = useMemo(() => [...plans].sort((a, b) => a.sort_order - b.sort_order), [plans]);
  const activePlanObj = useMemo(
    () => plans.find((p) => p.code === selectedPlan) || null,
    [plans, selectedPlan]
  );

  const activeBankAccount: BankDepositAccount | null = useMemo(() => {
    if (!payload) return null;
    const list = payload.supportedMethods.bankTransfer.accounts;
    return list.find((a) => a.id === selectedBankId) || list[0] || null;
  }, [payload, selectedBankId]);

  const activeBtcNetwork: CryptoDepositNetwork | null = payload?.supportedMethods.bitcoin.network || null;

  const activeUsdtNetworkObj: CryptoDepositNetwork | null = useMemo(() => {
    if (!payload) return null;
    const nets = payload.supportedMethods.usdt.networks;
    return nets.find((n) => n.network_code === selectedUsdtNetwork) || nets[0] || null;
  }, [payload, selectedUsdtNetwork]);

  const numericUsd = Number(amountInput) || 0;
  const indicativeBtcAmount =
    payload?.indicativeRates?.btcUsd && payload.indicativeRates.btcUsd > 0 && numericUsd > 0
      ? Number((numericUsd / payload.indicativeRates.btcUsd).toFixed(8))
      : null;
  const indicativeUsdtAmount = numericUsd > 0 ? Number(numericUsd.toFixed(2)) : null;

  const activeMinMax = useMemo(() => {
    const rulesMin = (payload?.rules.min_deposit_cents || 10000) / 100;
    const rulesMax = (payload?.rules.max_deposit_cents || 100000000) / 100;
    let min = rulesMin;
    let max = rulesMax;

    if (activePlanObj) {
      min = Math.max(min, activePlanObj.min_amount);
      max = Math.min(max, activePlanObj.max_amount);
    }
    if (selectedMethod === 'bank_transfer' && activeBankAccount) {
      if (activeBankAccount.min_amount_cents) min = Math.max(min, activeBankAccount.min_amount_cents / 100);
      if (activeBankAccount.max_amount_cents) max = Math.min(max, activeBankAccount.max_amount_cents / 100);
    } else if (selectedMethod === 'bitcoin' && activeBtcNetwork) {
      if (activeBtcNetwork.min_amount) min = Math.max(min, activeBtcNetwork.min_amount);
      if (activeBtcNetwork.max_amount) max = Math.min(max, activeBtcNetwork.max_amount);
    } else if (selectedMethod === 'usdt' && activeUsdtNetworkObj) {
      if (activeUsdtNetworkObj.min_amount) min = Math.max(min, activeUsdtNetworkObj.min_amount);
      if (activeUsdtNetworkObj.max_amount) max = Math.min(max, activeUsdtNetworkObj.max_amount);
    }
    return { min, max: Math.max(min, max) };
  }, [payload, activePlanObj, selectedMethod, activeBankAccount, activeBtcNetwork, activeUsdtNetworkObj]);

  const bankEnabled = Boolean(payload?.supportedMethods.bankTransfer.enabled);
  const btcEnabled = Boolean(payload?.supportedMethods.bitcoin.enabled);
  const usdtEnabled = Boolean(
    payload?.supportedMethods.usdt.enabled && payload.supportedMethods.usdt.networks.length > 0
  );
  const enabledMethodCount = (bankEnabled ? 1 : 0) + (btcEnabled ? 1 : 0) + (usdtEnabled ? 1 : 0);
  const anyMethodEnabled = enabledMethodCount > 0;

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      // Fallback ignored safely
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setPendingBanner(null);
    if (!anyMethodEnabled) {
      setErrorMsg('No payment methods are currently enabled by administrator.');
      return;
    }
    if (!Number.isFinite(numericUsd) || numericUsd < activeMinMax.min || numericUsd > activeMinMax.max) {
      setErrorMsg(
        `Enter an amount between ${formatCurrency(activeMinMax.min)} and ${formatCurrency(activeMinMax.max)}.`
      );
      return;
    }
    if (!receiptFile) {
      setErrorMsg('Upload a screenshot or PDF receipt of your payment transfer (Max 540 KB).');
      return;
    }

    let networkCode: CryptoNetworkCodePure | null = null;
    let receivingTargetSnapshot = '';
    if (selectedMethod === 'bank_transfer') {
      if (!activeBankAccount) {
        setErrorMsg('No active institutional receiving bank account is selected.');
        return;
      }
      receivingTargetSnapshot = `${activeBankAccount.bank_name} | ${activeBankAccount.account_holder} | ${activeBankAccount.account_number} (${activeBankAccount.currency})`;
    } else if (selectedMethod === 'bitcoin') {
      if (!activeBtcNetwork?.receiving_wallet_address) {
        setErrorMsg('Bitcoin receiving wallet is not configured.');
        return;
      }
      networkCode = 'BTC_MAINNET';
      receivingTargetSnapshot = activeBtcNetwork.receiving_wallet_address;
    } else {
      if (!activeUsdtNetworkObj?.receiving_wallet_address) {
        setErrorMsg('Select a configured USDT network.');
        return;
      }
      networkCode = activeUsdtNetworkObj.network_code as CryptoNetworkCodePure;
      receivingTargetSnapshot = `${activeUsdtNetworkObj.network_code}: ${activeUsdtNetworkObj.receiving_wallet_address}`;
    }

    setSubmitting(true);
    try {
      const res = await submitCustomerDeposit({
        firebaseUser,
        planCode: selectedPlan,
        amountUsd: numericUsd,
        paymentMethod: selectedMethod,
        networkCode,
        transactionRef: transactionRef.trim(),
        senderWalletAddress: senderWallet.trim() || undefined,
        receivingTargetSnapshot,
        receiptFile,
      });
      setPendingBanner({
        depositRef: res.depositReference,
        txRef: transactionRef.trim(),
        amount: numericUsd,
        planCode: selectedPlan,
        methodLabel: networkCode ? `${selectedMethod.toUpperCase()} (${networkCode})` : 'Bank Transfer',
      });
      if (firebaseUser.email) {
        void dispatchLocalizedCustomerEmail({
          type: 'deposit_submitted',
          to: firebaseUser.email,
          recipientUid: firebaseUser.uid,
          language,
          recipientName: firebaseUser.displayName || undefined,
          amountFormatted: formatCurrency(numericUsd),
          reference: res.depositReference,
          statusLabel: 'Pending Verification',
        });
      }
      setTransactionRef('');
      setSenderWallet('');
      setReceiptFile(null);
      onClearQueuedPlan();
      await loadCenter();
      await onRefreshDashboard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit deposit proof.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredDeposits = useMemo(() => {
    const list = payload?.deposits || [];
    if (historyFilter === 'ALL') return list;
    if (historyFilter === 'CREDITED') {
      return list.filter((d) => d.status === 'APPROVED' || d.lifecycle_status === 'CREDITED');
    }
    if (historyFilter === 'REJECTED') {
      return list.filter((d) =>
        ['REJECTED', 'EXPIRED', 'FAILED', 'REVERSED'].includes(String(d.lifecycle_status || d.status))
      );
    }
    return list.filter((d) => d.status === 'PENDING');
  }, [payload, historyFilter]);

  return (
    <div className="space-y-8">
      {/* Branded Header */}
      <div className="rounded-xl border border-amber-500/35 bg-gradient-to-br from-[#0A1632] via-[#071024] to-[#060D1F] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div>
          <p data-cms-key="brand.company.name" className="text-[11px] font-mono uppercase tracking-[0.2em] text-amber-400">
            {cms.getText('brand.company.name', 'ORBITINVEST')} DEPOSIT CENTER
          </p>
          <h2 data-cms-key="customer.deposit.title" className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
            {cms.getText('customer.deposit.title', 'Fund Your Account. Invest With Confidence.')}
          </h2>
          <p data-cms-key="customer.deposit.subtitle" className="text-xs sm:text-sm text-slate-300 mt-1.5 max-w-2xl">
            {cms.getText(
              'customer.deposit.subtitle',
              'Every funding transfer follows strict Super Admin and custody verification. Balances are strictly credited only after actual bank settlement or verified on-chain confirmation.'
            )}
          </p>
        </div>

        {payload && (
          <div className="grid grid-cols-2 gap-3 shrink-0">
            <div className="rounded-lg border border-[#1E3158] bg-[#060D1F]/80 px-4 py-3">
              <p className="text-[10px] font-mono uppercase text-slate-400">24h Deposit Volume</p>
              <p className="font-mono tabular-nums text-sm font-bold text-white mt-0.5">
                {formatCurrency(payload.usageLimits.dailyUsedUsd)}
                {payload.usageLimits.dailyLimitUsd ? (
                  <span className="text-slate-400 font-normal">
                    {' '}
                    / {formatCurrency(payload.usageLimits.dailyLimitUsd)}
                  </span>
                ) : null}
              </p>
            </div>
            <div className="rounded-lg border border-[#1E3158] bg-[#060D1F]/80 px-4 py-3">
              <p className="text-[10px] font-mono uppercase text-slate-400">30d Deposit Volume</p>
              <p className="font-mono tabular-nums text-sm font-bold text-white mt-0.5">
                {formatCurrency(payload.usageLimits.monthlyUsedUsd)}
                {payload.usageLimits.monthlyLimitUsd ? (
                  <span className="text-slate-400 font-normal">
                    {' '}
                    / {formatCurrency(payload.usageLimits.monthlyLimitUsd)}
                  </span>
                ) : null}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Pending Submission Confirmation Banner */}
      {pendingBanner && (
        <div className="rounded-xl border border-amber-400/60 bg-amber-500/10 p-5 flex items-start gap-3">
          <Clock className="h-5 w-5 text-amber-300 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-display text-sm font-bold text-amber-300">Payment Status: PENDING</p>
            <p className="text-xs text-slate-200 leading-relaxed">
              Deposit <span className="font-mono font-bold text-white">{pendingBanner.depositRef}</span> for{' '}
              <strong>{formatCurrency(pendingBanner.amount)}</strong> ({pendingBanner.planCode} ·{' '}
              {pendingBanner.methodLabel}) using ref{' '}
              <span className="font-mono text-amber-300">{pendingBanner.txRef}</span> has been queued for
              administrator verification. Your balance will update automatically once verified.
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 rounded-xl bg-red-950/50 border border-red-500/40 text-xs text-red-200 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg('')} className="text-red-300 hover:text-white cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {loadingPayload && !payload ? (
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-8 text-center text-sm text-slate-400">
          Loading ORBITINVEST Deposit Center channels...
        </div>
      ) : (
        <div className="space-y-5">
          {payload && !anyMethodEnabled ? (
            <div className="rounded-xl border border-amber-400/45 bg-[#0B152C] p-8 text-center max-w-2xl mx-auto space-y-3">
              <div className="h-12 w-12 mx-auto rounded-full border border-amber-400/40 bg-amber-500/10 flex items-center justify-center">
                <AlertTriangle className="h-6 w-6 text-amber-300" />
              </div>
              <h3 className="font-display text-lg font-bold text-white">
                Deposits Temporarily Unavailable
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Deposits are temporarily unavailable at the moment. Please check back later once official
                ORBITINVEST payment channels are reopened.
              </p>
            </div>
          ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* LEFT: Deposit Initiation & Proof Form */}
          <form
            onSubmit={handleSubmitPayment}
            className="lg:col-span-7 rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-6"
          >
            {/* Step 1: Plan Selection */}
            <div>
              <label htmlFor="deposit-plan-select" className="block text-xs font-semibold text-amber-300 mb-2">
                {t('step1Plan')}
              </label>
              <select
                id="deposit-plan-select"
                value={selectedPlan}
                onChange={(e) => setSelectedPlan(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
              >
                <option value="CASH">
                  0. Verified Cash Reserve (CASH) — Deploy Across Tesla, SpaceX, Combined &amp; Strategies
                </option>
                {sortedPlans.map((p) => {
                  const copy = getLocalizedPlanCopy(p, language);
                  return (
                    <option key={p.code} value={p.code}>
                      {p.sort_order}. {copy.name} ({p.code}) — {formatCurrency(p.min_amount)} –{' '}
                      {formatCurrency(p.max_amount)}
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Step 2: USD Amount */}
            <div>
              <label htmlFor="deposit-amount" className="block text-xs font-semibold text-amber-300 mb-1.5">
                {t('step2Amount')}
              </label>
              <div className="relative">
                <span className="absolute start-3.5 top-1/2 -translate-y-1/2 font-mono text-sm text-slate-400">$</span>
                <input
                  id="deposit-amount"
                  type="number"
                  required
                  min={activeMinMax.min}
                  max={activeMinMax.max}
                  step="any"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full min-h-[44px] ps-8 pe-4 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono tabular-nums text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5 text-[11px] text-slate-400 font-mono">
                <span>
                  Allowed Range: {formatCurrency(activeMinMax.min)} – {formatCurrency(activeMinMax.max)}
                </span>
                {selectedMethod === 'bitcoin' && indicativeBtcAmount !== null && (
                  <span className="text-amber-300">
                    Indicative Quote: ≈ {indicativeBtcAmount.toFixed(8)} BTC (${payload?.indicativeRates.btcUsd?.toLocaleString()}/BTC)
                  </span>
                )}
                {selectedMethod === 'usdt' && indicativeUsdtAmount !== null && (
                  <span className="text-emerald-300">
                    Indicative Target: ≈ {indicativeUsdtAmount.toLocaleString()} USDT (1:1 USD peg)
                  </span>
                )}
              </div>
            </div>

            {/* Step 3: Payment Method (Only Super Admin Enabled Channels Rendered) */}
            <div>
              <label className="block text-xs font-semibold text-amber-300 mb-2">{t('step3Method')}</label>
              <div
                className={`grid grid-cols-1 gap-3 ${
                  enabledMethodCount === 2
                    ? 'sm:grid-cols-2'
                    : enabledMethodCount >= 3
                      ? 'sm:grid-cols-3'
                      : ''
                }`}
              >
                {/* Method 1: Bank Transfer (rendered only when enabled by Super Admin) */}
                {bankEnabled && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod('bank_transfer')}
                    className={`min-h-[82px] text-start p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      selectedMethod === 'bank_transfer'
                        ? 'border-amber-400 bg-[#101E3A]'
                        : 'border-[#1E3158] bg-[#081125] hover:border-[#2E487D]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Landmark className="h-4 w-4 text-amber-400" />
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border border-amber-400/35 text-amber-300">
                        ACTIVE
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-white mt-2">Bank Transfer</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {payload?.supportedMethods.bankTransfer.accounts.length || 0} receiving account(s)
                    </p>
                  </button>
                )}

                {/* Method 2: Bitcoin (BTC) (rendered only when enabled by Super Admin) */}
                {btcEnabled && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod('bitcoin')}
                    className={`min-h-[82px] text-start p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      selectedMethod === 'bitcoin'
                        ? 'border-amber-400 bg-[#101E3A]'
                        : 'border-[#1E3158] bg-[#081125] hover:border-[#2E487D]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Bitcoin className="h-4 w-4 text-amber-400" />
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border border-amber-400/35 text-amber-300">
                        BTC
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-white mt-2">Bitcoin (BTC)</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {activeBtcNetwork
                        ? `${activeBtcNetwork.confirmations_required} confirmations`
                        : 'Bitcoin Mainnet'}
                    </p>
                  </button>
                )}

                {/* Method 3: USDT (Tether) (rendered only when enabled by Super Admin) */}
                {usdtEnabled && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod('usdt')}
                    className={`min-h-[82px] text-start p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      selectedMethod === 'usdt'
                        ? 'border-amber-400 bg-[#101E3A]'
                        : 'border-[#1E3158] bg-[#081125] hover:border-[#2E487D]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Coins className="h-4 w-4 text-emerald-400" />
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border border-emerald-400/35 text-emerald-300">
                        {payload?.supportedMethods.usdt.networks.length || 0} NET
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-white mt-2">USDT (Tether)</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {payload?.supportedMethods.usdt.networks.map((n) => n.network_code).join(' · ')}
                    </p>
                  </button>
                )}
              </div>
            </div>

            {/* Sub-selector for Bank Account or USDT Network */}
            {selectedMethod === 'bank_transfer' &&
              payload &&
              payload.supportedMethods.bankTransfer.accounts.length > 1 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Select Institutional Receiving Bank Account
                  </label>
                  <select
                    value={activeBankAccount?.id || ''}
                    onChange={(e) => setSelectedBankId(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-xs text-white"
                  >
                    {payload.supportedMethods.bankTransfer.accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.label} — {acc.bank_name} ({acc.currency}) {acc.is_default ? '[Default]' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

            {selectedMethod === 'usdt' && payload && payload.supportedMethods.usdt.networks.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-emerald-300 mb-2">
                  Select Verified USDT Transfer Network (Only Configured Active Networks Shown)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {payload.supportedMethods.usdt.networks.map((net) => (
                    <button
                      key={net.id}
                      type="button"
                      onClick={() => setSelectedUsdtNetwork(net.network_code as 'TRC20' | 'ERC20' | 'BEP20')}
                      className={`min-h-[56px] p-3 rounded-lg border text-start cursor-pointer ${
                        activeUsdtNetworkObj?.network_code === net.network_code
                          ? 'border-emerald-400 bg-emerald-500/10'
                          : 'border-[#1E3158] bg-[#060D1F] hover:border-emerald-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-white">{net.network_code}</span>
                        <span className="text-[10px] font-mono text-emerald-300">
                          {net.confirmations_required} confs
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5 truncate">{net.display_name}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Payment Proof Fields */}
            <div className="pt-4 border-t border-[#1E3158] space-y-4">
              <div>
                <label htmlFor="tx-ref" className="block text-xs font-semibold text-amber-300 mb-1.5">
                  {selectedMethod === 'bank_transfer'
                    ? t('step7Reference')
                    : `Enter ${selectedMethod === 'bitcoin' ? 'Bitcoin (BTC)' : `USDT (${activeUsdtNetworkObj?.network_code || 'Network'})`} Transaction Hash (TXID)`}
                </label>
                <input
                  id="tx-ref"
                  type="text"
                  required
                  value={transactionRef}
                  onChange={(e) => setTransactionRef(e.target.value)}
                  placeholder={
                    selectedMethod === 'bank_transfer'
                      ? t('txRefBankPlaceholder')
                      : selectedMethod === 'usdt' && activeUsdtNetworkObj?.network_code !== 'TRC20'
                        ? '0x... (64-character hex transaction hash)'
                        : '64-character blockchain transaction hash (TXID)'
                  }
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>

              {selectedMethod !== 'bank_transfer' && (
                <div>
                  <label htmlFor="sender-wallet" className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Sender Wallet Address (Optional Compliance Aid)
                  </label>
                  <input
                    id="sender-wallet"
                    type="text"
                    value={senderWallet}
                    onChange={(e) => setSenderWallet(e.target.value)}
                    placeholder="Address you sent funds from (never enter private keys or seed phrases)"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-xs text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-amber-300 mb-1.5">
                  {t('step6Receipt')}
                </label>
                <label className="flex flex-col items-center justify-center border border-dashed border-[#2A4273] rounded-lg p-5 bg-[#081125] hover:bg-[#0D1A36] transition-colors cursor-pointer min-h-[84px]">
                  <Upload className="h-5 w-5 text-amber-400 mb-1.5" />
                  <span className="text-xs font-medium text-white">
                    {receiptFile ? receiptFile.name : t('chooseReceiptLabel')}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-0.5">PNG, JPEG, WEBP or PDF (Max 540 KB)</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !anyMethodEnabled}
              className="w-full min-h-[48px] py-3 px-5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-50 text-[#060D1F] text-sm font-bold cursor-pointer"
            >
              {submitting ? t('submittingPayment') : t('step8Submit')}
            </button>
          </form>

          {/* RIGHT: Verified Receiving Instructions, QR Code & Warnings */}
          <div className="lg:col-span-5 space-y-5">
            {selectedMethod === 'bank_transfer' && bankEnabled && activeBankAccount && (
              <div className="rounded-xl border border-amber-500/35 bg-[#081125] p-6 space-y-5">
                <div>
                  <p className="text-xs font-semibold text-amber-400 mb-1">{t('step45Instructions')}</p>
                  <h3 className="font-display text-lg font-bold text-white">{activeBankAccount.label}</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {activeBankAccount.bank_country} · {activeBankAccount.account_type}
                  </p>
                </div>

                <dl className="space-y-3 text-xs border-y border-[#1E3158] py-4">
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">{t('bankNameLabel')}</dt>
                    <dd className="font-semibold text-white text-end">{activeBankAccount.bank_name}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">{t('accountHolderField')}</dt>
                    <dd className="font-semibold text-white text-end">{activeBankAccount.account_holder}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">{t('accountNumberLabel')}</dt>
                    <dd className="font-mono tabular-nums font-semibold text-amber-300 text-end">
                      {activeBankAccount.account_number}
                    </dd>
                  </div>
                  {activeBankAccount.routing_or_swift && (
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-400">Routing / SWIFT / IBAN</dt>
                      <dd className="font-mono font-semibold text-white text-end">
                        {activeBankAccount.routing_or_swift}
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">{t('currencyLabel')}</dt>
                    <dd className="font-mono font-semibold text-white text-end">{activeBankAccount.currency}</dd>
                  </div>
                  {activeBankAccount.processing_time_label && (
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-400">Estimated Clearing</dt>
                      <dd className="font-semibold text-slate-200 text-end">
                        {activeBankAccount.processing_time_label}
                      </dd>
                    </div>
                  )}
                </dl>

                <p className="text-xs text-slate-300 leading-relaxed">{activeBankAccount.instructions}</p>

                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      'bank',
                      `Bank: ${activeBankAccount.bank_name}\nAccount Holder: ${activeBankAccount.account_holder}\nAccount Number: ${activeBankAccount.account_number}${
                        activeBankAccount.routing_or_swift ? `\nSWIFT/Routing: ${activeBankAccount.routing_or_swift}` : ''
                      }\nCurrency: ${activeBankAccount.currency}`
                    )
                  }
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#060D1F] text-xs font-bold tracking-wide cursor-pointer"
                >
                  {copiedKey === 'bank' ? (
                    <>
                      <Check className="h-4 w-4" />
                      {t('copiedAccountDetails')}
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      COPY ACCOUNT DETAILS
                    </>
                  )}
                </button>
              </div>
            )}

            {selectedMethod === 'bitcoin' && btcEnabled && activeBtcNetwork?.receiving_wallet_address && (
              <div className="rounded-xl border border-amber-500/40 bg-[#081125] p-6 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-amber-400 mb-1">Bitcoin Settlement Target</p>
                    <h3 className="font-display text-lg font-bold text-white">{activeBtcNetwork.display_name}</h3>
                  </div>
                  <span className="text-[11px] font-mono px-2 py-1 rounded border border-amber-400/40 text-amber-300">
                    BTC_MAINNET
                  </span>
                </div>

                <div className="rounded-lg border border-red-500/40 bg-red-950/35 p-3 text-xs text-red-200 flex items-start gap-2">
                  <ShieldAlert className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{activeBtcNetwork.warning_message}</span>
                </div>

                <div className="flex justify-center py-1">
                  <QrBox
                    value={
                      indicativeBtcAmount
                        ? `bitcoin:${activeBtcNetwork.receiving_wallet_address}?amount=${indicativeBtcAmount}`
                        : activeBtcNetwork.receiving_wallet_address
                    }
                    caption="BTC MAINNET DEPOSIT QR"
                  />
                </div>

                <div className="space-y-2 text-xs">
                  <p className="text-slate-400">Official Bitcoin Receiving Address</p>
                  <p className="font-mono text-xs break-all font-semibold text-amber-300 bg-[#060D1F] border border-[#1E3158] rounded-lg px-3 py-2.5">
                    {activeBtcNetwork.receiving_wallet_address}
                  </p>
                </div>

                <dl className="space-y-2 text-xs border-y border-[#1E3158] py-3">
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">Required Confirmations</dt>
                    <dd className="font-mono font-semibold text-white">
                      {activeBtcNetwork.confirmations_required} block confirmations
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">Expected Settlement</dt>
                    <dd className="font-semibold text-slate-200">{activeBtcNetwork.expected_processing_time}</dd>
                  </div>
                  {indicativeBtcAmount && (
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-400">Indicative BTC Estimate</dt>
                      <dd className="font-mono font-bold text-amber-300">≈ {indicativeBtcAmount} BTC</dd>
                    </div>
                  )}
                </dl>

                <p className="text-xs text-slate-300 leading-relaxed">{activeBtcNetwork.instructions}</p>

                <button
                  type="button"
                  onClick={() => handleCopy('btc', activeBtcNetwork.receiving_wallet_address || '')}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#060D1F] text-xs font-bold tracking-wide cursor-pointer"
                >
                  {copiedKey === 'btc' ? (
                    <>
                      <Check className="h-4 w-4" />
                      COPIED BITCOIN ADDRESS
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      COPY BITCOIN WALLET ADDRESS
                    </>
                  )}
                </button>
              </div>
            )}

            {selectedMethod === 'usdt' && usdtEnabled && activeUsdtNetworkObj?.receiving_wallet_address && (
              <div className="rounded-xl border border-emerald-500/40 bg-[#081125] p-6 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-emerald-400 mb-1">USDT (Tether) Settlement Target</p>
                    <h3 className="font-display text-lg font-bold text-white">{activeUsdtNetworkObj.display_name}</h3>
                  </div>
                  <span className="text-[11px] font-mono px-2 py-1 rounded border border-emerald-400/40 text-emerald-300">
                    {activeUsdtNetworkObj.network_code}
                  </span>
                </div>

                <div className="rounded-lg border border-red-500/40 bg-red-950/35 p-3 text-xs text-red-200 flex items-start gap-2">
                  <ShieldAlert className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{activeUsdtNetworkObj.warning_message}</span>
                </div>

                <div className="flex justify-center py-1">
                  <QrBox
                    value={activeUsdtNetworkObj.receiving_wallet_address}
                    caption={`USDT ${activeUsdtNetworkObj.network_code} QR`}
                  />
                </div>

                <div className="space-y-2 text-xs">
                  <p className="text-slate-400">
                    Receiving Wallet Address ({activeUsdtNetworkObj.network_code})
                  </p>
                  <p className="font-mono text-xs break-all font-semibold text-emerald-300 bg-[#060D1F] border border-[#1E3158] rounded-lg px-3 py-2.5">
                    {activeUsdtNetworkObj.receiving_wallet_address}
                  </p>
                </div>

                {activeUsdtNetworkObj.token_contract_address && (
                  <div className="space-y-1 text-xs">
                    <p className="text-slate-400 flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                      Verified USDT Token Contract ({activeUsdtNetworkObj.network_code})
                    </p>
                    <p className="font-mono text-[11px] break-all text-slate-200 bg-[#060D1F] border border-[#1E3158] rounded-lg px-3 py-2">
                      {activeUsdtNetworkObj.token_contract_address}
                    </p>
                  </div>
                )}

                <dl className="space-y-2 text-xs border-y border-[#1E3158] py-3">
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">Required Confirmations</dt>
                    <dd className="font-mono font-semibold text-white">
                      {activeUsdtNetworkObj.confirmations_required} confirmations
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">Processing Window</dt>
                    <dd className="font-semibold text-slate-200">{activeUsdtNetworkObj.expected_processing_time}</dd>
                  </div>
                </dl>

                <p className="text-xs text-slate-300 leading-relaxed">{activeUsdtNetworkObj.instructions}</p>

                <button
                  type="button"
                  onClick={() => handleCopy('usdt', activeUsdtNetworkObj.receiving_wallet_address || '')}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#060D1F] text-xs font-bold tracking-wide cursor-pointer"
                >
                  {copiedKey === 'usdt' ? (
                    <>
                      <Check className="h-4 w-4" />
                      COPIED USDT ({activeUsdtNetworkObj.network_code}) ADDRESS
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      COPY USDT ({activeUsdtNetworkObj.network_code}) ADDRESS
                    </>
                  )}
                </button>
              </div>
            )}

            <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 text-xs text-slate-300 space-y-2">
              <p className="font-semibold text-white">{t('strictVerificationTitle')}</p>
              <p className="leading-relaxed text-slate-400">
                {t('strictVerificationBody')}
              </p>
            </div>
          </div>
        </div>
          )}
        </div>
      )}

      {/* Deposit History & Lifecycle Tracking */}
      <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1E3158] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-white">{t('yourDepositsTitle')}</h3>
            <p className="text-xs text-slate-400">
              Track lifecycle verification states, respond to additional info requests, and inspect receipts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', 'PENDING', 'CREDITED', 'REJECTED'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setHistoryFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  historyFilter === f
                    ? 'bg-amber-500 text-[#060D1F]'
                    : 'border border-[#24385E] text-slate-300 hover:border-amber-400'
                }`}
              >
                {f}
              </button>
            ))}
            <button
              type="button"
              onClick={loadCenter}
              className="p-2 rounded-lg border border-[#24385E] text-slate-300 hover:border-amber-400 cursor-pointer"
              title="Refresh Deposit History"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {filteredDeposits.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">{t('noDepositsYet')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E3158] bg-[#060D1F] text-slate-400">
                  <th className="py-3 px-4 font-semibold text-start">Deposit Ref / Date</th>
                  <th className="py-3 px-4 font-semibold text-start">Plan</th>
                  <th className="py-3 px-4 font-semibold text-start">Method / Network</th>
                  <th className="py-3 px-4 font-semibold text-start">Payment TXID / Ref</th>
                  <th className="py-3 px-4 font-semibold text-start">Lifecycle Status</th>
                  <th className="py-3 px-4 font-semibold text-end">Amount</th>
                  <th className="py-3 px-4 font-semibold text-end">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#162647]">
                {filteredDeposits.map((dep) => {
                  const lc = dep.lifecycle_status || dep.status;
                  const badge = LIFECYCLE_LABELS[lc] || {
                    label: lc,
                    cls: 'text-slate-300 border-slate-500/40 bg-slate-500/10',
                  };
                  return (
                    <tr key={dep.id} className="hover:bg-[#0E1B38]">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="font-mono font-bold text-white">{dep.deposit_reference || `DEP-${dep.id}`}</p>
                        <p className="text-[11px] text-slate-400">{formatDateTime(dep.created_at)}</p>
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold text-amber-300">{dep.plan_code}</td>
                      <td className="py-3 px-4 text-slate-200">
                        <span className="capitalize font-medium">{dep.payment_method.replace('_', ' ')}</span>
                        {dep.network_code && (
                          <span className="block text-[10px] font-mono text-slate-400">{dep.network_code}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-200 max-w-[180px] truncate" title={dep.transaction_ref}>
                        {dep.transaction_ref}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {dep.rejection_reason && (
                          <p className="text-[11px] text-red-300 mt-1 max-w-xs">{dep.rejection_reason}</p>
                        )}
                        {dep.lifecycle_status === 'ADDITIONAL_INFO_REQUIRED' && dep.additional_info_request && (
                          <p className="text-[11px] text-orange-300 mt-1 max-w-xs">
                            Requested: {dep.additional_info_request}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums font-bold text-white">
                        {formatCurrency(dep.amount)}
                      </td>
                      <td className="py-3 px-4 text-end whitespace-nowrap space-x-2">
                        {dep.status === 'REJECTED' && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPlan(dep.plan_code || 'CASH');
                              setAmountInput(String(dep.amount || 500));
                              setSelectedMethod(
                                (dep.payment_method === 'bitcoin' || dep.payment_method === 'usdt'
                                  ? dep.payment_method
                                  : 'bank_transfer') as SelectedMethodType
                              );
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-amber-500 text-[#060D1F] font-bold cursor-pointer"
                          >
                            Resubmit Payment
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveDepositDetail(dep)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#24385E] text-slate-200 hover:border-amber-400 cursor-pointer"
                        >
                          <History className="h-3.5 w-3.5" />
                          Details
                        </button>
                        {dep.receipt_original_name && dep.receipt_original_name !== 'No Receipt Attached' && (
                          <button
                            type="button"
                            onClick={() => onViewReceipt(dep)}
                            className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Receipt
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Deposit Detail / Timeline / Additional Info Modal */}
      {activeDepositDetail && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-xl border border-[#24385E] bg-[#0B152C] overflow-hidden shadow-2xl max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 bg-[#081125] border-b border-[#1E3158] flex items-center justify-between">
              <div>
                <h4 className="font-display text-base font-bold text-white">
                  Deposit Audit &amp; Timeline —{' '}
                  <span className="font-mono text-amber-300">
                    {activeDepositDetail.deposit_reference || `DEP-${activeDepositDetail.id}`}
                  </span>
                </h4>
                <p className="text-xs text-slate-400">
                  {formatCurrency(activeDepositDetail.amount)} · {activeDepositDetail.plan_code} ·{' '}
                  {activeDepositDetail.network_display_name || activeDepositDetail.payment_method}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveDepositDetail(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#060D1F] border border-[#1E3158] rounded-lg p-4">
                <div>
                  <span className="text-slate-400 block">Transaction Ref / TXID</span>
                  <span className="font-mono text-white break-all">{activeDepositDetail.transaction_ref}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Status</span>
                  <span className="font-semibold text-amber-300">
                    {activeDepositDetail.lifecycle_status || activeDepositDetail.status}
                  </span>
                </div>
                {activeDepositDetail.sender_wallet_address && (
                  <div className="sm:col-span-2">
                    <span className="text-slate-400 block">Sender Wallet</span>
                    <span className="font-mono text-slate-200 break-all">
                      {activeDepositDetail.sender_wallet_address}
                    </span>
                  </div>
                )}
                {activeDepositDetail.rejection_reason && (
                  <div className="sm:col-span-2 text-red-300 bg-red-950/30 border border-red-500/30 rounded p-2.5 space-y-2">
                    <p>
                      <strong>Rejection Reason:</strong> {activeDepositDetail.rejection_reason}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlan(activeDepositDetail.plan_code || 'CASH');
                        setAmountInput(String(activeDepositDetail.amount || 500));
                        setActiveDepositDetail(null);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="px-3 py-1.5 rounded bg-amber-500 text-[#060D1F] font-bold cursor-pointer"
                    >
                      Submit Another Payment
                    </button>
                  </div>
                )}
              </div>

              <div>
                <h5 className="font-semibold text-white mb-2">Verification Lifecycle Timeline</h5>
                <div className="space-y-2">
                  {(activeDepositDetail.statusHistory || []).length === 0 ? (
                    <p className="text-slate-400">Submitted at {formatDateTime(activeDepositDetail.created_at)}</p>
                  ) : (
                    (activeDepositDetail.statusHistory || []).map((h) => (
                      <div
                        key={h.id}
                        className="flex items-start justify-between gap-3 p-2.5 rounded-lg border border-[#1E3158] bg-[#060D1F]"
                      >
                        <div>
                          <p className="font-semibold text-amber-300">{h.new_status}</p>
                          {h.comment && <p className="text-slate-300 mt-0.5">{h.comment}</p>}
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            Actor: {h.actor} ({h.actor_role})
                          </p>
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {formatDateTime(h.created_at)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
