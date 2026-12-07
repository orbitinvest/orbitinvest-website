import http from 'node:http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  OFFICIAL_USDT_CONTRACTS,
  allocateByBps,
  computeFeeCents,
  computeWithdrawalFeeQuotePure,
  isValidAddressForNetwork,
  validateCryptoTxHashFormat,
} from '../src/lib/orbitMath';
import {
  canSuperAdminCompleteInvestment,
  evaluateCustomerWithdrawalAccessGate,
  evaluateStrictWithdrawalGovernance,
} from '../src/lib/withdrawalGovernance';
import { createApiRouter } from '../server/routes';

let httpServer: http.Server;
let baseUrl = '';

async function apiJson(
  urlPath: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; body: any; rawText: string }> {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: opts.method || 'GET',
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const rawText = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = null;
  }
  return { status: res.status, body: parsed, rawText };
}

describe('ORBITINVEST Strict Withdrawal Governance, Deposit Center Math & Firebase-Backed API Suite', () => {
  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());

    await new Promise<void>((resolve) => {
      httpServer = app.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  });

  it('01. Blocks withdrawal when customer has never invested regardless of cash balance', () => {
    const res = evaluateStrictWithdrawalGovernance({
      accountStatus: 'active',
      emailVerified: true,
      availableCashCents: 500_000,
      reservedCashCents: 0,
      requestedAmountCents: 50_000,
      minWithdrawalCents: 5_000,
      maxWithdrawalCents: 50_000_000,
      dailyUsedCents: 0,
      dailyLimitCents: 10_000_000,
      monthlyUsedCents: 0,
      monthlyLimitCents: 50_000_000,
      investments: [],
      nowMs: Date.parse('2026-11-29T12:00:00Z'),
    });

    expect(res.eligible).toBe(false);
    expect(res.gateStatus).toBe('not_approved_not_matured');
    expect(res.blockCode).toBe('NEVER_INVESTED');
    expect(res.blockingMessage).toMatch(/scheduled maturity date/i);
  });

  it('02. Blocks withdrawal while investment is active and unmatured', () => {
    const res = evaluateStrictWithdrawalGovernance({
      accountStatus: 'active',
      emailVerified: true,
      availableCashCents: 500_000,
      reservedCashCents: 0,
      requestedAmountCents: 100_000,
      minWithdrawalCents: 5_000,
      maxWithdrawalCents: 50_000_000,
      dailyUsedCents: 0,
      dailyLimitCents: 10_000_000,
      monthlyUsedCents: 0,
      monthlyLimitCents: 50_000_000,
      investments: [
        {
          id: 'inv_active_1',
          planCode: 'TMS',
          principalCents: 250_000,
          accruedProfitCents: 12_500,
          status: 'active',
          startedAt: '2026-10-01T00:00:00Z',
          maturityAt: '2026-12-30T00:00:00Z',
        },
      ],
      nowMs: Date.parse('2026-11-29T12:00:00Z'),
    });

    expect(res.eligible).toBe(false);
    expect(res.blockCode).toBe('ACTIVE_INVESTMENTS_NOT_MATURED');
    expect(res.activeUnmatured).toHaveLength(1);
    expect(res.activeUnmatured[0].canSuperAdminCompleteNow).toBe(false);
  });

  it('03. Prevents Super Admin completion before maturity date and allows it at/after maturity', () => {
    const beforeMaturity = canSuperAdminCompleteInvestment(
      { status: 'active', maturityAt: '2026-12-15T00:00:00Z' },
      Date.parse('2026-11-29T12:00:00Z')
    );
    expect(beforeMaturity.allowed).toBe(false);
    expect(beforeMaturity.isMaturedByDate).toBe(false);
    expect(beforeMaturity.reason).toMatch(/prior to maturity/i);

    const atMaturity = canSuperAdminCompleteInvestment(
      { status: 'active', maturityAt: '2026-11-29T12:00:00Z' },
      Date.parse('2026-11-29T12:00:00Z')
    );
    expect(atMaturity.allowed).toBe(true);
    expect(atMaturity.isMaturedByDate).toBe(true);
  });

  it('04. Blocks withdrawal on matured investment when individual Super Admin approval is pending', () => {
    const res = evaluateStrictWithdrawalGovernance({
      accountStatus: 'active',
      emailVerified: true,
      withdrawalAccessApproved: false,
      availableCashCents: 500_000,
      reservedCashCents: 0,
      requestedAmountCents: 100_000,
      minWithdrawalCents: 5_000,
      maxWithdrawalCents: 50_000_000,
      dailyUsedCents: 0,
      dailyLimitCents: 10_000_000,
      monthlyUsedCents: 0,
      monthlyLimitCents: 50_000_000,
      investments: [
        {
          id: 'inv_matured_pending',
          planCode: 'OMP',
          principalCents: 200_000,
          accruedProfitCents: 30_000,
          status: 'matured',
          startedAt: '2026-05-01T00:00:00Z',
          maturityAt: '2026-11-01T00:00:00Z',
          superAdminCompletedBy: null,
        },
      ],
      nowMs: Date.parse('2026-11-29T12:00:00Z'),
    });

    expect(res.eligible).toBe(false);
    expect(res.gateStatus).toBe('matured_awaiting_admin_approval');
    expect(res.blockCode).toBe('WITHDRAWAL_ACCESS_NOT_APPROVED');
    expect(res.maturedAwaitingSuperAdmin).toHaveLength(1);
    expect(res.maturedAwaitingSuperAdmin[0].canSuperAdminCompleteNow).toBe(true);
  });

  it('05. Evaluates multiple investments independently, requires individual Super Admin approval, and enforces unreserved cash + limits', () => {
    const nowMs = Date.parse('2026-11-29T12:00:00Z');
    const investments = [
      {
        id: 'inv_unmatured',
        planCode: 'OMP',
        principalCents: 300_000,
        accruedProfitCents: 0,
        status: 'active',
        startedAt: '2026-10-15T00:00:00Z',
        maturityAt: '2027-04-15T00:00:00Z',
      },
      {
        id: 'inv_completed',
        planCode: 'TMS',
        principalCents: 100_000,
        accruedProfitCents: 20_000,
        status: 'completed',
        startedAt: '2026-06-01T00:00:00Z',
        maturityAt: '2026-09-01T00:00:00Z',
        completedAt: '2026-09-02T10:00:00Z',
        superAdminCompletedBy: 'super_admin_uid',
      },
    ];

    // Even with a completed investment, customer without Super Admin approval stays blocked
    const unapproved = evaluateStrictWithdrawalGovernance({
      accountStatus: 'active',
      emailVerified: true,
      withdrawalAccessApproved: false,
      availableCashCents: 150_000,
      reservedCashCents: 30_000,
      requestedAmountCents: 100_000,
      minWithdrawalCents: 5_000,
      maxWithdrawalCents: 50_000_000,
      dailyUsedCents: 0,
      dailyLimitCents: 10_000_000,
      monthlyUsedCents: 0,
      monthlyLimitCents: 50_000_000,
      investments,
      nowMs,
    });
    expect(unapproved.eligible).toBe(false);
    expect(unapproved.gateStatus).toBe('matured_awaiting_admin_approval');
    expect(unapproved.blockCode).toBe('WITHDRAWAL_ACCESS_NOT_APPROVED');

    // Once Super Admin personally enables withdrawal access for this customer, withdrawal unlocks
    const unlocked = evaluateStrictWithdrawalGovernance({
      accountStatus: 'active',
      emailVerified: true,
      withdrawalAccessApproved: true,
      availableCashCents: 150_000,
      reservedCashCents: 30_000,
      requestedAmountCents: 100_000, // <= 120_000 unreserved
      minWithdrawalCents: 5_000,
      maxWithdrawalCents: 50_000_000,
      dailyUsedCents: 0,
      dailyLimitCents: 10_000_000,
      monthlyUsedCents: 0,
      monthlyLimitCents: 50_000_000,
      investments,
      nowMs,
    });
    expect(unlocked.eligible).toBe(true);
    expect(unlocked.gateStatus).toBe('eligible');
    expect(unlocked.unreservedCashCents).toBe(120_000);
    expect(unlocked.recommendedCompletedInvestmentId).toBe('inv_completed');

    // Reserved funds block over-withdrawal
    const overReserved = evaluateStrictWithdrawalGovernance({
      accountStatus: 'active',
      emailVerified: true,
      withdrawalAccessApproved: true,
      availableCashCents: 150_000,
      reservedCashCents: 100_000,
      requestedAmountCents: 80_000, // > 50_000 unreserved
      minWithdrawalCents: 5_000,
      maxWithdrawalCents: 50_000_000,
      dailyUsedCents: 0,
      dailyLimitCents: 10_000_000,
      monthlyUsedCents: 0,
      monthlyLimitCents: 50_000_000,
      investments,
      nowMs,
    });
    expect(overReserved.eligible).toBe(false);
    expect(overReserved.blockCode).toBe('INSUFFICIENT_UNRESERVED_CASH');
  });

  it('05b. Enforces 4-state per-customer withdrawal access gate and strict customer isolation', () => {
    const nowMs = Date.parse('2026-12-01T12:00:00Z');
    const unmaturedInv = [
      {
        id: 'inv_future',
        planCode: 'TMS',
        principalCents: 100_000,
        accruedProfitCents: 0,
        status: 'active',
        startedAt: '2026-11-01T00:00:00Z',
        maturityAt: '2027-01-01T00:00:00Z',
      },
    ];
    const maturedInv = [
      {
        id: 'inv_matured',
        planCode: 'TMS',
        principalCents: 100_000,
        accruedProfitCents: 10_000,
        status: 'active',
        startedAt: '2026-08-01T00:00:00Z',
        maturityAt: '2026-11-15T00:00:00Z',
      },
    ];

    // State 1: Not approved & not yet matured
    const state1Unapproved = evaluateCustomerWithdrawalAccessGate({
      investments: unmaturedInv,
      withdrawalAccessApproved: false,
      nowMs,
    });
    expect(state1Unapproved.gateStatus).toBe('not_approved_not_matured');
    expect(state1Unapproved.canAccessWithdrawalDashboard).toBe(false);

    // State 2: Approved by Super Admin, awaiting maturity — recognizes approval while keeping submission blocked
    const state2PreApproved = evaluateCustomerWithdrawalAccessGate({
      investments: unmaturedInv,
      withdrawalAccessApproved: true,
      nowMs,
    });
    expect(state2PreApproved.gateStatus).toBe('approved_awaiting_maturity');
    expect(state2PreApproved.withdrawalAccessApproved).toBe(true);
    expect(state2PreApproved.canAccessWithdrawalDashboard).toBe(false);

    // State 3: Matured, pending Super Admin approval (Customer B)
    const state3 = evaluateCustomerWithdrawalAccessGate({
      investments: maturedInv,
      withdrawalAccessApproved: false,
      nowMs,
    });
    expect(state3.gateStatus).toBe('matured_awaiting_admin_approval');
    expect(state3.canAccessWithdrawalDashboard).toBe(false);
    expect(state3.hasMaturedInvestment).toBe(true);

    // State 4: Matured AND individually approved by Super Admin (Customer A)
    const state4 = evaluateCustomerWithdrawalAccessGate({
      investments: maturedInv,
      withdrawalAccessApproved: true,
      nowMs,
    });
    expect(state4.gateStatus).toBe('eligible');
    expect(state4.canAccessWithdrawalDashboard).toBe(true);
  });

  it('06. Withdrawal fee quote honors percentage, flat fee, Trust Premium discount, and separate_payment mode', () => {
    const deductQuote = computeWithdrawalFeeQuotePure({
      requestedAmountCents: 100_000, // $1,000.00
      serviceFeePercentBps: 200, // 2.00%
      flatFeeCents: 500, // $5.00
      minFeeCents: 0,
      maxFeeCents: 0,
      feeSettlementMode: 'deduct_from_payout',
      allowSeparateFeePayment: true,
      trustServiceFeeDiscountPercent: 25, // 200 bps -> 150 bps = $15.00 + $5.00 = $20.00
    });
    expect(deductQuote.discountedFeeBps).toBe(150);
    expect(deductQuote.percentageFeeCents).toBe(1500);
    expect(deductQuote.totalFeeCents).toBe(2000);
    expect(deductQuote.netPayoutCents).toBe(98_000);

    const separateQuote = computeWithdrawalFeeQuotePure({
      requestedAmountCents: 100_000,
      serviceFeePercentBps: 200,
      flatFeeCents: 500,
      minFeeCents: 0,
      maxFeeCents: 0,
      feeSettlementMode: 'separate_payment',
      allowSeparateFeePayment: true,
      trustServiceFeeDiscountPercent: 0,
    });
    expect(separateQuote.totalFeeCents).toBe(2500);
    expect(separateQuote.netPayoutCents).toBe(100_000);
  });

  it('07. Validates Deposit Center BTC / USDT contracts, addresses, TXID formats, and exact bps allocation math', () => {
    expect(OFFICIAL_USDT_CONTRACTS.TRC20).toBe('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t');
    expect(OFFICIAL_USDT_CONTRACTS.ERC20).toBe('0xdAC17F958D2ee523a2206206994597C13D831ec7');
    expect(OFFICIAL_USDT_CONTRACTS.BEP20).toBe('0x55d398326f99059fF775485246999027B3197955');

    expect(isValidAddressForNetwork('BTC_MAINNET', 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh')).toBe(true);
    expect(isValidAddressForNetwork('TRC20', 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE')).toBe(true);
    expect(isValidAddressForNetwork('ERC20', '0x71C7656EC7ab88b098defB751B7401B5f6d8976F')).toBe(true);
    expect(isValidAddressForNetwork('TRC20', '0x71C7656EC7ab88b098defB751B7401B5f6d8976F')).toBe(false);

    expect(validateCryptoTxHashFormat('BTC_MAINNET', 'a'.repeat(64)).validFormat).toBe(true);
    expect(validateCryptoTxHashFormat('TRC20', 'b'.repeat(64)).validFormat).toBe(true);
    expect(validateCryptoTxHashFormat('ERC20', `0x${'c'.repeat(64)}`).validFormat).toBe(true);
    expect(validateCryptoTxHashFormat('ERC20', 'c'.repeat(64)).validFormat).toBe(false);

    // Exact penny conservation for Dual Equity splits (10,000 bps)
    const split = allocateByBps(100_001, [6000, 4000]);
    expect(split[0] + split[1]).toBe(100_001);
    expect(computeFeeCents(100_000, 160)).toBe(1600);
  });

  it('08. Express API preserves Firebase stateless architecture, accurate SpaceX NASDAQ: SPCX public listing, and strict AI RBAC', async () => {
    const health = await apiJson('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.architecture).toBe('firebase_firestore_stateless_api');

    const intel = await apiJson('/api/public/intelligence');
    expect(intel.status).toBe(200);
    const serialized = JSON.stringify(intel.body);
    // SpaceX MUST be accurately represented as publicly traded on Nasdaq (NASDAQ: SPCX · Nasdaq-100, IPO June 12, 2026)
    expect(serialized).toMatch(/NASDAQ:\s*SPCX/i);
    expect(serialized).toMatch(/June 12,\s*2026/i);
    expect(serialized).not.toMatch(/Privately Held/i);
    const spacexProfile = (intel.body.profiles || []).find((c: any) => c.id === 'spacex');
    expect(spacexProfile).toBeDefined();
    expect(spacexProfile.listing_status).toBe('public');
    expect(spacexProfile.ipo_symbol).toBe('SPCX');

    // ORBIT Admin Copilot rejects unauthenticated requests cleanly
    const copilotUnauth = await apiJson('/api/ai/chat', {
      method: 'POST',
      body: { assistantKey: 'orbit_admin_copilot', message: 'Check admin ledger' },
    });
    expect([401, 403]).toContain(copilotUnauth.status);

    // Server-side withdrawal gate endpoints require a verified Firebase Bearer token
    const accessStatusUnauth = await apiJson('/api/withdrawals/access-status');
    expect([401, 403]).toContain(accessStatusUnauth.status);

    const validateReqUnauth = await apiJson('/api/withdrawals/validate-request', {
      method: 'POST',
      body: { eligibleInvestmentId: 'inv_1' },
    });
    expect([401, 403]).toContain(validateReqUnauth.status);
  });
});
