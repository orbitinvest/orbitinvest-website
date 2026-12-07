import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Download,
  FileCheck2,
  History,
  Lock,
  Percent,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { WithdrawalMethodType, WithdrawalStatus } from '../types';
import { formatCurrency, formatDateTime } from '../lib/api';
import { db } from '../lib/firebase';
import {
  superAdminSaveWithdrawalEligibilityRules,
  superAdminSaveWithdrawalFeeConfig,
  superAdminSetCustomerWithdrawalAccess,
  superAdminUpdateWithdrawalStatus,
} from '../lib/firestoreAdmin';
import {
  readQueryFresh,
  resolveInvestmentMaturityIso,
  timestampToIso,
} from '../lib/firestoreFinancials';
import { centsToDollars, dollarsToCents } from '../lib/orbitMath';
import {
  evaluateCustomerWithdrawalAccessGate,
  WithdrawalAccessGateStatus,
} from '../lib/withdrawalGovernance';

interface AdminWithdrawalPanelProps {
  adminUid: string;
  isSuperAdmin: boolean;
  onRefreshOverview: () => Promise<void> | void;
  onNotifyOk: (msg: string) => void;
  onNotifyErr: (msg: string) => void;
}

type WdrAdminSubTab = 'requests' | 'analytics' | 'fees' | 'eligibility' | 'history' | 'audit';

interface FirestoreWithdrawalRow {
  docId: string;
  reference: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerStatus: string;
  eligibleCompletedInvestmentId: string | null;
  methodType: WithdrawalMethodType;
  destinationSummary: string;
  grossAmountCents: number;
  serviceFeeCents: number;
  netPayoutCents: number;
  feePaymentMode: 'deduct_from_payout' | 'separate_payment';
  feePaymentStatus: string;
  status: WithdrawalStatus | string;
  payoutReference: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

interface FeeConfigDoc {
  docId: string;
  versionNumber: number;
  name: string;
  isActive: boolean;
  serviceFeePercentBps: number;
  flatFeeCents: number;
  minFeeCents: number;
  maxFeeCents: number;
  deductFromPayoutAllowed: boolean;
  separatePaymentAllowed: boolean;
  bankTransferAllowed: boolean;
  bitcoinAllowed: boolean;
  createdAt: string;
}

interface EligibilityRulesDoc {
  minWithdrawalCents: number;
  maxPerTxCents: number;
  maxDailyCents: number;
  maxMonthlyCents: number;
  maxDailyCount: number;
  coolOffMinutes: number;
  holdingMaturityDays: number;
  requireEmailVerified: boolean;
  allowUnrealizedProfit: boolean;
  updatedAt: string;
}

interface CustomerLedgerSummary {
  uid: string;
  fullName: string;
  email: string;
  withdrawalAccessApproved: boolean;
  withdrawalAccessUpdatedAt: string | null;
  withdrawalAccessUpdatedBy: string | null;
  gateStatus: WithdrawalAccessGateStatus;
  nextMaturityAt: string | null;
  eligibilityReason: string;
  availableCents: number;
  totalDepositedCents: number;
  totalWithdrawnCents: number;
  completedInvestmentsCount: number;
  maturedInvestmentsCount: number;
  activeInvestmentsCount: number;
  totalRequests: number;
}

interface WithdrawalAuditDoc {
  id: string;
  withdrawalRequestId: string | null;
  actor: string;
  actorRole: string;
  action: string;
  previousStatus: string | null;
  newStatus: string | null;
  reason: string | null;
  createdAt: string;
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

export function AdminWithdrawalPanel({
  adminUid,
  isSuperAdmin,
  onRefreshOverview,
  onNotifyOk,
  onNotifyErr,
}: AdminWithdrawalPanelProps) {
  const [subTab, setSubTab] = useState<WdrAdminSubTab>('requests');
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);

  const [requests, setRequests] = useState<FirestoreWithdrawalRow[]>([]);
  const [feeConfigs, setFeeConfigs] = useState<FeeConfigDoc[]>([]);
  const [eligibilityRules, setEligibilityRules] = useState<EligibilityRulesDoc>({
    minWithdrawalCents: 5000,
    maxPerTxCents: 100000000,
    maxDailyCents: 10000000,
    maxMonthlyCents: 50000000,
    maxDailyCount: 5,
    coolOffMinutes: 0,
    holdingMaturityDays: 0,
    requireEmailVerified: true,
    allowUnrealizedProfit: false,
    updatedAt: '',
  });
  const [auditLogs, setAuditLogs] = useState<WithdrawalAuditDoc[]>([]);
  const [customerLedgers, setCustomerLedgers] = useState<CustomerLedgerSummary[]>([]);
  const [companyName, setCompanyName] = useState('ORBITINVEST');

  // Filters
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [historySearch, setHistorySearch] = useState('');

  // Drawer & receipt modal
  const [selectedReq, setSelectedReq] = useState<FirestoreWithdrawalRow | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [payoutRef, setPayoutRef] = useState('');
  const [receiptReq, setReceiptReq] = useState<FirestoreWithdrawalRow | null>(null);

  // Fee config editor state
  const [feeName, setFeeName] = useState('Standard Treasury Fee Schedule');
  const [feePercent, setFeePercent] = useState('2.00');
  const [flatFeeUsd, setFlatFeeUsd] = useState('0');
  const [minFeeUsd, setMinFeeUsd] = useState('0');
  const [maxFeeUsd, setMaxFeeUsd] = useState('5000');
  const [deductAllowed, setDeductAllowed] = useState(true);
  const [separateAllowed, setSeparateAllowed] = useState(true);
  const [bankAllowed, setBankAllowed] = useState(true);
  const [btcAllowed, setBtcAllowed] = useState(true);
  const [previewSampleUsd, setPreviewSampleUsd] = useState('1000');

  // Eligibility rules editor state
  const [ruleMinUsd, setRuleMinUsd] = useState('50');
  const [ruleMaxPerTxUsd, setRuleMaxPerTxUsd] = useState('1000000');
  const [ruleDailyUsd, setRuleDailyUsd] = useState('100000');
  const [ruleMonthlyUsd, setRuleMonthlyUsd] = useState('500000');
  const [ruleDailyCount, setRuleDailyCount] = useState('5');
  const [ruleCoolOffMin, setRuleCoolOffMin] = useState('0');
  const [ruleMaturityDays, setRuleMaturityDays] = useState('0');
  const [ruleRequireEmail, setRuleRequireEmail] = useState(true);
  const [ruleAllowUnrealized, setRuleAllowUnrealized] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [reqSnap, feeSnap, ruleSnap, auditSnap, usersSnap, cashSnap, invSnap, settingsSnap] =
        await Promise.all([
          readQueryFresh(collection(db, 'withdrawalRequests')),
          getDocs(collection(db, 'withdrawalFeeConfigs')).catch(() => null),
          getDoc(doc(db, 'withdrawalEligibilityRules', 'default')).catch(() => null),
          getDocs(collection(db, 'withdrawalAuditLogs')).catch(() => null),
          readQueryFresh(collection(db, 'users')).catch(() => null),
          getDocs(collection(db, 'customerCashAccounts')).catch(() => null),
          readQueryFresh(collection(db, 'investments')).catch(() => null),
          getDoc(doc(db, 'platformSettings', 'default')).catch(() => null),
        ]);

      if (settingsSnap?.exists()) {
        setCompanyName(String(settingsSnap.data().companyName || 'ORBITINVEST'));
      }

      const userMap = new Map<
        string,
        {
          fullName: string;
          email: string;
          status: string;
          withdrawalAccessApproved: boolean;
          withdrawalAccessUpdatedAt: string | null;
          withdrawalAccessUpdatedBy: string | null;
        }
      >();
      (usersSnap?.docs || []).forEach((u) => {
        const d = u.data();
        const updatedAt = d.withdrawalAccessUpdatedAt ? timestampToIso(d.withdrawalAccessUpdatedAt) : null;
        const updatedBy =
          typeof d.withdrawalAccessUpdatedBy === 'string' && d.withdrawalAccessUpdatedBy.trim()
            ? d.withdrawalAccessUpdatedBy.trim()
            : null;
        userMap.set(u.id, {
          fullName: String(d.fullName || 'Investor'),
          email: String(d.email || ''),
          status: String(d.status || 'active'),
          withdrawalAccessApproved: d.withdrawalAccessApproved === true,
          withdrawalAccessUpdatedAt: updatedAt,
          withdrawalAccessUpdatedBy: updatedBy,
        });
      });

      const cashMap = new Map<string, Record<string, unknown>>();
      (cashSnap?.docs || []).forEach((c) => cashMap.set(c.id, c.data()));

      const reqList: FirestoreWithdrawalRow[] = reqSnap.docs
        .map((d) => {
          const x = d.data();
          const u = userMap.get(String(x.userId || ''));
          return {
            docId: d.id,
            reference: String(x.reference || d.id),
            userId: String(x.userId || ''),
            customerName: u?.fullName || String(x.userId || 'Investor'),
            customerEmail: u?.email || '',
            customerStatus: u?.status || 'active',
            eligibleCompletedInvestmentId:
              typeof x.eligibleCompletedInvestmentId === 'string'
                ? x.eligibleCompletedInvestmentId
                : null,
            methodType: (x.methodType === 'bitcoin' ? 'bitcoin' : 'bank_transfer') as WithdrawalMethodType,
            destinationSummary: String(x.destinationSummary || ''),
            grossAmountCents: Number(x.grossAmountCents || 0),
            serviceFeeCents: Number(x.serviceFeeCents || 0),
            netPayoutCents: Number(x.netPayoutCents || 0),
            feePaymentMode: (x.feePaymentMode === 'separate_payment'
              ? 'separate_payment'
              : 'deduct_from_payout') as 'deduct_from_payout' | 'separate_payment',
            feePaymentStatus: String(x.feePaymentStatus || 'not_required'),
            status: String(x.status || 'PENDING_ADMIN_APPROVAL'),
            payoutReference: typeof x.payoutReference === 'string' ? x.payoutReference : null,
            rejectionReason: typeof x.rejectionReason === 'string' ? x.rejectionReason : null,
            createdAt: timestampToIso(x.createdAt),
            updatedAt: timestampToIso(x.updatedAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const feesList: FeeConfigDoc[] = (feeSnap?.docs || [])
        .map((d) => {
          const f = d.data();
          return {
            docId: d.id,
            versionNumber: Number(f.versionNumber || 1),
            name: String(f.name || 'Fee Schedule'),
            isActive: Boolean(f.isActive),
            serviceFeePercentBps: Number(f.serviceFeePercentBps || 0),
            flatFeeCents: Number(f.flatFeeCents || 0),
            minFeeCents: Number(f.minFeeCents || 0),
            maxFeeCents: Number(f.maxFeeCents || 500000),
            deductFromPayoutAllowed: f.deductFromPayoutAllowed !== false,
            separatePaymentAllowed: f.separatePaymentAllowed !== false,
            bankTransferAllowed: f.bankTransferAllowed !== false,
            bitcoinAllowed: f.bitcoinAllowed !== false,
            createdAt: timestampToIso(f.createdAt),
          };
        })
        .sort((a, b) => b.versionNumber - a.versionNumber);

      const activeFee = feesList.find((f) => f.isActive) || feesList[0];
      if (activeFee) {
        setFeeName(activeFee.name);
        setFeePercent((activeFee.serviceFeePercentBps / 100).toFixed(2));
        setFlatFeeUsd(centsToDollars(activeFee.flatFeeCents).toFixed(2));
        setMinFeeUsd(centsToDollars(activeFee.minFeeCents).toFixed(2));
        setMaxFeeUsd(centsToDollars(activeFee.maxFeeCents).toFixed(2));
        setDeductAllowed(activeFee.deductFromPayoutAllowed);
        setSeparateAllowed(activeFee.separatePaymentAllowed);
        setBankAllowed(activeFee.bankTransferAllowed);
        setBtcAllowed(activeFee.bitcoinAllowed);
      }

      if (ruleSnap?.exists()) {
        const r = ruleSnap.data();
        const parsedRule: EligibilityRulesDoc = {
          minWithdrawalCents: Number(r.minWithdrawalCents ?? 5000),
          maxPerTxCents: Number(r.maxPerTxCents ?? 100000000),
          maxDailyCents: Number(r.maxDailyCents ?? 10000000),
          maxMonthlyCents: Number(r.maxMonthlyCents ?? 50000000),
          maxDailyCount: Number(r.maxDailyCount ?? 5),
          coolOffMinutes: Number(r.coolOffMinutes ?? 0),
          holdingMaturityDays: Number(r.holdingMaturityDays ?? 0),
          requireEmailVerified: r.requireEmailVerified !== false,
          allowUnrealizedProfit: Boolean(r.allowUnrealizedProfit),
          updatedAt: timestampToIso(r.updatedAt),
        };
        setEligibilityRules(parsedRule);
        setRuleMinUsd(String(Math.round(parsedRule.minWithdrawalCents / 100)));
        setRuleMaxPerTxUsd(String(Math.round(parsedRule.maxPerTxCents / 100)));
        setRuleDailyUsd(String(Math.round(parsedRule.maxDailyCents / 100)));
        setRuleMonthlyUsd(String(Math.round(parsedRule.maxMonthlyCents / 100)));
        setRuleDailyCount(String(parsedRule.maxDailyCount));
        setRuleCoolOffMin(String(parsedRule.coolOffMinutes));
        setRuleMaturityDays(String(parsedRule.holdingMaturityDays));
        setRuleRequireEmail(parsedRule.requireEmailVerified);
        setRuleAllowUnrealized(parsedRule.allowUnrealizedProfit);
      }

      const audits: WithdrawalAuditDoc[] = (auditSnap?.docs || [])
        .map((d) => {
          const a = d.data();
          return {
            id: String(a.id || d.id),
            withdrawalRequestId: typeof a.withdrawalRequestId === 'string' ? a.withdrawalRequestId : null,
            actor: String(a.actor || ''),
            actorRole: String(a.actorRole || 'super_admin'),
            action: String(a.action || ''),
            previousStatus: typeof a.previousStatus === 'string' ? a.previousStatus : null,
            newStatus: typeof a.newStatus === 'string' ? a.newStatus : null,
            reason: typeof a.reason === 'string' ? a.reason : null,
            createdAt: timestampToIso(a.createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const invDocs = invSnap?.docs || [];
      const summaries: CustomerLedgerSummary[] = Array.from(userMap.entries()).map(([uid, info]) => {
        const cash = cashMap.get(uid) || {};
        const userInvs = invDocs.filter((i) => String(i.data().userId || '') === uid);
        const userReqs = reqList.filter((r) => r.userId === uid);
        const gate = evaluateCustomerWithdrawalAccessGate({
          investments: userInvs.map((i) => {
            const x = i.data();
            return {
              id: i.id,
              planCode: String(x.planCode || ''),
              principalCents: Number(x.principalCents || 0),
              accruedProfitCents: Number(x.accruedProfitCents || 0),
              status: String(x.status || 'active'),
              startedAt: timestampToIso(x.startedAt),
              maturityAt: resolveInvestmentMaturityIso(x as Record<string, unknown>),
              completedAt: x.completedAt ? timestampToIso(x.completedAt) : null,
              superAdminCompletedBy:
                typeof x.superAdminCompletedBy === 'string' ? x.superAdminCompletedBy : null,
            };
          }),
          withdrawalAccessApproved: info.withdrawalAccessApproved,
          withdrawalApprovedAt: info.withdrawalAccessApproved ? info.withdrawalAccessUpdatedAt : null,
          withdrawalApprovedBy: info.withdrawalAccessApproved ? info.withdrawalAccessUpdatedBy : null,
        });
        return {
          uid,
          fullName: info.fullName,
          email: info.email,
          withdrawalAccessApproved: info.withdrawalAccessApproved,
          withdrawalAccessUpdatedAt: info.withdrawalAccessUpdatedAt,
          withdrawalAccessUpdatedBy: info.withdrawalAccessUpdatedBy,
          gateStatus: gate.gateStatus,
          nextMaturityAt: gate.nextMaturityAt,
          eligibilityReason: gate.eligibilityReason,
          availableCents: Number(cash.availableCents || 0),
          totalDepositedCents: Number(cash.totalDepositedCents || 0),
          totalWithdrawnCents: Number(cash.totalWithdrawnCents || 0),
          completedInvestmentsCount: userInvs.filter((i) => i.data().status === 'completed').length,
          maturedInvestmentsCount: gate.maturedInvestments.length,
          activeInvestmentsCount: gate.activeUnmaturedInvestments.length,
          totalRequests: userReqs.length,
        };
      });

      setRequests(reqList);
      setFeeConfigs(feesList);
      setAuditLogs(audits);
      setCustomerLedgers(summaries);
    } catch (err) {
      onNotifyErr(err instanceof Error ? err.message : 'Unable to load withdrawal workspace.');
    } finally {
      setLoading(false);
    }
  }, [onNotifyErr]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const overview = useMemo(() => {
    const completed = requests.filter((r) => r.status === 'COMPLETED');
    const pending = requests.filter((r) =>
      [
        'SUBMITTED',
        'PENDING_ADMIN_APPROVAL',
        'UNDER_REVIEW',
        'ADDITIONAL_VERIFICATION_REQUIRED',
        'APPROVED',
        'PAYMENT_PROCESSING',
      ].includes(r.status)
    );
    const rejectedOrFailed = requests.filter((r) =>
      ['REJECTED', 'PAYMENT_FAILED', 'FAILED', 'PAYMENT_REVERSED', 'REVERSED'].includes(r.status)
    );
    return {
      totalRequests: requests.length,
      pendingCount: pending.length,
      completedCount: completed.length,
      rejectedOrFailedCount: rejectedOrFailed.length,
      completedVolumeUsd: centsToDollars(completed.reduce((s, r) => s + r.grossAmountCents, 0)),
      collectedFeesUsd: centsToDollars(completed.reduce((s, r) => s + r.serviceFeeCents, 0)),
    };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (methodFilter !== 'ALL' && r.methodType !== methodFilter) return false;
      if (q) {
        const hay = [r.reference, r.customerName, r.customerEmail, r.destinationSummary, r.payoutReference || '']
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [requests, statusFilter, methodFilter, searchQuery]);

  const previewFeeCalc = useMemo(() => {
    const grossCents = dollarsToCents(Number(previewSampleUsd || 0));
    const bps = Math.round(Number(feePercent || 0) * 100);
    const flatCents = dollarsToCents(Number(flatFeeUsd || 0));
    const minCents = dollarsToCents(Number(minFeeUsd || 0));
    const maxCents = dollarsToCents(Number(maxFeeUsd || 5000));
    const rawFee = Math.round((grossCents * bps) / 10_000) + flatCents;
    const clampedFee = Math.min(Math.max(rawFee, minCents), Math.max(minCents, maxCents));
    return {
      grossUsd: centsToDollars(grossCents),
      feeUsd: centsToDollars(clampedFee),
      netDeductedUsd: centsToDollars(Math.max(0, grossCents - clampedFee)),
    };
  }, [previewSampleUsd, feePercent, flatFeeUsd, minFeeUsd, maxFeeUsd]);

  const requireSuperAdmin = (): boolean => {
    if (!isSuperAdmin) {
      onNotifyErr('Super Admin privileges are required to modify withdrawals, fees, or eligibility rules.');
      return false;
    }
    return true;
  };

  const handleStatusTransition = async (
    req: FirestoreWithdrawalRow,
    nextStatus:
      | 'UNDER_REVIEW'
      | 'ADDITIONAL_VERIFICATION_REQUIRED'
      | 'APPROVED'
      | 'PAYMENT_PROCESSING'
      | 'COMPLETED'
      | 'REJECTED'
      | 'PAYMENT_FAILED'
      | 'PAYMENT_REVERSED'
  ) => {
    if (!requireSuperAdmin()) return;
    setActionBusy(true);
    try {
      await superAdminUpdateWithdrawalStatus({
        adminUid,
        requestDocId: req.docId,
        nextStatus,
        payoutReference: payoutRef.trim() || undefined,
        reason: actionReason.trim() || undefined,
      });
      onNotifyOk(`Withdrawal ${req.reference} transitioned to ${nextStatus}.`);
      setActionReason('');
      setPayoutRef('');
      setSelectedReq(null);
      await loadWorkspace();
      await onRefreshOverview();
    } catch (err) {
      onNotifyErr(err instanceof Error ? err.message : 'Unable to update withdrawal status.');
    } finally {
      setActionBusy(false);
    }
  };

  const handlePublishFeeConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSuperAdmin()) return;
    setActionBusy(true);
    try {
      const nextVersion = (feeConfigs[0]?.versionNumber || 0) + 1;
      await superAdminSaveWithdrawalFeeConfig({
        adminUid,
        versionNumber: nextVersion,
        name: feeName,
        serviceFeePercentBps: Math.round(Number(feePercent || 0) * 100),
        flatFeeCents: dollarsToCents(Number(flatFeeUsd || 0)),
        minFeeCents: dollarsToCents(Number(minFeeUsd || 0)),
        maxFeeCents: dollarsToCents(Number(maxFeeUsd || 5000)),
        deductFromPayoutAllowed: deductAllowed,
        separatePaymentAllowed: separateAllowed,
        bankTransferAllowed: bankAllowed,
        bitcoinAllowed: btcAllowed,
      });
      onNotifyOk(`Published withdrawal fee policy v${nextVersion}.`);
      await loadWorkspace();
    } catch (err) {
      onNotifyErr(err instanceof Error ? err.message : 'Unable to publish fee schedule.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveEligibility = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSuperAdmin()) return;
    setActionBusy(true);
    try {
      await superAdminSaveWithdrawalEligibilityRules({
        adminUid,
        minWithdrawalCents: dollarsToCents(Number(ruleMinUsd || 50)),
        maxPerTxCents: dollarsToCents(Number(ruleMaxPerTxUsd || 1000000)),
        maxDailyCents: dollarsToCents(Number(ruleDailyUsd || 100000)),
        maxMonthlyCents: dollarsToCents(Number(ruleMonthlyUsd || 500000)),
        maxDailyCount: Math.max(1, Number(ruleDailyCount || 5)),
        coolOffMinutes: Math.max(0, Number(ruleCoolOffMin || 0)),
        holdingMaturityDays: Math.max(0, Number(ruleMaturityDays || 0)),
        requireEmailVerified: ruleRequireEmail,
        allowUnrealizedProfit: ruleAllowUnrealized,
      });
      onNotifyOk('Updated withdrawal eligibility rules.');
      await loadWorkspace();
    } catch (err) {
      onNotifyErr(err instanceof Error ? err.message : 'Unable to update eligibility rules.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleExport = (format: 'csv' | 'json') => {
    if (format === 'json') {
      downloadTextFile(
        `orbitinvest-withdrawals-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(filteredRequests, null, 2),
        'application/json'
      );
      return;
    }
    const headers = [
      'Reference',
      'Customer',
      'Email',
      'Method',
      'Destination',
      'Gross USD',
      'Fee USD',
      'Net Payout USD',
      'Status',
      'Payout Reference',
      'Created At',
    ];
    const rows = filteredRequests.map((r) =>
      [
        r.reference,
        r.customerName,
        r.customerEmail,
        r.methodType,
        r.destinationSummary,
        centsToDollars(r.grossAmountCents).toFixed(2),
        centsToDollars(r.serviceFeeCents).toFixed(2),
        centsToDollars(r.netPayoutCents).toFixed(2),
        r.status,
        r.payoutReference || '',
        r.createdAt,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
    downloadTextFile(
      `orbitinvest-withdrawals-${new Date().toISOString().slice(0, 10)}.csv`,
      [headers.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8'
    );
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#1E3158] bg-gradient-to-r from-[#0B152C] to-[#0E1E42] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
            Post-Maturity Withdrawal Governance
          </div>
          <h2 className="text-xl font-bold text-white mt-0.5">
            ORBITINVEST WITHDRAWAL CENTER · Treasury Payout Desk
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Strict post-maturity enforcement: withdrawals require at least one Super Admin verified COMPLETED investment before unlock.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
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
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('json')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] px-3 py-2 text-xs text-slate-200 hover:bg-white/5"
          >
            <Download className="h-3.5 w-3.5" /> JSON
          </button>
        </div>
      </div>

      {!isSuperAdmin && (
        <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex items-center gap-2">
          <Lock className="h-4 w-4 text-amber-300 shrink-0" />
          Read-only view: Only Super Admin can approve, settle, fail, reverse withdrawals, or publish fee/eligibility schedules.
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
          <div className="text-[11px] text-slate-400 uppercase">Active Queue</div>
          <div className="text-2xl font-bold text-amber-300 mt-1">{overview.pendingCount}</div>
          <div className="text-xs text-slate-400 mt-0.5">{overview.totalRequests} total requests</div>
        </div>
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
          <div className="text-[11px] text-slate-400 uppercase">Settled Payout Volume</div>
          <div className="text-2xl font-bold text-emerald-300 mt-1">{formatCurrency(overview.completedVolumeUsd)}</div>
          <div className="text-xs text-slate-400 mt-0.5">{overview.completedCount} completed payouts</div>
        </div>
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
          <div className="text-[11px] text-slate-400 uppercase">Collected Service Fees</div>
          <div className="text-2xl font-bold text-white mt-1">{formatCurrency(overview.collectedFeesUsd)}</div>
          <div className="text-xs text-slate-400 mt-0.5">Active schedule v{feeConfigs[0]?.versionNumber || 1}</div>
        </div>
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
          <div className="text-[11px] text-slate-400 uppercase">Rejected / Reversed</div>
          <div className="text-2xl font-bold text-rose-300 mt-1">{overview.rejectedOrFailedCount}</div>
          <div className="text-xs text-slate-400 mt-0.5">Full audit ledger intact</div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#1E3158] pb-3">
        {(
          [
            { id: 'requests', label: 'Withdrawal Queue', icon: FileCheck2 },
            { id: 'fees', label: 'Fee Schedule', icon: Percent },
            { id: 'eligibility', label: 'Eligibility Rules', icon: Settings },
            { id: 'history', label: 'Customer Ledger & Maturity', icon: Users },
            { id: 'analytics', label: 'Volume Breakdown', icon: BarChart3 },
            { id: 'audit', label: 'Audit Trail', icon: History },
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
              <Icon className="h-3.5 w-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {loading && (
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 text-xs text-slate-400">
          Loading Withdrawal Center records from Firestore...
        </div>
      )}

      {/* SUBTAB: REQUESTS */}
      {!loading && subTab === 'requests' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4 grid sm:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search reference, customer, payout ref..."
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] pl-9 pr-3 py-2 text-xs text-white"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="PENDING_ADMIN_APPROVAL">Pending Admin Approval</option>
              <option value="UNDER_REVIEW">Under Review</option>
              <option value="ADDITIONAL_VERIFICATION_REQUIRED">Additional Verification Required</option>
              <option value="APPROVED">Approved</option>
              <option value="PAYMENT_PROCESSING">Payment Processing</option>
              <option value="COMPLETED">Completed</option>
              <option value="REJECTED">Rejected</option>
              <option value="PAYMENT_FAILED">Payment Failed</option>
              <option value="PAYMENT_REVERSED">Payment Reversed</option>
            </select>
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
            >
              <option value="ALL">All Payout Methods</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="bitcoin">Bitcoin (BTC)</option>
            </select>
          </div>

          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0E1B36] text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Reference / Date</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Method & Destination</th>
                    <th className="px-4 py-3 font-medium">Gross / Fee / Net</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E3158]">
                  {filteredRequests.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                        No withdrawal requests match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredRequests.map((req) => (
                      <tr key={req.docId} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-3">
                          <div className="font-mono font-bold text-white">{req.reference}</div>
                          <div className="text-[11px] text-slate-400">{formatDateTime(req.createdAt)}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-white">{req.customerName}</div>
                          <div className="text-[11px] text-slate-400">{req.customerEmail}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="uppercase font-medium text-slate-200">{req.methodType.replace(/_/g, ' ')}</div>
                          <div className="text-[11px] text-slate-400 max-w-[200px] truncate">{req.destinationSummary}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-white">{formatCurrency(centsToDollars(req.grossAmountCents))}</div>
                          <div className="text-[11px] text-slate-400">
                            Fee {formatCurrency(centsToDollars(req.serviceFeeCents))} · Net {formatCurrency(centsToDollars(req.netPayoutCents))}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                              req.status === 'COMPLETED'
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                                : ['REJECTED', 'PAYMENT_FAILED', 'PAYMENT_REVERSED', 'REVERSED', 'CANCELLED'].includes(req.status)
                                  ? 'bg-rose-500/15 text-rose-300 border border-rose-400/30'
                                  : 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                            }`}
                          >
                            {req.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => setReceiptReq(req)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#24385E] px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/5"
                          >
                            <Printer className="h-3 w-3" /> Receipt
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedReq(req);
                              setPayoutRef(req.payoutReference || '');
                              setActionReason('');
                            }}
                            className="rounded-lg bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-[#060D1F] hover:bg-amber-300"
                          >
                            Manage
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

      {/* SUBTAB: FEE SCHEDULE */}
      {!loading && subTab === 'fees' && (
        <div className="grid lg:grid-cols-3 gap-5">
          <form onSubmit={handlePublishFeeConfig} className="lg:col-span-2 rounded-2xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-4">
            <h3 className="text-base font-bold text-white">Publish New Withdrawal Fee Policy</h3>
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block text-slate-400 mb-1">Schedule Name</label>
                <input
                  required
                  value={feeName}
                  onChange={(e) => setFeeName(e.target.value)}
                  disabled={!isSuperAdmin}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Service Fee (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={50}
                  value={feePercent}
                  onChange={(e) => setFeePercent(e.target.value)}
                  disabled={!isSuperAdmin}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Flat Processing Fee (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={flatFeeUsd}
                  onChange={(e) => setFlatFeeUsd(e.target.value)}
                  disabled={!isSuperAdmin}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Minimum Fee (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={minFeeUsd}
                  onChange={(e) => setMinFeeUsd(e.target.value)}
                  disabled={!isSuperAdmin}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Maximum Fee Cap (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={maxFeeUsd}
                  onChange={(e) => setMaxFeeUsd(e.target.value)}
                  disabled={!isSuperAdmin}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-slate-200 pt-1">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={deductAllowed} onChange={(e) => setDeductAllowed(e.target.checked)} disabled={!isSuperAdmin} />
                Allow Deduct-from-Payout
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={separateAllowed} onChange={(e) => setSeparateAllowed(e.target.checked)} disabled={!isSuperAdmin} />
                Allow Separate Fee Payment
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={bankAllowed} onChange={(e) => setBankAllowed(e.target.checked)} disabled={!isSuperAdmin} />
                Bank Transfer Payouts
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={btcAllowed} onChange={(e) => setBtcAllowed(e.target.checked)} disabled={!isSuperAdmin} />
                Bitcoin (BTC) Payouts
              </label>
            </div>

            {isSuperAdmin && (
              <button
                type="submit"
                disabled={actionBusy}
                className="rounded-lg bg-amber-400 px-5 py-2.5 text-xs font-bold text-[#060D1F] hover:bg-amber-300 disabled:opacity-50"
              >
                Publish Fee Schedule Version
              </button>
            )}
          </form>

          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-4">
            <h4 className="text-sm font-bold text-white">Live Fee Preview</h4>
            <div className="text-xs">
              <label className="block text-slate-400 mb-1">Sample Withdrawal (USD)</label>
              <input
                type="number"
                value={previewSampleUsd}
                onChange={(e) => setPreviewSampleUsd(e.target.value)}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div className="rounded-xl bg-[#060D1F] border border-[#1E3158] p-4 space-y-2 text-xs">
              <div className="flex justify-between"><span className="text-slate-400">Gross Request</span><span className="text-white font-semibold">{formatCurrency(previewFeeCalc.grossUsd)}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Service Fee</span><span className="text-amber-300 font-semibold">{formatCurrency(previewFeeCalc.feeUsd)}</span></div>
              <div className="flex justify-between border-t border-[#1E3158] pt-2"><span className="text-slate-300">Net Payout (Deducted)</span><span className="text-emerald-300 font-bold">{formatCurrency(previewFeeCalc.netDeductedUsd)}</span></div>
            </div>
            <div className="space-y-2 text-xs max-h-48 overflow-y-auto">
              <div className="text-slate-400 font-semibold">Version History</div>
              {feeConfigs.map((fc) => (
                <div key={fc.docId} className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-2.5 flex justify-between">
                  <div>
                    <div className="font-semibold text-white">v{fc.versionNumber} · {fc.name}</div>
                    <div className="text-[11px] text-slate-400">{(fc.serviceFeePercentBps / 100).toFixed(2)}% + ${centsToDollars(fc.flatFeeCents).toFixed(2)}</div>
                  </div>
                  {fc.isActive && <span className="text-[10px] font-bold text-emerald-300">ACTIVE</span>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB: ELIGIBILITY */}
      {!loading && subTab === 'eligibility' && (
        <form onSubmit={handleSaveEligibility} className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-4">
          <h3 className="text-base font-bold text-white">Withdrawal Eligibility & Risk Limits</h3>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Min Withdrawal (USD)</label>
              <input type="number" min={1} value={ruleMinUsd} onChange={(e) => setRuleMinUsd(e.target.value)} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Max Per Transaction (USD)</label>
              <input type="number" min={1} value={ruleMaxPerTxUsd} onChange={(e) => setRuleMaxPerTxUsd(e.target.value)} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Daily Limit (USD)</label>
              <input type="number" min={1} value={ruleDailyUsd} onChange={(e) => setRuleDailyUsd(e.target.value)} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Monthly Limit (USD)</label>
              <input type="number" min={1} value={ruleMonthlyUsd} onChange={(e) => setRuleMonthlyUsd(e.target.value)} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Max Daily Requests</label>
              <input type="number" min={1} value={ruleDailyCount} onChange={(e) => setRuleDailyCount(e.target.value)} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Cool-Off Window (Minutes)</label>
              <input type="number" min={0} value={ruleCoolOffMin} onChange={(e) => setRuleCoolOffMin(e.target.value)} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Holding Maturity Days</label>
              <input type="number" min={0} value={ruleMaturityDays} onChange={(e) => setRuleMaturityDays(e.target.value)} disabled={!isSuperAdmin} className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white" />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 text-xs text-slate-200 pt-1">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={ruleRequireEmail} onChange={(e) => setRuleRequireEmail(e.target.checked)} disabled={!isSuperAdmin} />
              Require Verified Customer Email
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={ruleAllowUnrealized} onChange={(e) => setRuleAllowUnrealized(e.target.checked)} disabled={!isSuperAdmin} />
              Allow Unrealized Profit Withdrawal (Default: Locked until Completed)
            </label>
            {isSuperAdmin && (
              <button
                type="submit"
                disabled={actionBusy}
                className="ml-auto rounded-lg bg-amber-400 px-5 py-2 font-bold text-[#060D1F] hover:bg-amber-300 disabled:opacity-50"
              >
                Save Eligibility Rules
              </button>
            )}
          </div>
        </form>
      )}

      {/* SUBTAB: CUSTOMER LEDGER & MATURITY */}
      {!loading && subTab === 'history' && (
        <div className="space-y-3">
          <input
            type="text"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Filter customer by name or email..."
            className="w-full sm:w-80 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
          />
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0E1B36] text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Available Cash</th>
                    <th className="px-4 py-3 font-medium">Total Deposited</th>
                    <th className="px-4 py-3 font-medium">Total Withdrawn</th>
                    <th className="px-4 py-3 font-medium">Matured / Active Plans</th>
                    <th className="px-4 py-3 font-medium">Withdrawal Access</th>
                    <th className="px-4 py-3 font-medium">Requests</th>
                    {isSuperAdmin && <th className="px-4 py-3 font-medium text-right">Individual Control</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E3158]">
                  {customerLedgers
                    .filter((c) => {
                      const q = historySearch.trim().toLowerCase();
                      return !q || c.fullName.toLowerCase().includes(q) || c.email.toLowerCase().includes(q);
                    })
                    .map((c) => (
                      <tr key={c.uid}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-white">{c.fullName}</div>
                          <div className="text-[11px] text-slate-400">{c.email}</div>
                        </td>
                        <td className="px-4 py-3 font-bold text-emerald-300">{formatCurrency(centsToDollars(c.availableCents))}</td>
                        <td className="px-4 py-3 text-slate-200">{formatCurrency(centsToDollars(c.totalDepositedCents))}</td>
                        <td className="px-4 py-3 text-slate-200">{formatCurrency(centsToDollars(c.totalWithdrawnCents))}</td>
                        <td className="px-4 py-3">
                          <span className="text-emerald-300 font-semibold">{c.maturedInvestmentsCount} Matured</span>
                          <span className="text-slate-400"> · {c.activeInvestmentsCount} Active</span>
                          {c.nextMaturityAt && (
                            <div className="mt-0.5 text-[10px] text-slate-400">
                              Next maturity: {formatDateTime(c.nextMaturityAt)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                              c.gateStatus === 'eligible'
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : c.gateStatus === 'approved_awaiting_maturity'
                                  ? 'bg-sky-500/15 text-sky-300 border border-sky-400/30'
                                  : c.gateStatus === 'matured_awaiting_admin_approval'
                                    ? 'bg-amber-400/15 text-amber-300 border border-amber-400/30'
                                    : 'bg-slate-700/60 text-slate-300 border border-slate-600/50'
                            }`}
                          >
                            {c.gateStatus === 'eligible'
                              ? 'Eligible · Unlocked'
                              : c.gateStatus === 'approved_awaiting_maturity'
                                ? 'Approved · Awaiting Maturity'
                                : c.gateStatus === 'matured_awaiting_admin_approval'
                                  ? 'Matured · Awaiting Approval'
                                  : 'Not Approved · Not Matured'}
                          </span>
                          {c.withdrawalAccessUpdatedAt && (
                            <div className="mt-1 text-[10px] text-slate-400">
                              {c.withdrawalAccessApproved ? 'Approved' : 'Updated'} {formatDateTime(c.withdrawalAccessUpdatedAt)}
                              {c.withdrawalAccessUpdatedBy ? ` · ${c.withdrawalAccessUpdatedBy}` : ''}
                            </div>
                          )}
                          <div className="mt-0.5 text-[10px] text-slate-500 max-w-xs leading-snug">
                            {c.eligibilityReason}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-300">{c.totalRequests}</td>
                        {isSuperAdmin && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={async () => {
                                setActionBusy(true);
                                try {
                                  const nextApproved = !c.withdrawalAccessApproved;
                                  const result = await superAdminSetCustomerWithdrawalAccess({
                                    adminUid,
                                    userId: c.uid,
                                    approved: nextApproved,
                                  });
                                  onNotifyOk(
                                    nextApproved
                                      ? result.eligibilityStatus === 'eligible'
                                        ? `Withdrawal access approved and unlocked for ${c.email}.`
                                        : `Withdrawal access approved for ${c.email} (awaiting investment maturity).`
                                      : `Withdrawal approval revoked for ${c.email}.`
                                  );
                                  await loadWorkspace();
                                  await onRefreshOverview();
                                } catch (err) {
                                  onNotifyErr(
                                    err instanceof Error
                                      ? err.message
                                      : 'Unable to update withdrawal access.'
                                  );
                                } finally {
                                  setActionBusy(false);
                                }
                              }}
                              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50 ${
                                c.withdrawalAccessApproved
                                  ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 border border-amber-400/30'
                                  : 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 border border-emerald-400/30'
                              }`}
                            >
                              {c.withdrawalAccessApproved ? 'Revoke Approval' : 'Approve Access'}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB: ANALYTICS */}
      {!loading && subTab === 'analytics' && (
        <div className="grid sm:grid-cols-2 gap-4">
          {(['bank_transfer', 'bitcoin'] as const).map((m) => {
            const list = requests.filter((r) => r.methodType === m);
            const comp = list.filter((r) => r.status === 'COMPLETED');
            return (
              <div key={m} className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5">
                <div className="text-xs uppercase text-slate-400">{m.replace(/_/g, ' ')}</div>
                <div className="text-2xl font-bold text-white mt-1">
                  {formatCurrency(centsToDollars(comp.reduce((s, r) => s + r.netPayoutCents, 0)))}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {comp.length} settled payouts out of {list.length} requests
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SUBTAB: AUDIT */}
      {!loading && subTab === 'audit' && (
        <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-2 max-h-[500px] overflow-y-auto text-xs">
          {auditLogs.length === 0 ? (
            <div className="text-slate-400">No withdrawal audit records logged yet.</div>
          ) : (
            auditLogs.map((a) => (
              <div key={a.id} className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-3">
                <div className="flex justify-between font-semibold text-white">
                  <span>{a.action} {a.previousStatus && a.newStatus ? `(${a.previousStatus} → ${a.newStatus})` : ''}</span>
                  <span className="text-slate-400 font-normal">{formatDateTime(a.createdAt)}</span>
                </div>
                <div className="text-slate-300 mt-1">{a.reason || '—'}</div>
                <div className="text-[11px] text-slate-500 mt-1 font-mono">
                  Request: {a.withdrawalRequestId || 'Global Policy'} · Actor: {a.actor}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* REQUEST MANAGEMENT MODAL */}
      {selectedReq && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[#24385E] bg-[#0B152C] p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                  Withdrawal Verification & Settlement
                </div>
                <h3 className="text-lg font-bold text-white font-mono">
                  {selectedReq.reference} · {formatCurrency(centsToDollars(selectedReq.grossAmountCents))}
                </h3>
              </div>
              <button type="button" onClick={() => setSelectedReq(null)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs bg-[#060D1F] p-4 rounded-xl border border-[#1E3158]">
              <div><span className="text-slate-400">Customer:</span> <span className="text-white font-semibold">{selectedReq.customerName}</span></div>
              <div><span className="text-slate-400">Email:</span> <span className="text-white">{selectedReq.customerEmail}</span></div>
              <div><span className="text-slate-400">Method:</span> <span className="text-white uppercase">{selectedReq.methodType}</span></div>
              <div><span className="text-slate-400">Current Status:</span> <span className="text-amber-300 font-bold">{selectedReq.status}</span></div>
              <div><span className="text-slate-400">Service Fee:</span> <span className="text-white">{formatCurrency(centsToDollars(selectedReq.serviceFeeCents))}</span></div>
              <div><span className="text-slate-400">Net Payout:</span> <span className="text-emerald-300 font-bold">{formatCurrency(centsToDollars(selectedReq.netPayoutCents))}</span></div>
              <div className="sm:col-span-2"><span className="text-slate-400">Destination:</span> <span className="text-slate-200 font-mono break-all">{selectedReq.destinationSummary}</span></div>
              {selectedReq.eligibleCompletedInvestmentId && (
                <div className="sm:col-span-2"><span className="text-slate-400">Verified Completed Investment:</span> <span className="text-emerald-300 font-mono">{selectedReq.eligibleCompletedInvestmentId}</span></div>
              )}
            </div>

            {isSuperAdmin && (
              <div className="space-y-3 border-t border-[#1E3158] pt-4 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">Bank / Blockchain Payout Reference (Required to mark COMPLETED)</label>
                  <input
                    value={payoutRef}
                    onChange={(e) => setPayoutRef(e.target.value)}
                    placeholder="e.g., FEDWIRE-2026-99182 or BTC TXID"
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Audit Note / Verification Prompt / Rejection or Reversal Reason</label>
                  <textarea
                    rows={2}
                    value={actionReason}
                    onChange={(e) => setActionReason(e.target.value)}
                    placeholder="Document compliance check, failure, rejection, or reversal reason..."
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  {!['COMPLETED', 'REJECTED', 'CANCELLED', 'PAYMENT_FAILED', 'PAYMENT_REVERSED', 'REVERSED'].includes(selectedReq.status) && (
                    <>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleStatusTransition(selectedReq, 'UNDER_REVIEW')}
                        className="rounded-lg border border-sky-400/40 bg-sky-500/10 px-3 py-2 font-semibold text-sky-200 hover:bg-sky-500/20"
                      >
                        Mark Under Review
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleStatusTransition(selectedReq, 'ADDITIONAL_VERIFICATION_REQUIRED')}
                        className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 font-semibold text-amber-200 hover:bg-amber-500/20"
                      >
                        Request Verification
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleStatusTransition(selectedReq, 'APPROVED')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-3 py-2 font-bold text-emerald-200 hover:bg-emerald-500/30"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleStatusTransition(selectedReq, 'PAYMENT_PROCESSING')}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-400 px-3 py-2 font-bold text-[#060D1F] hover:bg-amber-300"
                      >
                        <Activity className="h-3.5 w-3.5" /> Start Payout Processing
                      </button>
                      {selectedReq.status === 'PAYMENT_PROCESSING' && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleStatusTransition(selectedReq, 'COMPLETED')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3.5 py-2 font-bold text-[#060D1F] hover:bg-emerald-400"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Complete & Debit Ledger
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleStatusTransition(selectedReq, 'PAYMENT_FAILED')}
                        className="rounded-lg border border-rose-400/40 bg-rose-500/10 px-3 py-2 font-semibold text-rose-200 hover:bg-rose-500/20"
                      >
                        Mark Failed
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleStatusTransition(selectedReq, 'REJECTED')}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-500 px-3 py-2 font-bold text-white hover:bg-rose-400"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    </>
                  )}
                  {selectedReq.status === 'COMPLETED' && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleStatusTransition(selectedReq, 'PAYMENT_REVERSED')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/15 px-3.5 py-2 font-bold text-rose-200 hover:bg-rose-500/25"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Reverse Completed Payout & Restore Cash
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* OFFICIAL PRINTABLE RECEIPT MODAL */}
      {receiptReq && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[#24385E] bg-white text-[#060D1F] p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-amber-600">{companyName}</div>
                <h3 className="text-lg font-bold">Official Withdrawal Receipt</h3>
                <div className="text-xs text-slate-500 font-mono">{receiptReq.reference}</div>
              </div>
              <button type="button" onClick={() => setReceiptReq(null)} className="text-slate-500 hover:text-slate-900 print:hidden">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between"><span className="text-slate-500">Beneficiary</span><span className="font-semibold">{receiptReq.customerName} ({receiptReq.customerEmail})</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Method</span><span className="uppercase font-semibold">{receiptReq.methodType.replace(/_/g, ' ')}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Destination</span><span className="font-mono">{receiptReq.destinationSummary}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Gross Requested</span><span className="font-semibold">{formatCurrency(centsToDollars(receiptReq.grossAmountCents))}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Service Fee</span><span>{formatCurrency(centsToDollars(receiptReq.serviceFeeCents))}</span></div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold"><span>Net Payout Amount</span><span>{formatCurrency(centsToDollars(receiptReq.netPayoutCents))}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Status</span><span className="font-bold">{receiptReq.status}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Settlement Reference</span><span className="font-mono">{receiptReq.payoutReference || 'Pending Settlement'}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Timestamp</span><span>{formatDateTime(receiptReq.updatedAt || receiptReq.createdAt)}</span></div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#060D1F] px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                <Printer className="h-3.5 w-3.5" /> Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setReceiptReq(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
