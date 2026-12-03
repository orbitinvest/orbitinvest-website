import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpFromLine,
  Bitcoin,
  CheckCircle2,
  Download,
  FileCheck2,
  Landmark,
  Lock,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  CustomerUser,
  FeeSettlementMode,
  PaymentMethod,
  WithdrawalMethodType,
  WithdrawalReceiptPayload,
  WithdrawalRequestRecord,
  WithdrawalStatus,
} from '../types';
import { formatCurrency, formatDateTime } from '../lib/api';
import {
  cancelCustomerWithdrawalRequest,
  createCustomerWithdrawalDestination,
  ExtendedInvestmentRecord,
  ExtendedWithdrawalOverview,
  fetchCustomerWithdrawalOverview,
  fetchServerWithdrawalAccessStatus,
  ServerWithdrawalAccessStatusClient,
  submitCustomerWithdrawalRequest,
} from '../lib/firestoreFinancials';
import {
  computeWithdrawalFeeQuotePure,
  dollarsToCents,
  maskBankAccount,
  maskBitcoinAddress,
} from '../lib/orbitMath';
import {
  evaluateCustomerWithdrawalAccessGate,
  evaluateStrictWithdrawalGovernance,
  WithdrawalAccessGateStatus,
} from '../lib/withdrawalGovernance';
import { useCms } from '../lib/cmsContext';

interface WithdrawalCenterPageProps {
  firebaseUser: User;
  userProfile: CustomerUser;
  investments: ExtendedInvestmentRecord[];
  paymentMethods: PaymentMethod[];
  initialOverview?: ExtendedWithdrawalOverview | null;
  onRefreshDashboard: () => Promise<void> | void;
}

const STATUS_STYLE: Record<WithdrawalStatus, { label: string; cls: string }> = {
  PENDING_ADMIN_APPROVAL: {
    label: 'Pending Admin Approval',
    cls: 'bg-amber-500/15 border-amber-400/40 text-amber-300',
  },
  UNDER_REVIEW: {
    label: 'Under Review',
    cls: 'bg-sky-500/15 border-sky-400/40 text-sky-300',
  },
  ADDITIONAL_VERIFICATION_REQUIRED: {
    label: 'Additional Verification Required',
    cls: 'bg-orange-500/15 border-orange-400/40 text-orange-300',
  },
  APPROVED: {
    label: 'Approved (Awaiting Payout)',
    cls: 'bg-indigo-500/15 border-indigo-400/40 text-indigo-300',
  },
  PAYMENT_PROCESSING: {
    label: 'Payment Processing',
    cls: 'bg-cyan-500/15 border-cyan-400/40 text-cyan-300',
  },
  COMPLETED: {
    label: 'Completed',
    cls: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300',
  },
  REJECTED: {
    label: 'Rejected',
    cls: 'bg-red-500/15 border-red-400/40 text-red-300',
  },
  CANCELLED: {
    label: 'Cancelled',
    cls: 'bg-slate-500/15 border-slate-400/40 text-slate-300',
  },
  PAYMENT_FAILED: {
    label: 'Payment Failed',
    cls: 'bg-rose-500/15 border-rose-400/40 text-rose-300',
  },
  PAYMENT_REVERSED: {
    label: 'Payment Reversed',
    cls: 'bg-purple-500/15 border-purple-400/40 text-purple-300',
  },
};

export function WithdrawalCenterPage({
  firebaseUser,
  userProfile,
  investments,
  paymentMethods,
  initialOverview = null,
  onRefreshDashboard,
}: WithdrawalCenterPageProps) {
  const cms = useCms();
  const [overview, setOverview] = useState<ExtendedWithdrawalOverview | null>(initialOverview);
  const [serverGate, setServerGate] = useState<ServerWithdrawalAccessStatusClient | null>(null);
  const [gateChecking, setGateChecking] = useState(true);
  const [loading, setLoading] = useState(!initialOverview);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Composer State
  const [amountInput, setAmountInput] = useState('500');
  const [eligibleInvestmentDocId, setEligibleInvestmentDocId] = useState<string>('');
  const [methodType, setMethodType] = useState<WithdrawalMethodType>('bank_transfer');
  const [destMode, setDestMode] = useState<'saved' | 'new'>('new');
  const [selectedDestDocId, setSelectedDestDocId] = useState<string>('');

  // Inline Destination Fields
  const [destLabel, setDestLabel] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountHolder, setAccountHolder] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [routingOrSwift, setRoutingOrSwift] = useState('');
  const [btcAddress, setBtcAddress] = useState('');
  const [btcNetwork, setBtcNetwork] = useState('Bitcoin Mainnet (SegWit Bech32)');
  const [saveDestChecked, setSaveDestChecked] = useState(true);

  const [feeSettlementMode, setFeeSettlementMode] = useState<FeeSettlementMode>('deduct_from_payout');
  const [confirmFeeBreakdown, setConfirmFeeBreakdown] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [reviewStepOpen, setReviewStepOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [detailRow, setDetailRow] = useState<(WithdrawalRequestRecord & { docId: string }) | null>(null);
  const [receiptData, setReceiptData] = useState<WithdrawalReceiptPayload | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const isCustomerEmailVerified = Boolean(firebaseUser.emailVerified || userProfile.emailVerified);

  const loadOverview = useCallback(async () => {
    setGateChecking(true);
    try {
      const [serverStatus, res] = await Promise.all([
        fetchServerWithdrawalAccessStatus(firebaseUser),
        fetchCustomerWithdrawalOverview({
          uid: firebaseUser.uid,
          emailVerified: isCustomerEmailVerified,
          accountStatus: userProfile.status,
          withdrawalAccessApproved: userProfile.withdrawalAccessApproved === true,
          investments,
          paymentMethods,
        }),
      ]);
      setServerGate(serverStatus);
      setOverview(res);
      if (res.destinationsWithIds.length > 0 && !selectedDestDocId) {
        const def =
          res.destinationsWithIds.find((d) => d.is_default === 1) || res.destinationsWithIds[0];
        setSelectedDestDocId(def.docId);
        setDestMode('saved');
        setMethodType(def.method_type);
      }
      if (
        res.governance.eligibleCompletedInvestments.length > 0 &&
        !res.governance.eligibleCompletedInvestments.some((i) => i.id === eligibleInvestmentDocId)
      ) {
        setEligibleInvestmentDocId(res.governance.eligibleCompletedInvestments[0].id);
      }
      const supported = res.eligibilityRules.supportedMethods || ['bank_transfer', 'bitcoin'];
      if (supported.length > 0 && !supported.includes(methodType)) {
        setMethodType(supported[0] as WithdrawalMethodType);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Withdrawal Center.');
    } finally {
      setLoading(false);
      setGateChecking(false);
    }
  }, [
    firebaseUser,
    isCustomerEmailVerified,
    userProfile.status,
    userProfile.withdrawalAccessApproved,
    investments,
    paymentMethods,
    methodType,
    selectedDestDocId,
    eligibleInvestmentDocId,
  ]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const effectiveWithdrawalAccessApproved = useMemo(() => {
    const clientApproved =
      overview?.governance.withdrawalAccessApproved ?? userProfile.withdrawalAccessApproved === true;
    if (serverGate) {
      return serverGate.withdrawalAccessApproved === true && clientApproved;
    }
    return clientApproved;
  }, [overview, userProfile.withdrawalAccessApproved, serverGate]);

  const localGate = useMemo(
    () =>
      evaluateCustomerWithdrawalAccessGate({
        investments: investments.map((i) => ({
          id: i.docId,
          planCode: i.plan_code,
          planName: i.plan_name,
          principalCents: i.principalCents,
          accruedProfitCents: i.accruedProfitCents,
          status: i.status,
          startedAt: i.started_at,
          maturityAt: i.maturity_at,
          completedAt: i.completedAt,
          superAdminCompletedBy: i.superAdminCompletedBy,
        })),
        withdrawalAccessApproved: effectiveWithdrawalAccessApproved,
      }),
    [investments, effectiveWithdrawalAccessApproved]
  );

  // Fail-closed: if EITHER server check OR live Firestore check is not 'approved', do not open the withdrawal dashboard.
  const effectiveGateStatus: WithdrawalAccessGateStatus = useMemo(() => {
    const sStatus = serverGate?.gateStatus;
    const cStatus = localGate.gateStatus;
    if (sStatus === 'not_matured' || cStatus === 'not_matured') return 'not_matured';
    if (sStatus === 'awaiting_admin_approval' || cStatus === 'awaiting_admin_approval') {
      return 'awaiting_admin_approval';
    }
    if (sStatus === 'approved' && cStatus === 'approved') return 'approved';
    return cStatus;
  }, [serverGate, localGate]);

  const numericAmountUsd = Number(amountInput) || 0;
  const requestedAmountCents = numericAmountUsd > 0 ? dollarsToCents(numericAmountUsd) : 0;

  const liveGovernance = useMemo(() => {
    if (!overview) return null;
    return evaluateStrictWithdrawalGovernance({
      accountStatus: userProfile.status,
      emailVerified: isCustomerEmailVerified,
      withdrawalAccessApproved: effectiveWithdrawalAccessApproved,
      availableCashCents: overview.summary.availableCashCents,
      reservedCashCents: overview.summary.reservedCashCents,
      requestedAmountCents,
      minWithdrawalCents: overview.eligibility.limits.minWithdrawalCents,
      maxWithdrawalCents: overview.eligibility.limits.maxWithdrawalCents,
      dailyUsedCents: overview.summary.dailyWithdrawnAndPendingCents,
      dailyLimitCents: overview.eligibility.limits.dailyLimitCents,
      monthlyUsedCents: overview.summary.monthlyWithdrawnAndPendingCents,
      monthlyLimitCents: overview.eligibility.limits.monthlyLimitCents,
      investments: investments.map((i) => ({
        id: i.docId,
        planCode: i.plan_code,
        planName: i.plan_name,
        principalCents: i.principalCents,
        accruedProfitCents: i.accruedProfitCents,
        status: i.status,
        startedAt: i.started_at,
        maturityAt: i.maturity_at,
        completedAt: i.completedAt,
        superAdminCompletedBy: i.superAdminCompletedBy,
      })),
    });
  }, [
    overview,
    userProfile.status,
    isCustomerEmailVerified,
    effectiveWithdrawalAccessApproved,
    requestedAmountCents,
    investments,
  ]);

  const liveQuote = useMemo(() => {
    if (!overview || requestedAmountCents <= 0) return null;
    const raw = computeWithdrawalFeeQuotePure({
      requestedAmountCents,
      serviceFeePercentBps: overview.feeConfigDoc.serviceFeePercentBps,
      flatFeeCents: overview.feeConfigDoc.flatFeeCents,
      minFeeCents: overview.feeConfigDoc.minFeeCents,
      maxFeeCents: overview.feeConfigDoc.maxFeeCents,
      feeSettlementMode: feeSettlementMode === 'separate_payment' ? 'separate_payment' : 'deduct_from_payout',
      allowSeparateFeePayment: overview.feeConfigDoc.separatePaymentAllowed,
    });
    return {
      ...raw,
      currency: 'USD',
      configVersion: overview.feeConfigDoc.versionNumber,
      effectiveServiceFeePercent: overview.feeConfigDoc.serviceFeePercentBps / 100,
    };
  }, [overview, requestedAmountCents, feeSettlementMode]);

  const handleDeactivateDestination = async (destDocId: string) => {
    try {
      await updateDoc(doc(db, 'withdrawalDestinations', destDocId), {
        isActive: false,
      });
      if (selectedDestDocId === destDocId) {
        setSelectedDestDocId('');
        setDestMode('new');
      }
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove payout destination.');
    }
  };

  const resolveDestinationSummary = (): string => {
    if (!overview) return '';
    if (destMode === 'saved') {
      const saved = overview.destinationsWithIds.find((d) => d.docId === selectedDestDocId);
      if (!saved) throw new Error('Select a saved payout destination or enter a new one.');
      return `${saved.label} (${saved.masked_summary})`;
    }
    if (methodType === 'bank_transfer') {
      if (!bankName.trim() || !accountHolder.trim() || accountNumber.trim().length < 4) {
        throw new Error('Complete bank name, account holder, and account/IBAN number.');
      }
      const masked = maskBankAccount(accountNumber.trim(), bankName.trim());
      return `${destLabel.trim() || bankName.trim()} — ${accountHolder.trim()} (${masked})`;
    }
    if (!btcAddress.trim()) {
      throw new Error('Enter a valid Bitcoin Mainnet payout address.');
    }
    return `${destLabel.trim() || 'Bitcoin Vault'} (${maskBitcoinAddress(btcAddress.trim(), btcNetwork)})`;
  };

  const handleOpenReview = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (!liveQuote) {
      setErrorMsg('Enter a valid withdrawal amount to generate the fee quote.');
      return;
    }
    if (liveGovernance && !liveGovernance.eligible) {
      setErrorMsg(
        liveGovernance.blockingMessage ||
          liveGovernance.reasons[0] ||
          'Withdrawal request is blocked by strict investment maturity governance.'
      );
      return;
    }
    if (!eligibleInvestmentDocId) {
      setErrorMsg('Select a Super Admin-completed investment plan to authorize this withdrawal.');
      return;
    }
    try {
      resolveDestinationSummary();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Destination validation error.');
      return;
    }
    if (!confirmFeeBreakdown) {
      setErrorMsg('Confirm the ORBITINVEST WITHDRAWAL SERVICE FEE breakdown checkbox before continuing.');
      return;
    }
    if (!acceptTerms) {
      setErrorMsg('You must accept the Withdrawal Terms & Conditions before proceeding.');
      return;
    }
    setReviewStepOpen(true);
  };

  const handleFinalSubmit = async () => {
    if (!overview || !liveQuote) return;
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const destinationSummary = resolveDestinationSummary();
      if (destMode === 'new' && saveDestChecked) {
        await createCustomerWithdrawalDestination({
          uid: firebaseUser.uid,
          methodType,
          label:
            destLabel.trim() ||
            (methodType === 'bank_transfer' ? `${bankName.trim()} Account` : 'Bitcoin Vault'),
          bankName: methodType === 'bank_transfer' ? bankName.trim() : undefined,
          accountHolder: methodType === 'bank_transfer' ? accountHolder.trim() : undefined,
          accountNumberOrAddress:
            methodType === 'bank_transfer' ? accountNumber.trim() : btcAddress.trim(),
          walletNetwork: methodType === 'bitcoin' ? btcNetwork.trim() : undefined,
          isDefault: overview.destinationsWithIds.length === 0,
        });
      }

      const res = await submitCustomerWithdrawalRequest({
        firebaseUser,
        overview,
        accountStatus: userProfile.status,
        withdrawalAccessApproved: effectiveWithdrawalAccessApproved,
        investments,
        eligibleCompletedInvestmentId: eligibleInvestmentDocId,
        requestedAmountUsd: numericAmountUsd,
        methodType,
        destinationSummary,
        feePaymentMode: feeSettlementMode === 'separate_payment' ? 'separate_payment' : 'deduct_from_payout',
      });

      setReviewStepOpen(false);
      setSuccessMsg(
        `Withdrawal request ${res.reference} submitted for mandatory Super Admin payout approval.`
      );
      setConfirmFeeBreakdown(false);
      await loadOverview();
      await onRefreshDashboard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit withdrawal request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRequest = async (reqRow: WithdrawalRequestRecord & { docId: string }) => {
    setActionBusy(true);
    setErrorMsg('');
    try {
      await cancelCustomerWithdrawalRequest(reqRow.docId);
      setSuccessMsg(`Withdrawal request ${reqRow.reference} cancelled.`);
      setDetailRow(null);
      await loadOverview();
      await onRefreshDashboard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to cancel withdrawal.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleOpenReceipt = (reqRow: WithdrawalRequestRecord & { docId: string }) => {
    setReceiptData({
      branding: {
        companyName: 'ORBITINVEST',
        tagline: 'Invest · Grow · Prosper',
        supportEmail: 'support@orbitinvest.online',
        officeAddress: '450 Lexington Avenue, Suite 2100, New York, NY 10017',
      },
      receipt: {
        withdrawalReference: reqRow.reference,
        customerName: userProfile.fullName,
        customerId: userProfile.id,
        customerEmail: userProfile.email,
        requestedAmountUsd: reqRow.requested_amount,
        serviceFeePercent: reqRow.service_fee_percent,
        percentageFeeUsd: reqRow.total_fee,
        fixedProcessingFeeUsd: 0,
        paymentHandlingFeeUsd: 0,
        totalServiceFeeUsd: reqRow.total_fee,
        feeSettlementMode: reqRow.fee_settlement_mode,
        netAmountPaidUsd: reqRow.net_payout,
        currency: reqRow.currency,
        paymentMethod: reqRow.destination_type,
        maskedDestination: reqRow.destination_masked,
        payoutProvider: reqRow.payout_provider || 'ORBITINVEST Treasury Desk',
        payoutReference: reqRow.payout_reference || reqRow.reference,
        submittedAt: reqRow.created_at,
        approvedAt: reqRow.approved_at || null,
        completedAt: reqRow.completed_at || reqRow.updated_at,
        verifiedStatus: reqRow.status,
      },
    });
  };

  const handleDownloadReceiptJson = () => {
    if (!receiptData) return;
    const blob = new Blob([JSON.stringify(receiptData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `OrbitInvest-Receipt-${receiptData.receipt.withdrawalReference}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading || gateChecking || !overview) {
    return (
      <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-10 text-center text-sm text-slate-300">
        Verifying your investment maturity and withdrawal eligibility...
      </div>
    );
  }

  // STRICT 3-STATE ACCESS GATE: Do NOT open the withdrawal dashboard unless matured AND personally approved by Super Admin
  if (effectiveGateStatus === 'not_matured') {
    return (
      <section
        aria-label="Withdrawal Not Yet Available"
        className="max-w-2xl mx-auto rounded-2xl border border-amber-400/35 bg-gradient-to-b from-[#0E1C3A] to-[#081125] p-7 sm:p-9 space-y-5 shadow-xl"
      >
        <div className="flex items-start gap-4">
          <div className="h-12 w-12 rounded-xl border border-amber-400/40 bg-amber-500/15 flex items-center justify-center shrink-0">
            <Lock className="h-6 w-6 text-amber-300" />
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-amber-400">
              ORBITINVEST Withdrawal Access
            </p>
            <h2 className="font-display text-2xl font-bold text-white tracking-tight">
              Withdrawal Not Yet Available
            </h2>
          </div>
        </div>

        <div className="space-y-4 text-sm text-slate-200 leading-relaxed border-y border-[#1E3158] py-5">
          <p>
            Your investment has not yet reached its scheduled maturity date. Therefore, you are not
            currently eligible to request a withdrawal.
          </p>
          <p>
            Once your investment period is completed, your account will become eligible for
            administrative review. Withdrawal access will only be granted after approval by
            ORBITINVEST Administration.
          </p>
          <p>Thank you for your patience.</p>
          <p className="font-semibold text-amber-300">ORBITINVEST Investor Relations</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          {localGate.nextMaturityAt ? (
            <span className="text-xs text-slate-400">
              Next Scheduled Maturity:{' '}
              <span className="font-mono text-slate-200">
                {localGate.nextMaturityAt.slice(0, 10)}
              </span>
            </span>
          ) : (
            <span className="text-xs text-slate-400">
              Eligibility is checked automatically against your investment schedule.
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#24385E] bg-[#0B152C] hover:border-amber-400 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
            Check Status Again
          </button>
        </div>
      </section>
    );
  }

  if (effectiveGateStatus === 'awaiting_admin_approval') {
    return (
      <section
        aria-label="Awaiting Withdrawal Approval"
        className="max-w-2xl mx-auto rounded-2xl border border-sky-400/35 bg-gradient-to-b from-[#0E1C3A] to-[#081125] p-7 sm:p-9 space-y-5 shadow-xl"
      >
        <div className="flex items-start gap-4">
          <div className="h-12 w-12 rounded-xl border border-sky-400/40 bg-sky-500/15 flex items-center justify-center shrink-0">
            <ShieldAlert className="h-6 w-6 text-sky-300" />
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-sky-300">
              ORBITINVEST Administration Review
            </p>
            <h2 className="font-display text-2xl font-bold text-white tracking-tight">
              Awaiting Withdrawal Approval
            </h2>
          </div>
        </div>

        <div className="space-y-4 text-sm text-slate-200 leading-relaxed border-y border-[#1E3158] py-5">
          <p>
            Your investment period has been completed. Your account is currently awaiting
            withdrawal authorization from ORBITINVEST Administration.
          </p>
          <p>
            You will receive access to the withdrawal section once your withdrawal request
            eligibility has been reviewed and approved.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-xs text-slate-400">
            Matured Investment{localGate.maturedInvestments.length === 1 ? '' : 's'} Recorded:{' '}
            <span className="font-mono text-emerald-300 font-semibold">
              {localGate.maturedInvestments.length}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#24385E] bg-[#0B152C] hover:border-sky-400 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 text-sky-300" />
            Refresh Authorization Status
          </button>
        </div>
      </section>
    );
  }

  const { summary, feeConfig, eligibilityRules, destinationsWithIds, enabledPaymentMethods, requestsWithIds } =
    overview;
  const activeGovernance = liveGovernance || overview.governance;
  const eligibleCompletedInvestments = activeGovernance.eligibleCompletedInvestments;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl border border-[#1E3158] bg-gradient-to-r from-[#0B152C] via-[#0E1C3A] to-[#081125] p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-amber-500/15 border border-amber-400/35 text-[11px] font-bold tracking-wider text-amber-300 uppercase mb-2">
            <ShieldCheck className="h-3.5 w-3.5" />
            Strict Post-Maturity Governance &amp; Super Admin Approval
          </div>
          <h2 data-cms-key="customer.withdraw.title" className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {cms.getText('customer.withdraw.title', 'ORBITINVEST WITHDRAWAL CENTER')}
          </h2>
          <p data-cms-key="customer.withdraw.subtitle" className="text-xs sm:text-sm text-slate-300 mt-1 max-w-2xl">
            {cms.getText(
              'customer.withdraw.subtitle',
              'Verified treasury payout desk for Bank Wire & Bitcoin withdrawals. Withdrawals unlock strictly after at least one investment reaches maturity and is marked Completed by Super Admin.'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#24385E] bg-[#081125] hover:border-amber-400 text-xs font-semibold text-slate-200 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
          Refresh Summary
        </button>
      </div>

      {/* Strict Governance Blocking / Unlock Status Banner */}
      {activeGovernance.eligibleCompletedInvestments.length === 0 && (
        <div className="rounded-xl border border-amber-400/45 bg-amber-500/10 p-4 flex items-start gap-3 text-xs text-amber-100">
          <Lock className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-amber-300">
              Withdrawals Locked — Strict Investment Completion Policy
            </p>
            <p className="text-slate-200 leading-relaxed">
              {activeGovernance.blockingMessage}
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-500/45 bg-red-950/40 p-4 flex items-start gap-3 text-xs text-red-200">
          <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
          <span className="flex-1">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-red-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-500/45 bg-emerald-950/40 p-4 flex items-start gap-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
          <span className="flex-1">{successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg('')}
            className="text-emerald-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Account Summary Grid */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <div className="rounded-xl border border-amber-400/45 bg-gradient-to-br from-[#102042] to-[#081125] p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-300 flex items-center gap-1.5">
            <Wallet className="h-3.5 w-3.5" /> Withdrawable Cash
          </span>
          <p className="font-mono tabular-nums text-xl font-bold text-white">
            {formatCurrency(summary.withdrawableCashCents / 100)}
          </p>
          <p className="text-[11px] text-slate-400">Available minus reserved</p>
        </div>

        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Total Account Balance
          </span>
          <p className="font-mono tabular-nums text-lg font-bold text-white">
            {formatCurrency(summary.totalAccountBalanceCents / 100)}
          </p>
          <p className="text-[11px] text-slate-400">Cash + Principal + P&amp;L</p>
        </div>

        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Invested Principal
          </span>
          <p className="font-mono tabular-nums text-lg font-bold text-sky-300">
            {formatCurrency(summary.investedPrincipalCents / 100)}
          </p>
          <p className="text-[11px] text-slate-400">
            {summary.lockedInvestmentsCount} active/maturing · {summary.maturedInvestmentsCount} completed
          </p>
        </div>

        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Realized Profit
          </span>
          <p className="font-mono tabular-nums text-lg font-bold text-emerald-300">
            {formatCurrency(summary.realizedProfitCents / 100)}
          </p>
          <p className="text-[11px] text-slate-400">Settled &amp; verified</p>
        </div>

        <div className="rounded-xl border border-emerald-500/30 bg-[#0B152C] p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-300 flex items-center gap-1">
            <CheckCircle2 className="h-3 w-3" /> Completed Plans
          </span>
          <p className="font-mono tabular-nums text-lg font-bold text-emerald-200">
            {eligibleCompletedInvestments.length}
          </p>
          <p className="text-[10px] font-semibold text-emerald-300">
            {formatCurrency(summary.maturedPrincipalCents / 100)} completed principal
          </p>
        </div>

        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Pending / Withdrawn
          </span>
          <p className="font-mono tabular-nums text-lg font-bold text-amber-200">
            {formatCurrency(summary.pendingWithdrawalCents / 100)}
          </p>
          <p className="text-[11px] text-slate-400">
            Withdrawn: {formatCurrency(summary.totalWithdrawnCents / 100)}
          </p>
        </div>
      </section>

      {/* Main Two-Column Withdrawal Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleOpenReview}
          className="lg:col-span-7 rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E3158] pb-3">
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <ArrowUpFromLine className="h-5 w-5 text-amber-400" />
              Request Withdrawal
            </h3>
            <span className="text-[11px] font-mono text-slate-300">
              Limits: {formatCurrency(eligibilityRules.min_withdrawal_cents / 100)} –{' '}
              {formatCurrency(eligibilityRules.max_withdrawal_cents / 100)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-amber-300 font-semibold mb-1.5">
                Qualifying Completed Investment Plan
              </label>
              <select
                value={eligibleInvestmentDocId}
                onChange={(e) => setEligibleInvestmentDocId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
              >
                {eligibleCompletedInvestments.length === 0 ? (
                  <option value="">No Completed Plans Available Yet</option>
                ) : (
                  eligibleCompletedInvestments.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.planName || inv.planCode} · {formatCurrency(inv.principalCents / 100)} (Completed)
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-amber-300 font-semibold mb-1.5">
                Withdrawal Amount (USD)
              </label>
              <div className="relative">
                <span className="absolute start-3 top-1/2 -translate-y-1/2 font-mono text-slate-400">
                  $
                </span>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full ps-7 pe-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono tabular-nums text-white font-semibold"
                />
              </div>
            </div>
          </div>

          {/* Payout Method */}
          <div className="text-xs">
            <label className="block text-amber-300 font-semibold mb-1.5">
              Withdrawal Payout Method
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {(eligibilityRules.supportedMethods || ['bank_transfer', 'bitcoin']).map((m) => {
                const pm = enabledPaymentMethods.find((x) => x.id === m);
                const active = methodType === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMethodType(m);
                      const matchingSaved = destinationsWithIds.filter((d) => d.method_type === m);
                      if (matchingSaved.length === 0 && destMode === 'saved') {
                        setDestMode('new');
                      }
                    }}
                    className={`p-3 rounded-lg border text-start flex items-center gap-2.5 cursor-pointer ${
                      active
                        ? 'border-amber-400 bg-[#101E3A] text-white'
                        : 'border-[#1E3158] bg-[#081125] text-slate-300 hover:border-[#2E487D]'
                    }`}
                  >
                    {m === 'bitcoin' ? (
                      <Bitcoin className="h-4 w-4 text-amber-400 shrink-0" />
                    ) : (
                      <Landmark className="h-4 w-4 text-sky-400 shrink-0" />
                    )}
                    <div>
                      <span className="block font-bold">
                        {m === 'bitcoin' ? 'Bitcoin (BTC)' : 'Bank Transfer'}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {pm?.processing_time_label ||
                          (m === 'bitcoin' ? 'On-Chain Settlement' : 'Wire / ACH')}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Saved or New Destination Selector */}
          <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-white">
                Destination Details ({methodType === 'bitcoin' ? 'Bitcoin Wallet' : 'Bank Account'})
              </span>
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#060D1F] border border-[#1E3158]">
                <button
                  type="button"
                  onClick={() => setDestMode('saved')}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                    destMode === 'saved' ? 'bg-amber-500 text-[#060D1F]' : 'text-slate-300'
                  }`}
                >
                  Saved ({destinationsWithIds.filter((d) => d.method_type === methodType).length})
                </button>
                <button
                  type="button"
                  onClick={() => setDestMode('new')}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                    destMode === 'new' ? 'bg-amber-500 text-[#060D1F]' : 'text-slate-300'
                  }`}
                >
                  Enter New
                </button>
              </div>
            </div>

            {destMode === 'saved' ? (
              <div className="space-y-2">
                {destinationsWithIds.filter((d) => d.method_type === methodType).length === 0 ? (
                  <p className="text-slate-400">
                    No saved {methodType === 'bitcoin' ? 'Bitcoin wallet' : 'bank'} destinations yet. Switch to “Enter New” below.
                  </p>
                ) : (
                  destinationsWithIds
                    .filter((d) => d.method_type === methodType)
                    .map((d) => (
                      <div
                        key={d.docId}
                        className={`p-3 rounded-lg border flex items-center justify-between gap-3 ${
                          selectedDestDocId === d.docId
                            ? 'border-amber-400 bg-[#0F1E3C]'
                            : 'border-[#1E3158] bg-[#060D1F]'
                        }`}
                      >
                        <label className="flex items-center gap-2.5 flex-1 cursor-pointer">
                          <input
                            type="radio"
                            name="savedDest"
                            checked={selectedDestDocId === d.docId}
                            onChange={() => setSelectedDestDocId(d.docId)}
                          />
                          <div>
                            <p className="font-semibold text-white">{d.label}</p>
                            <p className="font-mono text-[11px] text-amber-300">{d.masked_summary}</p>
                          </div>
                        </label>
                        <button
                          type="button"
                          onClick={() => void handleDeactivateDestination(d.docId)}
                          className="text-red-400 hover:text-red-300 cursor-pointer p-1"
                          title="Remove destination"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                )}
              </div>
            ) : methodType === 'bank_transfer' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="Bank Name (e.g. JPMorgan Chase)"
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
                <input
                  type="text"
                  required
                  value={accountHolder}
                  onChange={(e) => setAccountHolder(e.target.value)}
                  placeholder="Account Holder Full Name"
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
                <input
                  type="text"
                  required
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  placeholder="Bank Account / IBAN Number"
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                />
                <input
                  type="text"
                  value={routingOrSwift}
                  onChange={(e) => setRoutingOrSwift(e.target.value)}
                  placeholder="Routing / SWIFT BIC (Optional)"
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                />
                <input
                  type="text"
                  value={destLabel}
                  onChange={(e) => setDestLabel(e.target.value)}
                  placeholder="Nickname (e.g. Primary Checking)"
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
                <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveDestChecked}
                    onChange={(e) => setSaveDestChecked(e.target.checked)}
                  />
                  Save bank account for future withdrawals
                </label>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={btcAddress}
                  onChange={(e) => setBtcAddress(e.target.value)}
                  placeholder="Bitcoin Mainnet Address (bc1... or 1.../3...)"
                  className="sm:col-span-2 px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                />
                <input
                  type="text"
                  value={btcNetwork}
                  onChange={(e) => setBtcNetwork(e.target.value)}
                  placeholder="Network (Bitcoin Mainnet)"
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
                <input
                  type="text"
                  value={destLabel}
                  onChange={(e) => setDestLabel(e.target.value)}
                  placeholder="Wallet Label (e.g. Ledger Cold Vault)"
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
                <label className="sm:col-span-2 inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveDestChecked}
                    onChange={(e) => setSaveDestChecked(e.target.checked)}
                  />
                  Save Bitcoin wallet address for future withdrawals
                </label>
              </div>
            )}
          </div>

          {/* Fee Settlement Mode */}
          <div className="rounded-xl border border-amber-500/35 bg-[#081125] p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="px-2.5 py-1 rounded bg-amber-500 text-[#060D1F] font-bold tracking-wider uppercase text-[11px]">
                PAY SERVICE FEE
              </span>
              <span className="text-slate-300">
                Choose how you settle the ORBITINVEST WITHDRAWAL SERVICE FEE
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setFeeSettlementMode('deduct_from_payout')}
                className={`p-3 rounded-lg border text-start cursor-pointer ${
                  feeSettlementMode === 'deduct_from_payout'
                    ? 'border-amber-400 bg-[#101E3A] text-white'
                    : 'border-[#1E3158] bg-[#060D1F] text-slate-300'
                }`}
              >
                <span className="block font-bold">Deduct from Approved Payout</span>
                <span className="block text-[11px] text-slate-400 mt-0.5">
                  Fee is netted cleanly on settlement — zero upfront transfer required.
                </span>
              </button>

              {feeConfig.allow_separate_fee_payment === 1 && (
                <button
                  type="button"
                  onClick={() => setFeeSettlementMode('separate_payment')}
                  className={`p-3 rounded-lg border text-start cursor-pointer ${
                    feeSettlementMode === 'separate_payment'
                      ? 'border-amber-400 bg-[#101E3A] text-white'
                      : 'border-[#1E3158] bg-[#060D1F] text-slate-300'
                  }`}
                >
                  <span className="block font-bold">Pay Service Fee Separately</span>
                  <span className="block text-[11px] text-slate-400 mt-0.5">
                    Receive 100% of requested payout once Super Admin verifies fee settlement.
                  </span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2.5 text-xs pt-2 border-t border-[#1E3158]">
            <label className="flex items-start gap-2.5 cursor-pointer text-slate-200">
              <input
                type="checkbox"
                checked={confirmFeeBreakdown}
                onChange={(e) => setConfirmFeeBreakdown(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I acknowledge the <strong>ORBITINVEST WITHDRAWAL SERVICE FEE</strong>
                {liveQuote
                  ? ` (${liveQuote.effectiveFeePercent.toFixed(2)}% / ${formatCurrency(liveQuote.totalFeeCents / 100)})`
                  : ''}{' '}
                calculated on my Total Withdrawal Amount, and the resulting net payout.
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer text-slate-200">
              <input
                type="checkbox"
                checked={acceptTerms}
                onChange={(e) => setAcceptTerms(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I accept OrbitInvest Withdrawal Terms &amp; Conditions (v{eligibilityRules.terms_version}).{' '}
                <button
                  type="button"
                  onClick={() => setShowTermsModal(true)}
                  className="text-amber-300 underline cursor-pointer"
                >
                  Read Terms
                </button>
              </span>
            </label>
          </div>

          <button
            type="submit"
            disabled={!liveQuote || !activeGovernance.eligible || submitting}
            className="w-full py-3 px-5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-45 text-[#060D1F] text-sm font-bold cursor-pointer"
          >
            Review &amp; Confirm Withdrawal
          </button>
        </form>

        {/* RIGHT COLUMN: Live Fee Quote & Strict Governance Checklist */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-xl border border-amber-500/45 bg-gradient-to-b from-[#0E1C3A] to-[#081125] p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold tracking-wider uppercase text-amber-300">
                ORBITINVEST WITHDRAWAL SERVICE FEE
              </h3>
              <span className="font-mono text-[11px] text-slate-400">
                {liveQuote ? `v${liveQuote.configVersion}` : 'Enter amount'}
              </span>
            </div>

            {liveQuote ? (
              <div className="space-y-3 text-xs">
                <div className="p-3.5 rounded-lg bg-[#060D1F] border border-[#1E3158] space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Total Withdrawal Amount</span>
                    <span className="font-mono font-bold text-white">
                      {formatCurrency(liveQuote.requestedAmountCents / 100)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      Service Fee ({liveQuote.effectiveServiceFeePercent.toFixed(2)}% of Total)
                    </span>
                    <span className="font-mono text-amber-300">
                      {formatCurrency(liveQuote.percentageFeeCents / 100)}
                    </span>
                  </div>
                  {liveQuote.flatFeeCents > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">Fixed Processing Fee</span>
                      <span className="font-mono text-slate-200">
                        {formatCurrency(liveQuote.flatFeeCents / 100)}
                      </span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-[#1E3158] flex justify-between font-semibold">
                    <span className="text-amber-200">
                      Total Fee ({liveQuote.effectiveFeePercent.toFixed(2)}%)
                    </span>
                    <span className="font-mono text-amber-300">
                      {formatCurrency(liveQuote.totalFeeCents / 100)}
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-lg bg-emerald-950/30 border border-emerald-500/35 flex items-center justify-between">
                  <div>
                    <span className="block text-[11px] uppercase tracking-wide text-emerald-300 font-semibold">
                      Net Payout You Will Receive ({liveQuote.currency})
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {liveQuote.feeSettlementMode === 'deduct_from_payout'
                        ? 'Fee deducted from gross withdrawal payout'
                        : '100% payout after separate fee verification'}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-2xl font-bold text-emerald-300">
                    {formatCurrency(liveQuote.netPayoutCents / 100)}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                Enter a valid amount to preview exact fee calculation.
              </p>
            )}
          </div>

          {/* Governance Checklist */}
          <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-400" />
                Withdrawal Eligibility Verification
              </h4>
              <span
                className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase ${
                  activeGovernance.eligible
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-red-500/20 text-red-300'
                }`}
              >
                {activeGovernance.eligible ? 'Eligible' : 'Blocked'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
              <div className="p-2.5 rounded bg-[#081125] border border-[#1E3158]">
                <span className="text-slate-400 block">Daily Remaining</span>
                <span className="text-white font-bold">
                  {formatCurrency(
                    Math.max(
                      0,
                      eligibilityRules.daily_limit_cents - summary.dailyWithdrawnAndPendingCents
                    ) / 100
                  )}
                </span>
              </div>
              <div className="p-2.5 rounded bg-[#081125] border border-[#1E3158]">
                <span className="text-slate-400 block">Monthly Remaining</span>
                <span className="text-white font-bold">
                  {formatCurrency(
                    Math.max(
                      0,
                      eligibilityRules.monthly_limit_cents - summary.monthlyWithdrawnAndPendingCents
                    ) / 100
                  )}
                </span>
              </div>
            </div>

            <div className="space-y-1.5 max-h-60 overflow-y-auto pe-1">
              {activeGovernance.checks.map((chk) => (
                <div
                  key={chk.key}
                  className="flex items-start justify-between gap-2 p-2 rounded bg-[#081125] border border-[#162647]"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-white block">{chk.label}</span>
                    <span className="text-[11px] text-slate-400">{chk.detail}</span>
                  </div>
                  {chk.passed ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                  )}
                </div>
              ))}
            </div>

            <p className="text-[11px] text-slate-400 pt-1">
              Schedule: {eligibilityRules.processing_time_text}
            </p>
          </div>
        </div>
      </div>

      {/* Withdrawal Tracking & History Table */}
      <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1E3158] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-white">
              Withdrawal Tracking &amp; History ({requestsWithIds.length})
            </h3>
            <p className="text-xs text-slate-400">
              Track every Super Admin review stage and download verified settlement receipts.
            </p>
          </div>
        </div>

        {requestsWithIds.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No withdrawal requests submitted yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E3158] bg-[#060D1F] text-slate-400">
                  <th className="py-3 px-4 text-start">Submitted / Ref</th>
                  <th className="py-3 px-4 text-start">Method &amp; Destination</th>
                  <th className="py-3 px-4 text-end">Requested</th>
                  <th className="py-3 px-4 text-end">Service Fee</th>
                  <th className="py-3 px-4 text-end">Net Payout</th>
                  <th className="py-3 px-4 text-start">Status</th>
                  <th className="py-3 px-4 text-end">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#162647]">
                {requestsWithIds.map((r) => {
                  const st = STATUS_STYLE[r.status] || {
                    label: r.status,
                    cls: 'bg-slate-500/15 border-slate-400/40 text-slate-300',
                  };
                  const canCancel =
                    r.status === 'PENDING_ADMIN_APPROVAL' ||
                    r.status === 'UNDER_REVIEW' ||
                    r.status === 'ADDITIONAL_VERIFICATION_REQUIRED';

                  return (
                    <tr key={r.docId} className="hover:bg-[#0D1A36]">
                      <td className="py-3 px-4">
                        <span className="font-mono font-bold text-amber-300 block">
                          {r.reference}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {formatDateTime(r.created_at)}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-semibold text-white capitalize block">
                          {r.destination_type.replace('_', ' ')}
                        </span>
                        <span className="font-mono text-[11px] text-slate-300">
                          {r.destination_masked}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums font-bold text-white">
                        {formatCurrency(r.requested_amount)}
                      </td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums text-amber-300">
                        {formatCurrency(r.total_fee)} ({r.service_fee_percent.toFixed(2)}%)
                        <span className="block text-[10px] text-slate-400">
                          {r.fee_settlement_mode === 'separate_payment'
                            ? `Fee: ${r.fee_payment_status.replace('_', ' ')}`
                            : 'Deducted'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums font-bold text-emerald-300">
                        {formatCurrency(r.net_payout)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${st.cls}`}
                        >
                          {st.label}
                        </span>
                        {r.rejection_reason && (
                          <p className="text-[11px] text-red-300 mt-1">{r.rejection_reason}</p>
                        )}
                        {r.payout_reference && (
                          <p className="text-[10px] font-mono text-emerald-300 mt-0.5">
                            Payout Ref: {r.payout_reference}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-end whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailRow(r)}
                          className="px-2.5 py-1 rounded border border-[#24385E] text-slate-200 hover:border-amber-400 cursor-pointer"
                        >
                          Details
                        </button>
                        {canCancel && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void handleCancelRequest(r)}
                            className="px-2.5 py-1 rounded border border-red-500/40 text-red-300 hover:bg-red-500/10 cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                        {r.receipt_available && (
                          <button
                            type="button"
                            onClick={() => handleOpenReceipt(r)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer"
                          >
                            <FileCheck2 className="h-3.5 w-3.5" />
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

      {/* Final Confirmation Modal */}
      {reviewStepOpen && liveQuote && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-lg w-full rounded-xl border border-amber-400/50 bg-[#0B152C] p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#1E3158] pb-3">
              <h3 className="font-display text-lg font-bold text-white">
                Final Withdrawal Confirmation
              </h3>
              <button
                type="button"
                onClick={() => setReviewStepOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2 text-xs bg-[#081125] p-4 rounded-lg border border-[#1E3158]">
              <div className="flex justify-between">
                <span className="text-slate-400">Requested Withdrawal Amount</span>
                <span className="font-mono font-bold text-white">
                  {formatCurrency(liveQuote.requestedAmountCents / 100)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">
                  ORBITINVEST WITHDRAWAL SERVICE FEE ({liveQuote.effectiveFeePercent.toFixed(2)}%)
                </span>
                <span className="font-mono font-bold text-amber-300">
                  {formatCurrency(liveQuote.totalFeeCents / 100)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Fee Settlement Mode</span>
                <span className="text-white font-semibold">
                  {liveQuote.feeSettlementMode === 'deduct_from_payout'
                    ? 'Deduct from Payout'
                    : 'Separate Fee Settlement'}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#1E3158]">
                <span className="text-emerald-300 font-bold">Net Payout Amount</span>
                <span className="font-mono text-base font-bold text-emerald-300">
                  {formatCurrency(liveQuote.netPayoutCents / 100)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Method / Currency</span>
                <span className="text-white capitalize">
                  {methodType.replace('_', ' ')} (USD)
                </span>
              </div>
            </div>
            <p className="text-[11px] text-slate-300">
              Upon submission, your withdrawal request is routed to the Super Admin Treasury Desk for
              mandatory payout verification and execution.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setReviewStepOpen(false)}
                className="px-4 py-2 rounded-lg border border-[#24385E] text-xs text-slate-300 cursor-pointer"
              >
                Edit Request
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleFinalSubmit()}
                className="px-5 py-2.5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 text-[#060D1F] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Confirm & Submit Withdrawal'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Terms Modal */}
      {showTermsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-lg w-full rounded-xl border border-[#24385E] bg-[#0B152C] p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#1E3158] pb-3">
              <h3 className="font-display text-base font-bold text-white">
                OrbitInvest Withdrawal Terms (v{eligibilityRules.terms_version})
              </h3>
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
              {feeConfig.terms_text}
            </p>
            <div className="text-end">
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="px-4 py-2 rounded-lg bg-amber-500 text-[#060D1F] text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {detailRow && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-xl w-full rounded-xl border border-[#24385E] bg-[#0B152C] p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#1E3158] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">{detailRow.reference}</h3>
                <p className="text-xs text-slate-400">
                  {detailRow.destination_masked} · {formatCurrency(detailRow.requested_amount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-xs bg-[#081125] p-4 rounded-lg border border-[#1E3158]">
              <div>
                <dt className="text-slate-400">Status</dt>
                <dd className="font-bold text-amber-300">{detailRow.status}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Net Payout</dt>
                <dd className="font-mono font-bold text-emerald-300">
                  {formatCurrency(detailRow.net_payout)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Service Fee</dt>
                <dd className="font-mono text-white">{formatCurrency(detailRow.total_fee)}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Submitted</dt>
                <dd className="text-slate-200">{formatDateTime(detailRow.created_at)}</dd>
              </div>
              {detailRow.rejection_reason && (
                <div className="col-span-2 text-red-300">
                  <dt className="font-semibold">Rejection Reason</dt>
                  <dd>{detailRow.rejection_reason}</dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      )}

      {/* Official Receipt Modal */}
      {receiptData && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="max-w-xl w-full rounded-xl border border-emerald-400/50 bg-[#0B152C] p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[#1E3158] pb-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                  {receiptData.branding.companyName} Official Settlement Receipt
                </p>
                <h3 className="font-display text-lg font-bold text-white">
                  {receiptData.receipt.withdrawalReference}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReceiptData(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs bg-[#081125] p-4 rounded-lg border border-[#1E3158]">
              <div>
                <dt className="text-slate-400">Customer Name</dt>
                <dd className="font-semibold text-white">{receiptData.receipt.customerName}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Customer Email</dt>
                <dd className="text-white">{receiptData.receipt.customerEmail}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Requested Withdrawal</dt>
                <dd className="font-mono font-bold text-white">
                  {formatCurrency(receiptData.receipt.requestedAmountUsd)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">
                  Service Fee ({receiptData.receipt.serviceFeePercent}%)
                </dt>
                <dd className="font-mono font-bold text-amber-300">
                  {formatCurrency(receiptData.receipt.totalServiceFeeUsd)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Net Amount Paid</dt>
                <dd className="font-mono font-bold text-emerald-300">
                  {formatCurrency(receiptData.receipt.netAmountPaidUsd)} {receiptData.receipt.currency}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Destination (Masked)</dt>
                <dd className="font-mono text-white">{receiptData.receipt.maskedDestination}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Payout Reference</dt>
                <dd className="font-mono text-emerald-300">{receiptData.receipt.payoutReference}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Verified Status</dt>
                <dd className="font-bold text-emerald-300">{receiptData.receipt.verifiedStatus}</dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={handleDownloadReceiptJson}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#24385E] text-xs font-semibold text-white cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Download Receipt
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Receipt
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
