import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  allocateByBps,
  computeFeeCents,
  computeSharesMicroFromCents,
  computeValueCentsFromShares,
} from './src/lib/orbitMath';

const PROJECT_ID = 'pelagic-topic-q01dl';
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');

let testEnv: RulesTestEnvironment;

function verifiedCustomer(uid: string, email: string) {
  return testEnv.authenticatedContext(uid, {
    email,
    email_verified: true,
  });
}

function unverifiedCustomer(uid: string, email: string) {
  return testEnv.authenticatedContext(uid, {
    email,
    email_verified: false,
  });
}

function claimAdmin(uid: string, email: string, emailVerified = true, superAdmin = true) {
  return testEnv.authenticatedContext(uid, {
    email,
    email_verified: emailVerified,
    admin: true,
    ...(superAdmin ? { super_admin: true } : {}),
  });
}

function allowlistAdmin(uid: string, email: string, emailVerified = true) {
  return testEnv.authenticatedContext(uid, {
    email,
    email_verified: emailVerified,
  });
}

beforeAll(async () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = '2026-11-27T10:00:00.000Z';

    // Seed initial Super-Administrator allowlist record (no passwords, keys, or TOTP secrets)
    await setDoc(doc(db, 'admins/super_admin_1'), {
      uid: 'super_admin_1',
      email: 'super-admin@orbitinvest.example',
      role: 'super_admin',
      totpEnabled: true,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    // Seed a revoked admin record to verify revocation enforcement
    await setDoc(doc(db, 'admins/admin_revoked_1'), {
      uid: 'admin_revoked_1',
      email: 'revoked-admin@orbitinvest.example',
      role: 'admin',
      totpEnabled: true,
      status: 'revoked',
      createdAt: now,
      updatedAt: now,
    });

    // Seed enabled bank_transfer and disabled bitcoin payment methods
    await setDoc(doc(db, 'paymentMethods/bank_transfer'), {
      id: 'bank_transfer',
      name: 'Institutional Bank Wire / ACH Transfer',
      isEnabled: true,
      bankName: 'Meridian Commercial Custody Bank',
      accountHolder: 'ORBITINVEST Client Escrow Clearing',
      accountNumber: 'US89-0210-0002-1940-8831',
      accountCurrency: 'USD',
      instructions: 'Quote investor email in wire memo.',
      updatedAt: now,
    });

    await setDoc(doc(db, 'paymentMethods/bitcoin'), {
      id: 'bitcoin',
      name: 'Bitcoin Custody Settlement',
      isEnabled: false,
      instructions: 'Disabled until enabled by administrator.',
      updatedAt: now,
    });

    // Seed active investment plans
    await setDoc(doc(db, 'investmentPlans/TMS'), {
      code: 'TMS',
      name: 'Tesla Equity Mandate',
      subtitle: 'Public Equity · NASDAQ: TSLA',
      categoryGroup: 'tesla',
      sortOrder: 1,
      description: 'Tesla mandate',
      objective: 'Long-term EV & energy equity exposure',
      explanation: 'Evaluated using SEC filings',
      minAmountCents: 50000,
      maxAmountCents: 25000000,
      durationDays: 90,
      durationLabel: '90 Days Cycle',
      feeBps: 150,
      riskLevel: 'High',
      riskDisclosure: 'Public equity fluctuations apply',
      termsSummary: 'Admin-verified deposit settlement',
      isActive: true,
      updatedAt: now,
    });

    await setDoc(doc(db, 'investmentPlans/CMBX'), {
      code: 'CMBX',
      name: 'Combined Tesla + SpaceX Dual Equity Mandate',
      subtitle: 'NASDAQ: TSLA + Private SpaceX',
      categoryGroup: 'combined',
      sortOrder: 3,
      description: 'Dual equity mandate',
      objective: 'Simultaneous TSLA and SpaceX exposure',
      explanation: 'Basis-point exact allocation',
      minAmountCents: 100000,
      maxAmountCents: 100000000,
      durationDays: 180,
      durationLabel: '180 Days · Dual Equity',
      feeBps: 160,
      riskLevel: 'High',
      riskDisclosure: 'Dual-equity concentration risk',
      termsSummary: '1.6% fee',
      isActive: true,
      updatedAt: now,
    });

    // Seed users A (active), B (active), C (suspended)
    await setDoc(doc(db, 'users/uid_A'), {
      uid: 'uid_A',
      fullName: 'Alice Mercer',
      email: 'alice@example.com',
      phone: '+14155550101',
      emailVerified: true,
      status: 'active',
      preferredLanguage: 'en',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'users/uid_B'), {
      uid: 'uid_B',
      fullName: 'Bob Vance',
      email: 'bob@example.com',
      phone: '+14155550102',
      emailVerified: true,
      status: 'active',
      preferredLanguage: 'en',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'users/uid_suspended'), {
      uid: 'uid_suspended',
      fullName: 'Suspended Account',
      email: 'suspended@example.com',
      phone: '+14155550103',
      emailVerified: true,
      status: 'suspended',
      preferredLanguage: 'en',
      createdAt: now,
      updatedAt: now,
    });

    // Seed authoritative cash account for uid_A ($2,500.00 = 250000 cents)
    await setDoc(doc(db, 'customerCashAccounts/uid_A'), {
      userId: 'uid_A',
      availableCents: 250000,
      reservedCents: 0,
      totalDepositedCents: 250000,
      totalWithdrawnCents: 0,
      totalFeesCents: 0,
      realizedPnlCents: 0,
      updatedAt: now,
    });

    // Seed pending orders and deposits for uid_A
    await setDoc(doc(db, 'orderRequests/ord_existing_A'), {
      id: 'ord_existing_A',
      userId: 'uid_A',
      orderKind: 'single',
      planCode: 'TMS',
      companyId: 'tesla',
      requestedAmountCents: 100000,
      teslaBps: 10000,
      spacexBps: 0,
      cashReserveBps: 0,
      status: 'pending_execution',
      idempotencyKey: 'idem_ord_existing_A_001',
      createdAt: now,
    });

    await setDoc(doc(db, 'orderRequests/ord_combined_A'), {
      id: 'ord_combined_A',
      userId: 'uid_A',
      orderKind: 'combined',
      planCode: 'CMBX',
      companyId: 'dual',
      presetCode: 'CUSTOM',
      portfolioName: 'Alice Dual Portfolio',
      requestedAmountCents: 100001, // $1,000.01 (odd penny split test)
      teslaBps: 6000,
      spacexBps: 4000,
      cashReserveBps: 0,
      status: 'pending_execution',
      idempotencyKey: 'idem_ord_combined_A_001',
      createdAt: now,
    });

    await setDoc(doc(db, 'deposits/dep_rejected_A'), {
      id: 'dep_rejected_A',
      userId: 'uid_A',
      customerEmail: 'alice@example.com',
      planCode: 'TMS',
      amountCents: 100000,
      feeCents: 0,
      paymentMethod: 'bank_transfer',
      transactionRef: 'WIRE-REJ-001',
      receiptId: 'rec_rejected_A',
      receiptOriginalName: 'wire.png',
      receiptMime: 'image/png',
      status: 'REJECTED',
      reconciliationStatus: 'rejected',
      rejectionReason: 'Unmatched wire reference',
      createdAt: now,
      reviewedAt: now,
    });

    await setDoc(doc(db, 'deposits/dep_pending_A'), {
      id: 'dep_pending_A',
      userId: 'uid_A',
      customerEmail: 'alice@example.com',
      planCode: 'TMS',
      amountCents: 150000,
      feeCents: 0,
      paymentMethod: 'bank_transfer',
      transactionRef: 'WIRE-PEND-001',
      receiptId: 'rec_pending_A',
      receiptOriginalName: 'wire.png',
      receiptMime: 'image/png',
      status: 'PENDING',
      reconciliationStatus: 'pending_verification',
      createdAt: now,
    });
  });
});

describe('1. FIRESTORE EMULATOR — Dirty Dozen Adversarial Security Tests', () => {
  it('DD-01: Identity Spoofing (Deposit Forgery) — uid_A cannot create deposit for uid_B', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    const batch = writeBatch(dbA);
    batch.set(doc(dbA, 'depositReceipts/rec_spoof_1'), {
      receiptId: 'rec_spoof_1',
      depositId: 'dep_spoof_1',
      userId: 'uid_B',
      originalName: 'receipt.png',
      mimeType: 'image/png',
      sizeBytes: 1024,
      dataBase64: 'AAAA',
      createdAt: serverTimestamp(),
    });
    batch.set(doc(dbA, 'deposits/dep_spoof_1'), {
      id: 'dep_spoof_1',
      userId: 'uid_B',
      planCode: 'TMS',
      amountCents: 100000,
      feeCents: 0,
      paymentMethod: 'bank_transfer',
      transactionRef: 'WIRE-SPOOF-1',
      receiptId: 'rec_spoof_1',
      receiptOriginalName: 'receipt.png',
      receiptMime: 'image/png',
      status: 'PENDING',
      reconciliationStatus: 'pending_verification',
      createdAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
  });

  it('DD-02: Direct Balance Tampering — uid_A cannot modify customerCashAccounts/uid_A', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    await assertFails(
      updateDoc(doc(dbA, 'customerCashAccounts/uid_A'), {
        availableCents: 99999999,
      })
    );
  });

  it('DD-03: State Shortcutting (Self-Approved Deposit) — uid_A cannot submit APPROVED deposit', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    const batch = writeBatch(dbA);
    batch.set(doc(dbA, 'depositReceipts/rec_self_app'), {
      receiptId: 'rec_self_app',
      depositId: 'dep_self_app',
      userId: 'uid_A',
      originalName: 'receipt.png',
      mimeType: 'image/png',
      sizeBytes: 1024,
      dataBase64: 'AAAA',
      createdAt: serverTimestamp(),
    });
    batch.set(doc(dbA, 'deposits/dep_self_app'), {
      id: 'dep_self_app',
      userId: 'uid_A',
      planCode: 'TMS',
      amountCents: 100000,
      feeCents: 0,
      paymentMethod: 'bank_transfer',
      transactionRef: 'WIRE-SELF-APP',
      receiptId: 'rec_self_app',
      receiptOriginalName: 'receipt.png',
      receiptMime: 'image/png',
      status: 'APPROVED',
      reconciliationStatus: 'reconciled',
      createdAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
  });

  it('DD-04: Pending Order Self-Execution — uid_A cannot transition orderRequest to executed', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    await assertFails(
      updateDoc(doc(dbA, 'orderRequests/ord_existing_A'), {
        status: 'executed',
      })
    );
  });

  it('DD-05: Shadow / Ghost Field Injection — uid_A cannot inject role/status on users/uid_A', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    await assertFails(
      updateDoc(doc(dbA, 'users/uid_A'), {
        fullName: 'Alice Mercer',
        role: 'admin',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(dbA, 'users/uid_A'), {
        status: 'suspended',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('DD-06: Privilege Escalation (/admins collection) — uid_A cannot grant self admin role', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    await assertFails(
      setDoc(doc(dbA, 'admins/uid_A'), {
        uid: 'uid_A',
        email: 'alice@example.com',
        role: 'super_admin',
        totpEnabled: false,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('DD-07: Unverified Email Spoofing — email_verified=false cannot create profile or orders', async () => {
    const dbUnverified = unverifiedCustomer('uid_new', 'unverified@example.com').firestore();
    await assertFails(
      setDoc(doc(dbUnverified, 'users/uid_new'), {
        uid: 'uid_new',
        fullName: 'Unverified User',
        email: 'unverified@example.com',
        phone: '+14155550199',
        emailVerified: true,
        status: 'active',
        preferredLanguage: 'en',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(dbUnverified, 'orderRequests/ord_unverified'), {
        id: 'ord_unverified',
        userId: 'uid_new',
        orderKind: 'single',
        planCode: 'TMS',
        companyId: 'tesla',
        requestedAmountCents: 100000,
        teslaBps: 10000,
        spacexBps: 0,
        cashReserveBps: 0,
        status: 'pending_execution',
        idempotencyKey: 'idem_unverified_1234',
        createdAt: serverTimestamp(),
      })
    );
  });

  it('DD-08: Cross-User PII Read & List Scraping — uid_A cannot read uid_B or list all deposits', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    await assertFails(getDoc(doc(dbA, 'users/uid_B')));
    await assertFails(getDocs(collection(dbA, 'deposits')));
  });

  it('DD-09: Receipt Oversize / MIME Poisoning — oversized >750KB base64 and text/html XSS rejected', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    const bigPayload = 'A'.repeat(750001);
    const batch1 = writeBatch(dbA);
    batch1.set(doc(dbA, 'depositReceipts/rec_oversize'), {
      receiptId: 'rec_oversize',
      depositId: 'dep_oversize',
      userId: 'uid_A',
      originalName: 'big.png',
      mimeType: 'image/png',
      sizeBytes: 600000,
      dataBase64: bigPayload,
      createdAt: serverTimestamp(),
    });
    batch1.set(doc(dbA, 'deposits/dep_oversize'), {
      id: 'dep_oversize',
      userId: 'uid_A',
      planCode: 'TMS',
      amountCents: 100000,
      feeCents: 0,
      paymentMethod: 'bank_transfer',
      transactionRef: 'WIRE-BIG',
      receiptId: 'rec_oversize',
      receiptOriginalName: 'big.png',
      receiptMime: 'image/png',
      status: 'PENDING',
      reconciliationStatus: 'pending_verification',
      createdAt: serverTimestamp(),
    });
    await assertFails(batch1.commit());

    const batch2 = writeBatch(dbA);
    batch2.set(doc(dbA, 'depositReceipts/rec_xss'), {
      receiptId: 'rec_xss',
      depositId: 'dep_xss',
      userId: 'uid_A',
      originalName: 'evil.html',
      mimeType: 'text/html',
      sizeBytes: 120,
      dataBase64: 'PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      createdAt: serverTimestamp(),
    });
    batch2.set(doc(dbA, 'deposits/dep_xss'), {
      id: 'dep_xss',
      userId: 'uid_A',
      planCode: 'TMS',
      amountCents: 100000,
      feeCents: 0,
      paymentMethod: 'bank_transfer',
      transactionRef: 'WIRE-XSS',
      receiptId: 'rec_xss',
      receiptOriginalName: 'evil.html',
      receiptMime: 'text/html',
      status: 'PENDING',
      reconciliationStatus: 'pending_verification',
      createdAt: serverTimestamp(),
    });
    await assertFails(batch2.commit());
  });

  it('DD-10: ID Poisoning — >128 char IDs and spaces rejected', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    const longId = 'a'.repeat(129);
    await assertFails(
      setDoc(doc(dbA, `orderRequests/${longId}`), {
        id: longId,
        userId: 'uid_A',
        orderKind: 'single',
        planCode: 'TMS',
        companyId: 'tesla',
        requestedAmountCents: 100000,
        teslaBps: 10000,
        spacexBps: 0,
        cashReserveBps: 0,
        status: 'pending_execution',
        idempotencyKey: 'idem_long_id_0001',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(dbA, 'orderRequests/bad id spaces'), {
        id: 'bad id spaces',
        userId: 'uid_A',
        orderKind: 'single',
        planCode: 'TMS',
        companyId: 'tesla',
        requestedAmountCents: 100000,
        teslaBps: 10000,
        spacexBps: 0,
        cashReserveBps: 0,
        status: 'pending_execution',
        idempotencyKey: 'idem_bad_id_0001',
        createdAt: serverTimestamp(),
      })
    );
  });

  it('DD-11: Terminal State Mutation by Customer — uid_A cannot mutate or delete REJECTED deposit', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    await assertFails(
      updateDoc(doc(dbA, 'deposits/dep_rejected_A'), {
        status: 'PENDING',
        reconciliationStatus: 'pending_verification',
      })
    );
    await assertFails(deleteDoc(doc(dbA, 'deposits/dep_rejected_A')));
  });

  it('DD-12: Client Timestamp Forgery — uid_A cannot backdate orderRequest createdAt', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    await assertFails(
      setDoc(doc(dbA, 'orderRequests/ord_backdated'), {
        id: 'ord_backdated',
        userId: 'uid_A',
        orderKind: 'single',
        planCode: 'TMS',
        companyId: 'tesla',
        requestedAmountCents: 100000,
        teslaBps: 10000,
        spacexBps: 0,
        cashReserveBps: 0,
        status: 'pending_execution',
        idempotencyKey: 'idem_backdated_0001',
        createdAt: '2020-01-01T00:00:00Z',
      })
    );
  });
});

describe('2. ADMINISTRATOR INITIALIZATION & PRIVILEGE ISOLATION', () => {
  it('ADM-01: Super-Admin allowlist record stores zero passwords, private keys, or TOTP secrets and enforces verified identity', async () => {
    const dbSuper = allowlistAdmin('super_admin_1', 'super-admin@orbitinvest.example', true).firestore();
    // Reject writing secret fields into /admins
    await assertFails(
      setDoc(doc(dbSuper, 'admins/admin_secret_test'), {
        uid: 'admin_secret_test',
        email: 'bad-secret@orbitinvest.example',
        role: 'admin',
        totpEnabled: true,
        totpSecret: 'JBSWY3DPEHPK3PXP',
        status: 'active',
        createdAt: '2026-11-27T10:05:00.000Z',
        updatedAt: '2026-11-27T10:05:00.000Z',
      })
    );

    // Super-admin CAN onboard a verified secondary admin cleanly without secrets
    await assertSucceeds(
      setDoc(doc(dbSuper, 'admins/admin_desk_2'), {
        uid: 'admin_desk_2',
        email: 'desk2@orbitinvest.example',
        role: 'admin',
        totpEnabled: true,
        status: 'active',
        createdAt: '2026-11-27T10:05:00.000Z',
        updatedAt: '2026-11-27T10:05:00.000Z',
      })
    );

    // Super-admin cannot delete own /admins/super_admin_1 record (anti-lockout)
    await assertFails(deleteDoc(doc(dbSuper, 'admins/super_admin_1')));
  });

  it('ADM-02: Unverified admin token and revoked admin record are both denied admin writes', async () => {
    const dbUnverifiedAdmin = allowlistAdmin(
      'super_admin_1',
      'super-admin@orbitinvest.example',
      false
    ).firestore();
    await assertFails(
      updateDoc(doc(dbUnverifiedAdmin, 'paymentMethods/bitcoin'), {
        isEnabled: true,
        updatedAt: '2026-11-27T10:06:00.000Z',
      })
    );

    const dbRevoked = allowlistAdmin('admin_revoked_1', 'revoked-admin@orbitinvest.example', true).firestore();
    await assertFails(
      updateDoc(doc(dbRevoked, 'paymentMethods/bitcoin'), {
        isEnabled: true,
        updatedAt: '2026-11-27T10:06:00.000Z',
      })
    );
  });

  it('ADM-03: Ordinary customer cannot grant themselves admin via /admins or custom-like user fields or read systemConfig', async () => {
    const dbCustomer = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    await assertFails(
      setDoc(doc(dbCustomer, 'admins/uid_A'), {
        uid: 'uid_A',
        email: 'alice@example.com',
        role: 'admin',
        totpEnabled: false,
        status: 'active',
        createdAt: '2026-11-27T10:07:00.000Z',
        updatedAt: '2026-11-27T10:07:00.000Z',
      })
    );
    await assertFails(
      updateDoc(doc(dbCustomer, 'admins/super_admin_1'), {
        status: 'revoked',
      })
    );
    await assertFails(getDoc(doc(dbCustomer, 'systemConfig/adminSettings')));
  });

  it('ADM-04: Verified custom-claim Admin (admin: true) can manage platform settings and payment methods', async () => {
    // Ordinary non-super admin claim is denied Super Admin-only paymentMethods mutation
    const dbRegularClaimAdmin = claimAdmin('claim_admin_reg', 'reg@orbitinvest.example', true, false).firestore();
    await assertFails(
      updateDoc(doc(dbRegularClaimAdmin, 'paymentMethods/bitcoin'), {
        isEnabled: true,
        instructions: 'Unauthorized regular admin edit.',
        updatedAt: '2026-11-27T10:08:00.000Z',
      })
    );

    const dbClaimAdmin = claimAdmin('claim_admin_1', 'claim@orbitinvest.example', true, true).firestore();
    await assertSucceeds(
      updateDoc(doc(dbClaimAdmin, 'paymentMethods/bitcoin'), {
        isEnabled: true,
        instructions: 'Send BTC to custody vault address.',
        updatedAt: '2026-11-27T10:08:00.000Z',
      })
    );
  });
});

describe('3. FINANCIAL INTEGRITY — Atomic Transactions, Concurrency, Idempotency & Penny/Micro-Share Math', () => {
  it('FIN-01: Concurrent deposit approvals credit cash balance strictly once (no double-credit)', async () => {
    const dbAdmin = allowlistAdmin('super_admin_1', 'super-admin@orbitinvest.example').firestore();

    async function tryApproveDeposit(txTag: string) {
      return runTransaction(dbAdmin, async (tx) => {
        const depRef = doc(dbAdmin, 'deposits/dep_pending_A');
        const cashRef = doc(dbAdmin, 'customerCashAccounts/uid_A');
        const idemRef = doc(dbAdmin, 'idempotencyRecords/idem_approve_dep_pending_A');

        const [depSnap, cashSnap, idemSnap] = await Promise.all([
          tx.get(depRef),
          tx.get(cashRef),
          tx.get(idemRef),
        ]);

        if (idemSnap.exists() || depSnap.data()?.status !== 'PENDING') {
          return { outcome: 'already_processed', txTag };
        }

        const amountCents = depSnap.data()!.amountCents as number;
        const cash = cashSnap.data()!;
        const now = '2026-11-27T10:10:00.000Z';

        tx.update(depRef, {
          status: 'APPROVED',
          reconciliationStatus: 'reconciled',
          reviewedAt: now,
        });
        tx.update(cashRef, {
          availableCents: (cash.availableCents as number) + amountCents,
          totalDepositedCents: (cash.totalDepositedCents as number) + amountCents,
          updatedAt: now,
        });
        tx.set(doc(dbAdmin, 'transactions/tx_dep_pending_A'), {
          id: 'tx_dep_pending_A',
          userId: 'uid_A',
          type: 'deposit',
          planCode: 'TMS',
          amountCents,
          feeCents: 0,
          direction: 'credit',
          status: 'completed',
          reconciliationStatus: 'reconciled',
          reference: 'WIRE-PEND-001',
          idempotencyKey: 'idem_approve_dep_pending_A',
          description: 'Verified bank deposit',
          createdAt: now,
        });
        tx.set(idemRef, {
          idempotencyKey: 'idem_approve_dep_pending_A',
          scope: 'approve_deposit',
          userId: 'uid_A',
          resultSummary: { depositId: 'dep_pending_A', amountCents },
          createdAt: now,
        });
        return { outcome: 'approved', txTag };
      });
    }

    const settled = await Promise.allSettled([
      tryApproveDeposit('worker_1'),
      tryApproveDeposit('worker_2'),
    ]);

    const approvedCount = settled.filter(
      (r) => r.status === 'fulfilled' && r.value.outcome === 'approved'
    ).length;
    expect(approvedCount).toBe(1);

    // Cash balance must be 250000 + 150000 = 400000 (never 550000)
    const cashAfter = await getDoc(doc(dbAdmin, 'customerCashAccounts/uid_A'));
    expect(cashAfter.data()?.availableCents).toBe(400000);
    expect(cashAfter.data()?.totalDepositedCents).toBe(400000);
  });

  it('FIN-02: Atomic order execution with integer-cent Hamilton allocation, micro-shares & duplicate idempotency protection', async () => {
    const dbAdmin = allowlistAdmin('super_admin_1', 'super-admin@orbitinvest.example').firestore();

    async function executeCombinedOrderAtomic() {
      return runTransaction(dbAdmin, async (tx) => {
        const ordRef = doc(dbAdmin, 'orderRequests/ord_combined_A');
        const cashRef = doc(dbAdmin, 'customerCashAccounts/uid_A');
        const planRef = doc(dbAdmin, 'investmentPlans/CMBX');
        const idemRef = doc(dbAdmin, 'idempotencyRecords/idem_exec_ord_combined_A');

        const [ordSnap, cashSnap, planSnap, idemSnap] = await Promise.all([
          tx.get(ordRef),
          tx.get(cashRef),
          tx.get(planRef),
          tx.get(idemRef),
        ]);

        if (idemSnap.exists() || ordSnap.data()?.status !== 'pending_execution') {
          return { outcome: 'idempotent_replay' };
        }

        const ord = ordSnap.data()!;
        const cash = cashSnap.data()!;
        const plan = planSnap.data()!;

        const grossCents = ord.requestedAmountCents as number; // 100001 ($1,000.01)
        const feeCents = computeFeeCents(grossCents, plan.feeBps as number); // 1.6% of 100001 = 1600 cents
        const netCents = grossCents - feeCents; // 98401 cents
        const [teslaCents, spacexCents] = allocateByBps(netCents, [
          ord.teslaBps as number, // 6000 bps
          ord.spacexBps as number, // 4000 bps
        ]);

        expect(teslaCents + spacexCents).toBe(netCents); // exact penny conservation
        expect(grossCents).toBe(feeCents + teslaCents + spacexCents);

        const tslaPriceCents = 34567; // $345.67
        const spcxPriceCents = 13500; // $135.00
        const tslaSharesMicro = computeSharesMicroFromCents(teslaCents, tslaPriceCents);
        const spcxSharesMicro = computeSharesMicroFromCents(spacexCents, spcxPriceCents);

        // Notional value of truncated micro-shares cannot exceed allocated sleeve cents
        expect(computeValueCentsFromShares(tslaSharesMicro, tslaPriceCents)).toBeLessThanOrEqual(
          teslaCents + 1
        );
        expect(computeValueCentsFromShares(spcxSharesMicro, spcxPriceCents)).toBeLessThanOrEqual(
          spacexCents + 1
        );

        const now = '2026-11-27T10:12:00.000Z';
        const avail = cash.availableCents as number;
        if (avail < grossCents) throw new Error('Insufficient cash');

        tx.update(ordRef, { status: 'executed', reviewedAt: now });
        tx.update(cashRef, {
          availableCents: avail - grossCents,
          totalFeesCents: (cash.totalFeesCents as number) + feeCents,
          updatedAt: now,
        });
        tx.set(doc(dbAdmin, 'combinedPortfolios/cp_A_1'), {
          id: 'cp_A_1',
          userId: 'uid_A',
          customerEmail: 'alice@example.com',
          planCode: 'CMBX',
          presetCode: 'CUSTOM',
          portfolioName: 'Alice Dual Portfolio',
          teslaBps: 6000,
          spacexBps: 4000,
          totalInvestedCents: grossCents,
          feeCents,
          netAllocatedCents: netCents,
          teslaAllocatedCents: teslaCents,
          spacexAllocatedCents: spacexCents,
          teslaSharesMicro: tslaSharesMicro,
          spacexSharesMicro: spcxSharesMicro,
          teslaAvgPriceCents: tslaPriceCents,
          spacexAvgPriceCents: spcxPriceCents,
          realizedPnlCents: 0,
          reconciliationStatus: 'reconciled',
          status: 'active',
          idempotencyKey: 'idem_exec_ord_combined_A',
          createdAt: now,
          updatedAt: now,
        });
        tx.set(doc(dbAdmin, 'investments/inv_A_1'), {
          id: 'inv_A_1',
          userId: 'uid_A',
          orderRequestId: 'ord_combined_A',
          planCode: 'CMBX',
          portfolioType: 'combined',
          principalCents: netCents,
          accruedProfitCents: 0,
          feeCents,
          sharesMicro: tslaSharesMicro + spcxSharesMicro,
          status: 'active',
          reconciliationStatus: 'reconciled',
          startedAt: now,
        });
        tx.set(doc(dbAdmin, 'customerHoldings/hold_tsla_A_1'), {
          id: 'hold_tsla_A_1',
          userId: 'uid_A',
          companyId: 'tesla',
          symbol: 'TSLA',
          portfolioType: 'combined',
          planCode: 'CMBX',
          combinedPortfolioId: 'cp_A_1',
          sharesMicro: tslaSharesMicro,
          avgCostCents: tslaPriceCents,
          costBasisCents: teslaCents,
          realizedPnlCents: 0,
          reconciliationStatus: 'reconciled',
          createdAt: now,
          updatedAt: now,
        });
        tx.set(doc(dbAdmin, 'investmentTransactions/invtx_A_1'), {
          id: 'invtx_A_1',
          userId: 'uid_A',
          holdingId: 'hold_tsla_A_1',
          combinedPortfolioId: 'cp_A_1',
          companyId: 'dual',
          symbol: 'TSLA+SPCX',
          planCode: 'CMBX',
          txType: 'combined_allocation',
          direction: 'buy',
          grossAmountCents: grossCents,
          feeCents,
          netAmountCents: netCents,
          sharesDeltaMicro: tslaSharesMicro + spcxSharesMicro,
          teslaBps: 6000,
          spacexBps: 4000,
          reconciliationStatus: 'reconciled',
          idempotencyKey: 'idem_exec_ord_combined_A',
          description: 'Executed dual equity mandate',
          createdAt: now,
        });
        tx.set(idemRef, {
          idempotencyKey: 'idem_exec_ord_combined_A',
          scope: 'execute_order',
          userId: 'uid_A',
          resultSummary: {
            grossCents,
            feeCents,
            netCents,
            teslaCents,
            spacexCents,
            tslaSharesMicro,
            spcxSharesMicro,
          },
          createdAt: now,
        });
        tx.set(doc(dbAdmin, 'auditLogs/audit_exec_ord_combined_A'), {
          id: 'audit_exec_ord_combined_A',
          actor: 'super_admin_1',
          action: 'EXECUTE_COMBINED_ORDER',
          targetType: 'orderRequest',
          targetId: 'ord_combined_A',
          details: 'Executed 60/40 CMBX order with integer-cent precision',
          createdAt: now,
        });
        return { outcome: 'executed', teslaCents, spacexCents, tslaSharesMicro, spcxSharesMicro };
      });
    }

    const first = await assertSucceeds(executeCombinedOrderAtomic());
    expect(first.outcome).toBe('executed');
    expect(first.teslaCents! + first.spacexCents!).toBe(98401); // 100001 - 1600 = 98401

    // Second duplicate submission must be idempotent & never double-debit
    const duplicate = await assertSucceeds(executeCombinedOrderAtomic());
    expect(duplicate.outcome).toBe('idempotent_replay');

    const cashAfter = await getDoc(doc(dbAdmin, 'customerCashAccounts/uid_A'));
    expect(cashAfter.data()?.availableCents).toBe(250000 - 100001);
    expect(cashAfter.data()?.totalFeesCents).toBe(1600);
  });

  it('FIN-03: Failed atomic transaction rolls back cleanly with zero partial ledger mutations', async () => {
    const dbAdmin = allowlistAdmin('super_admin_1', 'super-admin@orbitinvest.example').firestore();
    await assertFails(
      runTransaction(dbAdmin, async (tx) => {
        const cashRef = doc(dbAdmin, 'customerCashAccounts/uid_A');
        const cashSnap = await tx.get(cashRef);
        tx.update(cashRef, {
          availableCents: (cashSnap.data()!.availableCents as number) - 50000,
          updatedAt: '2026-11-27T10:15:00.000Z',
        });
        // Invalid transaction missing required fields triggers rule denial -> full rollback
        tx.set(doc(dbAdmin, 'transactions/tx_broken_atomic'), {
          id: 'tx_broken_atomic',
          userId: 'uid_A',
        });
      })
    );
    const cashAfter = await getDoc(doc(dbAdmin, 'customerCashAccounts/uid_A'));
    expect(cashAfter.data()?.availableCents).toBe(250000);
  });

  it('FIN-04: Unauthorized users cannot create, update, or delete any financial ledger collection', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    const now = '2026-11-27T10:16:00.000Z';

    await assertFails(
      setDoc(doc(dbA, 'investments/inv_hack'), {
        id: 'inv_hack',
        userId: 'uid_A',
        planCode: 'TMS',
        portfolioType: 'tesla',
        principalCents: 500000,
        accruedProfitCents: 999999,
        feeCents: 0,
        sharesMicro: 1000000,
        status: 'active',
        reconciliationStatus: 'reconciled',
        startedAt: now,
      })
    );
    await assertFails(
      setDoc(doc(dbA, 'customerHoldings/hold_hack'), {
        id: 'hold_hack',
        userId: 'uid_A',
        companyId: 'tesla',
        portfolioType: 'tesla',
        planCode: 'TMS',
        sharesMicro: 5000000,
        costBasisCents: 100,
        realizedPnlCents: 0,
        reconciliationStatus: 'reconciled',
        createdAt: now,
        updatedAt: now,
      })
    );
    await assertFails(
      setDoc(doc(dbA, 'transactions/tx_hack'), {
        id: 'tx_hack',
        userId: 'uid_A',
        type: 'profit',
        amountCents: 999999,
        feeCents: 0,
        direction: 'credit',
        status: 'completed',
        reconciliationStatus: 'reconciled',
        reference: 'FREE-MONEY',
        description: 'Injected profit',
        createdAt: now,
      })
    );
    await assertFails(
      setDoc(doc(dbA, 'investmentTransactions/invtx_hack'), {
        id: 'invtx_hack',
        userId: 'uid_A',
        txType: 'buy',
        direction: 'buy',
        grossAmountCents: 100,
        feeCents: 0,
        netAmountCents: 100,
        sharesDeltaMicro: 9000000,
        reconciliationStatus: 'reconciled',
        description: 'Fake share credit',
        createdAt: now,
      })
    );
    await assertFails(
      setDoc(doc(dbA, 'auditLogs/audit_hack'), {
        id: 'audit_hack',
        actor: 'uid_A',
        action: 'BYPASS',
        targetType: 'system',
        details: 'Attempted audit tamper',
        createdAt: now,
      })
    );
  });

  it('FIN-05: Disabled payment method, suspended customer, and overdraft withdrawal are rejected', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();

    // Disabled bitcoin payment method must fail
    const disabledBatch = writeBatch(dbA);
    disabledBatch.set(doc(dbA, 'depositReceipts/rec_disabled_pm'), {
      receiptId: 'rec_disabled_pm',
      depositId: 'dep_disabled_pm',
      userId: 'uid_A',
      originalName: 'btc.png',
      mimeType: 'image/png',
      sizeBytes: 512,
      dataBase64: 'AAAA',
      createdAt: serverTimestamp(),
    });
    disabledBatch.set(doc(dbA, 'deposits/dep_disabled_pm'), {
      id: 'dep_disabled_pm',
      userId: 'uid_A',
      planCode: 'TMS',
      amountCents: 100000,
      feeCents: 0,
      paymentMethod: 'bitcoin',
      transactionRef: 'BTC-TX-001',
      receiptId: 'rec_disabled_pm',
      receiptOriginalName: 'btc.png',
      receiptMime: 'image/png',
      status: 'PENDING',
      reconciliationStatus: 'pending_verification',
      createdAt: serverTimestamp(),
    });
    await assertFails(disabledBatch.commit());

    // Overdraft withdrawal (>250000) must fail
    await assertFails(
      setDoc(doc(dbA, 'withdrawals/wd_overdraft'), {
        id: 'wd_overdraft',
        userId: 'uid_A',
        amountCents: 999999,
        destination: 'Meridian Bank Checking ****4412',
        status: 'pending',
        reconciliationStatus: 'pending',
        reference: 'WD-OVER-001',
        createdAt: serverTimestamp(),
      })
    );

    // Suspended customer blocked from creating orders
    const dbSusp = verifiedCustomer('uid_suspended', 'suspended@example.com').firestore();
    await assertFails(
      setDoc(doc(dbSusp, 'orderRequests/ord_susp'), {
        id: 'ord_susp',
        userId: 'uid_suspended',
        orderKind: 'single',
        planCode: 'TMS',
        companyId: 'tesla',
        requestedAmountCents: 100000,
        teslaBps: 10000,
        spacexBps: 0,
        cashReserveBps: 0,
        status: 'pending_execution',
        idempotencyKey: 'idem_susp_order_001',
        createdAt: serverTimestamp(),
      })
    );
  });

  it('FIN-06: Legitimate customer operations succeed (profile update, atomic PENDING deposit+receipt, query own deposits, valid withdrawal)', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();

    await assertSucceeds(
      updateDoc(doc(dbA, 'users/uid_A'), {
        fullName: 'Alice M. Mercer',
        phone: '+14155550109',
        updatedAt: serverTimestamp(),
      })
    );

    const batch = writeBatch(dbA);
    batch.set(doc(dbA, 'depositReceipts/rec_valid_1'), {
      receiptId: 'rec_valid_1',
      depositId: 'dep_valid_1',
      userId: 'uid_A',
      originalName: 'wire-confirmation.png',
      mimeType: 'image/png',
      sizeBytes: 1200,
      dataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk',
      createdAt: serverTimestamp(),
    });
    batch.set(doc(dbA, 'deposits/dep_valid_1'), {
      id: 'dep_valid_1',
      userId: 'uid_A',
      customerEmail: 'alice@example.com',
      planCode: 'TMS',
      amountCents: 100000,
      feeCents: 0,
      paymentMethod: 'bank_transfer',
      transactionRef: 'WIRE-VALID-001',
      receiptId: 'rec_valid_1',
      receiptOriginalName: 'wire-confirmation.png',
      receiptMime: 'image/png',
      status: 'PENDING',
      reconciliationStatus: 'pending_verification',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(batch.commit());

    const myDeposits = await assertSucceeds(
      getDocs(query(collection(dbA, 'deposits'), where('userId', '==', 'uid_A')))
    );
    expect(myDeposits.size).toBeGreaterThanOrEqual(2);

    // Withdrawal MUST be denied before Super Admin enables individual withdrawalAccessApproved
    await assertFails(
      setDoc(doc(dbA, 'withdrawals/wd_unapproved_1'), {
        id: 'wd_unapproved_1',
        userId: 'uid_A',
        amountCents: 50000,
        destination: 'Meridian Bank Checking ****4412',
        status: 'pending',
        reconciliationStatus: 'pending',
        reference: 'WD-UNAPPROVED-001',
        createdAt: serverTimestamp(),
      })
    );

    // Super Admin explicitly grants withdrawal access to uid_A
    const dbSuper = allowlistAdmin('super_admin_1', 'super-admin@orbitinvest.example').firestore();
    await assertSucceeds(
      updateDoc(doc(dbSuper, 'users/uid_A'), {
        withdrawalAccessApproved: true,
        withdrawalAccessUpdatedAt: serverTimestamp(),
        withdrawalAccessUpdatedBy: 'super_admin_1',
        updatedAt: serverTimestamp(),
      })
    );

    await assertSucceeds(
      setDoc(doc(dbA, 'withdrawals/wd_valid_1'), {
        id: 'wd_valid_1',
        userId: 'uid_A',
        amountCents: 50000,
        destination: 'Meridian Bank Checking ****4412',
        status: 'pending',
        reconciliationStatus: 'pending',
        reference: 'WD-VALID-001',
        createdAt: serverTimestamp(),
      })
    );
  });
});

describe('4. ORBITINVEST TRUST PREMIUM & ORBIT XP ADVERSARIAL RULES', () => {
  it('TP-01: Customer cannot create, update, or delete membership, XP account, XP transactions, daily check-ins, config, benefits, campaigns, history, or audit logs', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    const now = '2026-11-27T10:30:00.000Z';

    await assertFails(
      setDoc(doc(dbA, 'trustPremiumMemberships/uid_A'), {
        userId: 'uid_A',
        currentTier: 'GOLD',
        status: 'active',
        verifiedQualifyingCents: 10000000,
        isManualOverride: false,
        updatedAt: now,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'orbitXpAccounts/uid_A'), {
        userId: 'uid_A',
        balanceXp: 99999,
        lifetimeEarnedXp: 99999,
        lifetimeRedeemedXp: 0,
        updatedAt: now,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'orbitXpTransactions/xptx_hack'), {
        id: 'xptx_hack',
        userId: 'uid_A',
        direction: 'credit',
        activityCode: 'daily_checkin',
        xpAmount: 1000,
        balanceAfterXp: 1000,
        idempotencyKey: 'hack_xp_001',
        description: 'Self-minted XP',
        createdAt: now,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'dailyCheckIns/ci_hack'), {
        id: 'ci_hack',
        userId: 'uid_A',
        checkinDate: '2026-11-27',
        timezone: 'UTC',
        streakCount: 7,
        xpAwarded: 500,
        bonusXp: 100,
        createdAt: now,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'trustPremiumConfig/default'), {
        id: 'default',
        isEnabled: true,
        bronzeThresholdCents: 100,
        silverThresholdCents: 200,
        goldThresholdCents: 300,
        qualificationCurrency: 'USD',
        checkinTimezone: 'UTC',
        updatedAt: now,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'trustPremiumBenefits/ben_hack'), {
        id: 'ben_hack',
        tier: 'BRONZE',
        code: 'free_all',
        title: '100% Free',
        description: 'Hack benefit',
        benefitType: 'tx_fee_discount',
        valuePercent: 100,
        isEnabled: true,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'trustPremiumHistory/tph_hack'), {
        id: 'tph_hack',
        userId: 'uid_A',
        eventType: 'tier_upgrade',
        previousTier: 'NONE',
        newTier: 'GOLD',
        newStatus: 'active',
        verifiedQualifyingCents: 5000000,
        reason: 'Fake',
        actor: 'uid_A',
        createdAt: now,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'trustPremiumCampaigns/camp_hack'), {
        id: 'camp_hack',
        code: 'HACK',
        title: 'Hack Campaign',
        description: 'Unauthorized',
        category: 'campaign',
        rewardType: 'xp_bonus',
        rewardXp: 9000,
        isActive: true,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'trustPremiumAuditLogs/tpaudit_hack'), {
        id: 'tpaudit_hack',
        actor: 'uid_A',
        action: 'BYPASS',
        targetType: 'membership',
        targetId: 'uid_A',
        createdAt: now,
      })
    );
  });

  it('TP-02: Strict customer PII isolation and notification update guard on Trust Premium collections', async () => {
    const now = '2026-11-27T10:35:00.000Z';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'trustPremiumConfig/default'), {
        id: 'default',
        isEnabled: true,
        bronzeThresholdCents: 500000,
        silverThresholdCents: 2500000,
        goldThresholdCents: 10000000,
        qualificationCurrency: 'USD',
        checkinTimezone: 'UTC',
        updatedAt: now,
      });
      await setDoc(doc(db, 'trustPremiumBenefits/ben_silver_tx'), {
        id: 'ben_silver_tx',
        tier: 'SILVER',
        code: 'silver_tx_discount',
        title: 'Silver Fee Discount',
        description: '25% off platform transaction fees',
        benefitType: 'tx_fee_discount',
        valuePercent: 25,
        isEnabled: true,
      });
      await setDoc(doc(db, 'trustPremiumMemberships/uid_A'), {
        userId: 'uid_A',
        currentTier: 'SILVER',
        status: 'active',
        verifiedQualifyingCents: 2600000,
        isManualOverride: false,
        updatedAt: now,
      });
      await setDoc(doc(db, 'trustPremiumMemberships/uid_B'), {
        userId: 'uid_B',
        currentTier: 'GOLD',
        status: 'active',
        verifiedQualifyingCents: 12000000,
        isManualOverride: false,
        updatedAt: now,
      });
      await setDoc(doc(db, 'orbitXpAccounts/uid_B'), {
        userId: 'uid_B',
        balanceXp: 420,
        lifetimeEarnedXp: 420,
        lifetimeRedeemedXp: 0,
        updatedAt: now,
      });
      await setDoc(doc(db, 'trustPremiumCampaigns/camp_active'), {
        id: 'camp_active',
        code: 'LAUNCH_BONUS',
        title: 'Launch Bonus',
        description: 'Active campaign',
        category: 'campaign',
        rewardType: 'xp_bonus',
        rewardXp: 100,
        isActive: true,
      });
      await setDoc(doc(db, 'trustPremiumCampaigns/camp_hidden'), {
        id: 'camp_hidden',
        code: 'DRAFT_ONLY',
        title: 'Hidden Draft',
        description: 'Inactive campaign',
        category: 'campaign',
        rewardType: 'xp_bonus',
        rewardXp: 50,
        isActive: false,
      });
      await setDoc(doc(db, 'trustPremiumNotifications/tpn_A_1'), {
        id: 'tpn_A_1',
        userId: 'uid_A',
        isBroadcast: false,
        title: 'Silver Unlocked',
        message: 'You qualified for Trust Premium Silver.',
        isRead: false,
        createdAt: now,
      });
    });

    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();

    // Own membership + signed-in config/benefits/active campaign reads succeed
    await assertSucceeds(getDoc(doc(dbA, 'trustPremiumConfig/default')));
    await assertSucceeds(getDoc(doc(dbA, 'trustPremiumBenefits/ben_silver_tx')));
    await assertSucceeds(getDoc(doc(dbA, 'trustPremiumMemberships/uid_A')));
    await assertSucceeds(getDoc(doc(dbA, 'trustPremiumCampaigns/camp_active')));

    // Cross-user & inactive/admin-only reads fail
    await assertFails(getDoc(doc(dbA, 'trustPremiumMemberships/uid_B')));
    await assertFails(getDoc(doc(dbA, 'orbitXpAccounts/uid_B')));
    await assertFails(getDocs(collection(dbA, 'orbitXpTransactions')));
    await assertFails(getDocs(collection(dbA, 'dailyCheckIns')));
    await assertFails(getDoc(doc(dbA, 'trustPremiumCampaigns/camp_hidden')));
    await assertFails(getDocs(collection(dbA, 'trustPremiumAuditLogs')));

    // Customer can ONLY mark own notification isRead = true (cannot alter title/message/isBroadcast or unset isRead)
    await assertFails(
      updateDoc(doc(dbA, 'trustPremiumNotifications/tpn_A_1'), {
        title: 'Injected Title',
        isRead: true,
      })
    );
    await assertSucceeds(
      updateDoc(doc(dbA, 'trustPremiumNotifications/tpn_A_1'), {
        isRead: true,
      })
    );
  });

  it('TP-03: Verified admin (allowlist & custom claim) writes valid Trust Premium docs and invalid payloads are rejected', async () => {
    const dbSuper = allowlistAdmin('super_admin_1', 'super-admin@orbitinvest.example', true).firestore();
    const dbClaim = claimAdmin('claim_admin_1', 'claim@orbitinvest.example', true).firestore();
    const now = '2026-11-27T10:40:00.000Z';

    // Invalid threshold order (bronze >= silver) rejected even for admin
    await assertFails(
      setDoc(doc(dbSuper, 'trustPremiumConfig/default'), {
        id: 'default',
        isEnabled: true,
        bronzeThresholdCents: 5000000,
        silverThresholdCents: 2500000,
        goldThresholdCents: 10000000,
        qualificationCurrency: 'USD',
        checkinTimezone: 'UTC',
        updatedAt: now,
      })
    );

    // Invalid dailyCheckIns date format rejected even for admin
    await assertFails(
      setDoc(doc(dbSuper, 'dailyCheckIns/ci_bad_date'), {
        id: 'ci_bad_date',
        userId: 'uid_A',
        checkinDate: '27-11-2026',
        timezone: 'UTC',
        streakCount: 1,
        xpAwarded: 25,
        bonusXp: 0,
        createdAt: now,
      })
    );

    // Valid config, membership, XP account/tx, check-in, and audit log succeed for verified admins
    await assertSucceeds(
      setDoc(doc(dbSuper, 'trustPremiumConfig/default'), {
        id: 'default',
        isEnabled: true,
        bronzeThresholdCents: 500000,
        silverThresholdCents: 2500000,
        goldThresholdCents: 10000000,
        qualificationCurrency: 'USD',
        eligibleSources: ['approved_deposits', 'holdings', 'combined_portfolios', 'strategy_subscriptions', 'available_cash'],
        maintainBalanceRequired: true,
        minHoldingDays: 0,
        membershipValidityDays: 365,
        renewalRequired: false,
        gracePeriodDays: 14,
        checkinEnabled: true,
        checkinDailyXp: 25,
        checkinStreakBonusEnabled: true,
        checkinStreakBonusEveryDays: 7,
        checkinStreakBonusXp: 100,
        checkinTimezone: 'UTC',
        xpEnabled: true,
        xpDailyCap: 500,
        xpExpiryDays: 365,
        xpRedemptionEnabled: false,
        updatedAt: now,
      })
    );

    await assertSucceeds(
      setDoc(doc(dbClaim, 'orbitXpAccounts/uid_A'), {
        userId: 'uid_A',
        balanceXp: 125,
        lifetimeEarnedXp: 125,
        lifetimeRedeemedXp: 0,
        updatedAt: now,
      })
    );

    await assertSucceeds(
      setDoc(doc(dbClaim, 'dailyCheckIns/ci_uid_A_2026-11-27'), {
        id: 'ci_uid_A_2026-11-27',
        userId: 'uid_A',
        checkinDate: '2026-11-27',
        timezone: 'UTC',
        streakCount: 7,
        xpAwarded: 25,
        bonusXp: 100,
        createdAt: now,
      })
    );

    await assertSucceeds(
      setDoc(doc(dbSuper, 'trustPremiumAuditLogs/tpaudit_1'), {
        id: 'tpaudit_1',
        actor: 'super_admin_1',
        action: 'UPDATE_TRUST_PREMIUM_CONFIG',
        targetType: 'trustPremiumConfig',
        targetId: 'default',
        reason: 'Configured tier thresholds',
        createdAt: now,
      })
    );
  });
});

describe('5. ORBITINVEST WITHDRAWAL CENTER & DEPOSIT RULES ADVERSARIAL SECURITY', () => {
  it('WDR-01: Customer cannot forge APPROVED/COMPLETED withdrawalRequest or fake feePaymentStatus=verified', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();

    await assertFails(
      setDoc(doc(dbA, 'withdrawalRequests/wdr_hack_approved'), {
        id: 'wdr_hack_approved',
        reference: 'WDR-HACK-01',
        userId: 'uid_A',
        methodType: 'bank_transfer',
        destinationSummary: 'Checking ****4412',
        grossAmountCents: 50000,
        serviceFeeCents: 1000,
        netPayoutCents: 49000,
        feePaymentMode: 'deduct_from_payout',
        feePaymentStatus: 'not_required',
        status: 'APPROVED',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'withdrawalRequests/wdr_hack_fee_verified'), {
        id: 'wdr_hack_fee_verified',
        reference: 'WDR-HACK-02',
        userId: 'uid_A',
        methodType: 'bitcoin',
        destinationSummary: 'bc1qxy2k...wlh',
        grossAmountCents: 50000,
        serviceFeeCents: 1000,
        netPayoutCents: 50000,
        feePaymentMode: 'separate_payment',
        feePaymentStatus: 'verified',
        status: 'PENDING_ADMIN_APPROVAL',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'withdrawalRequests/wdr_hack_bad_math'), {
        id: 'wdr_hack_bad_math',
        reference: 'WDR-HACK-03',
        userId: 'uid_A',
        methodType: 'bank_transfer',
        destinationSummary: 'Checking ****4412',
        grossAmountCents: 50000,
        serviceFeeCents: 1000,
        netPayoutCents: 50000,
        feePaymentMode: 'deduct_from_payout',
        feePaymentStatus: 'not_required',
        status: 'PENDING_ADMIN_APPROVAL',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('WDR-02: Legitimate customer withdrawalRequest and destination creation succeed and cross-user isolation holds', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    const dbB = verifiedCustomer('uid_B', 'bob@example.com').firestore();
    const dbSuper = allowlistAdmin('super_admin_1', 'super-admin@orbitinvest.example').firestore();

    // Unapproved customer MUST be denied creating withdrawal destinations
    await assertFails(
      setDoc(doc(dbA, 'withdrawalDestinations/wdest_unapproved'), {
        id: 'wdest_unapproved',
        userId: 'uid_A',
        methodType: 'bank_transfer',
        label: 'Unapproved Bank',
        bankName: 'Meridian Bank',
        accountHolder: 'Alice Mercer',
        maskedTarget: '****4412',
        isDefault: true,
        isActive: true,
        createdAt: serverTimestamp(),
      })
    );

    // Super Admin explicitly enables withdrawal access for uid_A
    await assertSucceeds(
      updateDoc(doc(dbSuper, 'users/uid_A'), {
        withdrawalAccessApproved: true,
        withdrawalAccessUpdatedAt: serverTimestamp(),
        withdrawalAccessUpdatedBy: 'super_admin_1',
        updatedAt: serverTimestamp(),
      })
    );

    await assertSucceeds(
      setDoc(doc(dbA, 'withdrawalDestinations/wdest_A_1'), {
        id: 'wdest_A_1',
        userId: 'uid_A',
        methodType: 'bank_transfer',
        label: 'Alice Primary Checking',
        bankName: 'Meridian Bank',
        accountHolder: 'Alice Mercer',
        maskedTarget: '****4412',
        isDefault: true,
        isActive: true,
        createdAt: serverTimestamp(),
      })
    );

    // Missing matured investment reference MUST be denied even after withdrawalAccessApproved
    await assertFails(
      setDoc(doc(dbA, 'withdrawalRequests/wdr_unmatured_A'), {
        id: 'wdr_unmatured_A',
        reference: 'WDR-NO-INV-01',
        userId: 'uid_A',
        methodType: 'bank_transfer',
        destinationSummary: 'Alice Primary Checking (****4412)',
        grossAmountCents: 50000,
        serviceFeeCents: 1000,
        netPayoutCents: 49000,
        feePaymentMode: 'deduct_from_payout',
        feePaymentStatus: 'not_required',
        status: 'PENDING_ADMIN_APPROVAL',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Seed a completed/matured investment for uid_A
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'investments/inv_matured_A_1'), {
        id: 'inv_matured_A_1',
        userId: 'uid_A',
        planCode: 'TMS',
        amountCents: 100000,
        feeCents: 0,
        netInvestedCents: 100000,
        status: 'matured',
        startDate: '2026-01-01T00:00:00.000Z',
        maturityDate: '2026-10-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
    });

    await assertSucceeds(
      setDoc(doc(dbA, 'withdrawalRequests/wdr_valid_A_1'), {
        id: 'wdr_valid_A_1',
        reference: 'WDR-VALID-01',
        userId: 'uid_A',
        methodType: 'bank_transfer',
        destinationSummary: 'Alice Primary Checking (****4412)',
        eligibleCompletedInvestmentId: 'inv_matured_A_1',
        grossAmountCents: 50000,
        serviceFeeCents: 1000,
        netPayoutCents: 49000,
        feePaymentMode: 'deduct_from_payout',
        feePaymentStatus: 'not_required',
        status: 'PENDING_ADMIN_APPROVAL',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Bob cannot read or hijack Alice's destination or withdrawal request
    await assertFails(getDoc(doc(dbB, 'withdrawalDestinations/wdest_A_1')));
    await assertFails(getDoc(doc(dbB, 'withdrawalRequests/wdr_valid_A_1')));
    await assertFails(
      updateDoc(doc(dbB, 'withdrawalRequests/wdr_valid_A_1'), {
        status: 'CANCELLED',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('WDR-03: Customer cannot mutate fees/payoutReference on own withdrawal, can only cancel non-final withdrawal', async () => {
    const now = '2026-11-27T10:55:00.000Z';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'withdrawalRequests/wdr_valid_A_1'), {
        id: 'wdr_valid_A_1',
        reference: 'WDR-VALID-01',
        userId: 'uid_A',
        methodType: 'bank_transfer',
        destinationSummary: 'Alice Primary Checking (****4412)',
        grossAmountCents: 50000,
        serviceFeeCents: 1000,
        netPayoutCents: 49000,
        feePaymentMode: 'deduct_from_payout',
        feePaymentStatus: 'not_required',
        status: 'PENDING_ADMIN_APPROVAL',
        createdAt: now,
        updatedAt: now,
      });
    });

    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();

    // Cannot alter serviceFeeCents even when updating own withdrawal
    await assertFails(
      updateDoc(doc(dbA, 'withdrawalRequests/wdr_valid_A_1'), {
        serviceFeeCents: 0,
        netPayoutCents: 50000,
        status: 'CANCELLED',
        updatedAt: serverTimestamp(),
      })
    );

    // Legitimate cancel of own pending withdrawal succeeds
    await assertSucceeds(
      updateDoc(doc(dbA, 'withdrawalRequests/wdr_valid_A_1'), {
        status: 'CANCELLED',
        updatedAt: serverTimestamp(),
      })
    );

    // Terminal state CANCELLED cannot be reopened by customer
    await assertFails(
      updateDoc(doc(dbA, 'withdrawalRequests/wdr_valid_A_1'), {
        status: 'PENDING_ADMIN_APPROVAL',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('WDR-04: Non-admin cannot modify withdrawalFeeConfigs, withdrawalEligibilityRules, depositRules, or write withdrawalAuditLogs', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    const now = '2026-11-27T11:00:00.000Z';

    await assertFails(
      setDoc(doc(dbA, 'withdrawalFeeConfigs/v2'), {
        id: 'v2',
        versionNumber: 2,
        name: 'Zero Fee Hack',
        isActive: true,
        serviceFeePercentBps: 0,
        flatFeeCents: 0,
        minFeeCents: 0,
        maxFeeCents: 0,
        createdAt: now,
        updatedAt: now,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'withdrawalEligibilityRules/default'), {
        id: 'default',
        minWithdrawalCents: 1,
        maxPerTxCents: 999999999,
        maxDailyCents: 999999999,
        maxMonthlyCents: 999999999,
        maxDailyCount: 99,
        allowUnrealizedProfit: true,
        updatedAt: now,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'depositRules/default'), {
        id: 'default',
        minDepositCents: 100,
        maxDepositCents: 10000000,
        requireReceiptUpload: false,
        requireTxReference: false,
        btcConfirmationsRequired: 1,
        autoCreditEnabled: false,
        updatedAt: now,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'withdrawalAuditLogs/waudit_hack'), {
        id: 'waudit_hack',
        actor: 'uid_A',
        actorRole: 'super_admin',
        action: 'FAKE_COMPLETE',
        createdAt: now,
      })
    );
  });

  it('WDR-05: Even Super Admin cannot enable depositRules.autoCreditEnabled=true or skip PAYMENT_PROCESSING to COMPLETED without payoutReference', async () => {
    const dbSuper = allowlistAdmin('super_admin_1', 'super-admin@orbitinvest.example', true).firestore();
    const now = '2026-11-27T11:05:00.000Z';

    // autoCreditEnabled: true MUST FAIL at Firestore Rules layer
    await assertFails(
      setDoc(doc(dbSuper, 'depositRules/default'), {
        id: 'default',
        minDepositCents: 10000,
        maxDepositCents: 100000000,
        requireReceiptUpload: true,
        requireTxReference: true,
        btcConfirmationsRequired: 3,
        autoCreditEnabled: true,
        updatedAt: now,
      })
    );

    await assertSucceeds(
      setDoc(doc(dbSuper, 'depositRules/default'), {
        id: 'default',
        minDepositCents: 10000,
        maxDepositCents: 100000000,
        requireReceiptUpload: true,
        requireTxReference: true,
        btcConfirmationsRequired: 3,
        autoCreditEnabled: false,
        bankProcessingNote: '1-2 business days',
        btcProcessingNote: '3 network confirmations',
        updatedAt: now,
      })
    );

    // Seed pending withdrawal for admin state-machine rule checks
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'withdrawalRequests/wdr_admin_flow'), {
        id: 'wdr_admin_flow',
        reference: 'WDR-FLOW-01',
        userId: 'uid_A',
        methodType: 'bitcoin',
        destinationSummary: 'bc1qxy2k...wlh',
        grossAmountCents: 40000,
        serviceFeeCents: 800,
        netPayoutCents: 39200,
        feePaymentMode: 'deduct_from_payout',
        feePaymentStatus: 'not_required',
        status: 'PENDING_ADMIN_APPROVAL',
        createdAt: now,
        updatedAt: now,
      });
    });

    // Cannot jump PENDING_ADMIN_APPROVAL -> COMPLETED directly
    await assertFails(
      updateDoc(doc(dbSuper, 'withdrawalRequests/wdr_admin_flow'), {
        status: 'COMPLETED',
        payoutReference: 'BTC-TX-SKIP',
        updatedAt: now,
      })
    );

    // Must move -> APPROVED -> PAYMENT_PROCESSING -> COMPLETED (with payoutReference)
    await assertSucceeds(
      updateDoc(doc(dbSuper, 'withdrawalRequests/wdr_admin_flow'), {
        status: 'PAYMENT_PROCESSING',
        updatedAt: now,
      })
    );

    // Cannot mark COMPLETED without payoutReference
    await assertFails(
      updateDoc(doc(dbSuper, 'withdrawalRequests/wdr_admin_flow'), {
        status: 'COMPLETED',
        updatedAt: now,
      })
    );

    await assertSucceeds(
      updateDoc(doc(dbSuper, 'withdrawalRequests/wdr_admin_flow'), {
        status: 'COMPLETED',
        payoutReference: 'BTC-MAINNET-998877',
        updatedAt: now,
      })
    );
  });

  it('WDR-06: Super Admin can manage Bitcoin PaymentMethod with walletAddress & confirmationsRequired cleanly', async () => {
    const dbSuper = allowlistAdmin('super_admin_1', 'super-admin@orbitinvest.example', true).firestore();
    const now = '2026-11-27T11:10:00.000Z';

    await assertSucceeds(
      updateDoc(doc(dbSuper, 'paymentMethods/bitcoin'), {
        isEnabled: true,
        methodType: 'bitcoin',
        walletAddress: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh',
        walletNetwork: 'Bitcoin Mainnet (SegWit Bech32)',
        confirmationsRequired: 3,
        supportsDeposit: true,
        supportsWithdrawal: true,
        instructions: 'Send exact USD equivalent in BTC and upload screenshot + TXID.',
        updatedAt: now,
      })
    );
  });
});

describe('6. ORBITINVEST DEPOSIT CENTER — Multi-Bank, Bitcoin & USDT (TRC20/ERC20/BEP20) Adversarial Rules', () => {
  it('DEP-01: Customer cannot create, update, or delete bankDepositAccounts, cryptoDepositNetworks, depositAuditLogs, or depositConfigHistory', async () => {
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    const now = '2026-11-27T11:20:00.000Z';

    await assertFails(
      setDoc(doc(dbA, 'bankDepositAccounts/bank_hack'), {
        id: 'bank_hack',
        label: 'Fake Bank',
        bankName: 'Attacker Bank',
        accountHolder: 'Attacker',
        accountNumber: '0000000001',
        currency: 'USD',
        instructions: 'Send to attacker',
        isActive: true,
        isDefault: true,
        isArchived: false,
        updatedAt: now,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'cryptoDepositNetworks/USDT_TRC20'), {
        id: 'USDT_TRC20',
        methodType: 'usdt',
        assetSymbol: 'USDT',
        networkCode: 'TRC20',
        networkLabel: 'TRON (TRC20)',
        receivingWalletAddress: 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL',
        tokenContractAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
        requiredConfirmations: 20,
        minAmountCents: 10000,
        maxAmountCents: 10000000,
        instructions: 'Hijack wallet',
        networkWarning: 'Warning',
        isEnabled: true,
        updatedAt: now,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'depositAuditLogs/dep_audit_hack'), {
        id: 'dep_audit_hack',
        actor: 'uid_A',
        actorRole: 'super_admin',
        action: 'APPROVE_AND_CREDIT',
        createdAt: now,
      })
    );

    await assertFails(
      setDoc(doc(dbA, 'depositConfigHistory/dep_cfg_hack'), {
        id: 'dep_cfg_hack',
        configType: 'crypto_network',
        configKey: 'USDT_TRC20',
        actor: 'uid_A',
        changeSummary: 'Unauthorized rotation',
        createdAt: now,
      })
    );
  });

  it('DEP-02: Unconfigured or inactive USDT networks are unreadable by customers and rejected on deposit creation', async () => {
    const now = '2026-11-27T11:25:00.000Z';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'cryptoDepositNetworks/USDT_ERC20'), {
        id: 'USDT_ERC20',
        methodType: 'usdt',
        assetSymbol: 'USDT',
        networkCode: 'ERC20',
        networkLabel: 'Ethereum (ERC20)',
        receivingWalletAddress: null,
        tokenContractAddress: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
        requiredConfirmations: 12,
        minAmountCents: 10000,
        maxAmountCents: 10000000,
        instructions: 'Awaiting Super Admin wallet configuration.',
        networkWarning: 'ERC20 only',
        isEnabled: false,
        updatedAt: now,
      });
    });

    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();

    // Unconfigured/disabled USDT_ERC20 cannot be read by customer
    await assertFails(getDoc(doc(dbA, 'cryptoDepositNetworks/USDT_ERC20')));

    // Customer cannot submit a deposit targeting unconfigured USDT_ERC20
    const badBatch = writeBatch(dbA);
    badBatch.set(doc(dbA, 'depositReceipts/rec_usdt_unconf'), {
      receiptId: 'rec_usdt_unconf',
      depositId: 'dep_usdt_unconf',
      userId: 'uid_A',
      originalName: 'usdt.png',
      mimeType: 'image/png',
      sizeBytes: 512,
      dataBase64: 'AAAA',
      createdAt: serverTimestamp(),
    });
    badBatch.set(doc(dbA, 'deposits/dep_usdt_unconf'), {
      id: 'dep_usdt_unconf',
      userId: 'uid_A',
      planCode: 'TMS',
      amountCents: 100000,
      feeCents: 0,
      paymentMethod: 'usdt',
      networkCode: 'ERC20',
      assetSymbol: 'USDT',
      transactionRef: '0x' + 'a'.repeat(64),
      receiptId: 'rec_usdt_unconf',
      receiptOriginalName: 'usdt.png',
      receiptMime: 'image/png',
      status: 'PENDING',
      lifecycleStatus: 'PAYMENT_SUBMITTED',
      reconciliationStatus: 'pending_verification',
      createdAt: serverTimestamp(),
    });
    await assertFails(badBatch.commit());
  });

  it('DEP-03: Even Super Admin cannot enable USDT network with missing wallet or mismatched official contract address', async () => {
    const dbSuper = allowlistAdmin('super_admin_1', 'super-admin@orbitinvest.example', true).firestore();
    const now = '2026-11-27T11:30:00.000Z';

    // Enabling without wallet must fail
    await assertFails(
      setDoc(doc(dbSuper, 'cryptoDepositNetworks/USDT_TRC20'), {
        id: 'USDT_TRC20',
        methodType: 'usdt',
        assetSymbol: 'USDT',
        networkCode: 'TRC20',
        networkLabel: 'TRON (TRC20)',
        receivingWalletAddress: null,
        tokenContractAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
        requiredConfirmations: 20,
        minAmountCents: 10000,
        maxAmountCents: 10000000,
        instructions: 'Send TRC20 USDT.',
        networkWarning: 'TRC20 only',
        isEnabled: true,
        updatedAt: now,
      })
    );

    // Wrong contract address when enabling must fail
    await assertFails(
      setDoc(doc(dbSuper, 'cryptoDepositNetworks/USDT_TRC20'), {
        id: 'USDT_TRC20',
        methodType: 'usdt',
        assetSymbol: 'USDT',
        networkCode: 'TRC20',
        networkLabel: 'TRON (TRC20)',
        receivingWalletAddress: 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL',
        tokenContractAddress: 'TWrongContractAddress111111111111111',
        requiredConfirmations: 20,
        minAmountCents: 10000,
        maxAmountCents: 10000000,
        instructions: 'Send TRC20 USDT.',
        networkWarning: 'TRC20 only',
        isEnabled: true,
        updatedAt: now,
      })
    );

    // Valid configuration + official contract succeeds
    await assertSucceeds(
      setDoc(doc(dbSuper, 'cryptoDepositNetworks/USDT_TRC20'), {
        id: 'USDT_TRC20',
        methodType: 'usdt',
        assetSymbol: 'USDT',
        networkCode: 'TRC20',
        networkLabel: 'TRON (TRC20)',
        receivingWalletAddress: 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL',
        tokenContractAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
        requiredConfirmations: 20,
        minAmountCents: 10000,
        maxAmountCents: 10000000,
        instructions: 'Send TRC20 USDT.',
        networkWarning: 'TRC20 only',
        isEnabled: true,
        updatedAt: now,
      })
    );
  });

  it('DEP-04: Once Super Admin enables USDT_TRC20, customer can read it and submit PENDING USDT deposit (but still cannot self-approve or flagSuspicious)', async () => {
    const dbSuper = allowlistAdmin('super_admin_1', 'super-admin@orbitinvest.example', true).firestore();
    const dbA = verifiedCustomer('uid_A', 'alice@example.com').firestore();
    const now = '2026-11-27T11:35:00.000Z';

    await assertSucceeds(
      setDoc(doc(dbSuper, 'cryptoDepositNetworks/USDT_TRC20'), {
        id: 'USDT_TRC20',
        methodType: 'usdt',
        assetSymbol: 'USDT',
        networkCode: 'TRC20',
        networkLabel: 'TRON (TRC20)',
        receivingWalletAddress: 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL',
        tokenContractAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
        requiredConfirmations: 20,
        minAmountCents: 10000,
        maxAmountCents: 10000000,
        instructions: 'Send TRC20 USDT.',
        networkWarning: 'TRC20 only',
        isEnabled: true,
        updatedAt: now,
      })
    );

    await assertSucceeds(getDoc(doc(dbA, 'cryptoDepositNetworks/USDT_TRC20')));

    // Customer submits valid PENDING USDT_TRC20 deposit
    const validBatch = writeBatch(dbA);
    validBatch.set(doc(dbA, 'depositReceipts/rec_usdt_ok'), {
      receiptId: 'rec_usdt_ok',
      depositId: 'dep_usdt_ok',
      userId: 'uid_A',
      originalName: 'trc20.png',
      mimeType: 'image/png',
      sizeBytes: 1024,
      dataBase64: 'AAAA',
      createdAt: serverTimestamp(),
    });
    validBatch.set(doc(dbA, 'deposits/dep_usdt_ok'), {
      id: 'dep_usdt_ok',
      depositReference: 'DEP-261127-USDT01',
      userId: 'uid_A',
      planCode: 'TMS',
      amountCents: 200000,
      feeCents: 0,
      paymentMethod: 'usdt',
      networkCode: 'TRC20',
      assetSymbol: 'USDT',
      transactionRef: 'b'.repeat(64),
      tokenContractAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
      receiptId: 'rec_usdt_ok',
      receiptOriginalName: 'trc20.png',
      receiptMime: 'image/png',
      status: 'PENDING',
      lifecycleStatus: 'PAYMENT_SUBMITTED',
      reconciliationStatus: 'pending_verification',
      createdAt: serverTimestamp(),
    });
    await assertSucceeds(validBatch.commit());

    // Customer still cannot update own pending deposit to APPROVED / CREDITED
    await assertFails(
      updateDoc(doc(dbA, 'deposits/dep_usdt_ok'), {
        status: 'APPROVED',
        lifecycleStatus: 'CREDITED',
        reconciliationStatus: 'reconciled',
      })
    );
  });
});



