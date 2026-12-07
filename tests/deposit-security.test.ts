import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { User } from 'firebase/auth';

// ==================== IN-MEMORY FIRESTORE MOCK ====================

type MockDocStore = Map<string, Record<string, unknown>>;

const mockStore: MockDocStore = new Map();
const recordedQueries: Array<{ collectionPath: string; constraints: Array<{ field: string; op: string; value: unknown }> }> = [];
const recordedBatchWrites: Array<{ op: 'set' | 'update'; path: string; data: Record<string, unknown> }> = [];
let forceBatchErrorForPaths: Set<string> = new Set();
let forceReadErrorForPaths: Set<string> = new Set();

function makeSnap(docPath: string) {
  const data = mockStore.get(docPath);
  const id = docPath.split('/').pop() || docPath;
  return {
    id,
    exists: () => data !== undefined,
    data: () => (data ? { ...data } : undefined),
  };
}

vi.mock('../src/lib/firebase', () => ({
  db: { __mockDb: true },
  auth: { currentUser: null },
  FIREBASE_PROJECT_ID: 'pelagic-topic-q01dl',
  FIRESTORE_DATABASE_ID: 'ai-studio-eb3efc41-e0d9-4585-88c5-8ebee4e77a9a',
}));

vi.mock('firebase/firestore', () => {
  const doc = (_db: unknown, col: string, id: string) => ({
    __type: 'docRef',
    collectionPath: col,
    id,
    path: `${col}/${id}`,
  });

  const collection = (_db: unknown, col: string) => ({
    __type: 'colRef',
    collectionPath: col,
  });

  const where = (field: string, op: string, value: unknown) => ({
    __type: 'where',
    field,
    op,
    value,
  });

  const query = (
    colRef: { collectionPath: string },
    ...constraints: Array<{ __type: string; field?: string; op?: string; value?: unknown }>
  ) => ({
    __type: 'query',
    collectionPath: colRef.collectionPath,
    constraints: constraints
      .filter((c) => c.__type === 'where')
      .map((c) => ({ field: String(c.field), op: String(c.op), value: c.value })),
  });

  const getDoc = async (ref: { path: string }) => {
    if (forceReadErrorForPaths.has(ref.path)) {
      throw new Error(`Missing or insufficient permissions. (${ref.path})`);
    }
    return makeSnap(ref.path);
  };

  const getDocFromServer = async (ref: { path: string }) => getDoc(ref);

  const getDocs = async (target: {
    __type: string;
    collectionPath: string;
    constraints?: Array<{ field: string; op: string; value: unknown }>;
  }) => {
    const colPath = target.collectionPath;
    const constraints = target.constraints || [];
    recordedQueries.push({ collectionPath: colPath, constraints });

    if (forceReadErrorForPaths.has(colPath)) {
      throw new Error(`Missing or insufficient permissions. (${colPath})`);
    }

    const prefix = `${colPath}/`;
    const docs: ReturnType<typeof makeSnap>[] = [];
    for (const [docPath, data] of mockStore.entries()) {
      if (!docPath.startsWith(prefix)) continue;
      let matches = true;
      for (const c of constraints) {
        if (c.op === '==' && data[c.field] !== c.value) {
          matches = false;
          break;
        }
      }
      if (matches) {
        docs.push(makeSnap(docPath));
      }
    }
    return { docs, empty: docs.length === 0, size: docs.length };
  };

  const writeBatch = () => {
    const ops: Array<{ op: 'set' | 'update'; path: string; data: Record<string, unknown> }> = [];
    return {
      set: (ref: { path: string }, data: Record<string, unknown>) => {
        ops.push({ op: 'set', path: ref.path, data: { ...data } });
      },
      update: (ref: { path: string }, data: Record<string, unknown>) => {
        ops.push({ op: 'update', path: ref.path, data: { ...data } });
      },
      commit: async () => {
        for (const item of ops) {
          if (forceBatchErrorForPaths.has(item.path) || forceBatchErrorForPaths.has(item.path.split('/')[0])) {
            throw new Error(`Missing or insufficient permissions. (${item.path})`);
          }
        }
        for (const item of ops) {
          recordedBatchWrites.push(item);
          if (item.op === 'set') {
            mockStore.set(item.path, { ...item.data });
          } else {
            const existing = mockStore.get(item.path) || {};
            mockStore.set(item.path, { ...existing, ...item.data });
          }
        }
      },
    };
  };

  const runTransaction = async (
    _db: unknown,
    fn: (tx: {
      get: (ref: { path: string }) => Promise<ReturnType<typeof makeSnap>>;
      set: (ref: { path: string }, data: Record<string, unknown>) => void;
      update: (ref: { path: string }, data: Record<string, unknown>) => void;
    }) => Promise<unknown>
  ) => {
    const staged: Array<{ op: 'set' | 'update'; path: string; data: Record<string, unknown> }> = [];
    const tx = {
      get: async (ref: { path: string }) => makeSnap(ref.path),
      set: (ref: { path: string }, data: Record<string, unknown>) => {
        staged.push({ op: 'set', path: ref.path, data: { ...data } });
      },
      update: (ref: { path: string }, data: Record<string, unknown>) => {
        staged.push({ op: 'update', path: ref.path, data: { ...data } });
      },
    };
    const result = await fn(tx);
    for (const item of staged) {
      recordedBatchWrites.push(item);
      if (item.op === 'set') {
        mockStore.set(item.path, { ...item.data });
      } else {
        const existing = mockStore.get(item.path) || {};
        mockStore.set(item.path, { ...existing, ...item.data });
      }
    }
    return result;
  };

  const serverTimestamp = () => ({ __serverTimestamp: true, toDate: () => new Date('2026-11-29T20:00:00Z') });
  const orderBy = () => ({ __type: 'orderBy' });
  const limit = () => ({ __type: 'limit' });
  const onSnapshot = () => () => {};
  const setDoc = async (ref: { path: string }, data: Record<string, unknown>) => {
    mockStore.set(ref.path, { ...data });
  };
  const updateDoc = async (ref: { path: string }, data: Record<string, unknown>) => {
    const existing = mockStore.get(ref.path) || {};
    mockStore.set(ref.path, { ...existing, ...data });
  };
  const deleteDoc = async (ref: { path: string }) => {
    mockStore.delete(ref.path);
  };

  return {
    collection,
    deleteDoc,
    doc,
    getDoc,
    getDocFromServer,
    getDocs,
    limit,
    onSnapshot,
    orderBy,
    query,
    runTransaction,
    serverTimestamp,
    setDoc,
    Timestamp: class Timestamp {},
    updateDoc,
    where,
    writeBatch,
  };
});

import {
  DEFAULT_BANK_ACCOUNTS,
  DEFAULT_CRYPTO_NETWORKS,
  DEFAULT_PAYMENT_METHODS,
  EXPECTED_FIREBASE_PROJECT_ID,
  loadPublicBootstrapState,
  seedPlatformDefaultsIfSuperAdmin,
} from '../src/lib/firestoreBootstrap';
import {
  fetchCustomerDepositCenter,
  submitCustomerDeposit,
} from '../src/lib/firestoreFinancials';
import {
  superAdminApproveDeposit,
  superAdminRejectDeposit,
  superAdminSaveBankAccount,
  superAdminSaveCryptoNetwork,
  superAdminUpdateBankAccountStatus,
} from '../src/lib/firestoreAdmin';

function createMockFirebaseUser(opts?: {
  uid?: string;
  email?: string;
  emailVerified?: boolean;
  tokenEmailVerified?: boolean;
}) {
  const reload = vi.fn().mockResolvedValue(undefined);
  const getIdTokenResult = vi.fn().mockResolvedValue({
    token: 'mock-id-token',
    claims: {
      email_verified: opts?.tokenEmailVerified ?? opts?.emailVerified ?? true,
    },
  });
  const user = {
    uid: opts?.uid ?? 'cust_uid_001',
    email: opts?.email ?? 'investor@example.com',
    emailVerified: opts?.emailVerified ?? true,
    reload,
    getIdTokenResult,
  } as unknown as User;
  return { user, reload, getIdTokenResult };
}

function createReceiptFile(): File {
  return {
    name: 'wire_receipt.png',
    type: 'image/png',
    size: 1024,
  } as unknown as File;
}

beforeAll(() => {
  class MockFileReader {
    result: string | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    readAsDataURL() {
      this.result = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAEElEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      if (this.onload) this.onload();
    }
  }
  (globalThis as unknown as { FileReader: unknown }).FileReader = MockFileReader;
});

beforeEach(() => {
  mockStore.clear();
  recordedQueries.length = 0;
  recordedBatchWrites.length = 0;
  forceBatchErrorForPaths = new Set();
  forceReadErrorForPaths = new Set();
});

// ==================== 1. NO HARDCODED PAYMENT CREDENTIALS & BOOTSTRAP QUERIES ====================

describe('ORBITINVEST Deposit Configuration & Bootstrap Safety', () => {
  it('never ships hardcoded bank accounts, wallet addresses, or enabled payment methods', () => {
    expect(DEFAULT_PAYMENT_METHODS).toEqual([]);
    expect(DEFAULT_BANK_ACCOUNTS).toEqual([]);
    expect(DEFAULT_CRYPTO_NETWORKS).toEqual([]);
    expect(EXPECTED_FIREBASE_PROJECT_ID).toBe('pelagic-topic-q01dl');
  });

  it('queries bankDepositAccounts with BOTH isActive==true and isArchived==false to match firestore.rules', async () => {
    mockStore.set('bankDepositAccounts/bank_1', {
      id: 'bank_1',
      label: 'Escrow USD',
      bankName: 'Verified Bank',
      accountHolder: 'ORBITINVEST Treasury',
      accountNumber: '123456789',
      isActive: true,
      isArchived: false,
      isDefault: true,
      currency: 'USD',
    });
    mockStore.set('bankDepositAccounts/bank_archived', {
      id: 'bank_archived',
      label: 'Archived Bank',
      bankName: 'Old Bank',
      accountHolder: 'Old',
      accountNumber: '999999999',
      isActive: true,
      isArchived: true,
      isDefault: false,
      currency: 'USD',
    });

    const state = await loadPublicBootstrapState();
    const bankQuery = recordedQueries.find((q) => q.collectionPath === 'bankDepositAccounts');
    expect(bankQuery).toBeDefined();
    expect(bankQuery?.constraints).toEqual(
      expect.arrayContaining([
        { field: 'isActive', op: '==', value: true },
        { field: 'isArchived', op: '==', value: false },
      ])
    );
    expect(state.bankAccounts).toHaveLength(1);
    expect(state.bankAccounts[0].bank_name).toBe('Verified Bank');
  });

  it('reports uninitialized channels when Firestore has no payment config and never substitutes defaults', async () => {
    const center = await fetchCustomerDepositCenter({ uid: 'cust_uid_001' });
    expect(center.supportedMethods.bankTransfer.enabled).toBe(false);
    expect(center.supportedMethods.bankTransfer.status).toBe('uninitialized');
    expect(center.supportedMethods.bankTransfer.accounts).toEqual([]);

    expect(center.supportedMethods.bitcoin.enabled).toBe(false);
    expect(center.supportedMethods.bitcoin.status).toBe('uninitialized');
    expect(center.supportedMethods.bitcoin.network).toBeNull();

    expect(center.supportedMethods.usdt.enabled).toBe(false);
    expect(center.supportedMethods.usdt.status).toBe('uninitialized');
    expect(center.supportedMethods.usdt.networks).toEqual([]);
  });

  it('distinguishes disabled vs enabled payment channels from authoritative Firestore docs', async () => {
    mockStore.set('paymentMethods/bank_transfer', {
      id: 'bank_transfer',
      methodType: 'bank_transfer',
      isEnabled: false,
      bankName: null,
      accountHolder: null,
      accountNumber: null,
    });
    mockStore.set('paymentMethods/bitcoin', {
      id: 'bitcoin',
      methodType: 'bitcoin',
      isEnabled: true,
      walletAddress: 'bc1qvalidwalletaddress1234567890abcd',
    });
    mockStore.set('cryptoDepositNetworks/BTC_MAINNET', {
      id: 'BTC_MAINNET',
      methodType: 'bitcoin',
      assetSymbol: 'BTC',
      networkCode: 'BTC_MAINNET',
      networkLabel: 'Bitcoin Mainnet',
      receivingWalletAddress: 'bc1qvalidwalletaddress1234567890abcd',
      requiredConfirmations: 3,
      minAmountCents: 10000,
      maxAmountCents: 100000000,
      isEnabled: true,
    });

    const center = await fetchCustomerDepositCenter({ uid: 'cust_uid_001' });
    expect(center.supportedMethods.bankTransfer.status).toBe('disabled');
    expect(center.supportedMethods.bankTransfer.enabled).toBe(false);
    expect(center.supportedMethods.bitcoin.status).toBe('enabled');
    expect(center.supportedMethods.bitcoin.enabled).toBe(true);
    expect(center.supportedMethods.bitcoin.network?.receiving_wallet_address).toBe(
      'bc1qvalidwalletaddress1234567890abcd'
    );
    expect(center.supportedMethods.usdt.status).toBe('disabled');
    expect(center.supportedMethods.usdt.enabled).toBe(false);
  });

  it('never issues permission-denied reads to disabled cryptoDepositNetworks and exposes USDT cleanly once Super Admin enables it', async () => {
    mockStore.set('paymentMethods/bitcoin', {
      id: 'bitcoin',
      methodType: 'bitcoin',
      isEnabled: true,
      walletAddress: 'bc1qvalidwalletaddress1234567890abcd',
    });
    mockStore.set('cryptoDepositNetworks/BTC_MAINNET', {
      id: 'BTC_MAINNET',
      methodType: 'bitcoin',
      assetSymbol: 'BTC',
      networkCode: 'BTC_MAINNET',
      networkLabel: 'Bitcoin Mainnet',
      receivingWalletAddress: 'bc1qvalidwalletaddress1234567890abcd',
      requiredConfirmations: 3,
      minAmountCents: 10000,
      maxAmountCents: 100000000,
      isEnabled: true,
    });

    // Simulate live Firestore 403 PERMISSION_DENIED on disabled USDT docs
    forceReadErrorForPaths.add('cryptoDepositNetworks/USDT_TRC20');
    forceReadErrorForPaths.add('cryptoDepositNetworks/USDT_ERC20');
    forceReadErrorForPaths.add('cryptoDepositNetworks/USDT_BEP20');

    const boot = await loadPublicBootstrapState();
    expect(boot.paymentConfigStatus.loadErrors).toEqual([]);
    expect(boot.paymentConfigStatus.bitcoinEnabled).toBe(true);
    expect(boot.paymentConfigStatus.enabledUsdtNetworks).toEqual([]);

    const centerBefore = await fetchCustomerDepositCenter({ uid: 'cust_uid_001' });
    expect(centerBefore.configDiagnostics.loadErrors).toEqual([]);
    expect(centerBefore.supportedMethods.usdt.enabled).toBe(false);

    // Super Admin enables USDT_TRC20 -> atomically updates paymentMethods/usdt_trc20 & cryptoDepositNetworks/USDT_TRC20
    forceReadErrorForPaths.delete('cryptoDepositNetworks/USDT_TRC20');
    await superAdminSaveCryptoNetwork({
      adminUid: 'super_admin_uid',
      networkId: 'USDT_TRC20',
      receivingWalletAddress: 'TValidRealConfiguredAddress12345678',
      requiredConfirmations: 20,
      minAmountUsd: 100,
      maxAmountUsd: 100000,
      processingTimeLabel: '5–15 Minutes',
      instructions: 'Send TRC20 USDT.',
      networkWarning: 'TRC20 only.',
      isEnabled: true,
    });

    expect(mockStore.get('paymentMethods/usdt_trc20')?.isEnabled).toBe(true);
    const bootAfter = await loadPublicBootstrapState();
    expect(bootAfter.paymentConfigStatus.enabledUsdtNetworks).toEqual(['TRC20']);
    const centerAfter = await fetchCustomerDepositCenter({ uid: 'cust_uid_001' });
    expect(centerAfter.supportedMethods.usdt.enabled).toBe(true);
    expect(centerAfter.supportedMethods.usdt.networks).toHaveLength(1);
    expect(centerAfter.supportedMethods.usdt.networks[0].network_code).toBe('TRC20');
  });
});

// ==================== 2. SUPER ADMIN BASELINE SYNC ====================

describe('Super Admin Baseline Seeding & Error Visibility', () => {
  it('initializes paymentMethods and cryptoDepositNetworks strictly DISABLED with null credentials and never touches customer financial records', async () => {
    // Seed pre-existing customer financial record to guarantee preservation
    mockStore.set('customerCashAccounts/existing_cust', {
      userId: 'existing_cust',
      availableCents: 500000,
      totalDepositedCents: 500000,
    });
    mockStore.set('deposits/existing_dep', {
      id: 'existing_dep',
      userId: 'existing_cust',
      amountCents: 500000,
      status: 'APPROVED',
    });

    const report = await seedPlatformDefaultsIfSuperAdmin('super_admin_uid');
    expect(report.projectId).toBe('pelagic-topic-q01dl');
    expect(report.writtenCount).toBeGreaterThan(0);
    expect(report.errors).toEqual([]);

    const bankPm = mockStore.get('paymentMethods/bank_transfer');
    expect(bankPm?.isEnabled).toBe(false);
    expect(bankPm?.bankName).toBeNull();
    expect(bankPm?.accountNumber).toBeNull();

    const btcPm = mockStore.get('paymentMethods/bitcoin');
    expect(btcPm?.isEnabled).toBe(false);
    expect(btcPm?.walletAddress).toBeNull();

    for (const netId of ['BTC_MAINNET', 'USDT_TRC20', 'USDT_ERC20', 'USDT_BEP20']) {
      const net = mockStore.get(`cryptoDepositNetworks/${netId}`);
      expect(net).toBeDefined();
      expect(net?.isEnabled).toBe(false);
      expect(net?.receivingWalletAddress).toBeNull();
    }

    // Never invents bank accounts
    const inventedBanks = Array.from(mockStore.keys()).filter((k) => k.startsWith('bankDepositAccounts/'));
    expect(inventedBanks).toEqual([]);

    // Customer records preserved untouched
    expect(mockStore.get('customerCashAccounts/existing_cust')?.availableCents).toBe(500000);
    expect(mockStore.get('deposits/existing_dep')?.status).toBe('APPROVED');
  });

  it('isolates per-section Firestore errors and returns them visibly to Super Admin without aborting other sections', async () => {
    forceBatchErrorForPaths.add('paymentMethods');
    const report = await seedPlatformDefaultsIfSuperAdmin('super_admin_uid');
    expect(report.errors.some((e) => e.section === 'paymentMethods')).toBe(true);
    expect(report.succeededSections).toContain('depositRules');
    expect(report.succeededSections).toContain('cryptoDepositNetworks');
  });
});

// ==================== 3. CUSTOMER DEPOSIT SUBMISSION & AUTH CLAIMS ====================

describe('Customer Deposit Submission & Firebase Auth Claim Enforcement', () => {
  it('forces ID token refresh and rejects when email_verified token claim is false', async () => {
    const { user, reload, getIdTokenResult } = createMockFirebaseUser({
      emailVerified: true,
      tokenEmailVerified: false, // stale client state, unverified JWT claim
    });

    await expect(
      submitCustomerDeposit({
        firebaseUser: user,
        planCode: 'CASH',
        amountUsd: 500,
        paymentMethod: 'bank_transfer',
        transactionRef: 'WIRE-2026-001',
        receiptFile: createReceiptFile(),
      })
    ).rejects.toThrow(/6-digit verification code/i);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(getIdTokenResult).toHaveBeenCalledWith(true);
    expect(recordedBatchWrites).toHaveLength(0);
  });

  it('rejects deposit submission for suspended customers before Firestore write', async () => {
    mockStore.set('users/cust_suspended', { status: 'suspended', email: 's@example.com' });
    const { user } = createMockFirebaseUser({ uid: 'cust_suspended' });

    await expect(
      submitCustomerDeposit({
        firebaseUser: user,
        planCode: 'CASH',
        amountUsd: 500,
        paymentMethod: 'bank_transfer',
        transactionRef: 'WIRE-2026-002',
        receiptFile: createReceiptFile(),
      })
    ).rejects.toThrow(/suspended/i);
    expect(recordedBatchWrites).toHaveLength(0);
  });

  it('rejects clearly when Bank Transfer payment method is uninitialized (missing)', async () => {
    mockStore.set('users/cust_uid_001', { status: 'active' });
    const { user } = createMockFirebaseUser();

    await expect(
      submitCustomerDeposit({
        firebaseUser: user,
        planCode: 'CASH',
        amountUsd: 500,
        paymentMethod: 'bank_transfer',
        transactionRef: 'WIRE-2026-003',
        receiptFile: createReceiptFile(),
      })
    ).rejects.toThrow(/not yet initialized/i);
    expect(recordedBatchWrites).toHaveLength(0);
  });

  it('rejects clearly when Bank Transfer payment method is disabled', async () => {
    mockStore.set('users/cust_uid_001', { status: 'active' });
    mockStore.set('paymentMethods/bank_transfer', { id: 'bank_transfer', isEnabled: false });
    const { user } = createMockFirebaseUser();

    await expect(
      submitCustomerDeposit({
        firebaseUser: user,
        planCode: 'CASH',
        amountUsd: 500,
        paymentMethod: 'bank_transfer',
        transactionRef: 'WIRE-2026-004',
        receiptFile: createReceiptFile(),
      })
    ).rejects.toThrow(/currently disabled/i);
    expect(recordedBatchWrites).toHaveLength(0);
  });

  it('submits a compliant PENDING Bank Transfer deposit atomically with receipt when enabled', async () => {
    mockStore.set('users/cust_uid_001', { status: 'active' });
    mockStore.set('paymentMethods/bank_transfer', {
      id: 'bank_transfer',
      isEnabled: true,
      bankName: 'Verified Treasury Bank',
    });
    const { user, getIdTokenResult } = createMockFirebaseUser();

    const result = await submitCustomerDeposit({
      firebaseUser: user,
      planCode: 'CASH',
      amountUsd: 1250.5,
      paymentMethod: 'bank_transfer',
      transactionRef: 'WIRE-2026-9988',
      receiptFile: createReceiptFile(),
    });

    expect(getIdTokenResult).toHaveBeenCalledWith(true);
    expect(result.status).toBe('PENDING');

    const depositDoc = mockStore.get(`deposits/${result.depositId}`);
    expect(depositDoc).toBeDefined();
    expect(depositDoc?.userId).toBe('cust_uid_001');
    expect(depositDoc?.status).toBe('PENDING');
    expect(depositDoc?.reconciliationStatus).toBe('pending_verification');
    expect(depositDoc?.amountCents).toBe(125050);
    expect(depositDoc?.feeCents).toBe(0);
    expect(depositDoc?.reviewedAt).toBeUndefined();
    expect(depositDoc?.rejectionReason).toBeUndefined();

    const receiptDoc = mockStore.get(`depositReceipts/${String(depositDoc?.receiptId)}`);
    expect(receiptDoc).toBeDefined();
    expect(receiptDoc?.userId).toBe('cust_uid_001');
    expect(receiptDoc?.depositId).toBe(result.depositId);

    // Customer submission never touches customerCashAccounts or transactions
    expect(mockStore.get('customerCashAccounts/cust_uid_001')).toBeUndefined();
  });

  it('submits a compliant PENDING USDT TRC20 deposit only when USDT_TRC20 is enabled with valid wallet', async () => {
    mockStore.set('users/cust_uid_001', { status: 'active' });
    const { user } = createMockFirebaseUser();
    const validTrcTx = 'a'.repeat(64);

    // Missing USDT_TRC20 -> rejected
    await expect(
      submitCustomerDeposit({
        firebaseUser: user,
        planCode: 'CASH',
        amountUsd: 300,
        paymentMethod: 'usdt',
        networkCode: 'TRC20',
        transactionRef: validTrcTx,
        receiptFile: createReceiptFile(),
      })
    ).rejects.toThrow(/USDT \(TRC20\)/i);

    // Enable USDT_TRC20 with >= 26-char wallet -> succeeds
    mockStore.set('cryptoDepositNetworks/USDT_TRC20', {
      id: 'USDT_TRC20',
      methodType: 'usdt',
      assetSymbol: 'USDT',
      networkCode: 'TRC20',
      receivingWalletAddress: 'TValidRealConfiguredAddress12345678',
      isEnabled: true,
    });

    const res = await submitCustomerDeposit({
      firebaseUser: user,
      planCode: 'CASH',
      amountUsd: 300,
      paymentMethod: 'usdt',
      networkCode: 'TRC20',
      transactionRef: validTrcTx,
      receiptFile: createReceiptFile(),
    });
    expect(res.status).toBe('PENDING');
    expect(mockStore.get(`deposits/${res.depositId}`)?.networkCode).toBe('TRC20');
  });
});

// ==================== 4. SUPER ADMIN DEPOSIT APPROVAL, REJECTION & CONFIG GOVERNANCE ====================

describe('Super Admin Deposit Approval, Rejection & Payment Config Governance', () => {
  it('approves a pending deposit atomically and credits customerCashAccounts + ledger + audit logs', async () => {
    mockStore.set('deposits/dep_test_1', {
      id: 'dep_test_1',
      depositReference: 'DEP-2026-0001',
      userId: 'cust_uid_001',
      planCode: 'CASH',
      amountCents: 250000,
      paymentMethod: 'bank_transfer',
      transactionRef: 'WIRE-777',
      status: 'PENDING',
    });
    mockStore.set('customerCashAccounts/cust_uid_001', {
      userId: 'cust_uid_001',
      availableCents: 100000,
      reservedCents: 0,
      totalDepositedCents: 100000,
      totalWithdrawnCents: 0,
      totalFeesCents: 0,
      realizedPnlCents: 0,
    });

    await superAdminApproveDeposit({
      adminUid: 'super_admin_uid',
      depositDocId: 'dep_test_1',
      note: 'Settled in escrow bank statement',
    });

    expect(mockStore.get('deposits/dep_test_1')?.status).toBe('APPROVED');
    expect(mockStore.get('deposits/dep_test_1')?.lifecycleStatus).toBe('CREDITED');
    expect(mockStore.get('customerCashAccounts/cust_uid_001')?.availableCents).toBe(350000);
    expect(mockStore.get('customerCashAccounts/cust_uid_001')?.totalDepositedCents).toBe(350000);

    const txKeys = Array.from(mockStore.keys()).filter((k) => k.startsWith('transactions/'));
    const auditKeys = Array.from(mockStore.keys()).filter((k) => k.startsWith('depositAuditLogs/'));
    expect(txKeys).toHaveLength(1);
    expect(auditKeys).toHaveLength(1);
  });

  it('rejects a pending deposit cleanly without crediting customerCashAccounts', async () => {
    mockStore.set('deposits/dep_test_2', {
      id: 'dep_test_2',
      depositReference: 'DEP-2026-0002',
      userId: 'cust_uid_002',
      amountCents: 50000,
      status: 'PENDING',
    });

    await superAdminRejectDeposit({
      adminUid: 'super_admin_uid',
      depositDocId: 'dep_test_2',
      reason: 'Transfer reference not found on bank ledger',
    });

    expect(mockStore.get('deposits/dep_test_2')?.status).toBe('REJECTED');
    expect(mockStore.get('deposits/dep_test_2')?.rejectionReason).toContain('Transfer reference not found');
    expect(mockStore.get('customerCashAccounts/cust_uid_002')).toBeUndefined();
  });

  it('disables paymentMethods/bank_transfer automatically when the last active bank account is deactivated or archived', async () => {
    await superAdminSaveBankAccount({
      adminUid: 'super_admin_uid',
      docId: 'bank_primary',
      label: 'Primary Institutional Wire',
      bankName: 'First Republic Custody',
      accountHolder: 'ORBITINVEST LLC',
      accountNumber: '8800123456',
      currency: 'USD',
      processingTimeLabel: '1–2 Business Days',
      instructions: 'Include investor email in memo.',
      isActive: true,
      isDefault: true,
    });

    expect(mockStore.get('paymentMethods/bank_transfer')?.isEnabled).toBe(true);

    // Deactivate the only active bank account
    await superAdminUpdateBankAccountStatus({
      adminUid: 'super_admin_uid',
      accountDocId: 'bank_primary',
      mode: 'toggle_active',
    });

    expect(mockStore.get('bankDepositAccounts/bank_primary')?.isActive).toBe(false);
    expect(mockStore.get('paymentMethods/bank_transfer')?.isEnabled).toBe(false);
    expect(mockStore.get('paymentMethods/bank_transfer')?.accountNumber).toBeNull();
  });

  it('blocks enabling a crypto deposit network without a valid >= 26-character wallet address', async () => {
    await expect(
      superAdminSaveCryptoNetwork({
        adminUid: 'super_admin_uid',
        networkId: 'BTC_MAINNET',
        receivingWalletAddress: 'short',
        requiredConfirmations: 3,
        minAmountUsd: 100,
        maxAmountUsd: 100000,
        processingTimeLabel: '30–90 Minutes',
        instructions: 'Send BTC.',
        networkWarning: 'BTC only.',
        isEnabled: true,
      })
    ).rejects.toThrow(/minimum 26 characters/i);
  });
});

// ==================== 5. FIRESTORE SECURITY RULES & PROJECT ID VERIFICATION ====================

describe('Firestore Security Rules & Firebase Project Integrity', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const appletConfig = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
  ) as { projectId: string; firestoreDatabaseId: string };

  it('verifies Firebase projectId is pelagic-topic-q01dl', () => {
    expect(appletConfig.projectId).toBe('pelagic-topic-q01dl');
  });

  it('enforces that customers can only create their own PENDING deposits and cannot approve, update, or delete deposits', () => {
    const depositMatch = rulesText.match(/match \/deposits\/\{depositId\}[\s\S]*?\n    \}/);
    expect(depositMatch).not.toBeNull();
    const block = depositMatch![0];

    expect(block).toContain('isVerifiedUser()');
    expect(block).toContain('isNotSuspended()');
    expect(block).toContain('incoming().userId == request.auth.uid');
    expect(block).toContain("incoming().status == 'PENDING'");
    expect(block).toContain('paymentMethods/$(incoming().paymentMethod)).data.isEnabled == true');
    expect(block).toContain("cryptoDepositNetworks/$('USDT_' + incoming().networkCode)).data.isEnabled == true");
    expect(block).toContain('allow update: if isValidId(depositId) && isAdmin() && isSuperAdmin()');
    expect(block).toContain('allow delete: if false;');
  });

  it('blocks customers from writing to customerCashAccounts, transactions, investments, auditLogs, or depositAuditLogs', () => {
    const checkCollectionWriteIsSuperAdminOnly = (colPattern: RegExp) => {
      const m = rulesText.match(colPattern);
      expect(m).not.toBeNull();
      const block = m![0];
      expect(block).not.toMatch(/allow\s+(create|update|write)[^;]*request\.auth\.uid/);
      expect(block).not.toMatch(/allow\s+(create|update|write)[^;]*isVerifiedUser/);
    };

    checkCollectionWriteIsSuperAdminOnly(/match \/customerCashAccounts\/\{userId\}[\s\S]*?\n    \}/);
    checkCollectionWriteIsSuperAdminOnly(/match \/transactions\/\{transactionId\}[\s\S]*?\n    \}/);
    checkCollectionWriteIsSuperAdminOnly(/match \/investments\/\{investmentId\}[\s\S]*?\n    \}/);
    checkCollectionWriteIsSuperAdminOnly(/match \/auditLogs\/\{logId\}[\s\S]*?\n    \}/);
    checkCollectionWriteIsSuperAdminOnly(/match \/depositAuditLogs\/\{logId\}[\s\S]*?\n    \}/);
  });

  it('restricts paymentMethods, bankDepositAccounts, cryptoDepositNetworks, and depositRules writes strictly to Super Admin', () => {
    for (const pattern of [
      /match \/paymentMethods\/\{methodId\}[\s\S]*?\n    \}/,
      /match \/bankDepositAccounts\/\{accountId\}[\s\S]*?\n    \}/,
      /match \/cryptoDepositNetworks\/\{networkId\}[\s\S]*?\n    \}/,
      /match \/depositRules\/\{ruleId\}[\s\S]*?\n    \}/,
    ]) {
      const m = rulesText.match(pattern);
      expect(m).not.toBeNull();
      const block = m![0];
      expect(block).toContain('isSuperAdmin()');
      expect(block).not.toMatch(/allow\s+(create|update|delete|write)[^;]*isVerifiedUser/);
      expect(block).not.toMatch(/allow\s+(create|update|delete|write)[^;]*request\.auth\.uid/);
    }
  });
});
