import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  BankDepositAccount,
  CombinedAllocationPresetRecord,
  CryptoDepositNetwork,
  DepositRecord,
  DepositRules,
  InvestmentPlan,
  LanguageCode,
  PaymentMethod,
  PlatformSettings,
  StrategyProfileRecord,
  WithdrawalMethodType,
  WithdrawalStatus,
} from '../types';
import {
  centsToDollars,
  CryptoNetworkCodePure,
  dollarsToCents,
  OFFICIAL_USDT_CONTRACTS,
} from './orbitMath';
import {
  canSuperAdminCompleteInvestment,
  evaluateCustomerWithdrawalAccessGate,
  WithdrawalEligibilityStatus,
} from './withdrawalGovernance';
import {
  generateSafeFirestoreId,
  readDocFresh,
  readQueryFresh,
  resolveInvestmentMaturityIso,
  timestampToIso,
} from './firestoreFinancials';
import { SiteContentRecord, SiteFeatureRecord } from './firestoreBootstrap';
import {
  CustomerEmailTypeClient,
  dispatchLocalizedCustomerEmail,
  loadLanguageSettings,
  translateSupportReplyViaServer,
  translateTextsServerDirect,
  writeTranslationLog,
} from './translationClient';
import {
  buildFirestoreNotificationDoc,
  dispatchNotificationEmailAndLog,
} from './notificationService';
import type { NotificationEventType } from '../types';

export interface AdminUserDoc {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  emailVerified: boolean;
  status: 'active' | 'suspended';
  preferredLanguage: string;
  withdrawalAccessApproved: boolean;
  withdrawalApprovedAt: string | null;
  withdrawalApprovedBy: string | null;
  withdrawalAccessUpdatedAt: string | null;
  withdrawalAccessUpdatedBy: string | null;
  withdrawalAccessNote: string | null;
  createdAt: string;
  availableCents: number;
  reservedCents: number;
  totalDepositedCents: number;
  totalWithdrawnCents: number;
  realizedPnlCents: number;
}

export interface AdminDepositDoc {
  docId: string;
  depositReference: string;
  userId: string;
  customerEmail: string;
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

export interface AdminOrderDoc {
  docId: string;
  userId: string;
  orderKind: 'single' | 'combined' | 'strategy';
  planCode: string;
  companyId: 'tesla' | 'spacex' | 'dual';
  presetCode: string | null;
  portfolioName: string | null;
  requestedAmountCents: number;
  teslaBps: number;
  spacexBps: number;
  cashReserveBps: number;
  cadence: string | null;
  status: 'pending_execution' | 'executed' | 'rejected' | 'cancelled';
  rejectionReason: string | null;
  createdAt: string;
}

export interface AdminInvestmentDoc {
  docId: string;
  userId: string;
  depositId: string | null;
  orderRequestId: string | null;
  planCode: string;
  portfolioType: string;
  principalCents: number;
  accruedProfitCents: number;
  feeCents: number;
  sharesMicro: number;
  status: 'active' | 'matured' | 'completed' | 'closed';
  reconciliationStatus: string;
  startedAt: string;
  maturityAt: string | null;
  completedAt: string | null;
  superAdminCompletedBy: string | null;
  canSuperAdminCompleteNow: boolean;
  completionBlockReason: string | null;
}

export interface AdminWithdrawalDoc {
  docId: string;
  reference: string;
  userId: string;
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

export interface AdminSupportTicketDoc {
  docId: string;
  userId: string | null;
  name: string;
  email: string;
  phone: string | null;
  subject: string;
  message: string;
  customerLanguage: LanguageCode | null;
  status: 'open' | 'in_progress' | 'resolved';
  adminReply: string | null;
  adminReplyOriginal: string | null;
  adminReplyLanguage: LanguageCode | null;
  translationStatus: string | null;
  translationProvider: string | null;
  financialIntegrityVerified: boolean | null;
  translatedAt: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export type GovernedAiAssistantKey = 'orbit_ai' | 'orbit_intelligence' | 'orbit_admin_copilot';

export interface AdminAiAssistantDoc {
  key: GovernedAiAssistantKey;
  displayName: string;
  audience: string;
  status: 'draft' | 'published' | 'paused';
  killSwitch: boolean;
  activeVersionId: string;
  draftVersionId?: string | null;
  publishedPrompt: string;
  publishedKnowledge: string;
  publishedEducation?: string;
  allowedRoles?: string[];
  allowedTools: string[];
  disallowedActions: string[];
  modelAlias: string;
  temperature: number;
  maxOutputTokens: number;
  dailyUserLimit: number;
  requireDisclaimer: boolean;
  disclaimerText: string;
  approvedBy?: string | null;
  approvedAt?: string | null;
  updatedBy: string;
  updatedAt: string;
}

export interface AdminAiVersionDoc {
  versionId: string;
  assistantKey: GovernedAiAssistantKey;
  versionNumber: number;
  stage: 'draft' | 'sandbox_tested' | 'published' | 'archived' | 'rolled_back';
  systemPrompt: string;
  knowledgeContent: string;
  educationContent?: string;
  allowedRoles?: string[];
  allowedTools: string[];
  disallowedActions: string[];
  modelAlias: string;
  temperature: number;
  maxOutputTokens: number;
  authorUid: string;
  approvedBy?: string | null;
  changeNote: string;
  sandboxTestSummary?: string | null;
  createdAt: string;
}

export interface AdminWorkspaceSnapshot {
  users: AdminUserDoc[];
  deposits: AdminDepositDoc[];
  orders: AdminOrderDoc[];
  investments: AdminInvestmentDoc[];
  withdrawals: AdminWithdrawalDoc[];
  tickets: AdminSupportTicketDoc[];
  notificationsCount: number;
  auditLogs: Array<{
    docId: string;
    actor: string;
    action: string;
    targetType: string;
    targetId: string | null;
    details: string;
    createdAt: string;
  }>;
  bankAccounts: Array<BankDepositAccount & { docId: string }>;
  cryptoNetworks: Array<CryptoDepositNetwork & { docId: string }>;
  depositRules: DepositRules | null;
  siteContent: SiteContentRecord[];
  siteFeatures: SiteFeatureRecord[];
  siteRevisions: Array<{
    id: string;
    contentId: string;
    snapshot: Record<string, unknown>;
    changedBy: string;
    reason: string;
    createdAt: string;
  }>;
  siteMedia: Array<{
    mediaId: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    dataBase64: string;
    altText?: string;
    uploadedBy: string;
    createdAt: string;
  }>;
  aiAssistants: AdminAiAssistantDoc[];
  aiVersions: AdminAiVersionDoc[];
  aiAuditLogs: Array<{
    id: string;
    actorUid: string;
    assistantKey: string;
    versionId?: string;
    action: string;
    reason: string;
    createdAt: string;
  }>;
  metrics: {
    totalCustomers: number;
    verifiedDepositsUsd: number;
    pendingDepositsCount: number;
    pendingDepositsUsd: number;
    activeInvestmentsUsd: number;
    completedInvestmentsCount: number;
    totalCustomerCashUsd: number;
    totalWithdrawalsUsd: number;
    pendingWithdrawalsCount: number;
    totalRealizedPnlUsd: number;
  };
}

export interface AdminSecondaryWorkspaceData {
  siteContent: AdminWorkspaceSnapshot['siteContent'];
  siteFeatures: AdminWorkspaceSnapshot['siteFeatures'];
  siteRevisions: AdminWorkspaceSnapshot['siteRevisions'];
  siteMedia: AdminWorkspaceSnapshot['siteMedia'];
  aiAssistants: AdminWorkspaceSnapshot['aiAssistants'];
  aiVersions: AdminWorkspaceSnapshot['aiVersions'];
  aiAuditLogs: AdminWorkspaceSnapshot['aiAuditLogs'];
}

export async function fetchAdminSecondaryWorkspaceData(): Promise<AdminSecondaryWorkspaceData> {
  const [
    siteContSnap,
    siteFeatSnap,
    siteRevSnap,
    siteMediaSnap,
    aiAssistSnap,
    aiVerSnap,
    aiAuditSnap,
  ] = await Promise.all([
    getDocs(collection(db, 'siteContent')).catch(() => null),
    getDocs(collection(db, 'siteFeatures')).catch(() => null),
    getDocs(collection(db, 'siteContentRevisions')).catch(() => null),
    getDocs(collection(db, 'siteMedia')).catch(() => null),
    getDocs(collection(db, 'aiAssistants')).catch(() => null),
    getDocs(collection(db, 'aiAssistantVersions')).catch(() => null),
    getDocs(collection(db, 'aiAuditLogs')).catch(() => null),
  ]);

  const siteContent = (siteContSnap?.docs || []).map((d) => ({
    ...(d.data() as SiteContentRecord),
    id: d.id,
  }));
  const siteFeatures = (siteFeatSnap?.docs || []).map((d) => ({
    ...(d.data() as SiteFeatureRecord),
    featureKey: d.id,
  }));
  const siteRevisions = (siteRevSnap?.docs || [])
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        contentId: String(data.contentId || ''),
        snapshot: (data.snapshot || {}) as Record<string, unknown>,
        changedBy: String(data.changedBy || ''),
        reason: String(data.reason || ''),
        createdAt: timestampToIso(data.createdAt),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const siteMedia = (siteMediaSnap?.docs || []).map((d) => {
    const data = d.data();
    return {
      mediaId: d.id,
      filename: String(data.filename || ''),
      mimeType: String(data.mimeType || 'image/png'),
      sizeBytes: Number(data.sizeBytes || 0),
      dataBase64: String(data.dataBase64 || ''),
      altText: typeof data.altText === 'string' ? data.altText : undefined,
      uploadedBy: String(data.uploadedBy || ''),
      createdAt: timestampToIso(data.createdAt),
    };
  });

  const validAssistantKeys = new Set<string>(['orbit_ai', 'orbit_intelligence', 'orbit_admin_copilot']);
  const assistantOrder: Record<string, number> = {
    orbit_ai: 1,
    orbit_intelligence: 2,
    orbit_admin_copilot: 3,
  };
  const aiAssistants = (aiAssistSnap?.docs || [])
    .map((d) => d.data() as AdminAiAssistantDoc)
    .filter((a) => validAssistantKeys.has(a.key))
    .sort((a, b) => (assistantOrder[a.key] || 99) - (assistantOrder[b.key] || 99));
  const aiVersions = (aiVerSnap?.docs || [])
    .map((d) => d.data() as AdminAiVersionDoc)
    .filter((v) => validAssistantKeys.has(v.assistantKey))
    .sort((a, b) => b.versionNumber - a.versionNumber);
  const aiAuditLogs = (aiAuditSnap?.docs || [])
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        actorUid: String(data.actorUid || ''),
        assistantKey: String(data.assistantKey || ''),
        versionId: typeof data.versionId === 'string' ? data.versionId : undefined,
        action: String(data.action || ''),
        reason: String(data.reason || ''),
        createdAt: timestampToIso(data.createdAt),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    siteContent,
    siteFeatures,
    siteRevisions,
    siteMedia,
    aiAssistants,
    aiVersions,
    aiAuditLogs,
  };
}

export async function fetchAdminWorkspaceSnapshot(options?: {
  includeCmsAndAi?: boolean;
}): Promise<AdminWorkspaceSnapshot> {
  const includeCmsAndAi = options?.includeCmsAndAi !== false;

  const [
    usersSnap,
    cashSnap,
    depSnap,
    ordSnap,
    invSnap,
    wdReqSnap,
    tktSnap,
    auditSnap,
    bankSnap,
    cryptoSnap,
    depRulesSnap,
    secondaryData,
  ] = await Promise.all([
    getDocs(collection(db, 'users')).catch(() => null),
    getDocs(collection(db, 'customerCashAccounts')).catch(() => null),
    getDocs(collection(db, 'deposits')).catch(() => null),
    getDocs(collection(db, 'orderRequests')).catch(() => null),
    getDocs(collection(db, 'investments')).catch(() => null),
    getDocs(collection(db, 'withdrawalRequests')).catch(() => null),
    getDocs(collection(db, 'supportTickets')).catch(() => null),
    getDocs(query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(80))).catch(() =>
      getDocs(collection(db, 'auditLogs')).catch(() => null)
    ),
    getDocs(collection(db, 'bankDepositAccounts')).catch(() => null),
    getDocs(collection(db, 'cryptoDepositNetworks')).catch(() => null),
    getDoc(doc(db, 'depositRules', 'default')).catch(() => null),
    includeCmsAndAi
      ? fetchAdminSecondaryWorkspaceData()
      : Promise.resolve<AdminSecondaryWorkspaceData>({
          siteContent: [],
          siteFeatures: [],
          siteRevisions: [],
          siteMedia: [],
          aiAssistants: [],
          aiVersions: [],
          aiAuditLogs: [],
        }),
  ]);

  const cashMap = new Map<string, Record<string, unknown>>();
  (cashSnap?.docs || []).forEach((d) => cashMap.set(d.id, d.data()));

  const users: AdminUserDoc[] = (usersSnap?.docs || [])
    .map((d) => {
      const data = d.data();
      const cash = cashMap.get(d.id) || {};
      return {
        uid: d.id,
        fullName: String(data.fullName || 'Investor'),
        email: String(data.email || ''),
        phone: String(data.phone || ''),
        emailVerified: Boolean(
          data.emailVerified ||
            (typeof data.emailVerificationProof === 'string' &&
              /^v1\.[0-9a-f]{64}$/.test(data.emailVerificationProof))
        ),
        status: (data.status === 'suspended' ? 'suspended' : 'active') as 'active' | 'suspended',
        preferredLanguage: String(data.preferredLanguage || 'en'),
        withdrawalAccessApproved: data.withdrawalAccessApproved === true,
        withdrawalApprovedAt:
          data.withdrawalAccessApproved === true && data.withdrawalAccessUpdatedAt
            ? timestampToIso(data.withdrawalAccessUpdatedAt)
            : null,
        withdrawalApprovedBy:
          data.withdrawalAccessApproved === true && typeof data.withdrawalAccessUpdatedBy === 'string'
            ? data.withdrawalAccessUpdatedBy
            : null,
        withdrawalAccessUpdatedAt: data.withdrawalAccessUpdatedAt
          ? timestampToIso(data.withdrawalAccessUpdatedAt)
          : null,
        withdrawalAccessUpdatedBy:
          typeof data.withdrawalAccessUpdatedBy === 'string'
            ? data.withdrawalAccessUpdatedBy
            : null,
        withdrawalAccessNote:
          typeof data.withdrawalAccessNote === 'string' ? data.withdrawalAccessNote : null,
        createdAt: timestampToIso(data.createdAt),
        availableCents: Number(cash.availableCents || 0),
        reservedCents: Number(cash.reservedCents || 0),
        totalDepositedCents: Number(cash.totalDepositedCents || 0),
        totalWithdrawnCents: Number(cash.totalWithdrawnCents || 0),
        realizedPnlCents: Number(cash.realizedPnlCents || 0),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const deposits: AdminDepositDoc[] = (depSnap?.docs || [])
    .map((d) => {
      const data = d.data();
      const amountCents = Number(data.amountCents || 0);
      return {
        docId: d.id,
        depositReference: String(data.depositReference || d.id),
        userId: String(data.userId || ''),
        customerEmail: String(data.customerEmail || ''),
        planCode: String(data.planCode || 'GENERAL'),
        amountCents,
        amountUsd: centsToDollars(amountCents),
        paymentMethod: (data.paymentMethod || 'bank_transfer') as AdminDepositDoc['paymentMethod'],
        networkCode: typeof data.networkCode === 'string' ? data.networkCode : null,
        assetSymbol: String(data.assetSymbol || 'USD'),
        transactionRef: String(data.transactionRef || ''),
        senderWalletAddress:
          typeof data.senderWalletAddress === 'string' ? data.senderWalletAddress : null,
        receivingTargetSnapshot:
          typeof data.receivingTargetSnapshot === 'string' ? data.receivingTargetSnapshot : null,
        tokenContractAddress:
          typeof data.tokenContractAddress === 'string' ? data.tokenContractAddress : null,
        receiptId: String(data.receiptId || ''),
        receiptOriginalName: String(data.receiptOriginalName || 'receipt'),
        receiptMime: String(data.receiptMime || 'image/png'),
        status: String(data.status || 'PENDING') as AdminDepositDoc['status'],
        lifecycleStatus: String(data.lifecycleStatus || 'PENDING_VERIFICATION'),
        flaggedSuspicious: Boolean(data.flaggedSuspicious),
        rejectionReason: typeof data.rejectionReason === 'string' ? data.rejectionReason : null,
        createdAt: timestampToIso(data.createdAt),
        reviewedAt: data.reviewedAt ? timestampToIso(data.reviewedAt) : null,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const orders: AdminOrderDoc[] = (ordSnap?.docs || [])
    .map((d) => {
      const data = d.data();
      return {
        docId: d.id,
        userId: String(data.userId || ''),
        orderKind: (data.orderKind || 'single') as AdminOrderDoc['orderKind'],
        planCode: String(data.planCode || ''),
        companyId: (data.companyId || 'tesla') as AdminOrderDoc['companyId'],
        presetCode: typeof data.presetCode === 'string' ? data.presetCode : null,
        portfolioName: typeof data.portfolioName === 'string' ? data.portfolioName : null,
        requestedAmountCents: Number(data.requestedAmountCents || 0),
        teslaBps: Number(data.teslaBps || 0),
        spacexBps: Number(data.spacexBps || 0),
        cashReserveBps: Number(data.cashReserveBps || 0),
        cadence: typeof data.cadence === 'string' ? data.cadence : null,
        status: (data.status || 'pending_execution') as AdminOrderDoc['status'],
        rejectionReason: typeof data.rejectionReason === 'string' ? data.rejectionReason : null,
        createdAt: timestampToIso(data.createdAt),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const nowMs = Date.now();
  const investments: AdminInvestmentDoc[] = (invSnap?.docs || [])
    .map((d) => {
      const data = d.data();
      const status = String(data.status || 'active') as AdminInvestmentDoc['status'];
      const maturityAt = resolveInvestmentMaturityIso(data as Record<string, unknown>);
      const check = canSuperAdminCompleteInvestment({ status, maturityAt }, nowMs);
      return {
        docId: d.id,
        userId: String(data.userId || ''),
        depositId: typeof data.depositId === 'string' ? data.depositId : null,
        orderRequestId: typeof data.orderRequestId === 'string' ? data.orderRequestId : null,
        planCode: String(data.planCode || ''),
        portfolioType: String(data.portfolioType || 'strategy'),
        principalCents: Number(data.principalCents || 0),
        accruedProfitCents: Number(data.accruedProfitCents || 0),
        feeCents: Number(data.feeCents || 0),
        sharesMicro: Number(data.sharesMicro || 0),
        status,
        reconciliationStatus: String(data.reconciliationStatus || 'reconciled'),
        startedAt: timestampToIso(data.startedAt),
        maturityAt,
        completedAt: data.completedAt ? timestampToIso(data.completedAt) : null,
        superAdminCompletedBy:
          typeof data.superAdminCompletedBy === 'string' ? data.superAdminCompletedBy : null,
        canSuperAdminCompleteNow: check.allowed,
        completionBlockReason: check.reason,
      };
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  const withdrawals: AdminWithdrawalDoc[] = (wdReqSnap?.docs || [])
    .map((d) => {
      const data = d.data();
      return {
        docId: d.id,
        reference: String(data.reference || d.id),
        userId: String(data.userId || ''),
        eligibleCompletedInvestmentId:
          typeof data.eligibleCompletedInvestmentId === 'string'
            ? data.eligibleCompletedInvestmentId
            : null,
        methodType: (data.methodType || 'bank_transfer') as WithdrawalMethodType,
        destinationSummary: String(data.destinationSummary || ''),
        grossAmountCents: Number(data.grossAmountCents || 0),
        serviceFeeCents: Number(data.serviceFeeCents || 0),
        netPayoutCents: Number(data.netPayoutCents || 0),
        feePaymentMode: (data.feePaymentMode || 'deduct_from_payout') as AdminWithdrawalDoc['feePaymentMode'],
        feePaymentStatus: String(data.feePaymentStatus || 'not_required'),
        status: String(data.status || 'PENDING_ADMIN_APPROVAL'),
        payoutReference: typeof data.payoutReference === 'string' ? data.payoutReference : null,
        rejectionReason: typeof data.rejectionReason === 'string' ? data.rejectionReason : null,
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const tickets: AdminSupportTicketDoc[] = (tktSnap?.docs || [])
    .map((d) => {
      const data = d.data();
      return {
        docId: d.id,
        userId: typeof data.userId === 'string' ? data.userId : null,
        name: String(data.name || ''),
        email: String(data.email || ''),
        phone: typeof data.phone === 'string' ? data.phone : null,
        subject: String(data.subject || ''),
        message: String(data.message || ''),
        customerLanguage:
          typeof data.customerLanguage === 'string' ? (data.customerLanguage as LanguageCode) : null,
        status: (data.status || 'open') as AdminSupportTicketDoc['status'],
        adminReply: typeof data.adminReply === 'string' ? data.adminReply : null,
        adminReplyOriginal:
          typeof data.adminReplyOriginal === 'string' ? data.adminReplyOriginal : null,
        adminReplyLanguage:
          typeof data.adminReplyLanguage === 'string'
            ? (data.adminReplyLanguage as LanguageCode)
            : null,
        translationStatus:
          typeof data.translationStatus === 'string' ? data.translationStatus : null,
        translationProvider:
          typeof data.translationProvider === 'string' ? data.translationProvider : null,
        financialIntegrityVerified:
          typeof data.financialIntegrityVerified === 'boolean'
            ? data.financialIntegrityVerified
            : null,
        translatedAt: typeof data.translatedAt === 'string' ? data.translatedAt : null,
        createdAt: timestampToIso(data.createdAt),
        resolvedAt: data.resolvedAt ? timestampToIso(data.resolvedAt) : null,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const auditLogs = (auditSnap?.docs || [])
    .map((d) => {
      const data = d.data();
      return {
        docId: d.id,
        actor: String(data.actor || ''),
        action: String(data.action || ''),
        targetType: String(data.targetType || ''),
        targetId: typeof data.targetId === 'string' ? data.targetId : null,
        details: String(data.details || ''),
        createdAt: timestampToIso(data.createdAt),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const bankAccounts = (bankSnap?.docs || []).map((d, idx) => {
    const data = d.data();
    return {
      docId: d.id,
      id: idx + 1,
      label: String(data.label || 'Bank Account'),
      bank_name: String(data.bankName || ''),
      account_holder: String(data.accountHolder || ''),
      account_number: String(data.accountNumber || ''),
      routing_or_swift: typeof data.routingOrSwift === 'string' ? data.routingOrSwift : null,
      bank_country: String(data.bankCountry || 'United States'),
      account_type: String(data.accountType || 'Escrow'),
      currency: String(data.currency || 'USD'),
      min_amount_cents: typeof data.minAmountCents === 'number' ? data.minAmountCents : null,
      max_amount_cents: typeof data.maxAmountCents === 'number' ? data.maxAmountCents : null,
      processing_time_label: String(data.processingTimeLabel || '1–2 Business Days'),
      instructions: String(data.instructions || ''),
      is_active: data.isActive === false ? 0 : 1,
      is_default: data.isDefault ? 1 : 0,
      is_archived: data.isArchived ? 1 : 0,
      updated_at: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    };
  });

  const cryptoNetworks = (cryptoSnap?.docs || []).map((d) => {
    const data = d.data();
    return {
      docId: d.id,
      id: d.id,
      method_type: (data.methodType === 'bitcoin' ? 'bitcoin' : 'usdt') as 'bitcoin' | 'usdt',
      asset_symbol: (data.assetSymbol === 'BTC' ? 'BTC' : 'USDT') as 'BTC' | 'USDT',
      network_code: data.networkCode as CryptoDepositNetwork['network_code'],
      display_name: String(data.networkLabel || d.id),
      receiving_wallet_address:
        typeof data.receivingWalletAddress === 'string' ? data.receivingWalletAddress : null,
      token_contract_address:
        typeof data.tokenContractAddress === 'string' ? data.tokenContractAddress : null,
      contract_verified: 1,
      min_amount: centsToDollars(Number(data.minAmountCents || 10000)),
      max_amount: centsToDollars(Number(data.maxAmountCents || 100000000)),
      confirmations_required: Number(data.requiredConfirmations || 3),
      expected_processing_time: String(data.processingTimeLabel || '15–60 Minutes'),
      instructions: String(data.instructions || ''),
      warning_message: String(data.networkWarning || ''),
      verification_mode: 'manual' as const,
      is_enabled: data.isEnabled ? 1 : 0,
      config_version: 1,
      isConfigured: Boolean(
        typeof data.receivingWalletAddress === 'string' && data.receivingWalletAddress.length >= 26
      ),
      updated_at: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    };
  });

  const dr = depRulesSnap?.exists() ? depRulesSnap.data() : null;
  const depositRules: DepositRules | null = dr
    ? {
        id: 1,
        min_deposit_cents: Number(dr.minDepositCents || 10000),
        max_deposit_cents: Number(dr.maxDepositCents || 100000000),
        daily_limit_cents: typeof dr.dailyLimitCents === 'number' ? dr.dailyLimitCents : null,
        monthly_limit_cents: typeof dr.monthlyLimitCents === 'number' ? dr.monthlyLimitCents : null,
        request_expiry_minutes: Number(dr.requestExpiryMinutes || 120),
        require_receipt_upload: dr.requireReceiptUpload === false ? 0 : 1,
        require_tx_reference: dr.requireTxReference === false ? 0 : 1,
        btc_confirmations_required: Number(dr.btcConfirmationsRequired || 3),
        bank_processing_note: String(dr.bankProcessingNote || ''),
        btc_processing_note: String(dr.btcProcessingNote || ''),
        usdt_processing_note: String(dr.usdtProcessingNote || ''),
        verification_mode: String(dr.verificationMode || 'manual'),
        suspicious_threshold_cents:
          typeof dr.suspiciousThresholdCents === 'number' ? dr.suspiciousThresholdCents : null,
        require_additional_info_above_cents:
          typeof dr.requireAdditionalInfoAboveCents === 'number'
            ? dr.requireAdditionalInfoAboveCents
            : null,
        auto_credit_enabled: 0,
      }
    : null;

  const {
    siteContent,
    siteFeatures,
    siteRevisions,
    siteMedia,
    aiAssistants,
    aiVersions,
    aiAuditLogs,
  } = secondaryData;

  const verifiedDepositsCents = deposits
    .filter((d) => d.status === 'APPROVED')
    .reduce((s, d) => s + d.amountCents, 0);
  const pendingDeposits = deposits.filter((d) => d.status === 'PENDING');
  const activeInvestmentsCents = investments
    .filter((i) => i.status === 'active' || i.status === 'matured')
    .reduce((s, i) => s + i.principalCents, 0);
  const totalCustomerCashCents = users.reduce((s, u) => s + u.availableCents, 0);
  const totalWithdrawalsCents = users.reduce((s, u) => s + u.totalWithdrawnCents, 0);
  const totalRealizedPnlCents =
    users.reduce((s, u) => s + u.realizedPnlCents, 0) +
    investments.reduce((s, i) => s + i.accruedProfitCents, 0);

  return {
    users,
    deposits,
    orders,
    investments,
    withdrawals,
    tickets,
    notificationsCount: 0,
    auditLogs,
    bankAccounts,
    cryptoNetworks,
    depositRules,
    siteContent,
    siteFeatures,
    siteRevisions,
    siteMedia,
    aiAssistants,
    aiVersions,
    aiAuditLogs,
    metrics: {
      totalCustomers: users.length,
      verifiedDepositsUsd: centsToDollars(verifiedDepositsCents),
      pendingDepositsCount: pendingDeposits.length,
      pendingDepositsUsd: centsToDollars(pendingDeposits.reduce((s, d) => s + d.amountCents, 0)),
      activeInvestmentsUsd: centsToDollars(activeInvestmentsCents),
      completedInvestmentsCount: investments.filter((i) => i.status === 'completed').length,
      totalCustomerCashUsd: centsToDollars(totalCustomerCashCents),
      totalWithdrawalsUsd: centsToDollars(totalWithdrawalsCents),
      pendingWithdrawalsCount: withdrawals.filter((w) =>
        [
          'PENDING_ADMIN_APPROVAL',
          'UNDER_REVIEW',
          'ADDITIONAL_VERIFICATION_REQUIRED',
          'APPROVED',
          'PAYMENT_PROCESSING',
        ].includes(w.status)
      ).length,
      totalRealizedPnlUsd: centsToDollars(totalRealizedPnlCents),
    },
  };
}

export async function fetchDepositReceiptDataUrl(receiptId: string): Promise<{
  dataUrl: string;
  mimeType: string;
  originalName: string;
} | null> {
  const snap = await getDoc(doc(db, 'depositReceipts', receiptId));
  if (!snap.exists()) return null;
  const data = snap.data();
  const mimeType = String(data.mimeType || 'image/png');
  const dataBase64 = String(data.dataBase64 || '');
  return {
    dataUrl: `data:${mimeType};base64,${dataBase64}`,
    mimeType,
    originalName: String(data.originalName || 'receipt'),
  };
}

// ==================== SUPER ADMIN DEPOSIT ACTIONS ====================

export async function superAdminApproveDeposit(params: {
  adminUid: string;
  depositDocId: string;
  note?: string;
}): Promise<void> {
  const depRef = doc(db, 'deposits', params.depositDocId);
  const txId = generateSafeFirestoreId('tx');
  const notifId = generateSafeFirestoreId('ntf');
  const logId = generateSafeFirestoreId('dal');
  const auditId = generateSafeFirestoreId('aud');
  const nowIso = new Date().toISOString();

  let resolvedUserId = '';
  let resolvedEmail = '';
  let resolvedAmountCents = 0;
  let resolvedRef = params.depositDocId;
  const origTitle = 'Deposit Verified & Credited';
  let origMessage = '';

  await runTransaction(db, async (tx) => {
    const depSnap = await tx.get(depRef);
    if (!depSnap.exists()) throw new Error('Deposit document not found.');
    const dep = depSnap.data();
    if (dep.status !== 'PENDING') {
      throw new Error(`Deposit is already ${dep.status}.`);
    }

    const userId = String(dep.userId);
    const amountCents = Number(dep.amountCents || 0);
    resolvedUserId = userId;
    resolvedEmail = typeof dep.customerEmail === 'string' ? dep.customerEmail : '';
    resolvedAmountCents = amountCents;
    resolvedRef = String(dep.depositReference || params.depositDocId);

    const cashRef = doc(db, 'customerCashAccounts', userId);
    const cashSnap = await tx.get(cashRef);
    const prevCash = cashSnap.exists()
      ? cashSnap.data()
      : {
          userId,
          availableCents: 0,
          reservedCents: 0,
          totalDepositedCents: 0,
          totalWithdrawnCents: 0,
          totalFeesCents: 0,
          realizedPnlCents: 0,
        };

    tx.set(cashRef, {
      userId,
      availableCents: Number(prevCash.availableCents || 0) + amountCents,
      reservedCents: Number(prevCash.reservedCents || 0),
      totalDepositedCents: Number(prevCash.totalDepositedCents || 0) + amountCents,
      totalWithdrawnCents: Number(prevCash.totalWithdrawnCents || 0),
      totalFeesCents: Number(prevCash.totalFeesCents || 0),
      realizedPnlCents: Number(prevCash.realizedPnlCents || 0),
      updatedAt: serverTimestamp(),
    });

    tx.update(depRef, {
      status: 'APPROVED',
      lifecycleStatus: 'CREDITED',
      reconciliationStatus: 'reconciled',
      reviewedAt: serverTimestamp(),
    });

    tx.set(doc(db, 'transactions', txId), {
      id: txId,
      userId,
      type: 'deposit',
      planCode: String(dep.planCode || 'GENERAL'),
      amountCents,
      feeCents: 0,
      direction: 'credit',
      status: 'completed',
      reconciliationStatus: 'reconciled',
      reference: resolvedRef,
      idempotencyKey: `dep_app_${params.depositDocId}`,
      description: `Verified ${dep.paymentMethod} deposit credited (${dep.transactionRef})`,
      createdAt: serverTimestamp(),
    });

    origMessage = `Your deposit of $${centsToDollars(amountCents).toFixed(2)} (${resolvedRef}) has been verified and credited to your ORBITINVEST cash ledger.${params.note ? ` Note: ${params.note}` : ''}`;

    const depAppNotif = buildFirestoreNotificationDoc({
      userId,
      eventType: 'deposit_approved',
      entityId: params.depositDocId,
      title: origTitle,
      message: origMessage,
      originalTitle: origTitle,
      originalMessage: origMessage,
      severity: 'success',
      category: 'financial',
      actionTab: 'deposit',
      relatedEntityType: 'deposits',
      relatedEntityId: params.depositDocId,
      transactionReference: resolvedRef,
      amountCents,
      currency: 'USD',
    });
    tx.set(doc(db, 'notifications', depAppNotif.docId), depAppNotif.payload);

    tx.set(doc(db, 'depositAuditLogs', logId), {
      id: logId,
      depositId: params.depositDocId,
      actor: params.adminUid,
      actorRole: 'super_admin',
      action: 'APPROVE_AND_CREDIT',
      previousStatus: 'PENDING',
      newStatus: 'APPROVED',
      reason: params.note || 'Receipt & funds verified by Super Admin',
      createdAt: nowIso,
    });

    tx.set(doc(db, 'auditLogs', auditId), {
      id: auditId,
      actor: params.adminUid,
      action: 'DEPOSIT_APPROVED',
      targetType: 'deposit',
      targetId: params.depositDocId,
      details: `Approved & credited $${centsToDollars(amountCents).toFixed(2)} to ${userId}`,
      createdAt: serverTimestamp(),
    });
  });

  if (resolvedUserId) {
    const depAppDocId = buildFirestoreNotificationDoc({
      userId: resolvedUserId,
      eventType: 'deposit_approved',
      entityId: params.depositDocId,
    }).docId;
    void localizeNotificationAndSendEmail({
      adminUid: params.adminUid,
      notifId: depAppDocId,
      eventType: 'deposit_approved',
      userId: resolvedUserId,
      fallbackEmail: resolvedEmail,
      originalTitle: origTitle,
      originalMessage: origMessage,
      emailType: 'deposit_approved',
      amountFormatted: `$${centsToDollars(resolvedAmountCents).toFixed(2)} USD`,
      reference: resolvedRef,
      statusLabel: 'APPROVED / CREDITED',
      customMessage: params.note || undefined,
    });
  }
}

export async function superAdminRejectDeposit(params: {
  adminUid: string;
  depositDocId: string;
  reason: string;
}): Promise<void> {
  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    throw new Error('Provide a clear rejection reason for customer transparency.');
  }
  const depRef = doc(db, 'deposits', params.depositDocId);
  const notifId = generateSafeFirestoreId('ntf');
  const logId = generateSafeFirestoreId('dal');
  const nowIso = new Date().toISOString();

  let rejUserId = '';
  let rejEmail = '';
  let rejAmountCents = 0;
  let rejRef = params.depositDocId;
  const rejTitle = 'Deposit Verification Rejected';
  let rejMsg = '';

  await runTransaction(db, async (tx) => {
    const depSnap = await tx.get(depRef);
    if (!depSnap.exists()) throw new Error('Deposit not found.');
    const dep = depSnap.data();
    if (dep.status !== 'PENDING') {
      throw new Error(`Deposit is already ${dep.status}.`);
    }

    rejUserId = String(dep.userId);
    rejEmail = typeof dep.customerEmail === 'string' ? dep.customerEmail : '';
    rejAmountCents = Number(dep.amountCents || 0);
    rejRef = String(dep.depositReference || params.depositDocId);
    rejMsg = `Your deposit submission (${rejRef}) was not approved. Reason: ${cleanReason}. You may submit a corrected payment receipt anytime.`;

    tx.update(depRef, {
      status: 'REJECTED',
      lifecycleStatus: 'REJECTED',
      reconciliationStatus: 'rejected',
      rejectionReason: cleanReason.slice(0, 500),
      reviewedAt: serverTimestamp(),
    });

    const depRejNotif = buildFirestoreNotificationDoc({
      userId: rejUserId,
      eventType: 'deposit_rejected',
      entityId: params.depositDocId,
      title: rejTitle,
      message: rejMsg,
      originalTitle: rejTitle,
      originalMessage: rejMsg,
      severity: 'error',
      category: 'financial',
      actionTab: 'deposit',
      relatedEntityType: 'deposits',
      relatedEntityId: params.depositDocId,
      transactionReference: rejRef,
      amountCents: rejAmountCents,
      currency: 'USD',
    });
    tx.set(doc(db, 'notifications', depRejNotif.docId), depRejNotif.payload);

    tx.set(doc(db, 'depositAuditLogs', logId), {
      id: logId,
      depositId: params.depositDocId,
      actor: params.adminUid,
      actorRole: 'super_admin',
      action: 'REJECT_DEPOSIT',
      previousStatus: 'PENDING',
      newStatus: 'REJECTED',
      reason: cleanReason.slice(0, 500),
      createdAt: nowIso,
    });
  });

  if (rejUserId) {
    const depRejDocId = buildFirestoreNotificationDoc({
      userId: rejUserId,
      eventType: 'deposit_rejected',
      entityId: params.depositDocId,
    }).docId;
    void localizeNotificationAndSendEmail({
      adminUid: params.adminUid,
      notifId: depRejDocId,
      eventType: 'deposit_rejected',
      userId: rejUserId,
      fallbackEmail: rejEmail,
      originalTitle: rejTitle,
      originalMessage: rejMsg,
      emailType: 'deposit_rejected',
      amountFormatted: rejAmountCents > 0 ? `$${centsToDollars(rejAmountCents).toFixed(2)} USD` : undefined,
      reference: rejRef,
      statusLabel: 'REJECTED',
      customMessage: cleanReason,
    });
  }
}

export async function superAdminReverseDeposit(params: {
  adminUid: string;
  depositDocId: string;
  reason: string;
}): Promise<void> {
  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    throw new Error('Provide an audit reason for reversing a verified deposit.');
  }
  const depRef = doc(db, 'deposits', params.depositDocId);
  const txId = generateSafeFirestoreId('tx');
  const notifId = generateSafeFirestoreId('ntf');
  const logId = generateSafeFirestoreId('dal');
  const nowIso = new Date().toISOString();

  let revUserId = '';
  let revEmail = '';
  let revAmountCents = 0;
  let revRef = params.depositDocId;
  const revTitle = 'Deposit Reversed';
  let revMsg = '';

  await runTransaction(db, async (tx) => {
    const depSnap = await tx.get(depRef);
    if (!depSnap.exists()) throw new Error('Deposit not found.');
    const dep = depSnap.data();
    if (dep.status !== 'APPROVED') {
      throw new Error('Only APPROVED deposits can be reversed.');
    }

    const userId = String(dep.userId);
    const amountCents = Number(dep.amountCents || 0);
    revUserId = userId;
    revEmail = typeof dep.customerEmail === 'string' ? dep.customerEmail : '';
    revAmountCents = amountCents;
    revRef = String(dep.depositReference || params.depositDocId);

    const cashRef = doc(db, 'customerCashAccounts', userId);
    const cashSnap = await tx.get(cashRef);
    if (!cashSnap.exists()) throw new Error('Customer cash account not found.');
    const cash = cashSnap.data();
    if (Number(cash.availableCents || 0) < amountCents) {
      throw new Error(
        'Cannot reverse deposit: customer has already allocated or withdrawn part of these funds.'
      );
    }

    tx.update(cashRef, {
      availableCents: Number(cash.availableCents) - amountCents,
      totalDepositedCents: Math.max(0, Number(cash.totalDepositedCents || 0) - amountCents),
      updatedAt: serverTimestamp(),
    });

    tx.update(depRef, {
      status: 'REVERSED',
      lifecycleStatus: 'REVERSED',
      reconciliationStatus: 'reversed',
      rejectionReason: cleanReason.slice(0, 500),
      reviewedAt: serverTimestamp(),
    });

    tx.set(doc(db, 'transactions', txId), {
      id: txId,
      userId,
      type: 'deposit',
      planCode: String(dep.planCode || 'GENERAL'),
      amountCents,
      feeCents: 0,
      direction: 'debit',
      status: 'completed',
      reconciliationStatus: 'reconciled',
      reference: `REV-${revRef}`,
      idempotencyKey: `dep_rev_${params.depositDocId}`,
      description: `Deposit reversed by Super Admin: ${cleanReason}`,
      createdAt: serverTimestamp(),
    });

    revMsg = `Deposit ${revRef} ($${centsToDollars(amountCents).toFixed(2)}) was reversed. Reason: ${cleanReason}`;

    const depRevNotif = buildFirestoreNotificationDoc({
      userId,
      eventType: 'account_adjustment',
      entityId: `rev_${params.depositDocId}`,
      title: revTitle,
      message: revMsg,
      originalTitle: revTitle,
      originalMessage: revMsg,
      severity: 'warning',
      category: 'financial',
      actionTab: 'transactions',
      relatedEntityType: 'deposits',
      relatedEntityId: params.depositDocId,
      transactionReference: `REV-${revRef}`,
      amountCents,
      currency: 'USD',
    });
    tx.set(doc(db, 'notifications', depRevNotif.docId), depRevNotif.payload);

    tx.set(doc(db, 'depositAuditLogs', logId), {
      id: logId,
      depositId: params.depositDocId,
      actor: params.adminUid,
      actorRole: 'super_admin',
      action: 'REVERSE_DEPOSIT',
      previousStatus: 'APPROVED',
      newStatus: 'REVERSED',
      reason: cleanReason.slice(0, 500),
      createdAt: nowIso,
    });
  });

  if (revUserId) {
    const depRevDocId = buildFirestoreNotificationDoc({
      userId: revUserId,
      eventType: 'account_adjustment',
      entityId: `rev_${params.depositDocId}`,
    }).docId;
    void localizeNotificationAndSendEmail({
      adminUid: params.adminUid,
      notifId: depRevDocId,
      eventType: 'account_adjustment',
      userId: revUserId,
      fallbackEmail: revEmail,
      originalTitle: revTitle,
      originalMessage: revMsg,
      emailType: 'deposit_reversed',
      amountFormatted: `$${centsToDollars(revAmountCents).toFixed(2)} USD`,
      reference: revRef,
      statusLabel: 'REVERSED',
      customMessage: cleanReason,
    });
  }
}

// ==================== SUPER ADMIN INVESTMENT & ORDER EXECUTION ====================

export async function superAdminExecuteOrderRequest(params: {
  adminUid: string;
  orderDocId: string;
  durationDays?: number;
}): Promise<{ investmentId: string }> {
  const orderRef = doc(db, 'orderRequests', params.orderDocId);
  const invId = generateSafeFirestoreId('inv');
  const txId = generateSafeFirestoreId('tx');
  const notifId = generateSafeFirestoreId('ntf');

  let execInfo: {
    userId: string;
    planCode: string;
    amountCents: number;
    maturityIso: string;
  } | null = null;

  await runTransaction(db, async (tx) => {
    const ordSnap = await tx.get(orderRef);
    if (!ordSnap.exists()) throw new Error('Order request not found.');
    const ord = ordSnap.data();
    if (ord.status !== 'pending_execution') {
      throw new Error(`Order is already ${ord.status}.`);
    }

    const userId = String(ord.userId);
    const amountCents = Number(ord.requestedAmountCents || 0);
    const cashRef = doc(db, 'customerCashAccounts', userId);
    const cashSnap = await tx.get(cashRef);
    if (!cashSnap.exists()) {
      throw new Error('Customer has no verified cash balance yet.');
    }
    const cash = cashSnap.data();
    const unreserved = Number(cash.availableCents || 0) - Number(cash.reservedCents || 0);
    if (unreserved < amountCents) {
      throw new Error(
        `Insufficient unreserved cash ($${centsToDollars(unreserved).toFixed(2)} available, $${centsToDollars(amountCents).toFixed(2)} required).`
      );
    }

    const planSnap = await tx.get(doc(db, 'investmentPlans', String(ord.planCode)));
    const pData = planSnap.exists() ? planSnap.data() : {};
    const feeBps = Number(pData.feeBps ?? 150);
    const feeCents = Math.round((amountCents * feeBps) / 10_000);
    const netPrincipalCents = Math.max(0, amountCents - feeCents);
    const cycleDays = params.durationDays ?? Number(pData.durationDays ?? 90);
    const now = new Date();
    const maturityDate = new Date(now.getTime() + cycleDays * 86_400_000);

    tx.update(cashRef, {
      availableCents: Number(cash.availableCents) - amountCents,
      totalFeesCents: Number(cash.totalFeesCents || 0) + feeCents,
      updatedAt: serverTimestamp(),
    });

    tx.update(orderRef, {
      status: 'executed',
      reviewedAt: serverTimestamp(),
    });

    tx.set(doc(db, 'investments', invId), {
      id: invId,
      userId,
      orderRequestId: params.orderDocId,
      planCode: String(ord.planCode),
      portfolioType: String(pData.categoryGroup || ord.orderKind || 'strategy'),
      principalCents: netPrincipalCents,
      accruedProfitCents: 0,
      feeCents,
      sharesMicro: 0,
      status: cycleDays === 0 ? 'matured' : 'active',
      reconciliationStatus: 'reconciled',
      startedAt: now.toISOString(),
      maturityAt: maturityDate.toISOString(),
      maturityTimestamp: Timestamp.fromDate(maturityDate),
    });

    tx.set(doc(db, 'transactions', txId), {
      id: txId,
      userId,
      type: 'investment',
      planCode: String(ord.planCode),
      amountCents,
      feeCents,
      direction: 'debit',
      status: 'completed',
      reconciliationStatus: 'reconciled',
      reference: `ORD-${params.orderDocId}`,
      idempotencyKey: `ord_exec_${params.orderDocId}`,
      description: `Executed ${ord.planCode} allocation ($${centsToDollars(netPrincipalCents).toFixed(2)} net, $${centsToDollars(feeCents).toFixed(2)} fee)`,
      createdAt: serverTimestamp(),
    });

    const ordExecNotif = buildFirestoreNotificationDoc({
      userId,
      eventType: 'investment_approved',
      entityId: params.orderDocId,
      title: 'Investment Allocation Executed',
      message: `Your ${ord.planCode} allocation of $${centsToDollars(amountCents).toFixed(2)} is now active. Scheduled maturity: ${maturityDate.toISOString().slice(0, 10)}.`,
      severity: 'success',
      category: 'investments',
      actionTab: 'investments',
      relatedEntityType: 'investments',
      relatedEntityId: invId,
      transactionReference: `ORD-${params.orderDocId}`,
      amountCents,
      currency: 'USD',
    });
    tx.set(doc(db, 'notifications', ordExecNotif.docId), ordExecNotif.payload);

    execInfo = {
      userId,
      planCode: String(ord.planCode),
      amountCents,
      maturityIso: maturityDate.toISOString().slice(0, 10),
    };
  });

  if (execInfo) {
    const info = execInfo as {
      userId: string;
      planCode: string;
      amountCents: number;
      maturityIso: string;
    };
    const amountFormatted = `$${centsToDollars(info.amountCents).toFixed(2)}`;
    const ordExecDocId = buildFirestoreNotificationDoc({
      userId: info.userId,
      eventType: 'investment_approved',
      entityId: params.orderDocId,
    }).docId;
    void localizeNotificationAndSendEmail({
      notifId: ordExecDocId,
      eventType: 'investment_approved',
      userId: info.userId,
      adminUid: params.adminUid,
      originalTitle: 'Investment Allocation Executed',
      originalMessage: `Your ${info.planCode} allocation of ${amountFormatted} is now active. Scheduled maturity: ${info.maturityIso}.`,
      emailType: 'investment_notification',
      amountFormatted,
      reference: `ORD-${params.orderDocId}`,
      statusLabel: 'Active',
      customMessage: `Your ${info.planCode} allocation of ${amountFormatted} is now active. Scheduled maturity: ${info.maturityIso}.`,
    });
  }

  return { investmentId: invId };
}

export async function superAdminCreateInvestmentForCustomer(params: {
  adminUid: string;
  userId: string;
  planCode: string;
  principalUsd: number;
  durationDays: number;
  initialProfitUsd?: number;
  note?: string;
}): Promise<{ investmentId: string }> {
  const principalCents = dollarsToCents(params.principalUsd);
  const accruedProfitCents = dollarsToCents(params.initialProfitUsd || 0);
  if (principalCents <= 0) throw new Error('Principal must be positive.');

  const invId = generateSafeFirestoreId('inv');
  const txId = generateSafeFirestoreId('tx');
  const now = new Date();
  const maturityDate = new Date(now.getTime() + Math.max(0, params.durationDays) * 86_400_000);

  const planSnap = await getDoc(doc(db, 'investmentPlans', params.planCode)).catch(() => null);
  const pData = planSnap?.exists() ? planSnap.data() : {};

  const batch = writeBatch(db);
  batch.set(doc(db, 'investments', invId), {
    id: invId,
    userId: params.userId,
    planCode: params.planCode,
    portfolioType: String(pData.categoryGroup || 'strategy'),
    principalCents,
    accruedProfitCents,
    feeCents: 0,
    sharesMicro: 0,
    status: params.durationDays <= 0 ? 'matured' : 'active',
    reconciliationStatus: 'reconciled',
    startedAt: now.toISOString(),
    maturityAt: maturityDate.toISOString(),
    maturityTimestamp: Timestamp.fromDate(maturityDate),
  });

  batch.set(doc(db, 'transactions', txId), {
    id: txId,
    userId: params.userId,
    type: 'investment',
    planCode: params.planCode,
    amountCents: principalCents,
    feeCents: 0,
    direction: 'debit',
    status: 'completed',
    reconciliationStatus: 'reconciled',
    reference: `ADM-INV-${invId.slice(-6).toUpperCase()}`,
    description:
      params.note?.trim() || `Super Admin recorded ${params.planCode} investment position`,
    createdAt: serverTimestamp(),
  });

  await batch.commit();
  return { investmentId: invId };
}

export async function superAdminRecordInvestmentProfitOrLoss(params: {
  adminUid: string;
  investmentDocId: string;
  deltaUsd: number;
  reason: string;
}): Promise<void> {
  const deltaCents = dollarsToCents(params.deltaUsd);
  if (deltaCents === 0) throw new Error('Enter a non-zero profit or loss adjustment.');
  const invRef = doc(db, 'investments', params.investmentDocId);
  const txId = generateSafeFirestoreId('tx');
  const notifId = generateSafeFirestoreId('ntf');

  let pnlUserId = '';
  let pnlPlanCode = '';
  const pnlTitle = deltaCents >= 0 ? 'Investment Return Credited' : 'Investment Performance Update';
  let pnlMsg = '';

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(invRef);
    if (!snap.exists()) throw new Error('Investment position not found.');
    const inv = snap.data();
    pnlUserId = String(inv.userId);
    pnlPlanCode = String(inv.planCode || '');
    pnlMsg = `Your ${pnlPlanCode} investment performance was updated by ${deltaCents >= 0 ? '+' : '-'}$${centsToDollars(Math.abs(deltaCents)).toFixed(2)}. ${params.reason}`;

    tx.update(invRef, {
      accruedProfitCents: Number(inv.accruedProfitCents || 0) + deltaCents,
    });

    tx.set(doc(db, 'transactions', txId), {
      id: txId,
      userId: pnlUserId,
      type: deltaCents >= 0 ? 'profit' : 'loss',
      planCode: pnlPlanCode,
      amountCents: Math.abs(deltaCents),
      feeCents: 0,
      direction: deltaCents >= 0 ? 'credit' : 'debit',
      status: 'completed',
      reconciliationStatus: 'reconciled',
      reference: `PNL-${params.investmentDocId.slice(-6).toUpperCase()}`,
      description: `${params.reason.trim() || 'Super Admin investment performance entry'} (${deltaCents >= 0 ? '+' : '-'}$${centsToDollars(Math.abs(deltaCents)).toFixed(2)})`,
      createdAt: serverTimestamp(),
    });

    const pnlNotif = buildFirestoreNotificationDoc({
      userId: pnlUserId,
      eventType: 'balance_credited',
      entityId: `${params.investmentDocId}_${txId}`,
      title: pnlTitle,
      message: pnlMsg,
      originalTitle: pnlTitle,
      originalMessage: pnlMsg,
      severity: deltaCents >= 0 ? 'success' : 'warning',
      category: 'investments',
      actionTab: 'investments',
      relatedEntityType: 'investments',
      relatedEntityId: params.investmentDocId,
      transactionReference: `PNL-${params.investmentDocId.slice(-6).toUpperCase()}`,
      amountCents: Math.abs(deltaCents),
      currency: 'USD',
    });
    tx.set(doc(db, 'notifications', pnlNotif.docId), pnlNotif.payload);
  });

  if (pnlUserId) {
    const pnlDocId = buildFirestoreNotificationDoc({
      userId: pnlUserId,
      eventType: 'balance_credited',
      entityId: `${params.investmentDocId}_${txId}`,
    }).docId;
    void localizeNotificationAndSendEmail({
      adminUid: params.adminUid,
      notifId: pnlDocId,
      eventType: 'balance_credited',
      userId: pnlUserId,
      originalTitle: pnlTitle,
      originalMessage: pnlMsg,
      emailType: 'investment_notification',
      amountFormatted: `${deltaCents >= 0 ? '+' : '-'}$${centsToDollars(Math.abs(deltaCents)).toFixed(2)} USD`,
      reference: `PNL-${params.investmentDocId.slice(-6).toUpperCase()}`,
      statusLabel: pnlPlanCode || 'INVESTMENT',
      customMessage: params.reason,
    });
  }
}

/**
 * Marks a matured investment `completed` and releases principal + accrued profit into withdrawable cash.
 * Enforces post-maturity gate BOTH in code AND via Firestore rules (`request.time >= existing().maturityTimestamp`).
 */
export async function superAdminCompleteMaturedInvestment(params: {
  adminUid: string;
  investmentDocId: string;
}): Promise<void> {
  const invRef = doc(db, 'investments', params.investmentDocId);
  const txId = generateSafeFirestoreId('tx');
  const notifId = generateSafeFirestoreId('ntf');
  const auditId = generateSafeFirestoreId('aud');

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(invRef);
    if (!snap.exists()) throw new Error('Investment position not found.');
    const inv = snap.data();
    const check = canSuperAdminCompleteInvestment({
      status: String(inv.status),
      maturityAt: resolveInvestmentMaturityIso(inv as Record<string, unknown>),
    });
    if (!check.allowed) {
      throw new Error(check.reason || 'Investment has not yet reached maturity.');
    }

    const userId = String(inv.userId);
    const principalCents = Number(inv.principalCents || 0);
    const accruedProfitCents = Number(inv.accruedProfitCents || 0);
    const releaseCents = Math.max(0, principalCents + accruedProfitCents);

    const cashRef = doc(db, 'customerCashAccounts', userId);
    const cashSnap = await tx.get(cashRef);
    const prevCash = cashSnap.exists()
      ? cashSnap.data()
      : {
          userId,
          availableCents: 0,
          reservedCents: 0,
          totalDepositedCents: 0,
          totalWithdrawnCents: 0,
          totalFeesCents: 0,
          realizedPnlCents: 0,
        };

    tx.set(cashRef, {
      userId,
      availableCents: Number(prevCash.availableCents || 0) + releaseCents,
      reservedCents: Number(prevCash.reservedCents || 0),
      totalDepositedCents: Number(prevCash.totalDepositedCents || 0),
      totalWithdrawnCents: Number(prevCash.totalWithdrawnCents || 0),
      totalFeesCents: Number(prevCash.totalFeesCents || 0),
      realizedPnlCents: Number(prevCash.realizedPnlCents || 0) + accruedProfitCents,
      updatedAt: serverTimestamp(),
    });

    tx.update(invRef, {
      status: 'completed',
      reconciliationStatus: 'reconciled',
      completedAt: serverTimestamp(),
      superAdminCompletedBy: params.adminUid,
    });

    tx.set(doc(db, 'transactions', txId), {
      id: txId,
      userId,
      type: 'profit',
      planCode: String(inv.planCode || ''),
      amountCents: releaseCents,
      feeCents: 0,
      direction: 'credit',
      status: 'completed',
      reconciliationStatus: 'reconciled',
      reference: `MAT-${params.investmentDocId.slice(-6).toUpperCase()}`,
      description: `Matured ${inv.planCode} investment verified Completed by Super Admin — $${centsToDollars(releaseCents).toFixed(2)} released to withdrawable balance`,
      createdAt: serverTimestamp(),
    });

    const invCompNotif = buildFirestoreNotificationDoc({
      userId,
      eventType: 'investment_completed',
      entityId: params.investmentDocId,
      title: 'Investment Period Completed — Eligible for Administrative Review',
      message: `Your ${inv.planCode} plan has reached maturity and was verified Completed by ORBITINVEST Administration. $${centsToDollars(releaseCents).toFixed(2)} has been credited to your balance. Withdrawal access requires individual authorization from ORBITINVEST Administration.`,
      originalTitle: 'Investment Period Completed — Eligible for Administrative Review',
      originalMessage: `Your ${inv.planCode} plan has reached maturity and was verified Completed by ORBITINVEST Administration. $${centsToDollars(releaseCents).toFixed(2)} has been credited to your balance. Withdrawal access requires individual authorization from ORBITINVEST Administration.`,
      severity: 'success',
      category: 'investments',
      actionTab: 'investments',
      relatedEntityType: 'investments',
      relatedEntityId: params.investmentDocId,
      transactionReference: `MAT-${params.investmentDocId.slice(-6).toUpperCase()}`,
      amountCents: releaseCents,
      currency: 'USD',
    });
    tx.set(doc(db, 'notifications', invCompNotif.docId), invCompNotif.payload);

    tx.set(doc(db, 'auditLogs', auditId), {
      id: auditId,
      actor: params.adminUid,
      action: 'INVESTMENT_MARKED_COMPLETED',
      targetType: 'investment',
      targetId: params.investmentDocId,
      details: `Marked ${inv.planCode} completed post-maturity and released $${centsToDollars(releaseCents).toFixed(2)}`,
      createdAt: serverTimestamp(),
    });
  });

  // Post-transaction localization & email for completed investment
  const invDoneSnap = await getDoc(invRef).catch(() => null);
  if (invDoneSnap?.exists()) {
    const doneData = invDoneSnap.data();
    const release = Math.max(0, Number(doneData.principalCents || 0) + Number(doneData.accruedProfitCents || 0));
    const doneUserId = String(doneData.userId || '');
    if (doneUserId) {
      const doneTitle = 'Investment Period Completed — Eligible for Administrative Review';
      const doneMsg = `Your ${doneData.planCode} plan has reached maturity and was verified Completed by ORBITINVEST Administration. $${centsToDollars(release).toFixed(2)} has been credited to your balance. Withdrawal access requires individual authorization from ORBITINVEST Administration.`;
      const invCompDocId = buildFirestoreNotificationDoc({
        userId: doneUserId,
        eventType: 'investment_completed',
        entityId: params.investmentDocId,
      }).docId;
      void localizeNotificationAndSendEmail({
        adminUid: params.adminUid,
        notifId: invCompDocId,
        eventType: 'investment_completed',
        userId: doneUserId,
        originalTitle: doneTitle,
        originalMessage: doneMsg,
        emailType: 'investment_notification',
        amountFormatted: `$${centsToDollars(release).toFixed(2)} USD`,
        reference: `MAT-${params.investmentDocId.slice(-6).toUpperCase()}`,
        statusLabel: 'COMPLETED',
        customMessage: doneMsg,
      });
    }
  }
}

// ==================== SUPER ADMIN WITHDRAWAL ACTIONS ====================

export async function superAdminUpdateWithdrawalStatus(params: {
  adminUid: string;
  requestDocId: string;
  nextStatus:
    | 'UNDER_REVIEW'
    | 'ADDITIONAL_VERIFICATION_REQUIRED'
    | 'APPROVED'
    | 'PAYMENT_PROCESSING'
    | 'COMPLETED'
    | 'REJECTED'
    | 'PAYMENT_FAILED'
    | 'PAYMENT_REVERSED'
    | 'REVERSED';
  payoutReference?: string;
  reason?: string;
}): Promise<void> {
  const reqRef = doc(db, 'withdrawalRequests', params.requestDocId);
  const txId = generateSafeFirestoreId('tx');
  const notifId = generateSafeFirestoreId('ntf');
  const auditId = generateSafeFirestoreId('wal');

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(reqRef);
    if (!snap.exists()) throw new Error('Withdrawal request not found.');
    const req = snap.data();
    const prevStatus = String(req.status);
    const userId = String(req.userId);
    const grossCents = Number(req.grossAmountCents || 0);
    const isReversal = params.nextStatus === 'PAYMENT_REVERSED' || params.nextStatus === 'REVERSED';
    const targetStatus = params.nextStatus === 'REVERSED' ? 'PAYMENT_REVERSED' : params.nextStatus;

    if (params.nextStatus === 'COMPLETED') {
      if (prevStatus !== 'PAYMENT_PROCESSING') {
        throw new Error('Move the withdrawal to PAYMENT_PROCESSING before marking COMPLETED.');
      }
      if (!params.payoutReference || params.payoutReference.trim().length < 3) {
        throw new Error('Enter a valid bank or blockchain payout reference (3+ characters).');
      }

      const cashRef = doc(db, 'customerCashAccounts', userId);
      const cashSnap = await tx.get(cashRef);
      if (!cashSnap.exists()) throw new Error('Customer cash account missing.');
      const cash = cashSnap.data();
      if (Number(cash.availableCents || 0) < grossCents) {
        throw new Error('Insufficient customer available cash to settle payout.');
      }

      tx.update(cashRef, {
        availableCents: Number(cash.availableCents) - grossCents,
        reservedCents: Math.max(0, Number(cash.reservedCents || 0) - grossCents),
        totalWithdrawnCents: Number(cash.totalWithdrawnCents || 0) + grossCents,
        totalFeesCents: Number(cash.totalFeesCents || 0) + Number(req.serviceFeeCents || 0),
        updatedAt: serverTimestamp(),
      });

      tx.update(reqRef, {
        status: 'COMPLETED',
        payoutReference: params.payoutReference.trim().slice(0, 140),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'transactions', txId), {
        id: txId,
        userId,
        type: 'withdrawal',
        amountCents: grossCents,
        feeCents: Number(req.serviceFeeCents || 0),
        direction: 'debit',
        status: 'completed',
        reconciliationStatus: 'reconciled',
        reference: String(req.reference || params.requestDocId),
        idempotencyKey: `wdr_comp_${params.requestDocId}`,
        description: `Completed withdrawal payout (${params.payoutReference.trim()})`,
        createdAt: serverTimestamp(),
      });
    } else if (isReversal) {
      if (prevStatus !== 'COMPLETED') {
        throw new Error('Only COMPLETED withdrawals can be reversed.');
      }
      const cleanReason = (params.reason || '').trim();
      if (cleanReason.length < 3) {
        throw new Error('Provide a reversal reason (3+ characters).');
      }

      const cashRef = doc(db, 'customerCashAccounts', userId);
      const cashSnap = await tx.get(cashRef);
      if (!cashSnap.exists()) throw new Error('Customer cash account missing.');
      const cash = cashSnap.data();

      tx.update(cashRef, {
        availableCents: Number(cash.availableCents || 0) + grossCents,
        totalWithdrawnCents: Math.max(0, Number(cash.totalWithdrawnCents || 0) - grossCents),
        updatedAt: serverTimestamp(),
      });

      tx.update(reqRef, {
        status: 'PAYMENT_REVERSED',
        rejectionReason: cleanReason.slice(0, 500),
        ...(params.payoutReference?.trim()
          ? { payoutReference: params.payoutReference.trim().slice(0, 140) }
          : {}),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'transactions', txId), {
        id: txId,
        userId,
        type: 'withdrawal',
        amountCents: grossCents,
        feeCents: 0,
        direction: 'credit',
        status: 'completed',
        reconciliationStatus: 'reconciled',
        reference: `REV-${String(req.reference || params.requestDocId)}`,
        idempotencyKey: `wdr_rev_${params.requestDocId}`,
        description: `Withdrawal reversed — $${centsToDollars(grossCents).toFixed(2)} restored to cash ledger (${cleanReason})`,
        createdAt: serverTimestamp(),
      });
    } else if (params.nextStatus === 'REJECTED' || params.nextStatus === 'PAYMENT_FAILED') {
      const cleanReason = (params.reason || '').trim();
      if (cleanReason.length < 3) {
        throw new Error('Provide a rejection/failure reason.');
      }
      tx.update(reqRef, {
        status: params.nextStatus,
        rejectionReason: cleanReason.slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    } else {
      tx.update(reqRef, {
        status: params.nextStatus,
        ...(params.reason?.trim() ? { rejectionReason: params.reason.trim().slice(0, 500) } : {}),
        ...(params.nextStatus === 'APPROVED' || params.nextStatus === 'PAYMENT_PROCESSING'
          ? { feePaymentStatus: req.feePaymentMode === 'separate_payment' ? 'verified' : 'not_required' }
          : {}),
        updatedAt: serverTimestamp(),
      });
    }

    const wdEventType: NotificationEventType =
      targetStatus === 'COMPLETED'
        ? 'withdrawal_completed'
        : targetStatus === 'APPROVED' || targetStatus === 'PAYMENT_PROCESSING'
          ? 'withdrawal_approved'
          : targetStatus === 'REJECTED' || targetStatus === 'PAYMENT_FAILED' || targetStatus === 'PAYMENT_REVERSED'
            ? 'withdrawal_rejected'
            : 'withdrawal_requested';
    const wdNotif = buildFirestoreNotificationDoc({
      userId,
      eventType: wdEventType,
      entityId: `${params.requestDocId}_${targetStatus.toLowerCase()}`,
      title: `Withdrawal ${targetStatus.replace(/_/g, ' ')}`,
      message: `Your withdrawal request ${req.reference} ($${centsToDollars(grossCents).toFixed(2)}) is now ${targetStatus}.${params.reason ? ` Note: ${params.reason}` : ''}`,
      originalTitle: `Withdrawal ${targetStatus.replace(/_/g, ' ')}`,
      originalMessage: `Your withdrawal request ${req.reference} ($${centsToDollars(grossCents).toFixed(2)}) is now ${targetStatus}.${params.reason ? ` Note: ${params.reason}` : ''}`,
      severity:
        targetStatus === 'COMPLETED' || targetStatus === 'APPROVED'
          ? 'success'
          : targetStatus === 'REJECTED' || targetStatus === 'PAYMENT_FAILED' || targetStatus === 'PAYMENT_REVERSED'
            ? 'error'
            : 'info',
      category: 'financial',
      actionTab: 'withdrawals',
      relatedEntityType: 'withdrawalRequests',
      relatedEntityId: params.requestDocId,
      transactionReference: String(req.reference || params.requestDocId),
      amountCents: grossCents,
      currency: 'USD',
    });
    tx.set(doc(db, 'notifications', wdNotif.docId), wdNotif.payload);

    tx.set(doc(db, 'withdrawalAuditLogs', auditId), {
      id: auditId,
      withdrawalRequestId: params.requestDocId,
      actor: params.adminUid,
      actorRole: 'super_admin',
      action: `WITHDRAWAL_${targetStatus}`,
      previousStatus: prevStatus,
      newStatus: targetStatus,
      ...(params.reason ? { reason: params.reason.slice(0, 500) } : {}),
      createdAt: serverTimestamp(),
    });
  });

  // Post-transaction localization & localized email dispatch for withdrawal update
  const updatedWdSnap = await getDoc(reqRef).catch(() => null);
  if (updatedWdSnap?.exists()) {
    const wdData = updatedWdSnap.data();
    const wdUserId = String(wdData.userId || '');
    const wdStatus = String(wdData.status || params.nextStatus);
    const wdGross = Number(wdData.grossAmountCents || 0);
    const wdRef = String(wdData.reference || params.requestDocId);
    if (wdUserId) {
      const wdTitle = `Withdrawal ${wdStatus.replace(/_/g, ' ')}`;
      const wdMsg = `Your withdrawal request ${wdRef} ($${centsToDollars(wdGross).toFixed(2)}) is now ${wdStatus}.${params.reason ? ` Note: ${params.reason}` : ''}`;
      const wdEvt: NotificationEventType =
        wdStatus === 'COMPLETED'
          ? 'withdrawal_completed'
          : wdStatus === 'APPROVED' || wdStatus === 'PAYMENT_PROCESSING'
            ? 'withdrawal_approved'
            : wdStatus === 'REJECTED' || wdStatus === 'PAYMENT_FAILED' || wdStatus === 'PAYMENT_REVERSED'
              ? 'withdrawal_rejected'
              : 'withdrawal_requested';
      const wdDocId = buildFirestoreNotificationDoc({
        userId: wdUserId,
        eventType: wdEvt,
        entityId: `${params.requestDocId}_${wdStatus.toLowerCase()}`,
      }).docId;
      void localizeNotificationAndSendEmail({
        adminUid: params.adminUid,
        notifId: wdDocId,
        eventType: wdEvt,
        userId: wdUserId,
        originalTitle: wdTitle,
        originalMessage: wdMsg,
        emailType: 'withdrawal_update',
        amountFormatted: `$${centsToDollars(wdGross).toFixed(2)} USD`,
        reference: wdRef,
        statusLabel: wdStatus,
        customMessage: params.reason || wdMsg,
      });
    }
  }
}

export async function superAdminSaveWithdrawalFeeConfig(params: {
  adminUid: string;
  versionNumber: number;
  name: string;
  serviceFeePercentBps: number;
  flatFeeCents: number;
  minFeeCents: number;
  maxFeeCents: number;
  deductFromPayoutAllowed: boolean;
  separatePaymentAllowed: boolean;
  bankTransferAllowed: boolean;
  bitcoinAllowed: boolean;
}): Promise<string> {
  const configId = `wfc_v${params.versionNumber}_${Date.now().toString(36)}`;
  const auditId = generateSafeFirestoreId('wal');
  const existingSnap = await getDocs(collection(db, 'withdrawalFeeConfigs')).catch(() => null);

  const batch = writeBatch(db);
  (existingSnap?.docs || []).forEach((d) => {
    if (d.data().isActive) {
      batch.update(doc(db, 'withdrawalFeeConfigs', d.id), {
        isActive: false,
        updatedAt: serverTimestamp(),
      });
    }
  });

  batch.set(doc(db, 'withdrawalFeeConfigs', configId), {
    id: configId,
    versionNumber: Math.max(1, Math.round(params.versionNumber)),
    name: params.name.trim().slice(0, 160) || `Fee Policy v${params.versionNumber}`,
    isActive: true,
    serviceFeePercentBps: Math.min(5000, Math.max(0, Math.round(params.serviceFeePercentBps))),
    flatFeeCents: Math.max(0, Math.round(params.flatFeeCents)),
    minFeeCents: Math.max(0, Math.round(params.minFeeCents)),
    maxFeeCents: Math.max(Math.max(0, Math.round(params.minFeeCents)), Math.round(params.maxFeeCents)),
    deductFromPayoutAllowed: params.deductFromPayoutAllowed,
    separatePaymentAllowed: params.separatePaymentAllowed,
    bankTransferAllowed: params.bankTransferAllowed,
    bitcoinAllowed: params.bitcoinAllowed,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'withdrawalAuditLogs', auditId), {
    id: auditId,
    actor: params.adminUid,
    actorRole: 'super_admin',
    action: 'PUBLISH_WITHDRAWAL_FEE_CONFIG',
    reason: `Published ${params.name.trim()} (v${params.versionNumber}, ${(params.serviceFeePercentBps / 100).toFixed(2)}%)`,
    createdAt: serverTimestamp(),
  });

  await batch.commit();
  return configId;
}

export async function superAdminSaveWithdrawalEligibilityRules(params: {
  adminUid: string;
  minWithdrawalCents: number;
  maxPerTxCents: number;
  maxDailyCents: number;
  maxMonthlyCents: number;
  maxDailyCount: number;
  coolOffMinutes?: number;
  holdingMaturityDays?: number;
  requireEmailVerified: boolean;
  allowUnrealizedProfit: boolean;
}): Promise<void> {
  const auditId = generateSafeFirestoreId('wal');
  const batch = writeBatch(db);
  batch.set(doc(db, 'withdrawalEligibilityRules', 'default'), {
    id: 'default',
    minWithdrawalCents: Math.max(100, Math.round(params.minWithdrawalCents)),
    maxPerTxCents: Math.max(Math.max(100, Math.round(params.minWithdrawalCents)), Math.round(params.maxPerTxCents)),
    maxDailyCents: Math.max(100, Math.round(params.maxDailyCents)),
    maxMonthlyCents: Math.max(100, Math.round(params.maxMonthlyCents)),
    maxDailyCount: Math.max(1, Math.round(params.maxDailyCount)),
    coolOffMinutes: Math.max(0, Math.round(params.coolOffMinutes ?? 0)),
    holdingMaturityDays: Math.max(0, Math.round(params.holdingMaturityDays ?? 0)),
    requireEmailVerified: params.requireEmailVerified,
    allowUnrealizedProfit: params.allowUnrealizedProfit,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'withdrawalAuditLogs', auditId), {
    id: auditId,
    actor: params.adminUid,
    actorRole: 'super_admin',
    action: 'UPDATE_WITHDRAWAL_ELIGIBILITY_RULES',
    reason: `Updated withdrawal limits ($${centsToDollars(params.minWithdrawalCents).toFixed(2)} - $${centsToDollars(params.maxPerTxCents).toFixed(2)})`,
    createdAt: serverTimestamp(),
  });

  await batch.commit();
}

// ==================== CUSTOMER MANAGEMENT & SUPPORT ====================

export async function superAdminSetUserStatus(
  userId: string,
  status: 'active' | 'suspended'
): Promise<void> {
  const statusNotif = buildFirestoreNotificationDoc({
    userId,
    eventType: 'account_status_changed',
    entityId: `${userId}_${status}_${Date.now().toString(36)}`,
    title: status === 'suspended' ? 'Account Temporarily Suspended' : 'Account Reactivated',
    message:
      status === 'suspended'
        ? 'Your ORBITINVEST account has been placed under administrative suspension. Please contact ORBITINVEST Investor Relations for assistance.'
        : 'Your ORBITINVEST account status has been restored to active. Full dashboard access is now available.',
    severity: status === 'suspended' ? 'error' : 'success',
    category: 'security',
    actionTab: 'support',
    relatedEntityType: 'users',
    relatedEntityId: userId,
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', userId), {
    status,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'notifications', statusNotif.docId), statusNotif.payload);
  await batch.commit();

  void localizeNotificationAndSendEmail({
    notifId: statusNotif.docId,
    eventType: 'account_status_changed',
    userId,
    originalTitle: String(statusNotif.payload.title),
    originalMessage: String(statusNotif.payload.message),
    emailType: 'investment_notification',
    statusLabel: status.toUpperCase(),
    customMessage: String(statusNotif.payload.message),
  });
}

export interface SetCustomerWithdrawalAccessResult {
  userId: string;
  withdrawalAccessApproved: boolean;
  previousApproved: boolean;
  eligibilityStatus: WithdrawalEligibilityStatus;
  hasMaturedInvestment: boolean;
  nextMaturityAt: string | null;
  notificationId: string;
}

/**
 * Super Admin individual per-customer withdrawal access authorization.
 * Updates strictly the targeted `users/{userId}` document atomically alongside
 * audit logs (`withdrawalAuditLogs`, `auditLogs`) and customer notification (`notifications`).
 * A notification is NEVER created unless the `users/{userId}` approval update succeeds in the same batch.
 */
export async function superAdminSetCustomerWithdrawalAccess(params: {
  adminUid: string;
  userId: string;
  approved: boolean;
  note?: string;
}): Promise<SetCustomerWithdrawalAccessResult> {
  const userId = String(params.userId || '').trim();
  const adminUid = String(params.adminUid || '').trim();
  if (!userId || !adminUid) {
    throw new Error('Customer ID and Super Admin ID are required.');
  }

  // 1. Verify target customer document exists and read authoritative state + investments before atomic write
  const [userSnap, invSnap] = await Promise.all([
    readDocFresh(doc(db, 'users', userId)),
    readQueryFresh(query(collection(db, 'investments'), where('userId', '==', userId))).catch(
      () => null
    ),
  ]);

  if (!userSnap.exists()) {
    throw new Error(
      `Customer account record (users/${userId}) was not found. Withdrawal approval could not be saved.`
    );
  }

  const prevUserData = userSnap.data() as Record<string, unknown>;
  const previousApproved = prevUserData.withdrawalAccessApproved === true;

  const custInvestments = (invSnap?.docs || []).map((d) => {
    const x = d.data() as Record<string, unknown>;
    return {
      id: d.id,
      planCode: String(x.planCode || ''),
      principalCents: Number(x.principalCents || 0),
      accruedProfitCents: Number(x.accruedProfitCents || 0),
      status: String(x.status || 'active'),
      startedAt: timestampToIso(x.startedAt),
      maturityAt: resolveInvestmentMaturityIso(x),
      completedAt: x.completedAt ? timestampToIso(x.completedAt) : null,
      superAdminCompletedBy:
        typeof x.superAdminCompletedBy === 'string' ? x.superAdminCompletedBy : null,
    };
  });

  const projectedGate = evaluateCustomerWithdrawalAccessGate({
    investments: custInvestments,
    withdrawalAccessApproved: params.approved,
  });

  const trimmedNote = params.note ? params.note.trim().slice(0, 500) : null;
  const wdrAuditId = generateSafeFirestoreId('waud');
  const auditId = generateSafeFirestoreId('aud');
  const notifId = generateSafeFirestoreId('ntf');

  const actionCode = params.approved
    ? 'APPROVE_CUSTOMER_WITHDRAWAL_ACCESS'
    : 'REVOKE_CUSTOMER_WITHDRAWAL_ACCESS';
  const notifTitle = params.approved
    ? 'Withdrawal Access Approved'
    : 'Withdrawal Access Revoked';
  const maturityLabel = projectedGate.nextMaturityAt
    ? projectedGate.nextMaturityAt.slice(0, 10)
    : null;
  const notifMsg = params.approved
    ? projectedGate.hasMaturedInvestment
      ? 'ORBITINVEST Administration has approved withdrawal access for your account. Your qualifying investment has reached maturity, so you may now open the Withdraw section to submit a withdrawal request.'
      : maturityLabel
        ? `ORBITINVEST Administration has approved withdrawal access for your account. Your investment has not yet reached its scheduled maturity date (${maturityLabel}); once matured, withdrawal submission will unlock automatically.`
        : 'ORBITINVEST Administration has approved withdrawal access for your account. You will be able to submit a withdrawal request automatically once a qualifying investment reaches its scheduled maturity date.'
    : 'ORBITINVEST Administration has revoked withdrawal access for your account. Withdrawal requests are currently disabled. Please contact ORBITINVEST Investor Relations if you need assistance.';

  const auditReason = (
    trimmedNote ||
    `Super Admin ${params.approved ? 'approved' : 'revoked'} withdrawal access for customer ${userId} (maturity status: ${projectedGate.hasMaturedInvestment ? 'matured' : maturityLabel ? `matures ${maturityLabel}` : 'no matured investment'})`
  ).slice(0, 500);

  const batch = writeBatch(db);

  batch.update(doc(db, 'users', userId), {
    withdrawalAccessApproved: params.approved,
    withdrawalAccessUpdatedAt: serverTimestamp(),
    withdrawalAccessUpdatedBy: adminUid,
    withdrawalAccessNote: trimmedNote,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'withdrawalAuditLogs', wdrAuditId), {
    id: wdrAuditId,
    actor: adminUid,
    actorRole: 'super_admin',
    action: actionCode,
    previousStatus: previousApproved ? 'APPROVED' : 'NOT_APPROVED',
    newStatus: params.approved ? 'APPROVED' : 'NOT_APPROVED',
    reason: auditReason,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'auditLogs', auditId), {
    id: auditId,
    actor: adminUid,
    action: actionCode,
    targetType: 'user',
    targetId: userId,
    details: auditReason.slice(0, 2000),
    createdAt: serverTimestamp(),
  });

  const wdAccessEvt: NotificationEventType = params.approved
    ? 'withdrawal_access_approved'
    : 'withdrawal_access_revoked';
  const wdAccessNotif = buildFirestoreNotificationDoc({
    userId,
    eventType: wdAccessEvt,
    entityId: `${userId}_${params.approved ? 'approved' : 'revoked'}_${Date.now().toString(36)}`,
    title: notifTitle,
    message: notifMsg,
    originalTitle: notifTitle,
    originalMessage: notifMsg,
    severity: params.approved ? 'success' : 'warning',
    category: params.approved ? 'financial' : 'security',
    actionTab: 'withdrawals',
    relatedEntityType: 'users',
    relatedEntityId: userId,
    transactionReference: wdrAuditId,
  });

  batch.set(doc(db, 'notifications', wdAccessNotif.docId), wdAccessNotif.payload);

  // Atomic commit: notification + audit trail are NEVER persisted unless users/{userId} updates cleanly
  await batch.commit();

  void localizeNotificationAndSendEmail({
    adminUid,
    notifId: wdAccessNotif.docId,
    eventType: wdAccessEvt,
    userId,
    originalTitle: notifTitle,
    originalMessage: notifMsg,
    emailType: 'withdrawal_update',
    statusLabel: params.approved ? 'WITHDRAWAL ACCESS APPROVED' : 'WITHDRAWAL ACCESS REVOKED',
    customMessage: notifMsg,
  });

  return {
    userId,
    withdrawalAccessApproved: params.approved,
    previousApproved,
    eligibilityStatus: projectedGate.withdrawalEligibilityStatus,
    hasMaturedInvestment: projectedGate.hasMaturedInvestment,
    nextMaturityAt: projectedGate.nextMaturityAt,
    notificationId: wdAccessNotif.docId,
  };
}

export async function resolveCustomerLocalizationContext(
  userId?: string | null,
  fallbackEmail?: string | null,
  fallbackLanguage?: LanguageCode | null
): Promise<{ language: LanguageCode; email: string; fullName: string }> {
  let language: LanguageCode = fallbackLanguage || 'en';
  let email = (fallbackEmail || '').trim().toLowerCase();
  let fullName = 'Investor';

  if (userId) {
    try {
      const snap = await getDoc(doc(db, 'users', userId));
      if (snap.exists()) {
        const data = snap.data();
        if (typeof data.preferredLanguage === 'string' && data.preferredLanguage.trim()) {
          language = data.preferredLanguage as LanguageCode;
        }
        if (typeof data.email === 'string' && data.email.trim()) {
          email = data.email.trim().toLowerCase();
        }
        if (typeof data.fullName === 'string' && data.fullName.trim()) {
          fullName = data.fullName.trim();
        }
      }
    } catch {
      // Fallback cleanly to provided defaults
    }
  }

  return { language, email, fullName };
}

async function localizeNotificationAndSendEmail(params: {
  adminUid?: string;
  notifId: string;
  eventType?: NotificationEventType;
  userId: string;
  fallbackEmail?: string;
  originalTitle: string;
  originalMessage: string;
  emailType?: CustomerEmailTypeClient;
  amountFormatted?: string;
  reference?: string;
  statusLabel?: string;
  customMessage?: string;
}): Promise<void> {
  try {
    const [langSettings, customerCtx] = await Promise.all([
      loadLanguageSettings(),
      resolveCustomerLocalizationContext(params.userId, params.fallbackEmail),
    ]);

    const targetLanguage = customerCtx.language;
    let finalTitle = params.originalTitle;
    let finalMessage = params.originalMessage;

    if (langSettings.autoTranslateNotifications && targetLanguage !== 'en') {
      const [titleRes, msgRes] = await translateTextsServerDirect({
        texts: [params.originalTitle, params.originalMessage],
        targetLanguage,
        sourceLanguage: 'en',
        context: 'notification',
      });

      const translatedTitle = (titleRes?.translatedText || params.originalTitle).slice(0, 200);
      const translatedMessage = (msgRes?.translatedText || params.originalMessage).slice(0, 2000);
      finalTitle = translatedTitle;
      finalMessage = translatedMessage;
      const status = msgRes?.status || titleRes?.status || 'fallback_original';
      const provider = msgRes?.provider || titleRes?.provider || 'fallback';
      const integrityOk =
        (titleRes?.financialIntegrityVerified ?? true) &&
        (msgRes?.financialIntegrityVerified ?? true);

      await updateDoc(doc(db, 'notifications', params.notifId), {
        title: translatedTitle,
        message: translatedMessage,
        originalTitle: params.originalTitle.slice(0, 200),
        originalMessage: params.originalMessage.slice(0, 2000),
        targetLanguage,
        translationStatus: status,
        translationProvider: provider,
        financialIntegrityVerified: integrityOk,
      }).catch(() => {});

      await writeTranslationLog({
        channel: 'notification',
        recipientUid: params.userId,
        recipientEmail: customerCtx.email || undefined,
        referenceId: params.reference || params.notifId,
        sourceLanguage: 'en',
        targetLanguage,
        originalSubject: params.originalTitle,
        translatedSubject: translatedTitle,
        originalText: params.originalMessage,
        translatedText: translatedMessage,
        provider,
        status,
        financialIntegrityVerified: integrityOk,
        createdBy: params.adminUid,
      });
    }

    if (customerCtx.email && (params.eventType || params.emailType)) {
      if (params.eventType) {
        await dispatchNotificationEmailAndLog({
          notificationId: params.notifId,
          eventId: params.notifId,
          eventType: params.eventType,
          recipientUid: params.userId,
          recipientEmail: customerCtx.email,
          recipientName: customerCtx.fullName,
          title: finalTitle,
          message: params.customMessage || finalMessage,
          amountFormatted: params.amountFormatted,
          reference: params.reference,
          statusLabel: params.statusLabel,
          language: targetLanguage,
          isAdminAction: true,
        });
      } else if (params.emailType && langSettings.autoTranslateEmails) {
        await dispatchLocalizedCustomerEmail({
          to: customerCtx.email,
          recipientName: customerCtx.fullName,
          recipientUid: params.userId,
          referenceId: params.reference || params.notifId,
          type: params.emailType,
          language: targetLanguage,
          amountFormatted: params.amountFormatted,
          reference: params.reference,
          statusLabel: params.statusLabel,
          dateFormatted: new Date().toISOString().slice(0, 10),
          customMessage: params.customMessage,
          createdBy: params.adminUid,
        });
      }
    }
  } catch (err) {
    console.warn('Notification localization skipped:', err instanceof Error ? err.message : err);
  }
}

export async function adminResolveSupportTicket(params: {
  ticketDocId: string;
  status: 'in_progress' | 'resolved';
  adminReply: string;
  adminUid?: string;
}): Promise<{
  targetLanguage: LanguageCode;
  originalReply: string;
  translatedReply: string;
  translationStatus: string;
}> {
  const originalReply = params.adminReply.trim().slice(0, 2800);
  const ticketRef = doc(db, 'supportTickets', params.ticketDocId);
  const ticketSnap = await getDoc(ticketRef);
  const ticketData = ticketSnap.exists() ? ticketSnap.data() : null;

  const ticketUserId = typeof ticketData?.userId === 'string' ? ticketData.userId : null;
  const ticketEmail = typeof ticketData?.email === 'string' ? ticketData.email : '';
  const ticketName = typeof ticketData?.name === 'string' ? ticketData.name : 'Investor';
  const ticketSubject = typeof ticketData?.subject === 'string' ? ticketData.subject : 'Support Inquiry';
  const ticketLang =
    typeof ticketData?.customerLanguage === 'string'
      ? (ticketData.customerLanguage as LanguageCode)
      : null;

  const [langSettings, customerCtx] = await Promise.all([
    loadLanguageSettings(),
    resolveCustomerLocalizationContext(ticketUserId, ticketEmail, ticketLang),
  ]);

  const targetLanguage = customerCtx.language;
  let translatedReply = originalReply;
  let translationStatus: 'translated' | 'skipped_same_language' | 'cached' | 'dictionary' | 'fallback_original' =
    targetLanguage === 'en' ? 'skipped_same_language' : 'fallback_original';
  let translationProvider = targetLanguage === 'en' ? 'identity' : 'fallback';
  let financialIntegrityVerified = true;

  if (langSettings.autoTranslateSupport && targetLanguage !== 'en' && originalReply) {
    const res = await translateSupportReplyViaServer({
      text: originalReply,
      targetLanguage,
    });
    translatedReply = (res.translatedText || originalReply).slice(0, 2800);
    translationStatus = res.status;
    translationProvider = res.provider;
    financialIntegrityVerified = res.financialIntegrityVerified;
  }

  const translatedAtIso = new Date().toISOString();

  await updateDoc(ticketRef, {
    status: params.status,
    adminReply: translatedReply,
    adminReplyOriginal: originalReply,
    adminReplyLanguage: targetLanguage,
    translationStatus,
    translationProvider,
    financialIntegrityVerified,
    translatedAt: translatedAtIso,
    ...(params.status === 'resolved' ? { resolvedAt: serverTimestamp() } : {}),
  });

  // Record audit log for Super Admin review of original vs translated support reply
  void writeTranslationLog({
    channel: 'support',
    recipientUid: ticketUserId || undefined,
    recipientEmail: customerCtx.email || ticketEmail || undefined,
    referenceId: params.ticketDocId,
    sourceLanguage: 'en',
    targetLanguage,
    originalSubject: ticketSubject,
    translatedSubject: ticketSubject,
    originalText: originalReply,
    translatedText: translatedReply,
    provider: translationProvider,
    status: translationStatus,
    financialIntegrityVerified,
    createdBy: params.adminUid,
  });

  // Create customer notification in their chosen language if ticket belongs to a registered customer
  if (ticketUserId) {
    const notifId = generateSafeFirestoreId('ntf');
    const notifTitleEn = 'Support Desk Reply';
    const notifMsgEn = `Support replied to "${ticketSubject}": ${originalReply}`;
    let notifTitle = notifTitleEn;
    let notifMsg = `${ticketSubject}: ${translatedReply}`.slice(0, 1900);
    if (langSettings.autoTranslateNotifications && targetLanguage !== 'en') {
      const [tRes] = await translateTextsServerDirect({
        texts: [notifTitleEn],
        targetLanguage,
        sourceLanguage: 'en',
        context: 'notification',
      });
      if (tRes?.translatedText) notifTitle = tRes.translatedText.slice(0, 200);
    }
    const replyNotif = buildFirestoreNotificationDoc({
      userId: ticketUserId,
      eventType: 'support_reply',
      entityId: `${params.ticketDocId}_${Date.now().toString(36)}`,
      title: notifTitle,
      message: notifMsg,
      originalTitle: notifTitleEn,
      originalMessage: notifMsgEn.slice(0, 1900),
      targetLanguage,
      translationStatus,
      translationProvider,
      financialIntegrityVerified,
      severity: 'info',
      category: 'support',
      actionTab: 'support',
      relatedEntityType: 'supportTickets',
      relatedEntityId: params.ticketDocId,
      transactionReference: params.ticketDocId,
    });
    await setDoc(doc(db, 'notifications', replyNotif.docId), replyNotif.payload).catch(() => {});
  }

  // Dispatch localized support email to customer in their preferred language
  const recipientEmail = customerCtx.email || ticketEmail;
  if (langSettings.autoTranslateEmails && recipientEmail) {
    void dispatchLocalizedCustomerEmail({
      to: recipientEmail,
      recipientName: customerCtx.fullName || ticketName,
      recipientUid: ticketUserId || undefined,
      referenceId: params.ticketDocId,
      type: 'support_reply',
      language: targetLanguage,
      reference: params.ticketDocId,
      statusLabel: params.status.toUpperCase(),
      dateFormatted: translatedAtIso.slice(0, 10),
      customSubject: ticketSubject,
      customMessage: originalReply,
      createdBy: params.adminUid,
    });
  }

  return {
    targetLanguage,
    originalReply,
    translatedReply,
    translationStatus,
  };
}

/**
 * Ensures logoId passed to Firestore platformSettings/default is NEVER a base64 data URI
 * or longer than the 128-char security rule limit.
 */
export function sanitizeLogoId(rawLogoValue: string | null | undefined): string | null {
  if (!rawLogoValue || typeof rawLogoValue !== 'string') return null;
  const trimmed = rawLogoValue.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.length > 128) return null;
  return trimmed;
}

export async function superAdminUpdatePlatformSettings(
  settings: PlatformSettings,
  options?: { clearLogo?: boolean }
): Promise<void> {
  const companyName = settings.company_name.trim().slice(0, 120);
  if (!companyName) {
    throw new Error('Company Name is required and cannot be empty.');
  }

  let resolvedLogoId: string | null = null;
  if (!options?.clearLogo) {
    const candidate = sanitizeLogoId(settings.logo_filename);
    if (candidate) {
      resolvedLogoId = candidate;
    } else {
      // Preserve existing Firestore logoId when UI holds a hydrated base64 data URL
      const existingSnap = await getDoc(doc(db, 'platformSettings', 'default'));
      const existingLogoId = existingSnap.exists() ? existingSnap.data()?.logoId : null;
      resolvedLogoId = sanitizeLogoId(typeof existingLogoId === 'string' ? existingLogoId : null);
    }
  }

  await setDoc(doc(db, 'platformSettings', 'default'), {
    companyName,
    tagline: (settings.tagline || '').trim().slice(0, 200),
    logoId: resolvedLogoId,
    heroTitle: (settings.hero_title || '').trim().slice(0, 300),
    heroSubtitle: (settings.hero_subtitle || '').trim().slice(0, 1200),
    aboutTitle: (settings.about_title || '').trim().slice(0, 300),
    aboutBody: (settings.about_body || '').trim().slice(0, 4000),
    supportEmail: (settings.support_email || '').trim().slice(0, 254),
    supportPhone: (settings.support_phone || '').trim().slice(0, 40),
    supportHours: (settings.support_hours || '').trim().slice(0, 120),
    officeAddress: (settings.office_address || '').trim().slice(0, 300),
    updatedAt: new Date().toISOString(),
  });
}

export async function superAdminDeletePlatformLogo(
  currentSettings: PlatformSettings
): Promise<void> {
  const existingSnap = await getDoc(doc(db, 'platformSettings', 'default'));
  const existingLogoId =
    existingSnap.exists() && typeof existingSnap.data()?.logoId === 'string'
      ? sanitizeLogoId(existingSnap.data()?.logoId)
      : sanitizeLogoId(currentSettings.logo_filename);

  await superAdminUpdatePlatformSettings(currentSettings, { clearLogo: true });
  if (existingLogoId) {
    await deleteDoc(doc(db, 'publicLogos', existingLogoId)).catch(() => {});
  }
}

export async function superAdminUpdateInvestmentPlan(plan: InvestmentPlan): Promise<void> {
  const cleanCode = plan.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_').slice(0, 64);
  if (!cleanCode) throw new Error('Plan code is required.');
  const cleanName = plan.name.trim().slice(0, 160);
  if (!cleanName) throw new Error('Plan name is required.');

  const minCents = Math.max(100, dollarsToCents(Number(plan.min_amount) || 1));
  const rawMaxCents = Math.max(100, dollarsToCents(Number(plan.max_amount) || 1));
  if (rawMaxCents < minCents) {
    throw new Error('Maximum investment amount must be greater than or equal to the minimum amount.');
  }

  const validCategory =
    plan.category_group === 'tesla' ||
    plan.category_group === 'spacex' ||
    plan.category_group === 'combined' ||
    plan.category_group === 'strategy'
      ? plan.category_group
      : 'strategy';

  await setDoc(doc(db, 'investmentPlans', cleanCode), {
    code: cleanCode,
    name: cleanName,
    subtitle: (plan.subtitle || '').trim().slice(0, 200),
    categoryGroup: validCategory,
    sortOrder: Math.round(Number(plan.sort_order) || 0),
    description: (plan.description || '').trim().slice(0, 2000),
    objective: (plan.objective || '').trim().slice(0, 1500),
    explanation: (plan.explanation || '').trim().slice(0, 3000),
    minAmountCents: minCents,
    maxAmountCents: rawMaxCents,
    durationDays: Math.max(0, Math.round(Number(plan.duration_days) || 0)),
    durationLabel: (plan.duration_label || '').trim().slice(0, 100),
    feeBps: Math.max(0, Math.min(10000, Math.round((Number(plan.fee_percent) || 0) * 100))),
    riskLevel: (plan.risk_level || 'Moderate').trim().slice(0, 60),
    riskDisclosure: (plan.risk_disclosure || '').trim().slice(0, 2000),
    termsSummary: (plan.terms_summary || '').trim().slice(0, 2000),
    isActive: plan.is_active === 1,
    updatedAt: new Date().toISOString(),
  });
}

export async function superAdminDeleteInvestmentPlan(planCode: string): Promise<void> {
  const cleanCode = planCode.trim();
  if (!cleanCode) throw new Error('Plan code is required to delete.');
  await deleteDoc(doc(db, 'investmentPlans', cleanCode));
}

export async function superAdminDeleteSupportTicket(ticketDocId: string): Promise<void> {
  const cleanId = ticketDocId.trim();
  if (!cleanId) throw new Error('Support ticket ID is required to delete.');
  await deleteDoc(doc(db, 'supportTickets', cleanId));
}

export async function superAdminDeleteResearchRecord(
  collectionName: 'spacexValuations' | 'researchReports' | 'majorInvestors',
  docId: string
): Promise<void> {
  const cleanId = docId.trim();
  if (!cleanId) throw new Error('Record ID is required to delete.');
  await deleteDoc(doc(db, collectionName, cleanId));
}

// ==================== PAYMENT METHODS / BANK / CRYPTO CONFIG (SYNCHRONIZED) ====================

export async function superAdminSaveBankAccount(params: {
  adminUid: string;
  docId?: string;
  label: string;
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  routingOrSwift?: string;
  bankCountry?: string;
  accountType?: string;
  currency: string;
  processingTimeLabel?: string;
  instructions: string;
  isActive: boolean;
  isDefault: boolean;
}): Promise<void> {
  const cleanLabel = params.label.trim().slice(0, 120);
  const cleanBankName = params.bankName.trim().slice(0, 160);
  const cleanHolder = params.accountHolder.trim().slice(0, 160);
  const cleanAccountNum = params.accountNumber.trim().slice(0, 120);
  const cleanCurrency = params.currency.trim().toUpperCase().slice(0, 16) || 'USD';
  const cleanProcessing = params.processingTimeLabel?.trim().slice(0, 100) || '1–2 Business Days';
  const cleanInstructions = params.instructions.trim().slice(0, 2000);

  if (!cleanLabel || !cleanBankName || !cleanHolder || cleanAccountNum.length < 2) {
    throw new Error(
      'Bank account label, bank name, account holder, and account number (at least 2 characters) are required.'
    );
  }

  const id = params.docId || generateSafeFirestoreId('bank');
  const nowIso = new Date().toISOString();
  const existingBanksSnap = await getDocs(collection(db, 'bankDepositAccounts'));
  const otherActiveBanks = existingBanksSnap.docs
    .filter((d) => d.id !== id)
    .map((d) => ({ id: d.id, data: d.data() }))
    .filter((b) => b.data.isActive === true && b.data.isArchived !== true);

  const batch = writeBatch(db);

  batch.set(doc(db, 'bankDepositAccounts', id), {
    id,
    label: cleanLabel,
    bankName: cleanBankName,
    accountHolder: cleanHolder,
    accountNumber: cleanAccountNum,
    routingOrSwift: params.routingOrSwift?.trim().slice(0, 80) || null,
    bankCountry: params.bankCountry?.trim().slice(0, 80) || 'United States',
    accountType: params.accountType?.trim().slice(0, 60) || 'Escrow',
    currency: cleanCurrency,
    processingTimeLabel: cleanProcessing,
    instructions: cleanInstructions,
    isActive: params.isActive,
    isDefault: params.isDefault,
    isArchived: false,
    updatedAt: nowIso,
  });

  // Synchronize paymentMethods/bank_transfer strictly with real active Super Admin bank configuration
  const fallbackActive = otherActiveBanks.find((b) => b.data.isDefault === true) || otherActiveBanks[0];
  if (params.isActive) {
    batch.set(doc(db, 'paymentMethods', 'bank_transfer'), {
      id: 'bank_transfer',
      name: 'Institutional Bank Wire / ACH Transfer',
      methodType: 'bank_transfer',
      isEnabled: true,
      bankName: cleanBankName,
      accountHolder: cleanHolder,
      accountNumber: cleanAccountNum,
      accountCurrency: cleanCurrency,
      processingTimeLabel: cleanProcessing,
      supportsDeposit: true,
      supportsWithdrawal: true,
      instructions: cleanInstructions || 'Quote your investor email or deposit reference in the transfer memo.',
      updatedAt: nowIso,
    });
  } else if (fallbackActive) {
    batch.set(doc(db, 'paymentMethods', 'bank_transfer'), {
      id: 'bank_transfer',
      name: 'Institutional Bank Wire / ACH Transfer',
      methodType: 'bank_transfer',
      isEnabled: true,
      bankName: String(fallbackActive.data.bankName || ''),
      accountHolder: String(fallbackActive.data.accountHolder || ''),
      accountNumber: String(fallbackActive.data.accountNumber || ''),
      accountCurrency: String(fallbackActive.data.currency || 'USD'),
      processingTimeLabel: String(fallbackActive.data.processingTimeLabel || '1–2 Business Days'),
      supportsDeposit: true,
      supportsWithdrawal: true,
      instructions: String(fallbackActive.data.instructions || ''),
      updatedAt: nowIso,
    });
  } else {
    batch.set(doc(db, 'paymentMethods', 'bank_transfer'), {
      id: 'bank_transfer',
      name: 'Institutional Bank Wire / ACH Transfer',
      methodType: 'bank_transfer',
      isEnabled: false,
      bankName: null,
      accountHolder: null,
      accountNumber: null,
      accountCurrency: cleanCurrency,
      processingTimeLabel: null,
      supportsDeposit: true,
      supportsWithdrawal: true,
      instructions: 'Bank Transfer deposits are currently disabled by the Super Administrator.',
      updatedAt: nowIso,
    });
  }

  const histId = generateSafeFirestoreId('dch');
  batch.set(doc(db, 'depositConfigHistory', histId), {
    id: histId,
    configType: 'bank_account',
    configKey: id,
    actor: params.adminUid,
    changeSummary: `Updated bank account ${cleanBankName} (${params.isActive ? 'active' : 'disabled'})`,
    createdAt: nowIso,
  });

  await batch.commit();
}

export async function superAdminSaveCryptoNetwork(params: {
  adminUid: string;
  networkId: 'BTC_MAINNET' | 'USDT_TRC20' | 'USDT_ERC20' | 'USDT_BEP20';
  receivingWalletAddress: string;
  requiredConfirmations: number;
  minAmountUsd: number;
  maxAmountUsd: number;
  processingTimeLabel: string;
  instructions: string;
  networkWarning: string;
  isEnabled: boolean;
}): Promise<void> {
  const cleanWallet = params.receivingWalletAddress.trim().slice(0, 128);
  if (params.isEnabled && cleanWallet.length < 26) {
    throw new Error(
      `Cannot enable ${params.networkId} without a valid receiving wallet address (minimum 26 characters).`
    );
  }

  const nowIso = new Date().toISOString();
  const isBtc = params.networkId === 'BTC_MAINNET';
  const networkCode = isBtc
    ? 'BTC_MAINNET'
    : (params.networkId.replace('USDT_', '') as 'TRC20' | 'ERC20' | 'BEP20');
  const tokenContractAddress = isBtc ? null : OFFICIAL_USDT_CONTRACTS[networkCode as 'TRC20' | 'ERC20' | 'BEP20'];
  const effectiveEnabled = Boolean(params.isEnabled && cleanWallet.length >= 26);

  const batch = writeBatch(db);
  batch.set(doc(db, 'cryptoDepositNetworks', params.networkId), {
    id: params.networkId,
    methodType: isBtc ? 'bitcoin' : 'usdt',
    assetSymbol: isBtc ? 'BTC' : 'USDT',
    networkCode,
    networkLabel: isBtc ? 'Bitcoin Mainnet (SegWit Bech32)' : `USDT (${networkCode})`,
    receivingWalletAddress: cleanWallet.length > 0 ? cleanWallet : null,
    tokenContractAddress,
    requiredConfirmations: Math.max(1, Math.round(params.requiredConfirmations)),
    minAmountCents: dollarsToCents(params.minAmountUsd),
    maxAmountCents: dollarsToCents(params.maxAmountUsd),
    processingTimeLabel: params.processingTimeLabel.trim().slice(0, 100),
    instructions: params.instructions.trim().slice(0, 2000),
    networkWarning: params.networkWarning.trim().slice(0, 1000),
    isEnabled: effectiveEnabled,
    updatedAt: nowIso,
  });

  if (isBtc) {
    batch.set(doc(db, 'paymentMethods', 'bitcoin'), {
      id: 'bitcoin',
      name: 'Bitcoin (BTC) On-Chain Settlement',
      methodType: 'bitcoin',
      isEnabled: effectiveEnabled,
      bankName: 'Bitcoin Network (Mainnet)',
      accountHolder: 'ORBITINVEST Custody Vault',
      accountNumber: cleanWallet.length > 0 ? cleanWallet.slice(0, 120) : null,
      walletAddress: cleanWallet.length > 0 ? cleanWallet : null,
      walletNetwork: 'Bitcoin Mainnet (SegWit Bech32)',
      confirmationsRequired: Math.max(1, Math.round(params.requiredConfirmations)),
      accountCurrency: 'BTC',
      processingTimeLabel: params.processingTimeLabel.trim().slice(0, 100),
      supportsDeposit: true,
      supportsWithdrawal: true,
      instructions:
        params.instructions.trim().slice(0, 2000) ||
        (effectiveEnabled
          ? 'Send BTC on Bitcoin Mainnet and attach proof.'
          : 'Bitcoin deposits are currently disabled by the Super Administrator.'),
      updatedAt: nowIso,
    });
  } else {
    const usdtMethodId = `usdt_${networkCode.toLowerCase()}`;
    batch.set(doc(db, 'paymentMethods', usdtMethodId), {
      id: usdtMethodId,
      name: `USDT (${networkCode}) On-Chain Settlement`,
      methodType: 'usdt',
      networkCode,
      isEnabled: effectiveEnabled,
      bankName: null,
      accountHolder: null,
      accountNumber: null,
      walletAddress: cleanWallet.length > 0 ? cleanWallet : null,
      walletNetwork: `USDT (${networkCode})`,
      confirmationsRequired: Math.max(1, Math.round(params.requiredConfirmations)),
      accountCurrency: 'USDT',
      processingTimeLabel: params.processingTimeLabel.trim().slice(0, 100),
      supportsDeposit: true,
      supportsWithdrawal: true,
      instructions:
        params.instructions.trim().slice(0, 2000) ||
        (effectiveEnabled
          ? `Send USDT (${networkCode}) and attach proof.`
          : `USDT (${networkCode}) deposits are currently disabled by the Super Administrator.`),
      updatedAt: nowIso,
    });
  }

  const histId = generateSafeFirestoreId('dch');
  batch.set(doc(db, 'depositConfigHistory', histId), {
    id: histId,
    configType: 'crypto_network',
    configKey: params.networkId,
    actor: params.adminUid,
    changeSummary: `Updated ${params.networkId} (${effectiveEnabled ? 'enabled' : 'disabled'})`,
    createdAt: nowIso,
  });

  await batch.commit();
}

export async function superAdminSaveDepositRules(rules: {
  adminUid?: string;
  minDepositUsd: number;
  maxDepositUsd: number;
  dailyLimitUsd?: number;
  monthlyLimitUsd?: number;
  requestExpiryMinutes?: number;
  requireReceiptUpload: boolean;
  requireTxReference: boolean;
  btcConfirmationsRequired: number;
  bankProcessingNote: string;
  btcProcessingNote: string;
  usdtProcessingNote: string;
  suspiciousThresholdUsd?: number;
  requireAdditionalInfoAboveUsd?: number;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const batch = writeBatch(db);
  batch.set(doc(db, 'depositRules', 'default'), {
    id: 'default',
    minDepositCents: dollarsToCents(rules.minDepositUsd),
    maxDepositCents: dollarsToCents(rules.maxDepositUsd),
    ...(rules.dailyLimitUsd ? { dailyLimitCents: dollarsToCents(rules.dailyLimitUsd) } : {}),
    ...(rules.monthlyLimitUsd ? { monthlyLimitCents: dollarsToCents(rules.monthlyLimitUsd) } : {}),
    requestExpiryMinutes: Math.max(15, Math.round(rules.requestExpiryMinutes ?? 120)),
    requireReceiptUpload: rules.requireReceiptUpload,
    requireTxReference: rules.requireTxReference,
    btcConfirmationsRequired: Math.max(1, Math.min(20, Math.round(rules.btcConfirmationsRequired))),
    autoCreditEnabled: false,
    bankProcessingNote: rules.bankProcessingNote.slice(0, 500),
    btcProcessingNote: rules.btcProcessingNote.slice(0, 500),
    usdtProcessingNote: rules.usdtProcessingNote.slice(0, 500),
    verificationMode: 'manual',
    ...(rules.suspiciousThresholdUsd ? { suspiciousThresholdCents: dollarsToCents(rules.suspiciousThresholdUsd) } : {}),
    ...(rules.requireAdditionalInfoAboveUsd
      ? { requireAdditionalInfoAboveCents: dollarsToCents(rules.requireAdditionalInfoAboveUsd) }
      : {}),
    updatedAt: nowIso,
  });

  if (rules.adminUid) {
    const histId = generateSafeFirestoreId('dch');
    batch.set(doc(db, 'depositConfigHistory', histId), {
      id: histId,
      configType: 'deposit_rules',
      configKey: 'default',
      actor: rules.adminUid,
      changeSummary: `Updated deposit limits ($${rules.minDepositUsd} - $${rules.maxDepositUsd}) and manual verification rules`,
      createdAt: nowIso,
    });
  }
  await batch.commit();
}

export async function superAdminUpdateDepositLifecycle(params: {
  adminUid: string;
  depositDocId: string;
  lifecycleStatus: 'UNDER_REVIEW' | 'ADDITIONAL_INFO_REQUIRED';
  note: string;
}): Promise<void> {
  const cleanNote = params.note.trim();
  if (params.lifecycleStatus === 'ADDITIONAL_INFO_REQUIRED' && cleanNote.length < 3) {
    throw new Error('Specify what additional information the customer needs to provide.');
  }
  const depRef = doc(db, 'deposits', params.depositDocId);
  const notifId = generateSafeFirestoreId('ntf');
  const logId = generateSafeFirestoreId('dal');
  const nowIso = new Date().toISOString();

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(depRef);
    if (!snap.exists()) throw new Error('Deposit not found.');
    const dep = snap.data();
    if (dep.status !== 'PENDING') {
      throw new Error(`Deposit is already ${dep.status}.`);
    }
    const prevLifecycle = String(dep.lifecycleStatus || 'PENDING_VERIFICATION');

    tx.update(depRef, {
      lifecycleStatus: params.lifecycleStatus,
      ...(cleanNote ? { rejectionReason: cleanNote.slice(0, 500) } : {}),
      reviewedAt: serverTimestamp(),
    });

    const depReviewNotif = buildFirestoreNotificationDoc({
      userId: String(dep.userId),
      eventType: 'deposit_submitted',
      entityId: `${params.depositDocId}_${params.lifecycleStatus.toLowerCase()}`,
      title:
        params.lifecycleStatus === 'ADDITIONAL_INFO_REQUIRED'
          ? 'Additional Information Requested for Deposit'
          : 'Deposit Under Compliance Review',
      message:
        params.lifecycleStatus === 'ADDITIONAL_INFO_REQUIRED'
          ? `Deposit ${dep.depositReference || params.depositDocId} requires additional clarification: ${cleanNote}`
          : `Your deposit ${dep.depositReference || params.depositDocId} is currently under active review by ORBITINVEST Treasury.${cleanNote ? ` Note: ${cleanNote}` : ''}`,
      severity: params.lifecycleStatus === 'ADDITIONAL_INFO_REQUIRED' ? 'warning' : 'info',
      category: 'financial',
      actionTab: 'deposit',
      relatedEntityType: 'deposits',
      relatedEntityId: params.depositDocId,
      transactionReference: String(dep.depositReference || params.depositDocId),
    });
    tx.set(doc(db, 'notifications', depReviewNotif.docId), depReviewNotif.payload);

    tx.set(doc(db, 'depositAuditLogs', logId), {
      id: logId,
      depositId: params.depositDocId,
      actor: params.adminUid,
      actorRole: 'super_admin',
      action:
        params.lifecycleStatus === 'ADDITIONAL_INFO_REQUIRED'
          ? 'REQUEST_ADDITIONAL_INFO'
          : 'MARK_UNDER_REVIEW',
      previousStatus: prevLifecycle,
      newStatus: params.lifecycleStatus,
      reason: cleanNote.slice(0, 500) || `Moved to ${params.lifecycleStatus}`,
      createdAt: nowIso,
    });
  });
}

export async function superAdminFlagDeposit(params: {
  adminUid: string;
  depositDocId: string;
  flagged: boolean;
  reason?: string;
}): Promise<void> {
  const depRef = doc(db, 'deposits', params.depositDocId);
  const logId = generateSafeFirestoreId('dal');
  const nowIso = new Date().toISOString();

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(depRef);
    if (!snap.exists()) throw new Error('Deposit not found.');
    const dep = snap.data();
    if (dep.status !== 'PENDING') {
      throw new Error('Only pending deposits can have their suspicious flag modified.');
    }

    tx.update(depRef, {
      flaggedSuspicious: params.flagged,
      ...(params.flagged && params.reason?.trim()
        ? { rejectionReason: params.reason.trim().slice(0, 500) }
        : {}),
    });

    tx.set(doc(db, 'depositAuditLogs', logId), {
      id: logId,
      depositId: params.depositDocId,
      actor: params.adminUid,
      actorRole: 'super_admin',
      action: params.flagged ? 'FLAG_SUSPICIOUS' : 'CLEAR_SUSPICIOUS',
      previousStatus: String(dep.lifecycleStatus || dep.status),
      newStatus: String(dep.lifecycleStatus || dep.status),
      reason: params.reason?.trim().slice(0, 500) || (params.flagged ? 'Flagged for manual compliance review' : 'Suspicious flag cleared'),
      createdAt: nowIso,
    });
  });
}

export async function superAdminUpdateBankAccountStatus(params: {
  adminUid: string;
  accountDocId: string;
  mode: 'toggle_active' | 'set_default' | 'archive';
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const allSnap = await getDocs(collection(db, 'bankDepositAccounts'));
  const targetDoc = allSnap.docs.find((d) => d.id === params.accountDocId);
  if (!targetDoc) throw new Error('Bank account not found.');
  const target = targetDoc.data();

  const batch = writeBatch(db);
  const remainingAfterUpdate = allSnap.docs.map((d) => {
    const data = d.data();
    if (d.id !== params.accountDocId) {
      return {
        id: d.id,
        isActive: data.isActive === true,
        isArchived: data.isArchived === true,
        isDefault: params.mode === 'set_default' ? false : data.isDefault === true,
        data,
      };
    }
    if (params.mode === 'toggle_active') {
      return {
        id: d.id,
        isActive: !Boolean(data.isActive),
        isArchived: data.isArchived === true,
        isDefault: data.isDefault === true,
        data,
      };
    }
    if (params.mode === 'set_default') {
      return {
        id: d.id,
        isActive: true,
        isArchived: false,
        isDefault: true,
        data,
      };
    }
    return {
      id: d.id,
      isActive: false,
      isArchived: true,
      isDefault: false,
      data,
    };
  });

  if (params.mode === 'toggle_active') {
    const nextActive = !Boolean(target.isActive);
    batch.update(doc(db, 'bankDepositAccounts', params.accountDocId), {
      isActive: nextActive,
      updatedAt: nowIso,
    });
  } else if (params.mode === 'set_default') {
    allSnap.docs.forEach((d) => {
      batch.update(doc(db, 'bankDepositAccounts', d.id), {
        isDefault: d.id === params.accountDocId,
        ...(d.id === params.accountDocId ? { isActive: true, isArchived: false } : {}),
        updatedAt: nowIso,
      });
    });
  } else {
    batch.update(doc(db, 'bankDepositAccounts', params.accountDocId), {
      isArchived: true,
      isActive: false,
      isDefault: false,
      updatedAt: nowIso,
    });
  }

  // Always keep paymentMethods/bank_transfer synchronized with active non-archived bank accounts
  const activeRemaining = remainingAfterUpdate.filter((b) => b.isActive && !b.isArchived);
  const chosenPrimary = activeRemaining.find((b) => b.isDefault) || activeRemaining[0] || null;
  if (chosenPrimary) {
    batch.set(doc(db, 'paymentMethods', 'bank_transfer'), {
      id: 'bank_transfer',
      name: 'Institutional Bank Wire / ACH Transfer',
      methodType: 'bank_transfer',
      isEnabled: true,
      bankName: String(chosenPrimary.data.bankName || ''),
      accountHolder: String(chosenPrimary.data.accountHolder || ''),
      accountNumber: String(chosenPrimary.data.accountNumber || ''),
      accountCurrency: String(chosenPrimary.data.currency || 'USD'),
      processingTimeLabel: String(chosenPrimary.data.processingTimeLabel || '1–2 Business Days'),
      supportsDeposit: true,
      supportsWithdrawal: true,
      instructions: String(chosenPrimary.data.instructions || ''),
      updatedAt: nowIso,
    });
  } else {
    batch.set(doc(db, 'paymentMethods', 'bank_transfer'), {
      id: 'bank_transfer',
      name: 'Institutional Bank Wire / ACH Transfer',
      methodType: 'bank_transfer',
      isEnabled: false,
      bankName: null,
      accountHolder: null,
      accountNumber: null,
      accountCurrency: String(target.currency || 'USD'),
      processingTimeLabel: null,
      supportsDeposit: true,
      supportsWithdrawal: true,
      instructions: 'Bank Transfer deposits are currently disabled by the Super Administrator.',
      updatedAt: nowIso,
    });
  }

  const histId = generateSafeFirestoreId('dch');
  batch.set(doc(db, 'depositConfigHistory', histId), {
    id: histId,
    configType: 'bank_account',
    configKey: params.accountDocId,
    actor: params.adminUid,
    changeSummary: `${params.mode} on bank account ${String(target.label || params.accountDocId)}`,
    createdAt: nowIso,
  });

  await batch.commit();
}

export async function superAdminDeleteBankAccount(params: {
  adminUid: string;
  accountDocId: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const allSnap = await getDocs(collection(db, 'bankDepositAccounts'));
  const targetDoc = allSnap.docs.find((d) => d.id === params.accountDocId);
  if (!targetDoc) throw new Error('Bank account not found.');
  const target = targetDoc.data();

  const remaining = allSnap.docs
    .filter((d) => d.id !== params.accountDocId)
    .map((d) => ({ id: d.id, data: d.data() }))
    .filter((b) => b.data.isActive === true && b.data.isArchived !== true);

  const chosenPrimary = remaining.find((b) => b.data.isDefault === true) || remaining[0] || null;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'bankDepositAccounts', params.accountDocId));

  if (chosenPrimary) {
    batch.set(doc(db, 'paymentMethods', 'bank_transfer'), {
      id: 'bank_transfer',
      name: 'Institutional Bank Wire / ACH Transfer',
      methodType: 'bank_transfer',
      isEnabled: true,
      bankName: String(chosenPrimary.data.bankName || ''),
      accountHolder: String(chosenPrimary.data.accountHolder || ''),
      accountNumber: String(chosenPrimary.data.accountNumber || ''),
      accountCurrency: String(chosenPrimary.data.currency || 'USD'),
      processingTimeLabel: String(chosenPrimary.data.processingTimeLabel || '1–2 Business Days'),
      supportsDeposit: true,
      supportsWithdrawal: true,
      instructions: String(chosenPrimary.data.instructions || ''),
      updatedAt: nowIso,
    });
  } else {
    batch.set(doc(db, 'paymentMethods', 'bank_transfer'), {
      id: 'bank_transfer',
      name: 'Institutional Bank Wire / ACH Transfer',
      methodType: 'bank_transfer',
      isEnabled: false,
      bankName: null,
      accountHolder: null,
      accountNumber: null,
      accountCurrency: String(target.currency || 'USD'),
      processingTimeLabel: null,
      supportsDeposit: true,
      supportsWithdrawal: true,
      instructions: 'Bank Transfer deposits are currently disabled by the Super Administrator.',
      updatedAt: nowIso,
    });
  }

  const histId = generateSafeFirestoreId('dch');
  batch.set(doc(db, 'depositConfigHistory', histId), {
    id: histId,
    configType: 'bank_account',
    configKey: params.accountDocId,
    actor: params.adminUid,
    changeSummary: `Deleted bank account ${String(target.label || params.accountDocId)}`,
    createdAt: nowIso,
  });

  await batch.commit();
}

export async function superAdminRejectOrderRequest(params: {
  adminUid: string;
  orderDocId: string;
  reason: string;
}): Promise<void> {
  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) throw new Error('Enter a rejection reason.');
  const ordRef = doc(db, 'orderRequests', params.orderDocId);
  const notifId = generateSafeFirestoreId('ntf');

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ordRef);
    if (!snap.exists()) throw new Error('Order request not found.');
    const ord = snap.data();
    if (ord.status !== 'pending_execution') {
      throw new Error(`Order is already ${ord.status}.`);
    }
    tx.update(ordRef, {
      status: 'rejected',
      rejectionReason: cleanReason.slice(0, 500),
      reviewedAt: serverTimestamp(),
    });
    const ordRejNotif = buildFirestoreNotificationDoc({
      userId: String(ord.userId),
      eventType: 'investment_rejected',
      entityId: params.orderDocId,
      title: 'Allocation Order Not Executed',
      message: `Your ${ord.planCode} order request was declined: ${cleanReason}`,
      severity: 'warning',
      category: 'investments',
      actionTab: 'investments',
      relatedEntityType: 'orderRequests',
      relatedEntityId: params.orderDocId,
      transactionReference: `ORD-${params.orderDocId}`,
      amountCents: Number(ord.requestedAmountCents || 0),
      currency: 'USD',
    });
    tx.set(doc(db, 'notifications', ordRejNotif.docId), ordRejNotif.payload);
  });
}

export async function superAdminUploadPlatformLogo(params: {
  adminUid: string;
  file: File;
  currentSettings: PlatformSettings;
}): Promise<{ logoId: string }> {
  const allowed = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowed.includes(params.file.type)) {
    throw new Error('Logo upload supports PNG, JPEG, and WEBP (max 540 KB).');
  }
  if (params.file.size <= 0 || params.file.size > 540_000) {
    throw new Error('Logo size must be <= 540 KB.');
  }

  const dataBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Could not read logo file.'));
    reader.readAsDataURL(params.file);
  });

  const logoId = generateSafeFirestoreId('logo');
  const nowIso = new Date().toISOString();
  const batch = writeBatch(db);

  batch.set(doc(db, 'publicLogos', logoId), {
    logoId,
    filename: params.file.name.slice(0, 200),
    mimeType: params.file.type,
    sizeBytes: params.file.size,
    dataBase64,
    updatedAt: nowIso,
  });

  batch.set(doc(db, 'platformSettings', 'default'), {
    companyName: params.currentSettings.company_name.trim().slice(0, 120),
    tagline: params.currentSettings.tagline.trim().slice(0, 200),
    logoId,
    heroTitle: params.currentSettings.hero_title.trim().slice(0, 300),
    heroSubtitle: params.currentSettings.hero_subtitle.trim().slice(0, 1200),
    aboutTitle: params.currentSettings.about_title.trim().slice(0, 300),
    aboutBody: params.currentSettings.about_body.trim().slice(0, 4000),
    supportEmail: params.currentSettings.support_email.trim().slice(0, 254),
    supportPhone: params.currentSettings.support_phone.trim().slice(0, 40),
    supportHours: params.currentSettings.support_hours.trim().slice(0, 120),
    officeAddress: params.currentSettings.office_address.trim().slice(0, 300),
    updatedAt: nowIso,
  });

  await batch.commit();
  return { logoId };
}

export async function superAdminUpdateCombinedPreset(preset: CombinedAllocationPresetRecord): Promise<void> {
  const cleanCode = preset.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_').slice(0, 64);
  if (!cleanCode) throw new Error('Preset code is required.');
  const cleanName = preset.name.trim().slice(0, 160);
  if (!cleanName) throw new Error('Preset name is required.');

  const teslaBps = Math.max(0, Math.min(10000, Math.round(Number(preset.tesla_bps) || 0)));
  const spacexBps = 10000 - teslaBps;
  const minAmountCents = Math.max(100, Math.round(Number(preset.min_amount_cents) || 10000));
  const maxAmountCents = Math.max(minAmountCents, Math.round(Number(preset.max_amount_cents) || minAmountCents));

  await setDoc(doc(db, 'combinedAllocationPresets', cleanCode), {
    code: cleanCode,
    name: cleanName,
    teslaBps,
    spacexBps,
    isCustom: Boolean(preset.is_custom),
    feeBps: Math.max(0, Math.min(10000, Math.round(Number(preset.fee_bps) || 0))),
    minAmountCents,
    maxAmountCents,
    description: (preset.description || '').trim().slice(0, 1500),
    isActive: preset.is_active === 1,
    sortOrder: Math.round(Number(preset.sort_order) || 0),
    updatedAt: new Date().toISOString(),
  });
}

export async function superAdminDeleteCombinedPreset(presetCode: string): Promise<void> {
  const cleanCode = presetCode.trim();
  if (!cleanCode) throw new Error('Preset code is required to delete.');
  await deleteDoc(doc(db, 'combinedAllocationPresets', cleanCode));
}

export async function superAdminUpdateStrategyProfile(profile: StrategyProfileRecord): Promise<void> {
  const cleanCode = profile.plan_code.trim();
  if (!cleanCode) throw new Error('Strategy plan code is required.');
  let allocationRules: Record<string, unknown> = { teslaPercent: 50, spacexPercent: 50, cashReservePercent: 0 };
  try {
    const parsed = JSON.parse(profile.allocation_rules_json || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      allocationRules = parsed as Record<string, unknown>;
    }
  } catch {
    // keep default
  }
  const stratNum = Math.max(1, Math.min(20, Math.round(Number(profile.strategy_number) || 1)));
  await setDoc(doc(db, 'strategyProfiles', cleanCode), {
    planCode: cleanCode,
    strategyNumber: stratNum,
    strategyType: (profile.strategy_type || '').trim().slice(0, 120),
    objectiveSummary: (profile.objective_summary || '').trim().slice(0, 1500),
    allocationRules,
    applicableCompanies: ['tesla', 'spacex'],
    rebalanceCadence: (profile.rebalance_cadence || '').trim().slice(0, 100),
    feeBreakdown: { managementBps: 125 },
    benchmarkNote: (profile.benchmark_note || '').trim().slice(0, 1500),
    updatedAt: new Date().toISOString(),
  });
}

export async function superAdminDeleteStrategyProfile(planCode: string): Promise<void> {
  const cleanCode = planCode.trim();
  if (!cleanCode) throw new Error('Strategy plan code is required to delete.');
  await deleteDoc(doc(db, 'strategyProfiles', cleanCode));
}

// ==================== GLOBAL WEBSITE EDITOR CMS (SUPER ADMIN ONLY) ====================

export async function superAdminUpsertSiteContent(params: {
  adminUid: string;
  contentId?: string;
  section: string;
  contentKey: string;
  label?: string;
  content: string;
  contentType: 'text' | 'richtext' | 'image' | 'link' | 'json';
  isPublished: boolean;
  reason?: string;
}): Promise<{ contentId: string }> {
  const cleanKey = params.contentKey.trim().slice(0, 120);
  const cleanId =
    params.contentId ||
    cleanKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) ||
    generateSafeFirestoreId('cms');
  const nowIso = new Date().toISOString();
  const payload = {
    id: cleanId,
    section: params.section.trim().slice(0, 80) || 'general',
    contentKey: cleanKey,
    ...(params.label ? { label: params.label.trim().slice(0, 160) } : {}),
    content: params.content.slice(0, 60000),
    contentType: params.contentType,
    isPublished: params.isPublished,
    updatedBy: params.adminUid,
    updatedAt: nowIso,
  };

  // Remove any stale duplicate documents sharing the same contentKey with a different doc ID
  const dupSnap = await getDocs(query(collection(db, 'siteContent'), where('contentKey', '==', cleanKey))).catch(
    () => null
  );

  const revId = generateSafeFirestoreId('rev');
  const batch = writeBatch(db);
  batch.set(doc(db, 'siteContent', cleanId), payload);
  if (dupSnap) {
    dupSnap.docs.forEach((d) => {
      if (d.id !== cleanId) {
        batch.delete(doc(db, 'siteContent', d.id));
      }
    });
  }
  batch.set(doc(db, 'siteContentRevisions', revId), {
    id: revId,
    contentId: cleanId,
    snapshot: payload,
    changedBy: params.adminUid,
    reason: (params.reason || 'Super Admin CMS edit').slice(0, 500),
    createdAt: serverTimestamp(),
  });
  await batch.commit();
  return { contentId: cleanId };
}

export async function superAdminRestoreSiteContentRevision(params: {
  adminUid: string;
  contentId: string;
  snapshot: Record<string, unknown>;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  await setDoc(doc(db, 'siteContent', params.contentId), {
    id: params.contentId,
    section: String(params.snapshot.section || 'general'),
    contentKey: String(params.snapshot.contentKey || params.contentId),
    ...(params.snapshot.label ? { label: String(params.snapshot.label) } : {}),
    content: String(params.snapshot.content || '').slice(0, 60000),
    contentType: (params.snapshot.contentType || 'text') as SiteContentRecord['contentType'],
    isPublished: params.snapshot.isPublished !== false,
    updatedBy: params.adminUid,
    updatedAt: nowIso,
  });
}

export async function superAdminToggleSiteFeature(params: {
  adminUid: string;
  featureKey: string;
  title: string;
  description: string;
  enabled: boolean;
}): Promise<void> {
  // Never allow disabling core authentication, financial ledgers, or security controls
  const PROTECTED = new Set(['auth', 'financial_ledger', 'deposit_verification', 'withdrawal_governance']);
  if (PROTECTED.has(params.featureKey) && !params.enabled) {
    throw new Error('Core security and financial governance features cannot be disabled.');
  }
  await setDoc(doc(db, 'siteFeatures', params.featureKey), {
    featureKey: params.featureKey,
    title: params.title.slice(0, 160),
    enabled: params.enabled,
    description: params.description.slice(0, 1000),
    updatedBy: params.adminUid,
    updatedAt: new Date().toISOString(),
  });
}

export async function superAdminDeleteSiteFeature(featureKey: string): Promise<void> {
  const PROTECTED = new Set(['auth', 'financial_ledger', 'deposit_verification', 'withdrawal_governance']);
  if (PROTECTED.has(featureKey)) {
    throw new Error('Core security and financial governance features cannot be deleted.');
  }
  await deleteDoc(doc(db, 'siteFeatures', featureKey));
}

export async function superAdminUploadSiteMedia(params: {
  adminUid: string;
  file: File;
  altText?: string;
}): Promise<{ mediaId: string; dataUrl: string }> {
  const allowed = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowed.includes(params.file.type)) {
    throw new Error('Site media upload supports PNG, JPEG, and WEBP (max 540 KB).');
  }
  if (params.file.size <= 0 || params.file.size > 540_000) {
    throw new Error('Image size must be <= 540 KB.');
  }

  const dataBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(params.file);
  });

  const mediaId = generateSafeFirestoreId('med');
  await setDoc(doc(db, 'siteMedia', mediaId), {
    mediaId,
    filename: params.file.name.slice(0, 200),
    mimeType: params.file.type,
    sizeBytes: params.file.size,
    dataBase64,
    ...(params.altText?.trim() ? { altText: params.altText.trim().slice(0, 240) } : {}),
    uploadedBy: params.adminUid,
    createdAt: serverTimestamp(),
  });

  return { mediaId, dataUrl: `data:${params.file.type};base64,${dataBase64}` };
}

export async function superAdminDeleteSiteMedia(mediaId: string): Promise<void> {
  const cleanId = mediaId.trim();
  if (!cleanId) throw new Error('Media ID is required to delete.');
  await deleteDoc(doc(db, 'siteMedia', cleanId));
}

export async function superAdminDeleteSiteContent(contentId: string): Promise<void> {
  await deleteDoc(doc(db, 'siteContent', contentId));
}

export async function superAdminBulkUpsertSiteContent(params: {
  adminUid: string;
  items: Array<{
    contentId?: string;
    section: string;
    contentKey: string;
    label?: string;
    content: string;
    contentType: 'text' | 'richtext' | 'image' | 'link' | 'json';
    isPublished: boolean;
  }>;
  reason?: string;
}): Promise<{ savedCount: number }> {
  if (params.items.length === 0) return { savedCount: 0 };
  const nowIso = new Date().toISOString();
  const safeReason = (params.reason || 'Super Admin Global CMS batch update').slice(0, 500);

  // Firestore writeBatch limit is 500 ops; each item creates 2 ops (content + revision), so chunk by 150 items
  let savedCount = 0;
  for (let i = 0; i < params.items.length; i += 150) {
    const chunk = params.items.slice(i, i + 150);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const cleanId =
        item.contentId ||
        item.contentKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) ||
        generateSafeFirestoreId('cms');
      const payload = {
        id: cleanId,
        section: item.section.trim().slice(0, 80) || 'general',
        contentKey: item.contentKey.trim().slice(0, 120),
        ...(item.label ? { label: item.label.trim().slice(0, 160) } : {}),
        content: item.content.slice(0, 60000),
        contentType: item.contentType,
        isPublished: item.isPublished,
        updatedBy: params.adminUid,
        updatedAt: nowIso,
      };
      const revId = generateSafeFirestoreId('rev');
      batch.set(doc(db, 'siteContent', cleanId), payload);
      batch.set(doc(db, 'siteContentRevisions', revId), {
        id: revId,
        contentId: cleanId,
        snapshot: payload,
        changedBy: params.adminUid,
        reason: safeReason,
        createdAt: serverTimestamp(),
      });
      savedCount += 1;
    }
    await batch.commit();
  }
  return { savedCount };
}

export interface CmsLessonInput {
  id?: string;
  code: string;
  title: string;
  category: string;
  summary: string;
  contentBody: string;
  durationMinutes?: number;
  xpReward: number;
  sortOrder?: number;
  isEnabled: boolean;
}

export async function superAdminUpsertCmsLesson(input: CmsLessonInput): Promise<{ id: string }> {
  const id =
    (input.id && input.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120)) ||
    generateSafeFirestoreId('lesson');
  const code =
    input.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_').slice(0, 64) ||
    id.toUpperCase().slice(0, 64);

  await setDoc(doc(db, 'trustPremiumLessons', id), {
    id,
    code,
    title: input.title.trim().slice(0, 200) || 'Untitled Educational Briefing',
    category: input.category.trim().slice(0, 80) || 'Education',
    summary: input.summary.trim().slice(0, 1000),
    contentBody: input.contentBody.trim().slice(0, 8000),
    durationMinutes: Math.max(1, Math.round(Number(input.durationMinutes || 5))),
    xpReward: Math.max(0, Math.round(Number(input.xpReward || 0))),
    sortOrder: Math.round(Number(input.sortOrder || 0)),
    isEnabled: Boolean(input.isEnabled),
  });
  return { id };
}

export async function superAdminDeleteCmsLesson(lessonId: string): Promise<void> {
  await deleteDoc(doc(db, 'trustPremiumLessons', lessonId));
}

export interface CmsCampaignInput {
  id?: string;
  code: string;
  title: string;
  description: string;
  category: 'campaign' | 'announcement';
  rewardType: 'xp_bonus' | 'fee_waiver' | 'badge' | 'announcement';
  rewardXp: number;
  isActive: boolean;
}

export async function superAdminUpsertCmsCampaign(input: CmsCampaignInput): Promise<{ id: string }> {
  const id =
    (input.id && input.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120)) ||
    generateSafeFirestoreId('camp');
  const code =
    input.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_').slice(0, 64) ||
    id.toUpperCase().slice(0, 64);

  await setDoc(doc(db, 'trustPremiumCampaigns', id), {
    id,
    code,
    title: input.title.trim().slice(0, 200) || 'Untitled Announcement',
    description: input.description.trim().slice(0, 1200) || 'Platform announcement',
    category: input.category === 'announcement' ? 'announcement' : 'campaign',
    rewardType: input.rewardType,
    rewardXp: Math.max(0, Math.round(Number(input.rewardXp || 0))),
    isActive: Boolean(input.isActive),
  });
  return { id };
}

export async function superAdminDeleteCmsCampaign(campaignId: string): Promise<void> {
  await deleteDoc(doc(db, 'trustPremiumCampaigns', campaignId));
}

// ==================== AI COMMAND CENTRE GOVERNANCE (SUPER ADMIN ONLY) ====================

export async function superAdminCreateAiDraftVersion(params: {
  adminUid: string;
  assistantKey: GovernedAiAssistantKey;
  nextVersionNumber: number;
  systemPrompt: string;
  knowledgeContent: string;
  educationContent?: string;
  allowedRoles?: string[];
  allowedTools: string[];
  disallowedActions: string[];
  modelAlias: string;
  temperature: number;
  maxOutputTokens: number;
  changeNote: string;
}): Promise<{ versionId: string }> {
  const versionId = `${params.assistantKey}_v${params.nextVersionNumber}_${Date.now().toString(36)}`;
  const batch = writeBatch(db);
  const safeRoles = Array.isArray(params.allowedRoles)
    ? params.allowedRoles.filter((r) => ['public', 'customer', 'admin', 'super_admin'].includes(r)).slice(0, 6)
    : undefined;

  batch.set(doc(db, 'aiAssistantVersions', versionId), {
    versionId,
    assistantKey: params.assistantKey,
    versionNumber: params.nextVersionNumber,
    stage: 'draft',
    systemPrompt: params.systemPrompt.slice(0, 15000),
    knowledgeContent: params.knowledgeContent.slice(0, 25000),
    ...(params.educationContent ? { educationContent: params.educationContent.slice(0, 25000) } : {}),
    ...(safeRoles && safeRoles.length > 0 ? { allowedRoles: safeRoles } : {}),
    allowedTools: params.allowedTools.slice(0, 30),
    disallowedActions: params.disallowedActions.slice(0, 30),
    modelAlias: params.modelAlias.slice(0, 80),
    temperature: params.temperature,
    maxOutputTokens: Math.min(8192, Math.max(128, Math.round(params.maxOutputTokens))),
    authorUid: params.adminUid,
    changeNote: params.changeNote.trim().slice(0, 1000) || 'Draft update',
    createdAt: new Date().toISOString(),
  });

  batch.update(doc(db, 'aiAssistants', params.assistantKey), {
    draftVersionId: versionId,
    updatedBy: params.adminUid,
    updatedAt: new Date().toISOString(),
  });

  const logId = generateSafeFirestoreId('aiaud');
  batch.set(doc(db, 'aiAuditLogs', logId), {
    id: logId,
    actorUid: params.adminUid,
    assistantKey: params.assistantKey,
    versionId,
    action: 'CREATE_DRAFT_VERSION',
    reason: params.changeNote.trim().slice(0, 1000) || 'Created AI draft version',
    createdAt: serverTimestamp(),
  });

  await batch.commit();
  return { versionId };
}

export async function superAdminPublishAiVersion(params: {
  adminUid: string;
  assistant: AdminAiAssistantDoc;
  version: AdminAiVersionDoc;
  reason: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const pubVersionId = `${params.assistant.key}_pub_${Date.now().toString(36)}`;
  const batch = writeBatch(db);
  const resolvedRoles =
    params.assistant.key === 'orbit_admin_copilot'
      ? ['super_admin']
      : (params.version.allowedRoles || params.assistant.allowedRoles || ['customer', 'admin', 'super_admin']);

  batch.set(doc(db, 'aiAssistantVersions', pubVersionId), {
    versionId: pubVersionId,
    assistantKey: params.assistant.key,
    versionNumber: params.version.versionNumber + 1,
    stage: 'published',
    systemPrompt: params.version.systemPrompt,
    knowledgeContent: params.version.knowledgeContent,
    ...(params.version.educationContent ? { educationContent: params.version.educationContent } : {}),
    allowedRoles: resolvedRoles,
    allowedTools: params.version.allowedTools,
    disallowedActions: params.version.disallowedActions,
    modelAlias: params.version.modelAlias,
    temperature: params.version.temperature,
    maxOutputTokens: params.version.maxOutputTokens,
    authorUid: params.version.authorUid,
    approvedBy: params.adminUid,
    changeNote: `Published from ${params.version.versionId}: ${params.reason}`.slice(0, 1000),
    sandboxTestSummary: params.version.sandboxTestSummary || 'Verified by Super Admin',
    createdAt: nowIso,
  });

  batch.set(doc(db, 'aiAssistants', params.assistant.key), {
    key: params.assistant.key,
    displayName: params.assistant.displayName,
    audience: params.assistant.audience,
    status: 'published',
    killSwitch: params.assistant.killSwitch,
    activeVersionId: pubVersionId,
    publishedPrompt: params.version.systemPrompt,
    publishedKnowledge: params.version.knowledgeContent,
    ...(params.version.educationContent ? { publishedEducation: params.version.educationContent } : {}),
    allowedRoles: resolvedRoles,
    allowedTools: params.version.allowedTools,
    disallowedActions: params.version.disallowedActions,
    modelAlias: params.version.modelAlias,
    temperature: params.version.temperature,
    maxOutputTokens: params.version.maxOutputTokens,
    dailyUserLimit: params.assistant.dailyUserLimit,
    requireDisclaimer: params.assistant.requireDisclaimer,
    disclaimerText: params.assistant.disclaimerText,
    approvedBy: params.adminUid,
    approvedAt: nowIso,
    updatedBy: params.adminUid,
    updatedAt: nowIso,
  });

  const logId = generateSafeFirestoreId('aiaud');
  batch.set(doc(db, 'aiAuditLogs', logId), {
    id: logId,
    actorUid: params.adminUid,
    assistantKey: params.assistant.key,
    versionId: pubVersionId,
    action: 'PUBLISH_OR_ROLLBACK_VERSION',
    reason: params.reason.trim().slice(0, 1000) || 'Super Admin approved & published version',
    createdAt: serverTimestamp(),
  });

  await batch.commit();
}

export async function superAdminUpdateAiPermissions(params: {
  adminUid: string;
  assistant: AdminAiAssistantDoc;
  allowedRoles: string[];
  allowedTools: string[];
  disallowedActions: string[];
  dailyUserLimit: number;
  requireDisclaimer: boolean;
  disclaimerText: string;
  reason: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const safeRoles =
    params.assistant.key === 'orbit_admin_copilot'
      ? ['super_admin']
      : params.allowedRoles
          .filter((r) => ['public', 'customer', 'admin', 'super_admin'].includes(r))
          .slice(0, 6);
  const finalRoles = safeRoles.length > 0 ? safeRoles : ['super_admin'];

  const batch = writeBatch(db);
  batch.update(doc(db, 'aiAssistants', params.assistant.key), {
    allowedRoles: finalRoles,
    allowedTools: params.allowedTools.map((t) => t.trim()).filter(Boolean).slice(0, 30),
    disallowedActions: params.disallowedActions.map((t) => t.trim()).filter(Boolean).slice(0, 30),
    dailyUserLimit: Math.min(10000, Math.max(1, Math.round(params.dailyUserLimit))),
    requireDisclaimer: Boolean(params.requireDisclaimer),
    disclaimerText: params.disclaimerText.trim().slice(0, 600),
    updatedBy: params.adminUid,
    updatedAt: nowIso,
  });

  const logId = generateSafeFirestoreId('aiaud');
  batch.set(doc(db, 'aiAuditLogs', logId), {
    id: logId,
    actorUid: params.adminUid,
    assistantKey: params.assistant.key,
    action: 'UPDATE_PERMISSIONS_AND_CAPABILITIES',
    reason: params.reason.trim().slice(0, 1000) || 'Updated AI permissions & capabilities',
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function superAdminToggleAiKillSwitch(params: {
  adminUid: string;
  assistantKey: GovernedAiAssistantKey;
  killSwitch: boolean;
  reason: string;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'aiAssistants', params.assistantKey), {
    killSwitch: params.killSwitch,
    status: params.killSwitch ? 'paused' : 'published',
    updatedBy: params.adminUid,
    updatedAt: new Date().toISOString(),
  });
  const logId = generateSafeFirestoreId('aiaud');
  batch.set(doc(db, 'aiAuditLogs', logId), {
    id: logId,
    actorUid: params.adminUid,
    assistantKey: params.assistantKey,
    action: params.killSwitch ? 'ACTIVATE_KILL_SWITCH' : 'RELEASE_KILL_SWITCH',
    reason: params.reason.trim().slice(0, 1000) || 'Kill-switch toggle',
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function superAdminSendBroadcastNotification(params: {
  title: string;
  message: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  userId?: string | null;
  adminUid?: string;
}): Promise<void> {
  const notifId = generateSafeFirestoreId('ntf');
  const origTitle = params.title.trim().slice(0, 200);
  const origMessage = params.message.trim().slice(0, 2000);

  let finalTitle = origTitle;
  let finalMessage = origMessage;
  let targetLanguage: LanguageCode | undefined;
  let translationStatus: string | undefined;
  let translationProvider: string | undefined;
  let financialIntegrityVerified: boolean | undefined;

  if (params.userId) {
    const [langSettings, customerCtx] = await Promise.all([
      loadLanguageSettings(),
      resolveCustomerLocalizationContext(params.userId),
    ]);
    targetLanguage = customerCtx.language;
    if (langSettings.autoTranslateNotifications && targetLanguage !== 'en') {
      const [tRes, mRes] = await translateTextsServerDirect({
        texts: [origTitle, origMessage],
        targetLanguage,
        sourceLanguage: 'en',
        context: 'notification',
      });
      finalTitle = (tRes?.translatedText || origTitle).slice(0, 200);
      finalMessage = (mRes?.translatedText || origMessage).slice(0, 2000);
      translationStatus = mRes?.status || 'fallback_original';
      translationProvider = mRes?.provider || 'fallback';
      financialIntegrityVerified =
        (tRes?.financialIntegrityVerified ?? true) && (mRes?.financialIntegrityVerified ?? true);

      void writeTranslationLog({
        channel: 'notification',
        recipientUid: params.userId,
        recipientEmail: customerCtx.email || undefined,
        referenceId: notifId,
        sourceLanguage: 'en',
        targetLanguage,
        originalSubject: origTitle,
        translatedSubject: finalTitle,
        originalText: origMessage,
        translatedText: finalMessage,
        provider: translationProvider,
        status: translationStatus as 'translated' | 'skipped_same_language' | 'cached' | 'dictionary' | 'fallback_original',
        financialIntegrityVerified,
        createdBy: params.adminUid,
      });
    }
  }

  const adminAnnNotif = buildFirestoreNotificationDoc({
    userId: params.userId || null,
    isBroadcast: !params.userId,
    eventType: 'platform_announcement',
    entityId: notifId,
    title: finalTitle,
    message: finalMessage,
    originalTitle: origTitle,
    originalMessage: origMessage,
    targetLanguage: targetLanguage || null,
    translationStatus: translationStatus || null,
    translationProvider: translationProvider || null,
    financialIntegrityVerified,
    severity: params.severity,
    category: 'announcement',
    targetTier: !params.userId ? 'ALL' : undefined,
    actionTab: 'overview',
  });
  await setDoc(doc(db, 'notifications', adminAnnNotif.docId), adminAnnNotif.payload);
}

// Re-export unused types safely for TS consumers
export type { DepositRecord, CryptoNetworkCodePure, PaymentMethod };
