import {
  decodeFirestoreFields,
  fetchFirestoreDocumentRestDetailed,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  verifyVerifiedCustomerIdToken,
} from './firebaseAuthVerify';
import {
  evaluateCustomerWithdrawalAccessGate,
  GovernedInvestmentInput,
  WithdrawalAccessGateStatus,
  WithdrawalEligibilityStatus,
} from '../src/lib/withdrawalGovernance';

export interface ServerWithdrawalAccessStatusPayload {
  uid: string;
  accountStatus: 'active' | 'suspended';
  withdrawalEligibilityStatus: WithdrawalEligibilityStatus;
  gateStatus: WithdrawalAccessGateStatus;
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

class WithdrawalGateError extends Error {
  statusCode: number;
  gateStatus?: WithdrawalAccessGateStatus;
  withdrawalEligibilityStatus?: WithdrawalEligibilityStatus;

  constructor(message: string, statusCode = 403, gateStatus?: WithdrawalAccessGateStatus) {
    super(message);
    this.statusCode = statusCode;
    this.gateStatus = gateStatus;
    this.withdrawalEligibilityStatus = gateStatus;
  }
}

async function fetchCustomerInvestmentsServerRest(
  uid: string,
  idToken: string
): Promise<GovernedInvestmentInput[]> {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'investments' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'userId' },
            op: 'EQUAL',
            value: { stringValue: uid },
          },
        },
        limit: 200,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new WithdrawalGateError(
      `Unable to verify customer investments on server (HTTP ${res.status}): ${errText.slice(0, 160)}`,
      502
    );
  }

  const rows = (await res.json()) as Array<{
    document?: {
      name?: string;
      fields?: Record<string, unknown>;
    };
  }>;

  const out: GovernedInvestmentInput[] = [];
  for (const row of rows) {
    if (!row?.document?.name || !row.document.fields) continue;
    const docId = row.document.name.split('/').pop() || '';
    if (!docId) continue;
    const data = decodeFirestoreFields(
      row.document.fields as Parameters<typeof decodeFirestoreFields>[0]
    );
    const maturityRaw =
      typeof data.maturityTimestamp === 'string' && data.maturityTimestamp
        ? data.maturityTimestamp
        : typeof data.maturityAt === 'string' && data.maturityAt
          ? data.maturityAt
          : null;
    out.push({
      id: docId,
      planCode: String(data.planCode || ''),
      principalCents: Number(data.principalCents || 0),
      accruedProfitCents: Number(data.accruedProfitCents || 0),
      status: String(data.status || 'active'),
      startedAt: typeof data.startedAt === 'string' ? data.startedAt : new Date(0).toISOString(),
      maturityAt: maturityRaw,
      completedAt: typeof data.completedAt === 'string' ? data.completedAt : null,
      superAdminCompletedBy:
        typeof data.superAdminCompletedBy === 'string' ? data.superAdminCompletedBy : null,
    });
  }
  return out;
}

export async function getServerWithdrawalAccessStatus(
  idToken: string
): Promise<ServerWithdrawalAccessStatusPayload> {
  const claims = await verifyVerifiedCustomerIdToken(idToken);
  const [userRes, investments] = await Promise.all([
    fetchFirestoreDocumentRestDetailed('users', claims.uid, idToken),
    fetchCustomerInvestmentsServerRest(claims.uid, idToken),
  ]);

  if (userRes.permissionDenied) {
    throw new WithdrawalGateError('Access denied while verifying customer profile.', 403);
  }

  const userData = userRes.exists && userRes.data ? userRes.data : {};
  const accountStatus: 'active' | 'suspended' =
    userData.status === 'suspended' ? 'suspended' : 'active';
  const withdrawalAccessApproved = userData.withdrawalAccessApproved === true;
  const withdrawalAccessUpdatedAt =
    typeof userData.withdrawalAccessUpdatedAt === 'string' && userData.withdrawalAccessUpdatedAt
      ? userData.withdrawalAccessUpdatedAt
      : null;
  const withdrawalAccessUpdatedBy =
    typeof userData.withdrawalAccessUpdatedBy === 'string' && userData.withdrawalAccessUpdatedBy
      ? userData.withdrawalAccessUpdatedBy
      : null;
  const withdrawalAccessNote =
    typeof userData.withdrawalAccessNote === 'string' && userData.withdrawalAccessNote
      ? userData.withdrawalAccessNote
      : null;

  const nowMs = Date.now();
  const gate = evaluateCustomerWithdrawalAccessGate({
    investments,
    withdrawalAccessApproved,
    withdrawalApprovedAt: withdrawalAccessApproved ? withdrawalAccessUpdatedAt : null,
    withdrawalApprovedBy: withdrawalAccessApproved ? withdrawalAccessUpdatedBy : null,
    nowMs,
  });

  return {
    uid: claims.uid,
    accountStatus,
    withdrawalEligibilityStatus: gate.withdrawalEligibilityStatus,
    gateStatus: gate.gateStatus,
    canAccessWithdrawalDashboard: accountStatus === 'active' && gate.canAccessWithdrawalDashboard,
    hasAnyInvestment: gate.hasAnyInvestment,
    hasMaturedInvestment: gate.hasMaturedInvestment,
    withdrawalAccessApproved,
    withdrawalApprovedAt: gate.withdrawalApprovedAt,
    withdrawalApprovedBy: gate.withdrawalApprovedBy,
    withdrawalAccessUpdatedAt,
    withdrawalAccessUpdatedBy,
    withdrawalAccessNote,
    maturedInvestmentsCount: gate.maturedInvestments.length,
    activeUnmaturedCount: gate.activeUnmaturedInvestments.length,
    maturedInvestmentIds: gate.maturedInvestments.map((i) => i.id),
    investmentMaturityDate: gate.investmentMaturityDate,
    nextMaturityAt: gate.nextMaturityAt,
    eligibilityReason: gate.eligibilityReason,
    checkedAt: new Date(nowMs).toISOString(),
  };
}

export async function validateServerWithdrawalRequestSubmission(params: {
  idToken: string;
  eligibleInvestmentId: string;
}): Promise<ServerWithdrawalAccessStatusPayload> {
  const status = await getServerWithdrawalAccessStatus(params.idToken);

  if (status.accountStatus !== 'active') {
    throw new WithdrawalGateError(
      'Withdrawals are disabled while your account is suspended.',
      403,
      status.gateStatus
    );
  }

  if (!status.withdrawalAccessApproved && !status.hasMaturedInvestment) {
    throw new WithdrawalGateError(
      'Withdrawal access is awaiting Super Admin approval and your investment has not yet reached its scheduled maturity date.',
      403,
      'not_approved_not_matured'
    );
  }

  if (status.withdrawalAccessApproved && !status.hasMaturedInvestment) {
    const maturityHint = status.nextMaturityAt
      ? ` (${status.nextMaturityAt.slice(0, 10)})`
      : '';
    throw new WithdrawalGateError(
      `Withdrawal Access Approved — Awaiting Investment Maturity. Super Admin approval alone does not bypass maturity; please wait until your investment reaches its scheduled maturity date${maturityHint}.`,
      403,
      'approved_awaiting_maturity'
    );
  }

  if (!status.withdrawalAccessApproved && status.hasMaturedInvestment) {
    throw new WithdrawalGateError(
      'Your investment period has been completed. Your account is currently awaiting withdrawal authorization from ORBITINVEST Administration.',
      403,
      'matured_awaiting_admin_approval'
    );
  }

  const cleanInvId = String(params.eligibleInvestmentId || '').trim();
  if (!cleanInvId || !status.maturedInvestmentIds.includes(cleanInvId)) {
    throw new WithdrawalGateError(
      'Selected investment position has not reached maturity or does not belong to your account.',
      403,
      status.withdrawalAccessApproved ? 'approved_awaiting_maturity' : 'not_approved_not_matured'
    );
  }

  return status;
}
