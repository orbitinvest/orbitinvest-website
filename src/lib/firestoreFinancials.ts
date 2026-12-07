import { User } from 'firebase/auth';
import {
  collection,
  doc,
  DocumentData,
  DocumentReference,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  Query,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  emitIdempotentNotification,
  mapFirestoreDocToNotificationRecord,
} from './notificationService';
import {
  BankDepositAccount,
  CombinedAllocationPresetRecord,
  CombinedPortfolioRecord,
  CryptoDepositNetwork,
  CustomerHoldingRecord,
  CustomerMetrics,
  CustomerPortfolioDetail,
  CustomerSupportTicketRecord,
  CustomerWithdrawalOverview,
  DepositCenterCustomerPayload,
  DepositRecord,
  DepositRules,
  InvestmentPlan,
  InvestmentRecord,
  InvestmentTransactionRecord,
  LanguageCode,
  NotificationRecord,
  PaymentChannelAvailabilityStatus,
  PaymentMethod,
  StrategySubscriptionRecord,
  TransactionRecord,
  WithdrawalDestinationRecord,
  WithdrawalEligibilityRulesRecord,
  WithdrawalFeeConfigRecord,
  WithdrawalMethodType,
  WithdrawalRequestRecord,
} from '../types';
import {
  centsToDollars,
  computeWithdrawalFeeQuotePure,
  CryptoNetworkCodePure,
  dollarsToCents,
  isValidAddressForNetwork,
  maskBankAccount,
  maskBitcoinAddress,
  OFFICIAL_USDT_CONTRACTS,
  sharesMicroToNumber,
  validateCryptoTxHashFormat,
} from './orbitMath';
import {
  evaluateStrictWithdrawalGovernance,
  GovernedInvestmentInput,
  WithdrawalGovernanceEvaluation,
} from './withdrawalGovernance';
import { CRYPTO_NETWORK_IDS, DEFAULT_DEPOSIT_RULES } from './firestoreBootstrap';

export function timestampToIso(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return String(val);
}

/**
 * Resolves the authoritative investment maturity ISO timestamp identically across
 * client, admin, server gate, and Firestore rules (`maturityTimestamp` takes precedence over `maturityAt`).
 */
export function resolveInvestmentMaturityIso(data: Record<string, unknown>): string | null {
  if (data.maturityTimestamp) {
    const iso = timestampToIso(data.maturityTimestamp);
    if (iso) return iso;
  }
  if (data.maturityAt) {
    const iso = timestampToIso(data.maturityAt);
    if (iso) return iso;
  }
  return null;
}

export function generateSafeFirestoreId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export interface ExtendedInvestmentRecord extends InvestmentRecord {
  docId: string;
  principalCents: number;
  accruedProfitCents: number;
  completedAt: string | null;
  superAdminCompletedBy: string | null;
}

export interface CustomerOrderRequestDoc {
  id: string;
  userId: string;
  orderKind: 'single' | 'combined' | 'strategy';
  planCode: string;
  companyId: 'tesla' | 'spacex' | 'dual';
  presetCode?: string | null;
  portfolioName?: string | null;
  requestedAmountCents: number;
  teslaBps: number;
  spacexBps: number;
  cashReserveBps: number;
  cadence?: string | null;
  status: 'pending_execution' | 'executed' | 'rejected' | 'cancelled';
  rejectionReason?: string | null;
  createdAt: string;
  reviewedAt?: string | null;
}

export interface CustomerDashboardSnapshot {
  metrics: CustomerMetrics;
  deposits: DepositRecord[];
  investments: ExtendedInvestmentRecord[];
  orderRequests: CustomerOrderRequestDoc[];
  transactions: TransactionRecord[];
  notifications: NotificationRecord[];
  supportTickets: CustomerSupportTicketRecord[];
  portfolioDetail: CustomerPortfolioDetail;
}

export async function fetchCustomerDashboardSnapshot(params: {
  uid: string;
  plans: InvestmentPlan[];
  tslaPriceUsd?: number | null;
}): Promise<CustomerDashboardSnapshot> {
  const { uid, plans, tslaPriceUsd } = params;
  const planMap = new Map(plans.map((p) => [p.code, p]));
  const tslaPriceCents =
    tslaPriceUsd && Number.isFinite(tslaPriceUsd) && tslaPriceUsd > 0
      ? Math.round(tslaPriceUsd * 100)
      : null;

  const [
    cashSnap,
    depSnap,
    invSnap,
    ordSnap,
    txSnap,
    invTxSnap,
    holdSnap,
    combSnap,
    stratSnap,
    notifUserSnap,
    notifBroadcastSnap,
    wdLegacySnap,
    wdReqSnap,
    supportSnap,
  ] = await Promise.all([
    getDoc(doc(db, 'customerCashAccounts', uid)).catch(() => null),
    getDocs(query(collection(db, 'deposits'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'investments'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'orderRequests'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'transactions'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'investmentTransactions'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'customerHoldings'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'combinedPortfolios'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'strategySubscriptions'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'notifications'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'notifications'), where('isBroadcast', '==', true))).catch(() => null),
    getDocs(query(collection(db, 'withdrawals'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'withdrawalRequests'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'supportTickets'), where('userId', '==', uid))).catch(() => null),
  ]);

  const cashData = cashSnap?.exists() ? cashSnap.data() : null;
  const availableCents = Number(cashData?.availableCents || 0);
  const reservedCents = Number(cashData?.reservedCents || 0);
  const totalDepositedLedgerCents = Number(cashData?.totalDepositedCents || 0);
  const totalWithdrawnLedgerCents = Number(cashData?.totalWithdrawnCents || 0);
  const totalFeesCents = Number(cashData?.totalFeesCents || 0);
  const realizedPnlCents = Number(cashData?.realizedPnlCents || 0);

  const deposits: DepositRecord[] = (depSnap?.docs || [])
    .map((d, idx) => {
      const data = d.data();
      const amountCents = Number(data.amountCents || 0);
      return {
        id: idx + 1,
        deposit_reference: String(data.depositReference || d.id),
        user_id: idx + 1,
        plan_code: String(data.planCode || 'GENERAL'),
        amount: centsToDollars(amountCents),
        amount_cents: amountCents,
        fee_cents: Number(data.feeCents || 0),
        currency: 'USD',
        asset_symbol: String(data.assetSymbol || 'USD'),
        payment_method: String(data.paymentMethod || 'bank_transfer'),
        network_code: (data.networkCode || null) as DepositRecord['network_code'],
        sender_wallet_address:
          typeof data.senderWalletAddress === 'string' ? data.senderWalletAddress : null,
        receiving_target_snapshot:
          typeof data.receivingTargetSnapshot === 'string' ? data.receivingTargetSnapshot : null,
        token_contract_address:
          typeof data.tokenContractAddress === 'string' ? data.tokenContractAddress : null,
        transaction_ref: String(data.transactionRef || ''),
        receipt_filename: String(data.receiptId || ''),
        receipt_original_name: String(data.receiptOriginalName || 'receipt'),
        receipt_mime: String(data.receiptMime || ''),
        status: String(data.status || 'PENDING') as DepositRecord['status'],
        lifecycle_status: data.lifecycleStatus as DepositRecord['lifecycle_status'],
        rejection_reason: typeof data.rejectionReason === 'string' ? data.rejectionReason : null,
        flagged_suspicious: data.flaggedSuspicious ? 1 : 0,
        created_at: timestampToIso(data.createdAt),
        reviewed_at: data.reviewedAt ? timestampToIso(data.reviewedAt) : null,
      };
    })
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

  const investments: ExtendedInvestmentRecord[] = (invSnap?.docs || [])
    .map((d, idx) => {
      const data = d.data();
      const principalCents = Number(data.principalCents || 0);
      const accruedProfitCents = Number(data.accruedProfitCents || 0);
      const plan = planMap.get(String(data.planCode || ''));
      return {
        id: idx + 1,
        docId: d.id,
        user_id: idx + 1,
        plan_code: String(data.planCode || ''),
        plan_name: plan?.name || String(data.planCode || ''),
        category_group: (data.portfolioType || plan?.category_group || 'strategy') as
          | 'tesla'
          | 'spacex'
          | 'combined'
          | 'strategy',
        principal_amount: centsToDollars(principalCents),
        principalCents,
        accrued_profit: centsToDollars(accruedProfitCents),
        accruedProfitCents,
        status: String(data.status || 'active') as InvestmentRecord['status'],
        reconciliation_status: (data.reconciliationStatus || 'reconciled') as
          | 'reconciled'
          | 'pending_custody'
          | 'closed',
        started_at: timestampToIso(data.startedAt),
        maturity_at: resolveInvestmentMaturityIso(data as Record<string, unknown>),
        completedAt: data.completedAt ? timestampToIso(data.completedAt) : null,
        superAdminCompletedBy:
          typeof data.superAdminCompletedBy === 'string' ? data.superAdminCompletedBy : null,
      };
    })
    .sort((a, b) => (b.started_at || '').localeCompare(a.started_at || ''));

  const orderRequests: CustomerOrderRequestDoc[] = (ordSnap?.docs || [])
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        userId: String(data.userId || ''),
        orderKind: (data.orderKind || 'single') as CustomerOrderRequestDoc['orderKind'],
        planCode: String(data.planCode || ''),
        companyId: (data.companyId || 'tesla') as CustomerOrderRequestDoc['companyId'],
        presetCode: typeof data.presetCode === 'string' ? data.presetCode : null,
        portfolioName: typeof data.portfolioName === 'string' ? data.portfolioName : null,
        requestedAmountCents: Number(data.requestedAmountCents || 0),
        teslaBps: Number(data.teslaBps || 0),
        spacexBps: Number(data.spacexBps || 0),
        cashReserveBps: Number(data.cashReserveBps || 0),
        cadence: typeof data.cadence === 'string' ? data.cadence : null,
        status: (data.status || 'pending_execution') as CustomerOrderRequestDoc['status'],
        rejectionReason: typeof data.rejectionReason === 'string' ? data.rejectionReason : null,
        createdAt: timestampToIso(data.createdAt),
        reviewedAt: data.reviewedAt ? timestampToIso(data.reviewedAt) : null,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const transactions: TransactionRecord[] = (txSnap?.docs || [])
    .map((d, idx) => {
      const data = d.data();
      return {
        id: idx + 1,
        user_id: idx + 1,
        type: String(data.type || 'deposit') as TransactionRecord['type'],
        plan_code: typeof data.planCode === 'string' ? data.planCode : null,
        amount: centsToDollars(Number(data.amountCents || 0)),
        direction: (data.direction || 'credit') as TransactionRecord['direction'],
        status: (data.status || 'completed') as TransactionRecord['status'],
        reference: String(data.reference || d.id),
        description: String(data.description || ''),
        created_at: timestampToIso(data.createdAt),
      };
    })
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

  const seenNotif = new Set<string>();
  const notifications: NotificationRecord[] = [...(notifUserSnap?.docs || []), ...(notifBroadcastSnap?.docs || [])]
    .filter((d) => {
      if (seenNotif.has(d.id)) return false;
      seenNotif.add(d.id);
      return true;
    })
    .map((d) => mapFirestoreDocToNotificationRecord(d.id, d.data(), 'notifications'))
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

  const supportTickets: CustomerSupportTicketRecord[] = (supportSnap?.docs || [])
    .map((d) => {
      const data = d.data();
      return {
        docId: d.id,
        subject: String(data.subject || ''),
        message: String(data.message || ''),
        customerLanguage:
          typeof data.customerLanguage === 'string' ? (data.customerLanguage as LanguageCode) : null,
        status: (data.status || 'open') as CustomerSupportTicketRecord['status'],
        adminReply: typeof data.adminReply === 'string' ? data.adminReply : null,
        adminReplyOriginal:
          typeof data.adminReplyOriginal === 'string' ? data.adminReplyOriginal : null,
        adminReplyLanguage:
          typeof data.adminReplyLanguage === 'string'
            ? (data.adminReplyLanguage as LanguageCode)
            : null,
        translationStatus:
          typeof data.translationStatus === 'string' ? data.translationStatus : null,
        createdAt: timestampToIso(data.createdAt),
        resolvedAt: data.resolvedAt ? timestampToIso(data.resolvedAt) : null,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const holdings: CustomerHoldingRecord[] = (holdSnap?.docs || []).map((d, idx) => {
    const data = d.data();
    const sharesMicro = Number(data.sharesMicro || 0);
    const costBasisCents = Number(data.costBasisCents || 0);
    const avgCostCents = typeof data.avgCostCents === 'number' ? data.avgCostCents : null;
    const isTesla = data.companyId === 'tesla';
    const currentPriceCents = isTesla ? tslaPriceCents : null;
    const marketValueUsd =
      currentPriceCents && sharesMicro > 0
        ? centsToDollars(Math.round((sharesMicro * currentPriceCents) / 1_000_000))
        : null;
    const unrealizedPnlUsd =
      marketValueUsd !== null ? Number((marketValueUsd - centsToDollars(costBasisCents)).toFixed(2)) : null;

    return {
      id: idx + 1,
      user_id: idx + 1,
      company_id: (data.companyId || null) as CustomerHoldingRecord['company_id'],
      symbol: typeof data.symbol === 'string' ? data.symbol : null,
      portfolio_type: (data.portfolioType || 'tesla') as CustomerHoldingRecord['portfolio_type'],
      plan_code: String(data.planCode || ''),
      plan_name: planMap.get(String(data.planCode || ''))?.name || null,
      combined_portfolio_id: null,
      strategy_subscription_id: null,
      shares_micro: sharesMicro,
      shares: sharesMicroToNumber(sharesMicro),
      avg_cost_usd: avgCostCents !== null ? centsToDollars(avgCostCents) : null,
      cost_basis_usd: centsToDollars(costBasisCents),
      cost_basis_cents: costBasisCents,
      realized_pnl_usd: centsToDollars(Number(data.realizedPnlCents || 0)),
      current_price_usd: currentPriceCents !== null ? centsToDollars(currentPriceCents) : null,
      market_value_usd: marketValueUsd,
      unrealized_pnl_usd: unrealizedPnlUsd,
      quote_status: isTesla && tslaPriceCents ? 'live' : 'unconfigured',
      reconciliation_status: (data.reconciliationStatus || 'reconciled') as CustomerHoldingRecord['reconciliation_status'],
      custody_ref: typeof data.custodyRef === 'string' ? data.custodyRef : null,
      created_at: timestampToIso(data.createdAt),
      updated_at: timestampToIso(data.updatedAt),
    };
  });

  const combinedPortfolios: CombinedPortfolioRecord[] = (combSnap?.docs || []).map((d, idx) => {
    const data = d.data();
    const teslaSharesMicro = Number(data.teslaSharesMicro || 0);
    const spacexSharesMicro = Number(data.spacexSharesMicro || 0);
    return {
      id: idx + 1,
      user_id: idx + 1,
      plan_code: String(data.planCode || 'CMBX'),
      preset_code: String(data.presetCode || 'PRESET_50_50'),
      portfolio_name: String(data.portfolioName || 'Combined Dual Mandate'),
      tesla_bps: Number(data.teslaBps || 5000),
      spacex_bps: Number(data.spacexBps || 5000),
      tesla_percent: Number(data.teslaBps || 5000) / 100,
      spacex_percent: Number(data.spacexBps || 5000) / 100,
      total_invested_usd: centsToDollars(Number(data.totalInvestedCents || 0)),
      fee_usd: centsToDollars(Number(data.feeCents || 0)),
      net_allocated_usd: centsToDollars(Number(data.netAllocatedCents || 0)),
      tesla_allocated_usd: centsToDollars(Number(data.teslaAllocatedCents || 0)),
      spacex_allocated_usd: centsToDollars(Number(data.spacexAllocatedCents || 0)),
      tesla_shares: sharesMicroToNumber(teslaSharesMicro),
      spacex_shares: sharesMicroToNumber(spacexSharesMicro),
      tesla_avg_price_usd:
        typeof data.teslaAvgPriceCents === 'number' ? centsToDollars(data.teslaAvgPriceCents) : null,
      spacex_avg_price_usd:
        typeof data.spacexAvgPriceCents === 'number'
          ? centsToDollars(data.spacexAvgPriceCents)
          : null,
      verified_market_value_usd: null,
      realized_pnl_usd: centsToDollars(Number(data.realizedPnlCents || 0)),
      unrealized_pnl_usd: null,
      reconciliation_status: String(data.reconciliationStatus || 'reconciled'),
      status: String(data.status || 'active'),
      created_at: timestampToIso(data.createdAt),
    };
  });

  const strategySubscriptions: StrategySubscriptionRecord[] = (stratSnap?.docs || []).map(
    (d, idx) => {
      const data = d.data();
      return {
        id: idx + 1,
        user_id: idx + 1,
        plan_code: String(data.planCode || ''),
        strategy_name: String(data.strategyName || data.planCode || ''),
        allocated_usd: centsToDollars(Number(data.allocatedCents || 0)),
        fee_usd: centsToDollars(Number(data.feeCents || 0)),
        net_allocated_usd: centsToDollars(Number(data.netAllocatedCents || 0)),
        tesla_percent: Number(data.teslaBps || 0) / 100,
        spacex_percent: Number(data.spacexBps || 0) / 100,
        cash_reserve_percent: Number(data.cashReserveBps || 0) / 100,
        cadence: String(data.cadence || 'Monthly'),
        realized_pnl_usd: centsToDollars(Number(data.realizedPnlCents || 0)),
        reconciliation_status: String(data.reconciliationStatus || 'reconciled'),
        status: String(data.status || 'active'),
        created_at: timestampToIso(data.createdAt),
      };
    }
  );

  const investmentTransactions: InvestmentTransactionRecord[] = (invTxSnap?.docs || [])
    .map((d, idx) => {
      const data = d.data();
      return {
        id: idx + 1,
        user_id: idx + 1,
        holding_id: null,
        combined_portfolio_id: null,
        strategy_subscription_id: null,
        company_id: typeof data.companyId === 'string' ? data.companyId : null,
        symbol: typeof data.symbol === 'string' ? data.symbol : null,
        plan_code: typeof data.planCode === 'string' ? data.planCode : null,
        tx_type: String(data.txType || 'allocation'),
        direction: String(data.direction || 'allocate'),
        gross_amount_usd: centsToDollars(Number(data.grossAmountCents || 0)),
        fee_usd: centsToDollars(Number(data.feeCents || 0)),
        net_amount_usd: centsToDollars(Number(data.netAmountCents || 0)),
        shares_delta: sharesMicroToNumber(Number(data.sharesDeltaMicro || 0)),
        execution_price_usd:
          typeof data.executionPriceCents === 'number'
            ? centsToDollars(data.executionPriceCents)
            : null,
        reconciliation_status: String(data.reconciliationStatus || 'reconciled'),
        external_payment_ref:
          typeof data.externalPaymentRef === 'string' ? data.externalPaymentRef : null,
        brokerage_custody_ref:
          typeof data.brokerageCustodyRef === 'string' ? data.brokerageCustodyRef : null,
        idempotency_key: typeof data.idempotencyKey === 'string' ? data.idempotencyKey : null,
        description: String(data.description || ''),
        created_at: timestampToIso(data.createdAt),
      };
    })
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

  const pendingDepositsCents = deposits
    .filter((d) => d.status === 'PENDING')
    .reduce((acc, d) => acc + (d.amount_cents || 0), 0);

  const approvedDepositsCents = deposits
    .filter((d) => d.status === 'APPROVED')
    .reduce((acc, d) => acc + (d.amount_cents || 0), 0);

  const totalInvestedCents = investments
    .filter((i) => i.status !== 'closed')
    .reduce((acc, i) => acc + i.principalCents, 0);

  const accruedInvestmentsCents = investments.reduce((acc, i) => acc + i.accruedProfitCents, 0);

  const pendingLegacyWdCents = (wdLegacySnap?.docs || [])
    .filter((d) => d.data().status === 'pending')
    .reduce((acc, d) => acc + Number(d.data().amountCents || 0), 0);
  const pendingReqWdCents = (wdReqSnap?.docs || [])
    .filter((d) =>
      [
        'SUBMITTED',
        'PENDING_ADMIN_APPROVAL',
        'UNDER_REVIEW',
        'ADDITIONAL_VERIFICATION_REQUIRED',
        'APPROVED',
        'PAYMENT_PROCESSING',
      ].includes(String(d.data().status || ''))
    )
    .reduce((acc, d) => acc + Number(d.data().grossAmountCents || 0), 0);

  const totalDepositedUsd = centsToDollars(
    totalDepositedLedgerCents > 0 ? totalDepositedLedgerCents : approvedDepositsCents
  );
  const availableUsd = centsToDollars(availableCents);
  const reservedUsd = centsToDollars(reservedCents);
  const holdingsCostBasisUsd = holdings.reduce((sum, h) => sum + h.cost_basis_usd, 0);
  const totalInvestedUsd = centsToDollars(totalInvestedCents);
  const accruedProfitUsd = centsToDollars(realizedPnlCents + accruedInvestmentsCents);
  const currentBalanceUsd = Number((availableUsd + totalInvestedUsd + accruedProfitUsd).toFixed(2));

  const metrics: CustomerMetrics = {
    totalDeposited: totalDepositedUsd,
    totalInvested: totalInvestedUsd,
    currentBalance: currentBalanceUsd,
    accruedProfit: accruedProfitUsd,
    totalWithdrawals: centsToDollars(totalWithdrawnLedgerCents),
    pendingDeposits: centsToDollars(pendingDepositsCents),
    pendingWithdrawals: centsToDollars(Math.max(pendingLegacyWdCents, pendingReqWdCents)),
    completedTransactionsCount: transactions.filter((t) => t.status === 'completed').length,
    availableCash: availableUsd,
    reservedCash: reservedUsd,
    withdrawableCash: centsToDollars(Math.max(0, availableCents - reservedCents)),
    holdingsCostBasis: holdingsCostBasisUsd,
    totalFees: centsToDollars(totalFeesCents),
  };

  const portfolioDetail: CustomerPortfolioDetail = {
    cashAccount: {
      available_usd: availableUsd,
      reserved_usd: reservedUsd,
      total_deposited_usd: totalDepositedUsd,
      total_withdrawn_usd: centsToDollars(totalWithdrawnLedgerCents),
      total_fees_usd: centsToDollars(totalFeesCents),
      realized_pnl_usd: centsToDollars(realizedPnlCents),
    },
    holdings,
    combinedPortfolios,
    strategySubscriptions,
    investmentTransactions,
    quotesStatus: {
      tesla: {
        symbol: 'TSLA',
        priceCents: tslaPriceCents,
        fetchedAt: tslaPriceCents ? new Date().toISOString() : null,
        isStale: false,
        status: tslaPriceCents ? 'live' : 'unconfigured',
      },
      spacex: {
        symbol: 'PRIVATELY_HELD',
        priceCents: null,
        fetchedAt: null,
        isStale: false,
        status: 'private',
      },
    },
  };

  return {
    metrics,
    deposits,
    investments,
    orderRequests,
    transactions,
    notifications,
    supportTickets,
    portfolioDetail,
  };
}

export async function readDocFresh<T = DocumentData>(ref: DocumentReference<T>) {
  try {
    return await getDocFromServer(ref);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
      throw err;
    }
    return await getDoc(ref);
  }
}

export async function readQueryFresh<T = DocumentData>(q: Query<T>) {
  try {
    return await getDocsFromServer(q);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
      throw err;
    }
    return await getDocs(q);
  }
}

export async function fetchCustomerDepositCenter(params: {
  uid: string;
  paymentMethods?: PaymentMethod[];
  bankAccounts?: BankDepositAccount[];
  cryptoNetworks?: CryptoDepositNetwork[];
  btcUsdPrice?: number | null;
}): Promise<DepositCenterCustomerPayload> {
  const { uid, btcUsdPrice } = params;
  const loadErrors: string[] = [];

  const [rulesSnap, depSnap, pmSnap, bankSnap] = await Promise.all([
    getDoc(doc(db, 'depositRules', 'default')).catch(() => null),
    getDocs(query(collection(db, 'deposits'), where('userId', '==', uid))).catch((err) => {
      loadErrors.push(`deposits: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }),
    getDocs(collection(db, 'paymentMethods')).catch((err) => {
      loadErrors.push(`paymentMethods: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }),
    getDocs(
      query(
        collection(db, 'bankDepositAccounts'),
        where('isActive', '==', true),
        where('isArchived', '==', false)
      )
    ).catch((err) => {
      loadErrors.push(`bankDepositAccounts: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }),
  ]);

  const pmDocsById = new Map<string, Record<string, unknown>>();
  (pmSnap?.docs || []).forEach((snap) => {
    pmDocsById.set(snap.id, snap.data() as Record<string, unknown>);
  });
  const bankPmData = pmDocsById.get('bank_transfer') || null;
  const btcPmData = pmDocsById.get('bitcoin') || null;

  // Only read cryptoDepositNetworks documents that are explicitly enabled in paymentMethods,
  // avoiding Firestore HTTP 403 PERMISSION_DENIED errors on disabled/unconfigured network docs.
  const enabledCryptoNetworkIds: Array<(typeof CRYPTO_NETWORK_IDS)[number]> = [];
  if (btcPmData?.isEnabled === true) enabledCryptoNetworkIds.push('BTC_MAINNET');
  if (pmDocsById.get('usdt_trc20')?.isEnabled === true) enabledCryptoNetworkIds.push('USDT_TRC20');
  if (pmDocsById.get('usdt_erc20')?.isEnabled === true) enabledCryptoNetworkIds.push('USDT_ERC20');
  if (pmDocsById.get('usdt_bep20')?.isEnabled === true) enabledCryptoNetworkIds.push('USDT_BEP20');

  const cryptoSnaps =
    enabledCryptoNetworkIds.length > 0
      ? await Promise.all(
          enabledCryptoNetworkIds.map(async (networkId) => {
            try {
              const snap = await getDoc(doc(db, 'cryptoDepositNetworks', networkId));
              return snap.exists() ? snap : null;
            } catch {
              return null;
            }
          })
        )
      : [];

  let rules: DepositRules = { ...DEFAULT_DEPOSIT_RULES };
  if (rulesSnap?.exists()) {
    const d = rulesSnap.data();
    rules = {
      id: 1,
      min_deposit_cents: Number(d.minDepositCents || 10000),
      max_deposit_cents: Number(d.maxDepositCents || 100000000),
      daily_limit_cents: typeof d.dailyLimitCents === 'number' ? d.dailyLimitCents : null,
      monthly_limit_cents: typeof d.monthlyLimitCents === 'number' ? d.monthlyLimitCents : null,
      request_expiry_minutes: Number(d.requestExpiryMinutes || 120),
      require_receipt_upload: d.requireReceiptUpload === false ? 0 : 1,
      require_tx_reference: d.requireTxReference === false ? 0 : 1,
      btc_confirmations_required: Number(d.btcConfirmationsRequired || 3),
      bank_processing_note: String(d.bankProcessingNote || DEFAULT_DEPOSIT_RULES.bank_processing_note),
      btc_processing_note: String(d.btcProcessingNote || DEFAULT_DEPOSIT_RULES.btc_processing_note),
      usdt_processing_note: String(d.usdtProcessingNote || DEFAULT_DEPOSIT_RULES.usdt_processing_note),
      verification_mode: String(d.verificationMode || 'manual'),
      suspicious_threshold_cents:
        typeof d.suspiciousThresholdCents === 'number' ? d.suspiciousThresholdCents : null,
      require_additional_info_above_cents:
        typeof d.requireAdditionalInfoAboveCents === 'number'
          ? d.requireAdditionalInfoAboveCents
          : null,
      auto_credit_enabled: 0,
    };
  }

  const deposits: DepositRecord[] = (depSnap?.docs || [])
    .map((docSnap, idx) => {
      const data = docSnap.data();
      const amountCents = Number(data.amountCents || 0);
      return {
        id: idx + 1,
        deposit_reference: String(data.depositReference || docSnap.id),
        user_id: idx + 1,
        plan_code: String(data.planCode || 'GENERAL'),
        amount: centsToDollars(amountCents),
        amount_cents: amountCents,
        fee_cents: Number(data.feeCents || 0),
        currency: 'USD',
        asset_symbol: String(data.assetSymbol || 'USD'),
        payment_method: String(data.paymentMethod || 'bank_transfer'),
        network_code: (data.networkCode || null) as DepositRecord['network_code'],
        sender_wallet_address:
          typeof data.senderWalletAddress === 'string' ? data.senderWalletAddress : null,
        receiving_target_snapshot:
          typeof data.receivingTargetSnapshot === 'string' ? data.receivingTargetSnapshot : null,
        token_contract_address:
          typeof data.tokenContractAddress === 'string' ? data.tokenContractAddress : null,
        transaction_ref: String(data.transactionRef || ''),
        receipt_filename: String(data.receiptId || ''),
        receipt_original_name: String(data.receiptOriginalName || 'receipt'),
        receipt_mime: String(data.receiptMime || ''),
        status: String(data.status || 'PENDING') as DepositRecord['status'],
        lifecycle_status: data.lifecycleStatus as DepositRecord['lifecycle_status'],
        rejection_reason: typeof data.rejectionReason === 'string' ? data.rejectionReason : null,
        flagged_suspicious: data.flaggedSuspicious ? 1 : 0,
        created_at: timestampToIso(data.createdAt),
        reviewed_at: data.reviewedAt ? timestampToIso(data.reviewedAt) : null,
      };
    })
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

  const nowMs = Date.now();
  const dailyUsedCents = deposits
    .filter((d) => d.status !== 'REJECTED' && d.status !== 'REVERSED' && nowMs - Date.parse(d.created_at || '') < 86_400_000)
    .reduce((s, d) => s + (d.amount_cents || 0), 0);
  const monthlyUsedCents = deposits
    .filter((d) => d.status !== 'REJECTED' && d.status !== 'REVERSED' && nowMs - Date.parse(d.created_at || '') < 30 * 86_400_000)
    .reduce((s, d) => s + (d.amount_cents || 0), 0);

  // Authoritative Firestore bank accounts only — never hardcoded fallbacks
  const activeBankAccounts: BankDepositAccount[] = (bankSnap?.docs || [])
    .map((snap, idx) => {
      const d = snap.data();
      return {
        id: idx + 1,
        label: String(d.label || 'Bank Account'),
        bank_name: String(d.bankName || ''),
        account_holder: String(d.accountHolder || ''),
        account_number: String(d.accountNumber || ''),
        routing_or_swift: typeof d.routingOrSwift === 'string' ? d.routingOrSwift : null,
        bank_country: String(d.bankCountry || 'United States'),
        account_type: String(d.accountType || 'Escrow'),
        currency: String(d.currency || 'USD'),
        min_amount_cents: typeof d.minAmountCents === 'number' ? d.minAmountCents : null,
        max_amount_cents: typeof d.maxAmountCents === 'number' ? d.maxAmountCents : null,
        processing_time_label: String(d.processingTimeLabel || '1–2 Business Days'),
        instructions: String(d.instructions || ''),
        is_active: d.isActive === true ? 1 : 0,
        is_default: d.isDefault ? 1 : 0,
        is_archived: d.isArchived ? 1 : 0,
        updated_at: typeof d.updatedAt === 'string' ? d.updatedAt : undefined,
      };
    })
    .filter(
      (b) =>
        b.is_active === 1 &&
        !b.is_archived &&
        b.bank_name.trim().length > 0 &&
        b.account_holder.trim().length > 0 &&
        b.account_number.trim().length >= 2
    );

  // Authoritative Firestore crypto networks only — never hardcoded fallbacks
  const liveCryptoNetworks: CryptoDepositNetwork[] = cryptoSnaps
    .filter((snap): snap is NonNullable<typeof snap> => Boolean(snap && snap.exists()))
    .map((snap) => {
      const d = snap.data();
      const addr = typeof d.receivingWalletAddress === 'string' ? d.receivingWalletAddress.trim() : null;
      const isConfigured = Boolean(addr && addr.length >= 26);
      return {
        id: snap.id,
        method_type: d.methodType === 'bitcoin' ? 'bitcoin' : 'usdt',
        asset_symbol: d.assetSymbol === 'BTC' ? 'BTC' : 'USDT',
        network_code: d.networkCode as CryptoDepositNetwork['network_code'],
        display_name: String(d.networkLabel || snap.id),
        receiving_wallet_address: isConfigured ? addr : null,
        token_contract_address:
          typeof d.tokenContractAddress === 'string' ? d.tokenContractAddress : null,
        contract_verified: 1,
        min_amount: Math.round(Number(d.minAmountCents || 10000) / 100),
        max_amount: Math.round(Number(d.maxAmountCents || 100000000) / 100),
        confirmations_required: Number(d.requiredConfirmations || 3),
        expected_processing_time: String(d.processingTimeLabel || '15–60 Minutes'),
        instructions: String(d.instructions || ''),
        warning_message: String(d.networkWarning || ''),
        verification_mode: 'manual',
        is_enabled: d.isEnabled === true && isConfigured ? 1 : 0,
        config_version: 1,
        isConfigured,
        updated_at: typeof d.updatedAt === 'string' ? d.updatedAt : undefined,
      };
    });

  const bankPmExists = Boolean(bankPmData);
  const bankPmEnabled = Boolean(bankPmData && bankPmData.isEnabled === true);
  const bankStatus: PaymentChannelAvailabilityStatus = !bankPmExists
    ? 'uninitialized'
    : bankPmEnabled && activeBankAccounts.length > 0
      ? 'enabled'
      : 'disabled';

  const btcPmExists = Boolean(btcPmData);
  const btcPmEnabled = Boolean(btcPmData && btcPmData.isEnabled === true);
  const btcNet =
    liveCryptoNetworks.find((n) => n.network_code === 'BTC_MAINNET' && n.is_enabled === 1 && n.isConfigured) ||
    null;
  const btcStatus: PaymentChannelAvailabilityStatus = !btcPmExists
    ? 'uninitialized'
    : btcPmEnabled && Boolean(btcNet?.receiving_wallet_address)
      ? 'enabled'
      : 'disabled';

  const usdtNets = liveCryptoNetworks.filter(
    (n) =>
      n.method_type === 'usdt' &&
      n.is_enabled === 1 &&
      Boolean(n.isConfigured) &&
      Boolean(n.receiving_wallet_address)
  );
  const usdtStatus: PaymentChannelAvailabilityStatus =
    usdtNets.length > 0 ? 'enabled' : bankPmExists || btcPmExists ? 'disabled' : 'uninitialized';

  return {
    brandName: 'ORBITINVEST DEPOSIT CENTER',
    tagline: 'Fund Your Account. Invest With Confidence.',
    supportedMethods: {
      bankTransfer: {
        enabled: bankStatus === 'enabled',
        status: bankStatus,
        accounts: bankStatus === 'enabled' ? activeBankAccounts : [],
        processingNote: rules.bank_processing_note,
      },
      bitcoin: {
        enabled: btcStatus === 'enabled',
        status: btcStatus,
        network: btcStatus === 'enabled' ? btcNet : null,
        processingNote: rules.btc_processing_note,
      },
      usdt: {
        enabled: usdtStatus === 'enabled',
        status: usdtStatus,
        networks: usdtStatus === 'enabled' ? usdtNets : [],
        processingNote: rules.usdt_processing_note || 'USDT TRC20 / ERC20 / BEP20',
      },
    },
    configDiagnostics: {
      hasFirestorePaymentMethods: bankPmExists || btcPmExists || usdtNets.length > 0,
      loadErrors,
    },
    rules,
    usageLimits: {
      dailyUsedUsd: centsToDollars(dailyUsedCents),
      monthlyUsedUsd: centsToDollars(monthlyUsedCents),
      dailyLimitUsd: rules.daily_limit_cents ? centsToDollars(rules.daily_limit_cents) : null,
      monthlyLimitUsd: rules.monthly_limit_cents ? centsToDollars(rules.monthly_limit_cents) : null,
    },
    indicativeRates: {
      btcUsd: btcUsdPrice && btcUsdPrice > 0 ? btcUsdPrice : null,
      usdtUsd: 1,
      source: btcUsdPrice ? 'Live Market Reference' : 'Super Admin Treasury Rate',
    },
    deposits,
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Could not read uploaded receipt file.'));
    reader.readAsDataURL(file);
  });
}

export async function submitCustomerDeposit(params: {
  firebaseUser: User;
  planCode: string;
  amountUsd: number;
  paymentMethod: 'bank_transfer' | 'bitcoin' | 'usdt';
  networkCode?: CryptoNetworkCodePure | null;
  transactionRef: string;
  senderWalletAddress?: string;
  receivingTargetSnapshot?: string;
  receiptFile: File;
}): Promise<{ depositId: string; depositReference: string; status: 'PENDING' }> {
  const { firebaseUser } = params;

  // 1. Verify email verification (either Firebase Auth native verified JWT claim or server-verified 6-digit OTP proof)
  await firebaseUser.reload().catch(() => {});
  const tokenResult = await firebaseUser.getIdTokenResult(true);
  const emailVerifiedClaim = tokenResult.claims?.email_verified === true;
  const userSnap = await readDocFresh(doc(db, 'users', firebaseUser.uid)).catch(() => null);
  let serverOtpVerified = false;
  if (!(firebaseUser.emailVerified && emailVerifiedClaim)) {
    if (typeof window !== 'undefined' && typeof fetch === 'function' && tokenResult.token) {
      try {
        const verifyRes = await fetch('/api/auth/verification-status', {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${tokenResult.token}`,
          },
          cache: 'no-store',
        });
        if (verifyRes.ok) {
          const verifyJson = (await verifyRes.json()) as { verified?: boolean };
          serverOtpVerified = verifyJson?.verified === true;
        }
      } catch {
        serverOtpVerified = false;
      }
    } else {
      const proofVal = userSnap?.exists() ? userSnap.data()?.emailVerificationProof : null;
      serverOtpVerified = Boolean(
        userSnap?.exists() &&
          (userSnap.data()?.emailVerified === true ||
            (typeof proofVal === 'string' && /^v1\.[0-9a-f]{64}$/.test(proofVal)))
      );
    }
  }
  if (!((firebaseUser.emailVerified && emailVerifiedClaim) || serverOtpVerified)) {
    throw new Error(
      'Your email address must be verified with the 6-digit verification code before submitting a deposit.'
    );
  }

  // 2. Check customer suspension state before attempting Firestore write
  if (userSnap?.exists() && userSnap.data()?.status !== 'active') {
    throw new Error(
      'Your account is currently suspended from submitting deposits. Please contact ORBITINVEST support.'
    );
  }

  const amountCents = dollarsToCents(params.amountUsd);
  if (amountCents < 1000) {
    throw new Error('Deposit amount must be at least $10.00.');
  }
  const cleanRef = params.transactionRef.trim();
  if (cleanRef.length < 2 || cleanRef.length > 120) {
    throw new Error('Enter a valid transaction reference or TXID hash (2–120 characters).');
  }

  const allowedMimes = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
  const mime = params.receiptFile.type || 'image/png';
  if (!allowedMimes.includes(mime)) {
    throw new Error('Receipt must be a PNG, JPEG, WEBP image, or PDF document.');
  }
  if (params.receiptFile.size <= 0 || params.receiptFile.size > 540_000) {
    throw new Error('Receipt file must be 540 KB or smaller for secure Firestore custody storage.');
  }

  const dataBase64 = await fileToBase64(params.receiptFile);
  if (dataBase64.length > 745_000) {
    throw new Error('Encoded receipt exceeds maximum permitted size (540 KB file limit).');
  }

  let networkCode: 'BANK_WIRE' | CryptoNetworkCodePure = 'BANK_WIRE';
  let assetSymbol: 'USD' | 'BTC' | 'USDT' = 'USD';
  let tokenContractAddress: string | null = null;

  if (params.paymentMethod === 'bitcoin') {
    networkCode = 'BTC_MAINNET';
    assetSymbol = 'BTC';
    const check = validateCryptoTxHashFormat('BTC_MAINNET', cleanRef);
    if (!check.validFormat) {
      throw new Error(check.reason || 'Invalid Bitcoin TXID format.');
    }
  } else if (params.paymentMethod === 'usdt') {
    if (!params.networkCode || !['TRC20', 'ERC20', 'BEP20'].includes(params.networkCode)) {
      throw new Error('Select a valid USDT network (TRC20, ERC20, or BEP20).');
    }
    const usdtNet = params.networkCode as 'TRC20' | 'ERC20' | 'BEP20';
    networkCode = usdtNet;
    assetSymbol = 'USDT';
    tokenContractAddress = OFFICIAL_USDT_CONTRACTS[usdtNet];
    const check = validateCryptoTxHashFormat(usdtNet, cleanRef);
    if (!check.validFormat) {
      throw new Error(check.reason || `Invalid ${usdtNet} transaction hash format.`);
    }
  }

  // 3. Verify authoritative Firestore payment channel is initialized & enabled before writeBatch
  if (params.paymentMethod === 'bank_transfer') {
    const pmSnap = await readDocFresh(doc(db, 'paymentMethods', 'bank_transfer'));
    if (!pmSnap.exists()) {
      throw new Error(
        'Bank Transfer deposits are not yet initialized by a Super Administrator. Please contact support or try again later.'
      );
    }
    if (pmSnap.data()?.isEnabled !== true) {
      throw new Error(
        'Bank Transfer deposits are currently disabled by the Super Administrator.'
      );
    }
  } else if (params.paymentMethod === 'bitcoin') {
    const pmSnap = await readDocFresh(doc(db, 'paymentMethods', 'bitcoin'));
    if (!pmSnap.exists()) {
      throw new Error(
        'Bitcoin (BTC) deposits are not yet initialized by a Super Administrator.'
      );
    }
    if (pmSnap.data()?.isEnabled !== true) {
      throw new Error(
        'Bitcoin (BTC) deposits are currently disabled by the Super Administrator.'
      );
    }
    try {
      const btcNetSnap = await readDocFresh(doc(db, 'cryptoDepositNetworks', 'BTC_MAINNET'));
      const wallet = btcNetSnap.exists() ? btcNetSnap.data()?.receivingWalletAddress : null;
      if (
        !btcNetSnap.exists() ||
        btcNetSnap.data()?.isEnabled !== true ||
        typeof wallet !== 'string' ||
        wallet.trim().length < 26
      ) {
        throw new Error(
          'Bitcoin (BTC) receiving wallet is not configured or enabled by the Super Administrator.'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Bitcoin (BTC)')) throw err;
      throw new Error(
        'Bitcoin (BTC) receiving wallet is not configured or enabled by the Super Administrator.'
      );
    }
  } else {
    const usdtDocId = `USDT_${networkCode}`;
    try {
      const usdtSnap = await readDocFresh(doc(db, 'cryptoDepositNetworks', usdtDocId));
      const wallet = usdtSnap.exists() ? usdtSnap.data()?.receivingWalletAddress : null;
      if (
        !usdtSnap.exists() ||
        usdtSnap.data()?.isEnabled !== true ||
        typeof wallet !== 'string' ||
        wallet.trim().length < 26
      ) {
        throw new Error(
          `USDT (${networkCode}) deposits are not yet configured or enabled by a Super Administrator.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('USDT (')) throw err;
      throw new Error(
        `USDT (${networkCode}) deposits are not yet configured or enabled by a Super Administrator.`
      );
    }
  }

  // Prevent duplicate submission of an already-submitted transaction reference / TXID
  const normalizedRef = cleanRef.toLowerCase();
  const existingDepositsSnap = await getDocs(
    query(collection(db, 'deposits'), where('userId', '==', firebaseUser.uid))
  );
  const duplicateDeposit = existingDepositsSnap.docs.find((d) => {
    const data = d.data();
    const existingStatus = String(data.status || '').toUpperCase();
    if (existingStatus === 'REJECTED' || existingStatus === 'REVERSED') return false;
    return (
      String(data.transactionRef || '').trim().toLowerCase() === normalizedRef &&
      String(data.paymentMethod || '') === params.paymentMethod
    );
  });
  if (duplicateDeposit) {
    throw new Error(
      'This transaction reference / hash has already been submitted for review. Please do not submit duplicate deposits.'
    );
  }

  const depositId = generateSafeFirestoreId('dep');
  const receiptId = generateSafeFirestoreId('rcp');
  const depositReference = `DEP-${Date.now().toString(36).toUpperCase()}-${depositId.slice(-5).toUpperCase()}`;

  const batch = writeBatch(db);
  const depositRef = doc(db, 'deposits', depositId);
  const receiptRef = doc(db, 'depositReceipts', receiptId);

  batch.set(receiptRef, {
    receiptId,
    depositId,
    userId: firebaseUser.uid,
    originalName: params.receiptFile.name.slice(0, 255),
    mimeType: mime,
    sizeBytes: params.receiptFile.size,
    dataBase64,
    createdAt: serverTimestamp(),
  });

  batch.set(depositRef, {
    id: depositId,
    depositReference,
    userId: firebaseUser.uid,
    customerEmail: (firebaseUser.email || '').toLowerCase().slice(0, 254),
    planCode: params.planCode.trim().slice(0, 64) || 'GENERAL',
    amountCents,
    feeCents: 0,
    paymentMethod: params.paymentMethod,
    networkCode,
    assetSymbol,
    transactionRef: cleanRef,
    ...(params.senderWalletAddress?.trim()
      ? { senderWalletAddress: params.senderWalletAddress.trim().slice(0, 160) }
      : {}),
    ...(params.receivingTargetSnapshot
      ? { receivingTargetSnapshot: params.receivingTargetSnapshot.slice(0, 1950) }
      : {}),
    ...(tokenContractAddress ? { tokenContractAddress } : {}),
    receiptId,
    receiptOriginalName: params.receiptFile.name.slice(0, 255),
    receiptMime: mime,
    status: 'PENDING',
    lifecycleStatus: 'PENDING_VERIFICATION',
    reconciliationStatus: 'pending_verification',
    flaggedSuspicious: false,
    idempotencyKey: `dep_${depositId}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    console.error(
      'Deposit batch write rejected:',
      JSON.stringify({
        operation: 'batch.create',
        paths: [`depositReceipts/${receiptId}`, `deposits/${depositId}`],
        uid: firebaseUser.uid,
        emailVerifiedClaim,
        paymentMethod: params.paymentMethod,
        networkCode,
        error: rawMsg,
      })
    );
    if (rawMsg.includes('permission') || rawMsg.includes('PERMISSION_DENIED')) {
      throw new Error(
        'Deposit submission was rejected by Firestore security controls. Verify your email session is active and confirm the selected payment channel is currently enabled by a Super Administrator.'
      );
    }
    throw error;
  }

  // Emit deterministic post-commit receipt notification (non-blocking)
  void emitIdempotentNotification({
    userId: firebaseUser.uid,
    eventType: 'deposit_submitted',
    entityId: depositId,
    title: `Deposit Submitted — $${centsToDollars(amountCents).toFixed(2)}`,
    message: `Your deposit request (${depositReference}) for $${centsToDollars(amountCents).toFixed(2)} via ${params.paymentMethod.replace(/_/g, ' ')} has been recorded and is awaiting verification.`,
    severity: 'info',
    category: 'financial',
    actionTab: 'deposit',
    relatedEntityType: 'deposits',
    relatedEntityId: depositId,
    transactionReference: depositReference,
    amountCents,
    currency: 'USD',
    recipientEmail: firebaseUser.email || null,
    recipientName: firebaseUser.displayName || null,
    amountFormatted: `$${centsToDollars(amountCents).toFixed(2)} USD`,
    statusLabel: 'Pending Verification',
    sendEmail: true,
  }).catch(() => {});

  return {
    depositId,
    depositReference,
    status: 'PENDING',
  };
}

export async function fetchCustomerDepositReceiptDataUrl(
  receiptId: string
): Promise<{ dataUrl: string; mimeType: string; originalName: string }> {
  const cleanId = receiptId.trim();
  if (!cleanId) throw new Error('Receipt ID is required.');
  const snap = await getDoc(doc(db, 'depositReceipts', cleanId));
  if (!snap.exists()) {
    throw new Error('Payment receipt record not found.');
  }
  const d = snap.data();
  const mime = String(d.mimeType || 'image/png');
  return {
    dataUrl: `data:${mime};base64,${String(d.dataBase64 || '')}`,
    mimeType: mime,
    originalName: String(d.originalName || cleanId),
  };
}

export async function submitCustomerOrderRequest(params: {
  firebaseUser: User;
  planCode: string;
  orderKind: 'single' | 'combined' | 'strategy';
  companyId: 'tesla' | 'spacex' | 'dual';
  amountUsd: number;
  presetCode?: string | null;
  portfolioName?: string | null;
  teslaBps?: number;
  spacexBps?: number;
  cashReserveBps?: number;
  cadence?: string | null;
}): Promise<{ orderId: string }> {
  const { firebaseUser } = params;
  let isEmailVerified = Boolean(firebaseUser.emailVerified);
  if (!isEmailVerified) {
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      try {
        const idToken = await firebaseUser.getIdToken(false);
        const verifyRes = await fetch('/api/auth/verification-status', {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          cache: 'no-store',
        });
        if (verifyRes.ok) {
          const verifyJson = (await verifyRes.json()) as { verified?: boolean };
          isEmailVerified = verifyJson?.verified === true;
        }
      } catch {
        isEmailVerified = false;
      }
    } else {
      const userSnap = await readDocFresh(doc(db, 'users', firebaseUser.uid)).catch(() => null);
      const proofVal = userSnap?.exists() ? userSnap.data()?.emailVerificationProof : null;
      isEmailVerified = Boolean(
        userSnap?.exists() &&
          (userSnap.data()?.emailVerified === true ||
            (typeof proofVal === 'string' && /^v1\.[0-9a-f]{64}$/.test(proofVal)))
      );
    }
  }
  if (!isEmailVerified) {
    throw new Error('Verify your email with the 6-digit verification code before submitting an investment allocation order.');
  }

  const requestedAmountCents = dollarsToCents(params.amountUsd);
  const teslaBps = params.teslaBps ?? (params.companyId === 'tesla' ? 10000 : params.companyId === 'spacex' ? 0 : 5000);
  const spacexBps = params.spacexBps ?? (params.companyId === 'spacex' ? 10000 : params.companyId === 'tesla' ? 0 : 5000);
  const cashReserveBps = params.cashReserveBps ?? 0;

  if (teslaBps + spacexBps + cashReserveBps !== 10000) {
    throw new Error('Allocation basis points across Tesla, SpaceX, and Cash Reserve must sum to 10,000 bps (100%).');
  }

  const orderId = generateSafeFirestoreId('ord');
  await setDoc(doc(db, 'orderRequests', orderId), {
    id: orderId,
    userId: firebaseUser.uid,
    orderKind: params.orderKind,
    planCode: params.planCode,
    companyId: params.companyId,
    ...(params.presetCode ? { presetCode: params.presetCode } : {}),
    ...(params.portfolioName ? { portfolioName: params.portfolioName.slice(0, 120) } : {}),
    requestedAmountCents,
    teslaBps,
    spacexBps,
    cashReserveBps,
    ...(params.cadence ? { cadence: params.cadence.slice(0, 64) } : {}),
    status: 'pending_execution',
    idempotencyKey: `ord_${orderId}`,
    createdAt: serverTimestamp(),
  });

  void emitIdempotentNotification({
    userId: firebaseUser.uid,
    eventType: 'investment_created',
    entityId: orderId,
    title: `Investment Order Submitted — ${params.planCode}`,
    message: `Your allocation order (ORD-${orderId}) for $${centsToDollars(requestedAmountCents).toFixed(2)} in ${params.planCode} has been received and queued for execution review.`,
    severity: 'info',
    category: 'investments',
    actionTab: 'investments',
    relatedEntityType: 'orderRequests',
    relatedEntityId: orderId,
    transactionReference: `ORD-${orderId}`,
    amountCents: requestedAmountCents,
    currency: 'USD',
    recipientEmail: firebaseUser.email || null,
    recipientName: firebaseUser.displayName || null,
    amountFormatted: `$${centsToDollars(requestedAmountCents).toFixed(2)} USD`,
    statusLabel: 'Pending Execution',
    sendEmail: true,
  }).catch(() => {});

  return { orderId };
}

export async function cancelCustomerOrderRequest(orderId: string): Promise<void> {
  await updateDoc(doc(db, 'orderRequests', orderId), {
    status: 'cancelled',
  });
}

export interface AuthoritativeUserWithdrawalApproval {
  withdrawalAccessApproved: boolean;
  withdrawalApprovedAt: string | null;
  withdrawalApprovedBy: string | null;
  withdrawalAccessUpdatedAt: string | null;
  withdrawalAccessUpdatedBy: string | null;
  withdrawalAccessNote: string | null;
}

export interface ExtendedWithdrawalOverview extends CustomerWithdrawalOverview {
  governance: WithdrawalGovernanceEvaluation;
  userApproval: AuthoritativeUserWithdrawalApproval;
  liveInvestments: ExtendedInvestmentRecord[];
  feeConfigDoc: {
    id: string;
    versionNumber: number;
    serviceFeePercentBps: number;
    flatFeeCents: number;
    minFeeCents: number;
    maxFeeCents: number;
    deductFromPayoutAllowed: boolean;
    separatePaymentAllowed: boolean;
    bankTransferAllowed: boolean;
    bitcoinAllowed: boolean;
  };
  destinationsWithIds: Array<WithdrawalDestinationRecord & { docId: string }>;
  requestsWithIds: Array<WithdrawalRequestRecord & { docId: string }>;
}

export interface ServerWithdrawalAccessStatusClient {
  uid: string;
  accountStatus: 'active' | 'suspended';
  withdrawalEligibilityStatus:
    | 'not_approved_not_matured'
    | 'approved_awaiting_maturity'
    | 'matured_awaiting_admin_approval'
    | 'eligible';
  gateStatus:
    | 'not_approved_not_matured'
    | 'approved_awaiting_maturity'
    | 'matured_awaiting_admin_approval'
    | 'eligible';
  canAccessWithdrawalDashboard: boolean;
  hasAnyInvestment: boolean;
  hasMaturedInvestment: boolean;
  withdrawalAccessApproved: boolean;
  withdrawalApprovedAt: string | null;
  withdrawalApprovedBy: string | null;
  withdrawalAccessUpdatedAt: string | null;
  withdrawalAccessUpdatedBy: string | null;
  withdrawalAccessNote: string | null;
  maturedInvestmentsCount: number;
  activeUnmaturedCount: number;
  maturedInvestmentIds: string[];
  investmentMaturityDate: string | null;
  nextMaturityAt: string | null;
  eligibilityReason: string;
  checkedAt: string;
}

export async function fetchServerWithdrawalAccessStatus(
  firebaseUser: User
): Promise<ServerWithdrawalAccessStatusClient | null> {
  try {
    const idToken = await firebaseUser.getIdToken();
    const res = await fetch('/api/withdrawals/access-status', {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as ServerWithdrawalAccessStatusClient;
  } catch {
    return null;
  }
}

export async function fetchCustomerWithdrawalOverview(params: {
  uid: string;
  emailVerified: boolean;
  accountStatus: 'active' | 'suspended';
  withdrawalAccessApproved?: boolean;
  investments: ExtendedInvestmentRecord[];
  paymentMethods: PaymentMethod[];
}): Promise<ExtendedWithdrawalOverview> {
  const { uid, emailVerified, accountStatus, paymentMethods } = params;

  // Always read authoritative user approval record, investments, and cash account fresh from Firestore server
  const [userSnap, invSnap, cashSnap, feeSnap, rulesSnap, destSnap, reqSnap] = await Promise.all([
    readDocFresh(doc(db, 'users', uid)).catch(() => null),
    readQueryFresh(query(collection(db, 'investments'), where('userId', '==', uid))).catch(() => null),
    readDocFresh(doc(db, 'customerCashAccounts', uid)).catch(() => null),
    getDocs(query(collection(db, 'withdrawalFeeConfigs'), where('isActive', '==', true))).catch(() => null),
    getDoc(doc(db, 'withdrawalEligibilityRules', 'default')).catch(() => null),
    readQueryFresh(query(collection(db, 'withdrawalDestinations'), where('userId', '==', uid))).catch(() => null),
    readQueryFresh(query(collection(db, 'withdrawalRequests'), where('userId', '==', uid))).catch(() => null),
  ]);

  const rawUserData = userSnap?.exists() ? userSnap.data() : null;
  const withdrawalAccessApproved = rawUserData
    ? rawUserData.withdrawalAccessApproved === true
    : params.withdrawalAccessApproved === true;
  const withdrawalAccessUpdatedAt = rawUserData?.withdrawalAccessUpdatedAt
    ? timestampToIso(rawUserData.withdrawalAccessUpdatedAt)
    : null;
  const withdrawalAccessUpdatedBy =
    typeof rawUserData?.withdrawalAccessUpdatedBy === 'string' &&
    rawUserData.withdrawalAccessUpdatedBy.trim()
      ? rawUserData.withdrawalAccessUpdatedBy.trim()
      : null;
  const withdrawalAccessNote =
    typeof rawUserData?.withdrawalAccessNote === 'string' && rawUserData.withdrawalAccessNote.trim()
      ? rawUserData.withdrawalAccessNote.trim()
      : null;

  const userApproval: AuthoritativeUserWithdrawalApproval = {
    withdrawalAccessApproved,
    withdrawalApprovedAt: withdrawalAccessApproved ? withdrawalAccessUpdatedAt : null,
    withdrawalApprovedBy: withdrawalAccessApproved ? withdrawalAccessUpdatedBy : null,
    withdrawalAccessUpdatedAt,
    withdrawalAccessUpdatedBy,
    withdrawalAccessNote,
  };

  const propInvById = new Map(params.investments.map((i) => [i.docId, i]));
  const investments: ExtendedInvestmentRecord[] = invSnap
    ? invSnap.docs
        .map((d, idx) => {
          const data = d.data() as Record<string, unknown>;
          const existing = propInvById.get(d.id);
          const principalCents = Number(data.principalCents || 0);
          const accruedProfitCents = Number(data.accruedProfitCents || 0);
          const planCode = String(data.planCode || '');
          return {
            id: idx + 1,
            docId: d.id,
            user_id: idx + 1,
            plan_code: planCode,
            plan_name: existing?.plan_name || planCode,
            category_group: (data.portfolioType || existing?.category_group || 'strategy') as
              | 'tesla'
              | 'spacex'
              | 'combined'
              | 'strategy',
            principal_amount: centsToDollars(principalCents),
            principalCents,
            accrued_profit: centsToDollars(accruedProfitCents),
            accruedProfitCents,
            status: String(data.status || 'active') as InvestmentRecord['status'],
            reconciliation_status: (data.reconciliationStatus || 'reconciled') as
              | 'reconciled'
              | 'pending_custody'
              | 'closed',
            started_at: timestampToIso(data.startedAt),
            maturity_at: resolveInvestmentMaturityIso(data),
            completedAt: data.completedAt ? timestampToIso(data.completedAt) : null,
            superAdminCompletedBy:
              typeof data.superAdminCompletedBy === 'string' ? data.superAdminCompletedBy : null,
          };
        })
        .sort((a, b) => (b.started_at || '').localeCompare(a.started_at || ''))
    : params.investments;

  const cash = cashSnap?.exists() ? cashSnap.data() : {};
  const availableCashCents = Number(cash.availableCents || 0);
  const reservedCashCents = Number(cash.reservedCents || 0);
  const totalWithdrawnCents = Number(cash.totalWithdrawnCents || 0);
  const realizedProfitCents = Number(cash.realizedPnlCents || 0);

  const feeDoc = feeSnap?.docs?.[0]?.data();
  const feeConfigDoc = {
    id: feeSnap?.docs?.[0]?.id || 'v1_default',
    versionNumber: Number(feeDoc?.versionNumber || 1),
    serviceFeePercentBps: Number(feeDoc?.serviceFeePercentBps ?? 200),
    flatFeeCents: Number(feeDoc?.flatFeeCents ?? 0),
    minFeeCents: Number(feeDoc?.minFeeCents ?? 0),
    maxFeeCents: Number(feeDoc?.maxFeeCents ?? 0),
    deductFromPayoutAllowed: feeDoc?.deductFromPayoutAllowed !== false,
    separatePaymentAllowed: feeDoc?.separatePaymentAllowed !== false,
    bankTransferAllowed: feeDoc?.bankTransferAllowed !== false,
    bitcoinAllowed: feeDoc?.bitcoinAllowed !== false,
  };

  const rData = rulesSnap?.exists() ? rulesSnap.data() : {};
  const minWithdrawalCents = Number(rData?.minWithdrawalCents || 5000);
  const maxPerTxCents = Number(rData?.maxPerTxCents || 25000000);
  const maxDailyCents = Number(rData?.maxDailyCents || 10000000);
  const maxMonthlyCents = Number(rData?.maxMonthlyCents || 50000000);

  const feeConfig: WithdrawalFeeConfigRecord = {
    id: 1,
    version_number: feeConfigDoc.versionNumber,
    name: String(feeDoc?.name || 'Standard ORBITINVEST Withdrawal Service Fee'),
    is_active: 1,
    service_fee_bps: feeConfigDoc.serviceFeePercentBps,
    fixed_processing_fee_cents: feeConfigDoc.flatFeeCents,
    payment_handling_fee_cents: 0,
    min_fee_cents: feeConfigDoc.minFeeCents,
    max_fee_cents: feeConfigDoc.maxFeeCents,
    min_withdrawal_cents: minWithdrawalCents,
    max_withdrawal_cents: maxPerTxCents,
    currency: 'USD',
    allow_separate_fee_payment: feeConfigDoc.separatePaymentAllowed ? 1 : 0,
    apply_trust_discount: 0,
    effective_from: String(feeDoc?.createdAt || new Date().toISOString()),
    effective_to: null,
    terms_version: '2026.1',
    terms_text:
      'Withdrawals unlock strictly after at least one investment plan reaches maturity and is marked Completed by Super Admin. Every withdrawal incurs the disclosed ORBITINVEST Withdrawal Service Fee.',
    created_by: 'super_admin',
    created_at: String(feeDoc?.createdAt || new Date().toISOString()),
    updated_at: String(feeDoc?.updatedAt || new Date().toISOString()),
  };

  const eligibilityRules: WithdrawalEligibilityRulesRecord = {
    id: 1,
    min_withdrawal_cents: minWithdrawalCents,
    max_withdrawal_cents: maxPerTxCents,
    daily_limit_cents: maxDailyCents,
    monthly_limit_cents: maxMonthlyCents,
    require_email_verified: 1,
    require_active_account: 1,
    require_maturity_check: 1,
    allow_realized_profit_withdrawal: 1,
    allow_unrealized_profit_withdrawal: 0,
    dual_approval_enabled: 0,
    dual_approval_threshold_cents: 5000000,
    supportedMethods: [
      ...(feeConfigDoc.bankTransferAllowed ? (['bank_transfer'] as const) : []),
      ...(feeConfigDoc.bitcoinAllowed ? (['bitcoin'] as const) : []),
    ],
    supportedCurrencies: ['USD'],
    processing_time_text: '1–3 Business Days (Bank Transfer) · 1–6 Hours Post-Approval (Bitcoin)',
    terms_version: '2026.1',
    updated_by: 'super_admin',
    updated_at: String(rData?.updatedAt || new Date().toISOString()),
  };

  const destinationsWithIds: Array<WithdrawalDestinationRecord & { docId: string }> = (
    destSnap?.docs || []
  )
    .filter((d) => d.data().isActive !== false)
    .map((d, idx) => {
      const data = d.data();
      return {
        id: idx + 1,
        docId: d.id,
        user_id: idx + 1,
        method_type: (data.methodType || 'bank_transfer') as WithdrawalMethodType,
        label: String(data.label || 'Payout Account'),
        currency: 'USD',
        bank_name: typeof data.bankName === 'string' ? data.bankName : null,
        account_holder: typeof data.accountHolder === 'string' ? data.accountHolder : null,
        wallet_network: typeof data.walletNetwork === 'string' ? data.walletNetwork : null,
        masked_summary: String(data.maskedTarget || ''),
        is_verified: 1,
        is_default: data.isDefault ? 1 : 0,
        created_at: timestampToIso(data.createdAt),
      };
    });

  const requestsWithIds: Array<WithdrawalRequestRecord & { docId: string }> = (reqSnap?.docs || [])
    .map((d, idx) => {
      const data = d.data();
      const grossCents = Number(data.grossAmountCents || 0);
      const feeCents = Number(data.serviceFeeCents || 0);
      const netCents = Number(data.netPayoutCents || grossCents);
      return {
        id: idx + 1,
        docId: d.id,
        reference: String(data.reference || d.id),
        user_id: idx + 1,
        source_type: 'matured_investment',
        plan_code: null,
        investment_id: null,
        requested_amount_cents: grossCents,
        requested_amount: centsToDollars(grossCents),
        currency: 'USD',
        fee_config_version: feeConfigDoc.versionNumber,
        service_fee_bps: feeConfigDoc.serviceFeePercentBps,
        service_fee_percent: feeConfigDoc.serviceFeePercentBps / 100,
        percentage_fee_cents: feeCents,
        fixed_processing_fee_cents: 0,
        payment_handling_fee_cents: 0,
        total_fee_cents: feeCents,
        total_fee: centsToDollars(feeCents),
        net_payout_cents: netCents,
        net_payout: centsToDollars(netCents),
        fee_settlement_mode: (data.feePaymentMode || 'deduct_from_payout') as WithdrawalRequestRecord['fee_settlement_mode'],
        fee_payment_method: null,
        fee_payment_ref: null,
        fee_receipt_original_name: null,
        has_fee_receipt: false,
        fee_payment_status: String(data.feePaymentStatus || 'not_required'),
        fee_payment_rejection_reason: null,
        destination_id: null,
        destination_type: (data.methodType || 'bank_transfer') as WithdrawalMethodType,
        destination_masked: String(data.destinationSummary || ''),
        status: String(data.status || 'PENDING_ADMIN_APPROVAL') as WithdrawalRequestRecord['status'],
        customer_note: null,
        admin_comment: null,
        rejection_reason: typeof data.rejectionReason === 'string' ? data.rejectionReason : null,
        verification_request_note: null,
        customer_verification_note: null,
        has_customer_verification_file: false,
        requires_second_approval: false,
        first_approved_by: null,
        first_approved_at: null,
        approved_by: null,
        approved_at: null,
        second_approved_by: null,
        second_approved_at: null,
        payout_provider: null,
        payout_reference: typeof data.payoutReference === 'string' ? data.payoutReference : null,
        failure_reason: null,
        reversal_reference: null,
        reversal_reason: null,
        terms_version_accepted: '2026.1',
        receipt_available: data.status === 'COMPLETED',
        fee_quote: {},
        eligibility_snapshot: {},
        created_at: timestampToIso(data.createdAt),
        updated_at: timestampToIso(data.updatedAt),
        processing_started_at: null,
        completed_at: data.status === 'COMPLETED' ? timestampToIso(data.updatedAt) : null,
        rejected_at: data.status === 'REJECTED' ? timestampToIso(data.updatedAt) : null,
        cancelled_at: data.status === 'CANCELLED' ? timestampToIso(data.updatedAt) : null,
        failed_at: null,
        reversed_at: null,
      };
    })
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

  const nowMs = Date.now();
  const dailyUsedCents = requestsWithIds
    .filter((r) => !['REJECTED', 'CANCELLED', 'PAYMENT_FAILED', 'PAYMENT_REVERSED'].includes(r.status) && nowMs - Date.parse(r.created_at || '') < 86_400_000)
    .reduce((s, r) => s + r.requested_amount_cents, 0);
  const monthlyUsedCents = requestsWithIds
    .filter((r) => !['REJECTED', 'CANCELLED', 'PAYMENT_FAILED', 'PAYMENT_REVERSED'].includes(r.status) && nowMs - Date.parse(r.created_at || '') < 30 * 86_400_000)
    .reduce((s, r) => s + r.requested_amount_cents, 0);

  const pendingWithdrawalCents = requestsWithIds
    .filter((r) =>
      [
        'PENDING_ADMIN_APPROVAL',
        'UNDER_REVIEW',
        'ADDITIONAL_VERIFICATION_REQUIRED',
        'APPROVED',
        'PAYMENT_PROCESSING',
      ].includes(r.status)
    )
    .reduce((s, r) => s + r.requested_amount_cents, 0);

  const governedInputs: GovernedInvestmentInput[] = investments.map((inv) => ({
    id: inv.docId,
    planCode: inv.plan_code,
    planName: inv.plan_name,
    principalCents: inv.principalCents,
    accruedProfitCents: inv.accruedProfitCents,
    status: inv.status,
    startedAt: inv.started_at,
    maturityAt: inv.maturity_at,
    completedAt: inv.completedAt,
    superAdminCompletedBy: inv.superAdminCompletedBy,
  }));

  const governance = evaluateStrictWithdrawalGovernance({
    accountStatus,
    emailVerified,
    withdrawalAccessApproved,
    withdrawalApprovedAt: userApproval.withdrawalApprovedAt,
    withdrawalApprovedBy: userApproval.withdrawalApprovedBy,
    availableCashCents,
    reservedCashCents,
    requestedAmountCents: Math.max(0, Math.min(minWithdrawalCents, availableCashCents - reservedCashCents)),
    minWithdrawalCents,
    maxWithdrawalCents: maxPerTxCents,
    dailyUsedCents,
    dailyLimitCents: maxDailyCents,
    monthlyUsedCents,
    monthlyLimitCents: maxMonthlyCents,
    investments: governedInputs,
  });

  const investedPrincipalCents = investments
    .filter((i) => i.status !== 'closed')
    .reduce((s, i) => s + i.principalCents, 0);
  const accruedTotalCents = investments.reduce((s, i) => s + i.accruedProfitCents, 0);
  const withdrawableCashCents = Math.max(0, availableCashCents - reservedCashCents);

  return {
    summary: {
      totalAccountBalanceCents: availableCashCents + investedPrincipalCents + accruedTotalCents,
      availableCashCents,
      reservedCashCents,
      withdrawableCashCents,
      investedPrincipalCents,
      realizedProfitCents: realizedProfitCents + accruedTotalCents,
      unrealizedProfitCents: 0,
      pendingWithdrawalCents,
      totalWithdrawnCents,
      dailyWithdrawnAndPendingCents: dailyUsedCents,
      monthlyWithdrawnAndPendingCents: monthlyUsedCents,
      lockedInvestmentsCount: governance.activeUnmatured.length + governance.maturedAwaitingSuperAdmin.length,
      maturedInvestmentsCount: governance.eligibleCompletedInvestments.length,
      lockedPrincipalCents: [...governance.activeUnmatured, ...governance.maturedAwaitingSuperAdmin].reduce(
        (s, i) => s + i.principalCents,
        0
      ),
      maturedPrincipalCents: governance.eligibleCompletedInvestments.reduce(
        (s, i) => s + i.principalCents,
        0
      ),
    },
    feeConfig,
    feeConfigDoc,
    eligibilityRules,
    eligibility: {
      eligible: governance.eligible,
      reasons: governance.reasons,
      checks: governance.checks,
      limits: {
        minWithdrawalCents,
        maxWithdrawalCents: maxPerTxCents,
        dailyLimitCents: maxDailyCents,
        monthlyLimitCents: maxMonthlyCents,
        dailyRemainingCents: Math.max(0, maxDailyCents - dailyUsedCents),
        monthlyRemainingCents: Math.max(0, maxMonthlyCents - monthlyUsedCents),
      },
      termsRequired: true,
      termsVersion: '2026.1',
    },
    governance,
    userApproval,
    liveInvestments: investments,
    destinations: destinationsWithIds,
    destinationsWithIds,
    enabledPaymentMethods: paymentMethods.filter((m) => m.is_enabled && m.supports_withdrawal !== 0),
    requests: requestsWithIds,
    requestsWithIds,
    investments: investments.map((inv, idx) => ({
      id: idx + 1,
      plan_code: inv.plan_code,
      principal_amount: inv.principal_amount,
      principal_cents: inv.principalCents,
      accrued_profit: inv.accrued_profit,
      status: inv.status,
      started_at: inv.started_at,
      maturity_at: inv.maturity_at,
      plan_name: inv.plan_name || inv.plan_code,
    })),
  };
}

export async function createCustomerWithdrawalDestination(params: {
  uid: string;
  methodType: WithdrawalMethodType;
  label: string;
  bankName?: string;
  accountHolder?: string;
  accountNumberOrAddress: string;
  walletNetwork?: string;
  isDefault?: boolean;
}): Promise<{ destId: string; maskedTarget: string }> {
  const cleanTarget = params.accountNumberOrAddress.trim();
  if (params.methodType === 'bitcoin' && !isValidAddressForNetwork('BTC_MAINNET', cleanTarget)) {
    throw new Error('Enter a valid Bitcoin Mainnet address (bc1..., 1..., or 3...).');
  }
  if (params.methodType === 'bank_transfer' && cleanTarget.length < 4) {
    throw new Error('Enter a valid bank account or IBAN number.');
  }

  const maskedTarget =
    params.methodType === 'bitcoin'
      ? maskBitcoinAddress(cleanTarget, params.walletNetwork || 'BTC')
      : maskBankAccount(cleanTarget, params.bankName);

  const destId = generateSafeFirestoreId('wdest');
  await setDoc(doc(db, 'withdrawalDestinations', destId), {
    id: destId,
    userId: params.uid,
    methodType: params.methodType,
    label: params.label.trim().slice(0, 120) || 'Payout Destination',
    ...(params.bankName?.trim() ? { bankName: params.bankName.trim().slice(0, 120) } : {}),
    ...(params.accountHolder?.trim()
      ? { accountHolder: params.accountHolder.trim().slice(0, 120) }
      : {}),
    maskedTarget,
    ...(params.walletNetwork?.trim()
      ? { walletNetwork: params.walletNetwork.trim().slice(0, 80) }
      : {}),
    isDefault: Boolean(params.isDefault),
    isActive: true,
    createdAt: serverTimestamp(),
  });

  return { destId, maskedTarget };
}

export async function submitCustomerWithdrawalRequest(params: {
  firebaseUser: User;
  overview: ExtendedWithdrawalOverview;
  accountStatus: 'active' | 'suspended';
  withdrawalAccessApproved?: boolean;
  investments: ExtendedInvestmentRecord[];
  eligibleCompletedInvestmentId: string;
  requestedAmountUsd: number;
  methodType: WithdrawalMethodType;
  destinationSummary: string;
  feePaymentMode: 'deduct_from_payout' | 'separate_payment';
}): Promise<{ requestId: string; reference: string }> {
  const { firebaseUser, overview } = params;
  const grossAmountCents = dollarsToCents(params.requestedAmountUsd);
  const userSnap = await readDocFresh(doc(db, 'users', firebaseUser.uid)).catch(() => null);
  const proofVal = userSnap?.exists() ? userSnap.data()?.emailVerificationProof : null;
  const isEmailVerified = Boolean(
    firebaseUser.emailVerified ||
      (userSnap?.exists() &&
        (userSnap.data()?.emailVerified === true ||
          (typeof proofVal === 'string' && /^v1\.[0-9a-f]{64}$/.test(proofVal))))
  );
  const withdrawalAccessApproved = Boolean(
    userSnap?.exists()
      ? userSnap.data()?.withdrawalAccessApproved === true
      : params.withdrawalAccessApproved === true
  );

  // Trusted server-side gate verification before any Firestore withdrawal mutation
  const idToken = await firebaseUser.getIdToken(true);
  const serverGateRes = await fetch('/api/withdrawals/validate-request', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      eligibleInvestmentId: params.eligibleCompletedInvestmentId,
    }),
  });
  if (!serverGateRes.ok) {
    const errBody = (await serverGateRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      errBody.error ||
        'Withdrawal request denied. Both investment maturity and Super Admin withdrawal approval are required.'
    );
  }

  const governance = evaluateStrictWithdrawalGovernance({
    accountStatus: params.accountStatus,
    emailVerified: isEmailVerified,
    withdrawalAccessApproved,
    availableCashCents: overview.summary.availableCashCents,
    reservedCashCents: overview.summary.reservedCashCents,
    requestedAmountCents: grossAmountCents,
    minWithdrawalCents: overview.eligibility.limits.minWithdrawalCents,
    maxWithdrawalCents: overview.eligibility.limits.maxWithdrawalCents,
    dailyUsedCents: overview.summary.dailyWithdrawnAndPendingCents,
    dailyLimitCents: overview.eligibility.limits.dailyLimitCents,
    monthlyUsedCents: overview.summary.monthlyWithdrawnAndPendingCents,
    monthlyLimitCents: overview.eligibility.limits.monthlyLimitCents,
    investments: params.investments.map((i) => ({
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

  if (!governance.eligible) {
    throw new Error(
      governance.blockingMessage ||
        'Withdrawal blocked until your investment reaches maturity and withdrawal access is approved by ORBITINVEST Administration.'
    );
  }

  const chosenCompleted = governance.eligibleCompletedInvestments.find(
    (i) => i.id === params.eligibleCompletedInvestmentId
  );
  if (!chosenCompleted) {
    throw new Error(
      'Select a valid matured investment plan to authorize this withdrawal.'
    );
  }

  const quote = computeWithdrawalFeeQuotePure({
    requestedAmountCents: grossAmountCents,
    serviceFeePercentBps: overview.feeConfigDoc.serviceFeePercentBps,
    flatFeeCents: overview.feeConfigDoc.flatFeeCents,
    minFeeCents: overview.feeConfigDoc.minFeeCents,
    maxFeeCents: overview.feeConfigDoc.maxFeeCents,
    feeSettlementMode: params.feePaymentMode,
    allowSeparateFeePayment: overview.feeConfigDoc.separatePaymentAllowed,
  });

  const requestId = generateSafeFirestoreId('wdr');
  const reference = `WDR-${Date.now().toString(36).toUpperCase()}-${requestId.slice(-5).toUpperCase()}`;

  await setDoc(doc(db, 'withdrawalRequests', requestId), {
    id: requestId,
    reference,
    userId: firebaseUser.uid,
    eligibleCompletedInvestmentId: chosenCompleted.id,
    methodType: params.methodType,
    destinationSummary: params.destinationSummary.trim().slice(0, 240),
    grossAmountCents: quote.requestedAmountCents,
    serviceFeeCents: quote.totalFeeCents,
    netPayoutCents: quote.netPayoutCents,
    feePaymentMode: quote.feeSettlementMode,
    feePaymentStatus: quote.feeSettlementMode === 'separate_payment' ? 'pending_receipt' : 'not_required',
    status: 'PENDING_ADMIN_APPROVAL',
    idempotencyKey: `wdr_${requestId}`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  void emitIdempotentNotification({
    userId: firebaseUser.uid,
    eventType: 'withdrawal_requested',
    entityId: requestId,
    title: `Withdrawal Request Submitted — $${centsToDollars(quote.requestedAmountCents).toFixed(2)}`,
    message: `Your withdrawal request (${reference}) for $${centsToDollars(quote.requestedAmountCents).toFixed(2)} (Net payout: $${centsToDollars(quote.netPayoutCents).toFixed(2)}) has been submitted for Super Admin review.`,
    severity: 'info',
    category: 'financial',
    actionTab: 'withdrawals',
    relatedEntityType: 'withdrawalRequests',
    relatedEntityId: requestId,
    transactionReference: reference,
    amountCents: quote.requestedAmountCents,
    currency: 'USD',
    recipientEmail: firebaseUser.email || null,
    recipientName: firebaseUser.displayName || null,
    amountFormatted: `$${centsToDollars(quote.requestedAmountCents).toFixed(2)} USD`,
    statusLabel: 'Pending Admin Approval',
    sendEmail: true,
  }).catch(() => {});

  return { requestId, reference };
}

export async function cancelCustomerWithdrawalRequest(requestId: string): Promise<void> {
  await updateDoc(doc(db, 'withdrawalRequests', requestId), {
    status: 'CANCELLED',
    updatedAt: serverTimestamp(),
  });
}

export async function markCustomerNotificationRead(notificationDocId: string): Promise<void> {
  await updateDoc(doc(db, 'notifications', notificationDocId), {
    isRead: true,
    readAt: new Date().toISOString(),
  });
}

export async function submitSupportTicketToFirestore(params: {
  userId?: string | null;
  name: string;
  email: string;
  phone?: string;
  subject: string;
  message: string;
  customerLanguage?: LanguageCode;
}): Promise<{ ticketId: string }> {
  const ticketId = generateSafeFirestoreId('tkt');
  await setDoc(doc(db, 'supportTickets', ticketId), {
    id: ticketId,
    ...(params.userId ? { userId: params.userId } : {}),
    name: params.name.trim().slice(0, 120),
    email: params.email.trim().toLowerCase().slice(0, 254),
    ...(params.phone?.trim() ? { phone: params.phone.trim().slice(0, 40) } : {}),
    subject: params.subject.trim().slice(0, 200),
    message: params.message.trim().slice(0, 3000),
    ...(params.customerLanguage ? { customerLanguage: params.customerLanguage } : {}),
    status: 'open',
    createdAt: serverTimestamp(),
  });

  if (params.userId) {
    void emitIdempotentNotification({
      userId: params.userId,
      eventType: 'support_ticket_created',
      entityId: ticketId,
      title: 'Support Request Received',
      message: `Your support request "${params.subject.trim().slice(0, 100)}" (${ticketId}) has been logged with ORBITINVEST Investor Relations.`,
      severity: 'info',
      category: 'support',
      actionTab: 'support',
      relatedEntityType: 'supportTickets',
      relatedEntityId: ticketId,
      transactionReference: ticketId,
      sendEmail: false,
    }).catch(() => {});
  }

  return { ticketId };
}
