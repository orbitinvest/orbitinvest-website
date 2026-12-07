import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Authoritative in-memory Firestore store shared across Admin writes,
// Customer reads, live onSnapshot listeners, and Express server-gate REST calls.
// ---------------------------------------------------------------------------
type DocRecord = Record<string, any>;

const store: Record<string, Map<string, DocRecord>> = {
  users: new Map(),
  investments: new Map(),
  customerCashAccounts: new Map(),
  withdrawalDestinations: new Map(),
  withdrawalRequests: new Map(),
  withdrawalFeeConfigs: new Map(),
  withdrawalEligibilityRules: new Map(),
  withdrawalAuditLogs: new Map(),
  auditLogs: new Map(),
  notifications: new Map(),
};

let failNextBatchCommit = false;
const docListeners = new Map<string, Set<(snap: any) => void>>();

function ensureCollection(name: string): Map<string, DocRecord> {
  if (!store[name]) store[name] = new Map();
  return store[name];
}

function makeDocSnap(col: string, id: string) {
  const data = ensureCollection(col).get(id);
  return {
    id,
    exists: () => Boolean(data),
    data: () => (data ? { ...data } : undefined),
  };
}

function notifyDocListeners(col: string, id: string) {
  const key = `${col}/${id}`;
  const listeners = docListeners.get(key);
  if (!listeners) return;
  const snap = makeDocSnap(col, id);
  for (const cb of listeners) {
    cb(snap);
  }
}

function resolveSentinels(payload: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  const nowIso = new Date().toISOString();
  for (const [k, v] of Object.entries(payload)) {
    if (v && typeof v === 'object' && v.__sentinel === 'serverTimestamp') {
      out[k] = nowIso;
    } else {
      out[k] = v;
    }
  }
  return out;
}

function runInMemoryQuery(qRef: any) {
  const colMap = ensureCollection(qRef._col);
  const filters: Array<{ field: string; op: string; value: any }> = qRef._filters || [];
  const docs: any[] = [];
  for (const [id, data] of colMap.entries()) {
    const match = filters.every((f) => {
      if (f.op === '==') return data[f.field] === f.value;
      return true;
    });
    if (match) {
      docs.push({
        id,
        exists: () => true,
        data: () => ({ ...data }),
      });
    }
  }
  return { docs, empty: docs.length === 0, size: docs.length };
}

vi.mock('../src/lib/firebase', () => ({
  db: { __mockDb: true },
  auth: { currentUser: null },
}));

vi.mock('../src/lib/translationClient', () => ({
  dispatchLocalizedCustomerEmail: vi.fn(async () => ({ ok: true })),
  loadLanguageSettings: vi.fn(async () => ({})),
  translateSupportReplyViaServer: vi.fn(async (x: string) => x),
  translateTextsServerDirect: vi.fn(async (items: string[]) => items),
  writeTranslationLog: vi.fn(async () => {}),
}));

vi.mock('firebase/firestore', () => ({
  doc: (_db: any, col: string, id: string) => ({ _type: 'doc', _col: col, _id: id }),
  collection: (_db: any, col: string) => ({ _type: 'collection', _col: col, _filters: [] }),
  where: (field: string, op: string, value: any) => ({ _type: 'where', field, op, value }),
  orderBy: () => ({ _type: 'orderBy' }),
  limit: () => ({ _type: 'limit' }),
  query: (base: any, ...constraints: any[]) => ({
    _type: 'query',
    _col: base._col,
    _filters: [
      ...(base._filters || []),
      ...constraints.filter((c) => c && c._type === 'where'),
    ],
  }),
  serverTimestamp: () => ({ __sentinel: 'serverTimestamp' }),
  Timestamp: {
    fromDate: (d: Date) => ({ toDate: () => d, toMillis: () => d.getTime() }),
    now: () => {
      const d = new Date();
      return { toDate: () => d, toMillis: () => d.getTime() };
    },
  },
  getDoc: async (ref: any) => makeDocSnap(ref._col, ref._id),
  getDocFromServer: async (ref: any) => makeDocSnap(ref._col, ref._id),
  getDocs: async (qRef: any) => runInMemoryQuery(qRef),
  getDocsFromServer: async (qRef: any) => runInMemoryQuery(qRef),
  setDoc: async (ref: any, data: Record<string, any>) => {
    ensureCollection(ref._col).set(ref._id, resolveSentinels(data));
    notifyDocListeners(ref._col, ref._id);
  },
  updateDoc: async (ref: any, data: Record<string, any>) => {
    const colMap = ensureCollection(ref._col);
    const existing = colMap.get(ref._id);
    if (!existing) throw new Error(`Document ${ref._col}/${ref._id} not found`);
    colMap.set(ref._id, { ...existing, ...resolveSentinels(data) });
    notifyDocListeners(ref._col, ref._id);
  },
  deleteDoc: async (ref: any) => {
    ensureCollection(ref._col).delete(ref._id);
    notifyDocListeners(ref._col, ref._id);
  },
  onSnapshot: (ref: any, onNext: (snap: any) => void) => {
    if (ref._type === 'doc') {
      const key = `${ref._col}/${ref._id}`;
      if (!docListeners.has(key)) docListeners.set(key, new Set());
      docListeners.get(key)!.add(onNext);
      onNext(makeDocSnap(ref._col, ref._id));
      return () => {
        docListeners.get(key)?.delete(onNext);
      };
    }
    onNext(runInMemoryQuery(ref));
    return () => {};
  },
  writeBatch: () => {
    const ops: Array<
      | { kind: 'update'; col: string; id: string; data: Record<string, any> }
      | { kind: 'set'; col: string; id: string; data: Record<string, any> }
    > = [];
    return {
      update(ref: any, data: Record<string, any>) {
        ops.push({ kind: 'update', col: ref._col, id: ref._id, data });
      },
      set(ref: any, data: Record<string, any>) {
        ops.push({ kind: 'set', col: ref._col, id: ref._id, data });
      },
      async commit() {
        if (failNextBatchCommit) {
          failNextBatchCommit = false;
          throw new Error('Simulated Firestore atomic batch write failure');
        }
        // Validate all update targets exist BEFORE mutating anything (atomic semantics)
        for (const op of ops) {
          if (op.kind === 'update' && !ensureCollection(op.col).has(op.id)) {
            throw new Error(`Atomic batch aborted: missing document ${op.col}/${op.id}`);
          }
        }
        const touched: Array<{ col: string; id: string }> = [];
        for (const op of ops) {
          const colMap = ensureCollection(op.col);
          if (op.kind === 'update') {
            const prev = colMap.get(op.id)!;
            colMap.set(op.id, { ...prev, ...resolveSentinels(op.data) });
          } else {
            colMap.set(op.id, resolveSentinels(op.data));
          }
          touched.push({ col: op.col, id: op.id });
        }
        for (const t of touched) {
          notifyDocListeners(t.col, t.id);
        }
      },
    };
  },
  runTransaction: vi.fn(),
}));

// Bridge server-side Firestore REST reads to the exact same authoritative store
vi.mock('../server/firebaseAuthVerify', async () => {
  const actual = await vi.importActual<typeof import('../server/firebaseAuthVerify')>(
    '../server/firebaseAuthVerify'
  );
  return {
    ...actual,
    verifyVerifiedCustomerIdToken: vi.fn(async (idToken: string) => {
      if (!idToken || !idToken.startsWith('valid-token:')) {
        throw new Error('Unauthorized token');
      }
      const uid = idToken.replace('valid-token:', '');
      const u = store.users.get(uid);
      return {
        uid,
        email: u?.email || `${uid}@orbitinvest.test`,
        emailVerified: true,
        isSuperAdmin: false,
      };
    }),
    fetchFirestoreDocumentRestDetailed: vi.fn(async (col: string, id: string) => {
      const data = ensureCollection(col).get(id);
      return {
        exists: Boolean(data),
        permissionDenied: false,
        data: data ? { ...data } : null,
      };
    }),
  };
});

// Import production modules AFTER mocks are wired
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../src/lib/firebase';
import { superAdminSetCustomerWithdrawalAccess } from '../src/lib/firestoreAdmin';
import {
  fetchCustomerWithdrawalOverview,
  resolveInvestmentMaturityIso,
} from '../src/lib/firestoreFinancials';
import { evaluateCustomerWithdrawalAccessGate } from '../src/lib/withdrawalGovernance';
import {
  getServerWithdrawalAccessStatus,
  validateServerWithdrawalRequestSubmission,
} from '../server/withdrawalGateService';
import { createApiRouter } from '../server/routes';
import { WithdrawalCenterPage } from '../src/components/WithdrawalCenterPage';

function encodeFirestoreValue(val: any): Record<string, any> {
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (val === null || val === undefined) return { nullValue: null };
  return { stringValue: String(val) };
}

function encodeFirestoreFields(obj: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = encodeFirestoreValue(v);
  }
  return out;
}

describe('ORBITINVEST Withdrawal Approval Synchronization — End-to-End Integration Suite (Tests 1–6)', () => {
  const CUSTOMER_UID = 'cust_sync_001';
  const ADMIN_UID = 'super_admin_001';
  const CUSTOMER_TOKEN = `valid-token:${CUSTOMER_UID}`;

  const originalFetch = globalThis.fetch;
  let httpServer: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    // Intercept Firestore REST runQuery calls so server/withdrawalGateService.ts reads
    // directly from the authoritative in-memory `store.investments` map.
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('firestore.googleapis.com') && url.includes(':runQuery')) {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        const uid = body?.structuredQuery?.where?.fieldFilter?.value?.stringValue || '';
        const rows: any[] = [];
        for (const [docId, inv] of store.investments.entries()) {
          if (inv.userId === uid) {
            rows.push({
              document: {
                name: `projects/test/databases/test/documents/investments/${docId}`,
                fields: encodeFirestoreFields(inv),
              },
            });
          }
        }
        return new Response(JSON.stringify(rows), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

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
    globalThis.fetch = originalFetch;
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  });

  beforeEach(() => {
    for (const col of Object.values(store)) col.clear();
    docListeners.clear();
    failNextBatchCommit = false;

    store.users.set(CUSTOMER_UID, {
      uid: CUSTOMER_UID,
      fullName: 'Adaeze Okonkwo',
      email: 'adaeze@orbitinvest.test',
      phone: '+1-555-0199',
      status: 'active',
      emailVerified: true,
      preferredLanguage: 'en',
      withdrawalAccessApproved: false,
      withdrawalAccessUpdatedAt: null,
      withdrawalAccessUpdatedBy: null,
      withdrawalAccessNote: null,
      createdAt: '2026-09-01T00:00:00.000Z',
    });

    store.customerCashAccounts.set(CUSTOMER_UID, {
      userId: CUSTOMER_UID,
      availableCents: 250_000,
      reservedCents: 0,
      totalDepositedCents: 250_000,
      totalWithdrawnCents: 0,
      totalFeesCents: 0,
      realizedPnlCents: 25_000,
    });
  });

  async function seedInvestment(opts: { id: string; maturityIso: string; status?: string }) {
    store.investments.set(opts.id, {
      id: opts.id,
      userId: CUSTOMER_UID,
      planCode: 'TMS',
      principalCents: 250_000,
      accruedProfitCents: 25_000,
      status: opts.status || 'active',
      startedAt: '2026-10-01T00:00:00.000Z',
      maturityAt: opts.maturityIso,
      maturityTimestamp: opts.maturityIso,
      completedAt: opts.status === 'completed' ? opts.maturityIso : null,
      superAdminCompletedBy: opts.status === 'completed' ? ADMIN_UID : null,
    });
  }

  async function apiGetAccessStatus() {
    const res = await fetch(`${baseUrl}/api/withdrawals/access-status`, {
      headers: { Authorization: `Bearer ${CUSTOMER_TOKEN}` },
    });
    return { status: res.status, body: await res.json() };
  }

  async function apiValidateWithdrawal(eligibleInvestmentId: string) {
    const res = await fetch(`${baseUrl}/api/withdrawals/validate-request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${CUSTOMER_TOKEN}`,
      },
      body: JSON.stringify({ eligibleInvestmentId }),
    });
    return { status: res.status, body: await res.json() };
  }

  async function loadOverview() {
    return fetchCustomerWithdrawalOverview({
      uid: CUSTOMER_UID,
      emailVerified: true,
      accountStatus: 'active',
      investments: [],
      paymentMethods: [],
    });
  }

  function renderWithdrawalPageHtml(
    overview: any,
    serverGate: any,
    userProfileOverride?: any
  ) {
    const userDoc = store.users.get(CUSTOMER_UID)!;
    const html = renderToStaticMarkup(
      React.createElement(WithdrawalCenterPage, {
        firebaseUser: {
          uid: CUSTOMER_UID,
          email: userDoc.email,
          emailVerified: true,
          getIdToken: async () => CUSTOMER_TOKEN,
        } as any,
        userProfile: userProfileOverride || {
          id: 1,
          uid: CUSTOMER_UID,
          fullName: userDoc.fullName,
          email: userDoc.email,
          phone: userDoc.phone,
          emailVerified: true,
          status: 'active',
          withdrawalAccessApproved: userDoc.withdrawalAccessApproved,
          withdrawalApprovedAt: userDoc.withdrawalAccessApproved ? userDoc.withdrawalAccessUpdatedAt : null,
          withdrawalApprovedBy: userDoc.withdrawalAccessApproved ? userDoc.withdrawalAccessUpdatedBy : null,
          withdrawalAccessUpdatedAt: userDoc.withdrawalAccessUpdatedAt,
          withdrawalAccessUpdatedBy: userDoc.withdrawalAccessUpdatedBy,
          withdrawalAccessNote: userDoc.withdrawalAccessNote,
          createdAt: userDoc.createdAt,
        },
        investments: overview.liveInvestments || [],
        paymentMethods: [],
        initialOverview: overview,
        initialServerGate: serverGate,
        onRefreshDashboard: async () => {},
      })
    );
    return html;
  }

  it('Test 1: Customer NOT approved and investment NOT matured -> not_approved_not_matured, explains both requirements, submission rejected', async () => {
    const futureDate = new Date(Date.now() + 45 * 86_400_000).toISOString();
    await seedInvestment({ id: 'inv_unmatured_1', maturityIso: futureDate, status: 'active' });

    const serverStatus = await apiGetAccessStatus();
    expect(serverStatus.status).toBe(200);
    expect(serverStatus.body.withdrawalEligibilityStatus).toBe('not_approved_not_matured');
    expect(serverStatus.body.withdrawalAccessApproved).toBe(false);
    expect(serverStatus.body.hasMaturedInvestment).toBe(false);
    expect(serverStatus.body.canAccessWithdrawalDashboard).toBe(false);

    const overview = await loadOverview();
    expect(overview.userApproval.withdrawalAccessApproved).toBe(false);
    expect(overview.governance.gateStatus).toBe('not_approved_not_matured');

    const html = renderWithdrawalPageHtml(overview, serverStatus.body);
    expect(html).toContain('Withdrawal Not Yet Available');
    expect(html).toContain('Super Admin Approval');
    expect(html).toContain('Investment Maturity');

    // Direct server validation MUST reject submission
    const validation = await apiValidateWithdrawal('inv_unmatured_1');
    expect(validation.status).toBe(403);
    expect(validation.body.withdrawalEligibilityStatus).toBe('not_approved_not_matured');
  });

  it('Test 2: Super Admin approves customer while investment NOT matured -> atomic write + notification + exact "Withdrawal Access Approved — Awaiting Investment Maturity" UI + submission still blocked', async () => {
    const futureDate = new Date(Date.now() + 30 * 86_400_000).toISOString();
    await seedInvestment({ id: 'inv_unmatured_2', maturityIso: futureDate, status: 'active' });

    // Attach live onSnapshot listener simulating open Customer Withdrawal page
    const pushedApprovalStates: boolean[] = [];
    const unsubscribe = onSnapshot(doc(db, 'users', CUSTOMER_UID), (snap) => {
      if (snap.exists()) {
        pushedApprovalStates.push(snap.data().withdrawalAccessApproved === true);
      }
    });
    expect(pushedApprovalStates).toEqual([false]);

    // Super Admin approves withdrawal access
    const adminResult = await superAdminSetCustomerWithdrawalAccess({
      adminUid: ADMIN_UID,
      userId: CUSTOMER_UID,
      approved: true,
      note: 'Verified KYC and account standing',
    });

    unsubscribe();

    expect(adminResult.withdrawalAccessApproved).toBe(true);
    expect(adminResult.eligibilityStatus).toBe('approved_awaiting_maturity');
    expect(adminResult.hasMaturedInvestment).toBe(false);
    expect(pushedApprovalStates).toEqual([false, true]); // Real-time onSnapshot pushed approval immediately

    // Authoritative users/{uid} document updated
    const userDoc = store.users.get(CUSTOMER_UID)!;
    expect(userDoc.withdrawalAccessApproved).toBe(true);
    expect(userDoc.withdrawalAccessUpdatedBy).toBe(ADMIN_UID);
    expect(typeof userDoc.withdrawalAccessUpdatedAt).toBe('string');

    // Notification + audit logs committed atomically
    const notifs = Array.from(store.notifications.values()).filter((n) => n.userId === CUSTOMER_UID);
    expect(notifs).toHaveLength(1);
    expect(notifs[0].title).toBe('Withdrawal Access Approved');
    expect(notifs[0].message).toContain(futureDate.slice(0, 10));
    expect(store.withdrawalAuditLogs.size).toBe(1);
    expect(store.auditLogs.size).toBe(1);

    // Server gate + customer overview synchronize immediately
    const serverStatus = await apiGetAccessStatus();
    expect(serverStatus.status).toBe(200);
    expect(serverStatus.body.withdrawalEligibilityStatus).toBe('approved_awaiting_maturity');
    expect(serverStatus.body.withdrawalAccessApproved).toBe(true);
    expect(serverStatus.body.hasMaturedInvestment).toBe(false);
    expect(serverStatus.body.canAccessWithdrawalDashboard).toBe(false);

    const overview = await loadOverview();
    expect(overview.userApproval.withdrawalAccessApproved).toBe(true);
    expect(overview.governance.gateStatus).toBe('approved_awaiting_maturity');

    // Customer UI MUST recognize approval & show exact approved-awaiting-maturity heading + maturity date, keeping submission blocked
    const html = renderWithdrawalPageHtml(overview, serverStatus.body);
    expect(html).toContain('Withdrawal Access Approved — Awaiting Investment Maturity');
    expect(html).toContain(futureDate.slice(0, 10));
    expect(html).not.toContain('Withdrawal Not Yet Available');
    expect(html).not.toContain('Submit Withdrawal Request');

    // Submission MUST STILL be rejected because maturity is NOT bypassed by admin approval
    const validation = await apiValidateWithdrawal('inv_unmatured_2');
    expect(validation.status).toBe(403);
    expect(validation.body.withdrawalEligibilityStatus).toBe('approved_awaiting_maturity');
    expect(validation.body.error).toMatch(/Withdrawal Access Approved — Awaiting Investment Maturity/i);
  });

  it('Test 3: Customer approved AND investment reaches maturity -> transitions automatically to eligible and unlocks withdrawal submission', async () => {
    const pastMaturity = new Date(Date.now() - 2 * 86_400_000).toISOString();
    await seedInvestment({ id: 'inv_matured_3', maturityIso: pastMaturity, status: 'active' });

    const adminResult = await superAdminSetCustomerWithdrawalAccess({
      adminUid: ADMIN_UID,
      userId: CUSTOMER_UID,
      approved: true,
    });
    expect(adminResult.eligibilityStatus).toBe('eligible');
    expect(adminResult.hasMaturedInvestment).toBe(true);

    const serverStatus = await apiGetAccessStatus();
    expect(serverStatus.status).toBe(200);
    expect(serverStatus.body.withdrawalEligibilityStatus).toBe('eligible');
    expect(serverStatus.body.canAccessWithdrawalDashboard).toBe(true);
    expect(serverStatus.body.maturedInvestmentIds).toContain('inv_matured_3');

    const overview = await loadOverview();
    expect(overview.governance.gateStatus).toBe('eligible');
    expect(overview.governance.eligible).toBe(true);

    // Server request validation SUCCEEDS
    const validation = await apiValidateWithdrawal('inv_matured_3');
    expect(validation.status).toBe(200);
    expect(validation.body.ok).toBe(true);
    expect(validation.body.withdrawalEligibilityStatus).toBe('eligible');

    // Customer UI unlocks the full withdrawal request dashboard
    const html = renderWithdrawalPageHtml(overview, serverStatus.body);
    expect(html).toContain('Withdrawal Eligibility Verification');
    expect(html).toContain('Eligible');
    expect(html).toContain('Withdrawal Tracking');
    expect(html).not.toContain('Withdrawal Not Yet Available');
    expect(html).not.toContain('Withdrawal Access Approved — Awaiting Investment Maturity');
  });

  it('Test 4: Customer NOT approved AND investment has matured -> matured_awaiting_admin_approval, withdrawal remains unavailable', async () => {
    const pastMaturity = new Date(Date.now() - 5 * 86_400_000).toISOString();
    await seedInvestment({ id: 'inv_matured_4', maturityIso: pastMaturity, status: 'matured' });

    const serverStatus = await apiGetAccessStatus();
    expect(serverStatus.status).toBe(200);
    expect(serverStatus.body.withdrawalEligibilityStatus).toBe('matured_awaiting_admin_approval');
    expect(serverStatus.body.hasMaturedInvestment).toBe(true);
    expect(serverStatus.body.withdrawalAccessApproved).toBe(false);
    expect(serverStatus.body.canAccessWithdrawalDashboard).toBe(false);

    const overview = await loadOverview();
    expect(overview.governance.gateStatus).toBe('matured_awaiting_admin_approval');

    const html = renderWithdrawalPageHtml(overview, serverStatus.body);
    expect(html).toContain('Awaiting Withdrawal Approval');
    expect(html).toContain('Investment Maturity: Completed');
    expect(html).toContain('Super Admin Approval: Pending');

    // Direct submission MUST be rejected until Super Admin approves
    const validation = await apiValidateWithdrawal('inv_matured_4');
    expect(validation.status).toBe(403);
    expect(validation.body.withdrawalEligibilityStatus).toBe('matured_awaiting_admin_approval');
  });

  it('Test 5: Super Admin revokes approval -> immediately disables withdrawal access via live snapshot & server gate and records audit trail', async () => {
    const pastMaturity = new Date(Date.now() - 3 * 86_400_000).toISOString();
    await seedInvestment({ id: 'inv_matured_5', maturityIso: pastMaturity, status: 'completed' });

    // First approve -> customer becomes eligible
    await superAdminSetCustomerWithdrawalAccess({
      adminUid: ADMIN_UID,
      userId: CUSTOMER_UID,
      approved: true,
    });
    const beforeRevoke = await apiValidateWithdrawal('inv_matured_5');
    expect(beforeRevoke.status).toBe(200);

    // Subscribe to live changes on users/{uid}
    const observed: boolean[] = [];
    const unsub = onSnapshot(doc(db, 'users', CUSTOMER_UID), (snap) => {
      observed.push(snap.data()?.withdrawalAccessApproved === true);
    });
    expect(observed).toEqual([true]);

    // Super Admin revokes approval
    const revokeResult = await superAdminSetCustomerWithdrawalAccess({
      adminUid: ADMIN_UID,
      userId: CUSTOMER_UID,
      approved: false,
      note: 'Compliance review hold',
    });
    unsub();

    expect(revokeResult.withdrawalAccessApproved).toBe(false);
    expect(revokeResult.previousApproved).toBe(true);
    expect(revokeResult.eligibilityStatus).toBe('matured_awaiting_admin_approval');
    expect(observed).toEqual([true, false]);

    // Server gate IMMEDIATELY blocks withdrawal requests again
    const afterRevoke = await apiValidateWithdrawal('inv_matured_5');
    expect(afterRevoke.status).toBe(403);
    expect(afterRevoke.body.withdrawalEligibilityStatus).toBe('matured_awaiting_admin_approval');

    // Audit trail contains BOTH approve and revoke records
    const auditActions = Array.from(store.withdrawalAuditLogs.values()).map((a) => a.action);
    expect(auditActions).toContain('APPROVE_CUSTOMER_WITHDRAWAL_ACCESS');
    expect(auditActions).toContain('REVOKE_CUSTOMER_WITHDRAWAL_ACCESS');
  });

  it('Test 6: App refresh / new device login (zero local cache) -> approval state, maturity date, and eligibility remain 100% synchronized', async () => {
    const futureDate = new Date(Date.now() + 60 * 86_400_000).toISOString();
    // Test maturityTimestamp precedence even if maturityAt is absent
    store.investments.set('inv_ts_only', {
      id: 'inv_ts_only',
      userId: CUSTOMER_UID,
      planCode: 'OMP',
      principalCents: 100_000,
      accruedProfitCents: 0,
      status: 'active',
      startedAt: '2026-10-01T00:00:00.000Z',
      maturityTimestamp: futureDate,
    });
    expect(resolveInvestmentMaturityIso(store.investments.get('inv_ts_only')!)).toBe(futureDate);

    await superAdminSetCustomerWithdrawalAccess({
      adminUid: ADMIN_UID,
      userId: CUSTOMER_UID,
      approved: true,
    });

    // Simulate a brand new device / full refresh reading fresh from Firestore & Server API with stale/empty local props
    const freshOverview = await loadOverview();
    const freshServerStatus = await getServerWithdrawalAccessStatus(CUSTOMER_TOKEN);
    const gateCheck = evaluateCustomerWithdrawalAccessGate({
      investments: freshOverview.liveInvestments.map((i) => ({
        id: i.docId,
        planCode: i.plan_code,
        principalCents: i.principalCents,
        accruedProfitCents: i.accruedProfitCents,
        status: i.status,
        startedAt: i.started_at,
        maturityAt: i.maturity_at || null,
        completedAt: i.completedAt,
        superAdminCompletedBy: i.superAdminCompletedBy,
      })),
      withdrawalAccessApproved: freshOverview.userApproval.withdrawalAccessApproved,
      withdrawalApprovedAt: freshOverview.userApproval.withdrawalApprovedAt,
      withdrawalApprovedBy: freshOverview.userApproval.withdrawalApprovedBy,
    });

    expect(freshOverview.userApproval.withdrawalAccessApproved).toBe(true);
    expect(freshOverview.userApproval.withdrawalApprovedBy).toBe(ADMIN_UID);
    expect(freshServerStatus.withdrawalAccessApproved).toBe(true);
    expect(freshServerStatus.withdrawalApprovedBy).toBe(ADMIN_UID);
    expect(freshServerStatus.withdrawalEligibilityStatus).toBe('approved_awaiting_maturity');
    expect(gateCheck.withdrawalEligibilityStatus).toBe('approved_awaiting_maturity');
    expect(freshServerStatus.investmentMaturityDate).toBe(futureDate);
    expect(gateCheck.investmentMaturityDate).toBe(futureDate);

    // Even if parent userProfile prop is stale (withdrawalAccessApproved: false), WithdrawalCenterPage uses authoritative fresh overview + server gate
    const staleProfileHtml = renderWithdrawalPageHtml(freshOverview, freshServerStatus, {
      id: 1,
      uid: CUSTOMER_UID,
      fullName: 'Adaeze Okonkwo',
      email: 'adaeze@orbitinvest.test',
      phone: '+1-555-0199',
      emailVerified: true,
      status: 'active',
      withdrawalAccessApproved: false, // stale prop!
      createdAt: '2026-09-01T00:00:00.000Z',
    });
    expect(staleProfileHtml).toContain('Withdrawal Access Approved — Awaiting Investment Maturity');
  });

  it('Atomicity Guard: Notification is NEVER created if users/{uid} approval update fails', async () => {
    const futureDate = new Date(Date.now() + 20 * 86_400_000).toISOString();
    await seedInvestment({ id: 'inv_atomic_1', maturityIso: futureDate, status: 'active' });

    // Case A: Simulated Firestore batch failure
    failNextBatchCommit = true;
    await expect(
      superAdminSetCustomerWithdrawalAccess({
        adminUid: ADMIN_UID,
        userId: CUSTOMER_UID,
        approved: true,
      })
    ).rejects.toThrow(/batch write failure/i);
    expect(store.users.get(CUSTOMER_UID)!.withdrawalAccessApproved).toBe(false);
    expect(store.notifications.size).toBe(0);
    expect(store.withdrawalAuditLogs.size).toBe(0);

    // Case B: Non-existent customer document
    await expect(
      superAdminSetCustomerWithdrawalAccess({
        adminUid: ADMIN_UID,
        userId: 'non_existent_customer_uid',
        approved: true,
      })
    ).rejects.toThrow(/was not found/i);
    expect(store.notifications.size).toBe(0);
  });

  it('Security Rules Audit: firestore.rules enforces Super Admin-only approval fields AND maturity + approval on withdrawalRequests create', () => {
    const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
    const rulesText = fs.readFileSync(rulesPath, 'utf8');

    // 1. Customer & non-super-admin cannot touch withdrawal approval fields on users/{uid}
    expect(rulesText).toMatch(/hasAny\(\[\s*'withdrawalAccessApproved'/);
    expect(rulesText).toMatch(/withdrawalAccessUpdatedAt/);
    expect(rulesText).toMatch(/withdrawalAccessUpdatedBy/);

    // 2. Helper reads single authoritative users/{uid}.withdrawalAccessApproved == true
    expect(rulesText).toContain('function hasSuperAdminWithdrawalApproval()');
    expect(rulesText).toContain(
      'get(/databases/$(database)/documents/users/$(request.auth.uid)).data.withdrawalAccessApproved == true'
    );

    // 3. withdrawalRequests create enforces BOTH Super Admin approval AND maturity timestamp/status
    expect(rulesText).toContain('hasSuperAdminWithdrawalApproval()');
    expect(rulesText).toContain("data.status in ['completed', 'matured']");
    expect(rulesText).toContain(
      'request.time >= get(/databases/$(database)/documents/investments/$(incoming().eligibleCompletedInvestmentId)).data.maturityTimestamp'
    );
  });
});
