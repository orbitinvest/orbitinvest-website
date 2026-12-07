export interface GovernedInvestmentInput {
  id: string;
  planCode: string;
  planName?: string;
  principalCents: number;
  accruedProfitCents: number;
  status: string;
  startedAt: string;
  maturityAt: string | null;
  completedAt?: string | null;
  superAdminCompletedBy?: string | null;
}

export interface EvaluatedInvestmentItem extends GovernedInvestmentInput {
  isMaturedByDate: boolean;
  isSuperAdminCompleted: boolean;
  canSuperAdminCompleteNow: boolean;
}

export type WithdrawalBlockCode =
  | 'ACCOUNT_SUSPENDED'
  | 'EMAIL_UNVERIFIED'
  | 'NEVER_INVESTED'
  | 'ACTIVE_INVESTMENTS_NOT_MATURED'
  | 'APPROVED_AWAITING_MATURITY'
  | 'MATURED_AWAITING_SUPER_ADMIN_COMPLETION'
  | 'WITHDRAWAL_ACCESS_NOT_APPROVED'
  | 'INSUFFICIENT_UNRESERVED_CASH'
  | 'BELOW_MIN_WITHDRAWAL'
  | 'ABOVE_MAX_WITHDRAWAL'
  | 'DAILY_LIMIT_EXCEEDED'
  | 'MONTHLY_LIMIT_EXCEEDED';

/**
 * Single authoritative 4-state derived withdrawal eligibility status.
 * Strictly separates Super Admin approval (`users/{uid}.withdrawalAccessApproved`)
 * from investment maturity (`investments[].maturityTimestamp ?? maturityAt`).
 */
export type WithdrawalEligibilityStatus =
  | 'not_approved_not_matured'
  | 'approved_awaiting_maturity'
  | 'matured_awaiting_admin_approval'
  | 'eligible';

export type WithdrawalAccessGateStatus = WithdrawalEligibilityStatus;

export interface CustomerWithdrawalAccessGateResult {
  withdrawalEligibilityStatus: WithdrawalEligibilityStatus;
  gateStatus: WithdrawalAccessGateStatus;
  canAccessWithdrawalDashboard: boolean;
  hasAnyInvestment: boolean;
  hasMaturedInvestment: boolean;
  withdrawalAccessApproved: boolean;
  withdrawalApprovedAt: string | null;
  withdrawalApprovedBy: string | null;
  maturedInvestments: EvaluatedInvestmentItem[];
  activeUnmaturedInvestments: EvaluatedInvestmentItem[];
  investmentMaturityDate: string | null;
  nextMaturityAt: string | null;
  eligibilityReason: string;
}

export interface WithdrawalGovernanceCheck {
  key: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface WithdrawalGovernanceEvaluation {
  eligible: boolean;
  withdrawalEligibilityStatus: WithdrawalEligibilityStatus;
  gateStatus: WithdrawalAccessGateStatus;
  withdrawalAccessApproved: boolean;
  withdrawalApprovedAt: string | null;
  withdrawalApprovedBy: string | null;
  hasMaturedInvestment: boolean;
  investmentMaturityDate: string | null;
  nextMaturityAt: string | null;
  eligibilityReason: string;
  blockCode: WithdrawalBlockCode | null;
  blockingMessage: string | null;
  reasons: string[];
  checks: WithdrawalGovernanceCheck[];
  unreservedCashCents: number;
  activeUnmatured: EvaluatedInvestmentItem[];
  maturedAwaitingSuperAdmin: EvaluatedInvestmentItem[];
  eligibleCompletedInvestments: EvaluatedInvestmentItem[];
  recommendedCompletedInvestmentId: string | null;
}

export function canSuperAdminCompleteInvestment(
  inv: { status: string; maturityAt: string | null },
  nowMs: number = Date.now()
): { allowed: boolean; isMaturedByDate: boolean; reason: string | null } {
  const status = String(inv.status || '').toLowerCase();
  if (status === 'completed' || status === 'closed') {
    return {
      allowed: false,
      isMaturedByDate: true,
      reason: 'Investment plan is already marked Completed.',
    };
  }
  if (!inv.maturityAt) {
    return {
      allowed: false,
      isMaturedByDate: false,
      reason: 'Investment maturity date is not configured; cannot complete prior to maturity.',
    };
  }
  const maturityMs = Date.parse(inv.maturityAt);
  if (!Number.isFinite(maturityMs)) {
    return {
      allowed: false,
      isMaturedByDate: false,
      reason: 'Invalid maturity date; cannot complete prior to maturity.',
    };
  }
  const isMaturedByDate = nowMs >= maturityMs;
  if (!isMaturedByDate) {
    return {
      allowed: false,
      isMaturedByDate: false,
      reason: `Cannot mark Completed prior to maturity date (${inv.maturityAt.slice(0, 10)}).`,
    };
  }
  return {
    allowed: true,
    isMaturedByDate: true,
    reason: null,
  };
}

export function evaluateCustomerWithdrawalAccessGate(params: {
  investments: GovernedInvestmentInput[];
  withdrawalAccessApproved: boolean;
  withdrawalApprovedAt?: string | null;
  withdrawalApprovedBy?: string | null;
  nowMs?: number;
}): CustomerWithdrawalAccessGateResult {
  const nowMs = params.nowMs ?? Date.now();
  const withdrawalAccessApproved = params.withdrawalAccessApproved === true;
  const withdrawalApprovedAt =
    withdrawalAccessApproved && params.withdrawalApprovedAt
      ? params.withdrawalApprovedAt
      : null;
  const withdrawalApprovedBy =
    withdrawalAccessApproved && params.withdrawalApprovedBy
      ? params.withdrawalApprovedBy
      : null;

  const maturedInvestments: EvaluatedInvestmentItem[] = [];
  const activeUnmaturedInvestments: EvaluatedInvestmentItem[] = [];

  for (const inv of params.investments) {
    const status = String(inv.status || '').toLowerCase();
    const maturityMs = inv.maturityAt ? Date.parse(inv.maturityAt) : NaN;
    const isMaturedByDate = Number.isFinite(maturityMs) ? nowMs >= maturityMs : false;
    const isSuperAdminCompleted = Boolean(
      (status === 'completed' || status === 'closed') &&
        (inv.superAdminCompletedBy || inv.completedAt)
    );
    const completionCheck = canSuperAdminCompleteInvestment(
      { status: inv.status, maturityAt: inv.maturityAt },
      nowMs
    );

    const item: EvaluatedInvestmentItem = {
      ...inv,
      isMaturedByDate,
      isSuperAdminCompleted,
      canSuperAdminCompleteNow: completionCheck.allowed,
    };

    const hasMatured =
      isMaturedByDate ||
      status === 'matured' ||
      status === 'completed' ||
      status === 'closed';

    if (hasMatured) {
      maturedInvestments.push(item);
    } else {
      activeUnmaturedInvestments.push(item);
    }
  }

  const hasAnyInvestment = params.investments.length > 0;
  const hasMaturedInvestment = maturedInvestments.length > 0;

  const upcomingMaturities = activeUnmaturedInvestments
    .map((i) => i.maturityAt)
    .filter((m): m is string => Boolean(m && Number.isFinite(Date.parse(m))))
    .sort((a, b) => Date.parse(a) - Date.parse(b));

  const maturedMaturities = maturedInvestments
    .map((i) => i.maturityAt)
    .filter((m): m is string => Boolean(m && Number.isFinite(Date.parse(m))))
    .sort((a, b) => Date.parse(b) - Date.parse(a));

  const nextMaturityAt = upcomingMaturities[0] || null;
  const investmentMaturityDate = nextMaturityAt || maturedMaturities[0] || null;

  let withdrawalEligibilityStatus: WithdrawalEligibilityStatus;
  let eligibilityReason: string;

  if (withdrawalAccessApproved && hasMaturedInvestment) {
    withdrawalEligibilityStatus = 'eligible';
    eligibilityReason =
      'Eligible: Super Admin withdrawal access is approved and a qualifying investment has reached maturity.';
  } else if (withdrawalAccessApproved && !hasMaturedInvestment) {
    withdrawalEligibilityStatus = 'approved_awaiting_maturity';
    eligibilityReason = nextMaturityAt
      ? `Withdrawal Access Approved — Awaiting Investment Maturity (scheduled maturity: ${nextMaturityAt.slice(0, 10)}).`
      : hasAnyInvestment
        ? 'Withdrawal Access Approved — Awaiting Investment Maturity.'
        : 'Withdrawal Access Approved — Awaiting a qualifying matured investment before withdrawal requests can be submitted.';
  } else if (!withdrawalAccessApproved && hasMaturedInvestment) {
    withdrawalEligibilityStatus = 'matured_awaiting_admin_approval';
    eligibilityReason =
      'Investment matured, but withdrawal access is awaiting Super Admin approval.';
  } else {
    withdrawalEligibilityStatus = 'not_approved_not_matured';
    eligibilityReason = nextMaturityAt
      ? `Not eligible: awaiting Super Admin withdrawal approval and investment maturity (scheduled maturity: ${nextMaturityAt.slice(0, 10)}).`
      : 'Not eligible: awaiting Super Admin withdrawal approval and a qualifying matured investment.';
  }

  return {
    withdrawalEligibilityStatus,
    gateStatus: withdrawalEligibilityStatus,
    canAccessWithdrawalDashboard: withdrawalEligibilityStatus === 'eligible',
    hasAnyInvestment,
    hasMaturedInvestment,
    withdrawalAccessApproved,
    withdrawalApprovedAt,
    withdrawalApprovedBy,
    maturedInvestments,
    activeUnmaturedInvestments,
    investmentMaturityDate,
    nextMaturityAt,
    eligibilityReason,
  };
}

export function evaluateStrictWithdrawalGovernance(params: {
  accountStatus: 'active' | 'suspended';
  emailVerified: boolean;
  withdrawalAccessApproved?: boolean;
  withdrawalApprovedAt?: string | null;
  withdrawalApprovedBy?: string | null;
  availableCashCents: number;
  reservedCashCents: number;
  requestedAmountCents: number;
  minWithdrawalCents: number;
  maxWithdrawalCents: number;
  dailyUsedCents: number;
  dailyLimitCents: number;
  monthlyUsedCents: number;
  monthlyLimitCents: number;
  investments: GovernedInvestmentInput[];
  nowMs?: number;
}): WithdrawalGovernanceEvaluation {
  const nowMs = params.nowMs ?? Date.now();
  const withdrawalAccessApproved = params.withdrawalAccessApproved === true;
  const unreservedCashCents = Math.max(
    0,
    Math.round(params.availableCashCents) - Math.round(params.reservedCashCents)
  );

  const gate = evaluateCustomerWithdrawalAccessGate({
    investments: params.investments,
    withdrawalAccessApproved,
    withdrawalApprovedAt: params.withdrawalApprovedAt,
    withdrawalApprovedBy: params.withdrawalApprovedBy,
    nowMs,
  });

  const activeUnmatured = gate.activeUnmaturedInvestments;
  const eligibleCompletedInvestments: EvaluatedInvestmentItem[] = [];
  const maturedAwaitingSuperAdmin: EvaluatedInvestmentItem[] = [];

  for (const item of gate.maturedInvestments) {
    if (withdrawalAccessApproved) {
      eligibleCompletedInvestments.push(item);
    } else {
      maturedAwaitingSuperAdmin.push(item);
    }
  }

  const checks: WithdrawalGovernanceCheck[] = [];
  const reasons: string[] = [];
  let blockCode: WithdrawalBlockCode | null = null;
  let blockingMessage: string | null = null;

  const recordBlock = (code: WithdrawalBlockCode, msg: string) => {
    reasons.push(msg);
    if (!blockCode) {
      blockCode = code;
      blockingMessage = msg;
    }
  };

  // 1. Account active
  const accountActive = params.accountStatus === 'active';
  checks.push({
    key: 'account_active',
    label: 'Account Standing',
    passed: accountActive,
    detail: accountActive ? 'Account is active and in good standing.' : 'Account is suspended.',
  });
  if (!accountActive) {
    recordBlock('ACCOUNT_SUSPENDED', 'Withdrawals are disabled while your account is suspended.');
  }

  // 2. Email verified
  checks.push({
    key: 'email_verified',
    label: 'Email Verification',
    passed: params.emailVerified,
    detail: params.emailVerified
      ? 'Account email is verified.'
      : 'Verify your account email address before requesting a withdrawal.',
  });
  if (!params.emailVerified) {
    recordBlock('EMAIL_UNVERIFIED', 'Please verify your email address before requesting a withdrawal.');
  }

  // 3. Investment Maturity Check (evaluated independently of Super Admin approval)
  let maturityDetail = '';
  if (!gate.hasAnyInvestment) {
    maturityDetail = 'No qualifying matured investment is recorded on your account yet.';
    recordBlock(
      withdrawalAccessApproved ? 'APPROVED_AWAITING_MATURITY' : 'NEVER_INVESTED',
      withdrawalAccessApproved
        ? 'Withdrawal Access Approved — Awaiting Investment Maturity. A qualifying investment must reach its scheduled maturity date before you can submit a withdrawal request.'
        : 'Your investment has not yet reached its scheduled maturity date, and withdrawal access requires Super Admin approval.'
    );
  } else if (!gate.hasMaturedInvestment) {
    const maturitySuffix = gate.nextMaturityAt
      ? ` Next scheduled maturity: ${gate.nextMaturityAt.slice(0, 10)}.`
      : '';
    maturityDetail = `${activeUnmatured.length} active investment plan(s) have not yet reached maturity.${maturitySuffix}`;
    recordBlock(
      withdrawalAccessApproved ? 'APPROVED_AWAITING_MATURITY' : 'ACTIVE_INVESTMENTS_NOT_MATURED',
      withdrawalAccessApproved
        ? `Withdrawal Access Approved — Awaiting Investment Maturity. ORBITINVEST Administration has approved your withdrawal access, but you must wait until your investment reaches its scheduled maturity date${gate.nextMaturityAt ? ` (${gate.nextMaturityAt.slice(0, 10)})` : ''} before submitting a withdrawal request.`
        : `Your investment has not yet reached its scheduled maturity date${gate.nextMaturityAt ? ` (${gate.nextMaturityAt.slice(0, 10)})` : ''}, and withdrawal access is awaiting Super Admin approval.`
    );
  } else {
    maturityDetail = `${gate.maturedInvestments.length} investment plan(s) have completed their maturity period.`;
  }
  checks.push({
    key: 'investment_matured',
    label: 'Investment Maturity Period',
    passed: gate.hasMaturedInvestment,
    detail: maturityDetail,
  });

  // 4. Individual Super Admin Withdrawal Authorization (evaluated independently of maturity)
  checks.push({
    key: 'super_admin_withdrawal_approval',
    label: 'ORBITINVEST Super Admin Withdrawal Approval',
    passed: withdrawalAccessApproved,
    detail: withdrawalAccessApproved
      ? 'Withdrawal access has been approved by ORBITINVEST Administration.'
      : 'Your account is currently awaiting withdrawal authorization from ORBITINVEST Administration.',
  });
  if (!withdrawalAccessApproved) {
    recordBlock(
      'WITHDRAWAL_ACCESS_NOT_APPROVED',
      gate.hasMaturedInvestment
        ? 'Your investment period has been completed. Your account is currently awaiting withdrawal authorization from ORBITINVEST Administration.'
        : 'Withdrawal access is awaiting Super Admin approval, and your investment has not yet reached its scheduled maturity date.'
    );
  }

  // 5. Unreserved withdrawable cash check
  const reqCents = Math.max(0, Math.round(params.requestedAmountCents));
  const hasCash = reqCents > 0 ? reqCents <= unreservedCashCents : unreservedCashCents > 0;
  checks.push({
    key: 'unreserved_cash',
    label: 'Unreserved Withdrawable Cash',
    passed: hasCash,
    detail: `Available unreserved cash: $${(unreservedCashCents / 100).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}.`,
  });
  if (reqCents > 0 && reqCents > unreservedCashCents) {
    recordBlock(
      'INSUFFICIENT_UNRESERVED_CASH',
      'Requested withdrawal exceeds your unreserved withdrawable cash balance.'
    );
  }

  // 6. Min / Max / Daily / Monthly limits (when an amount is entered)
  const minOk = reqCents === 0 || reqCents >= params.minWithdrawalCents;
  const maxOk = reqCents === 0 || reqCents <= params.maxWithdrawalCents;
  checks.push({
    key: 'per_tx_limits',
    label: 'Per-Transaction Limits',
    passed: minOk && maxOk,
    detail: `Min $${(params.minWithdrawalCents / 100).toFixed(2)} · Max $${(
      params.maxWithdrawalCents / 100
    ).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
  });
  if (reqCents > 0 && reqCents < params.minWithdrawalCents) {
    recordBlock(
      'BELOW_MIN_WITHDRAWAL',
      `Minimum withdrawal amount is $${(params.minWithdrawalCents / 100).toFixed(2)}.`
    );
  }
  if (reqCents > 0 && reqCents > params.maxWithdrawalCents) {
    recordBlock(
      'ABOVE_MAX_WITHDRAWAL',
      `Maximum single withdrawal is $${(params.maxWithdrawalCents / 100).toFixed(2)}.`
    );
  }

  const dailyOk = reqCents === 0 || params.dailyUsedCents + reqCents <= params.dailyLimitCents;
  const monthlyOk = reqCents === 0 || params.monthlyUsedCents + reqCents <= params.monthlyLimitCents;
  checks.push({
    key: 'periodic_limits',
    label: 'Daily & Monthly Volume Limits',
    passed: dailyOk && monthlyOk,
    detail: `Daily remaining $${(
      Math.max(0, params.dailyLimitCents - params.dailyUsedCents) / 100
    ).toLocaleString('en-US', { minimumFractionDigits: 2 })} · Monthly remaining $${(
      Math.max(0, params.monthlyLimitCents - params.monthlyUsedCents) / 100
    ).toLocaleString('en-US', { minimumFractionDigits: 2 })}.`,
  });
  if (!dailyOk) {
    recordBlock('DAILY_LIMIT_EXCEEDED', 'Requested withdrawal exceeds your remaining daily withdrawal limit.');
  }
  if (!monthlyOk) {
    recordBlock('MONTHLY_LIMIT_EXCEEDED', 'Requested withdrawal exceeds your remaining monthly withdrawal limit.');
  }

  return {
    eligible: reasons.length === 0,
    withdrawalEligibilityStatus: gate.withdrawalEligibilityStatus,
    gateStatus: gate.gateStatus,
    withdrawalAccessApproved,
    withdrawalApprovedAt: gate.withdrawalApprovedAt,
    withdrawalApprovedBy: gate.withdrawalApprovedBy,
    hasMaturedInvestment: gate.hasMaturedInvestment,
    investmentMaturityDate: gate.investmentMaturityDate,
    nextMaturityAt: gate.nextMaturityAt,
    eligibilityReason: gate.eligibilityReason,
    blockCode,
    blockingMessage,
    reasons,
    checks,
    unreservedCashCents,
    activeUnmatured,
    maturedAwaitingSuperAdmin,
    eligibleCompletedInvestments,
    recommendedCompletedInvestmentId: eligibleCompletedInvestments[0]?.id || null,
  };
}
