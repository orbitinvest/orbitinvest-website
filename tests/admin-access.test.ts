import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { User } from 'firebase/auth';

const mockDoc = vi.fn();
const mockGetDoc = vi.fn();
const mockGetDocFromServer = vi.fn();

vi.mock('firebase/firestore', async () => {
  const actual = await vi.importActual<typeof import('firebase/firestore')>('firebase/firestore');
  return {
    ...actual,
    doc: (...args: unknown[]) => mockDoc(...args),
    getDoc: (...args: unknown[]) => mockGetDoc(...args),
    getDocFromServer: (...args: unknown[]) => mockGetDocFromServer(...args),
  };
});

vi.mock('../src/lib/firebase', () => ({
  db: { __mockDb: true },
  auth: { currentUser: null },
  FIREBASE_PROJECT_ID: 'pelagic-topic-q01dl',
  FIRESTORE_DATABASE_ID: 'ai-studio-eb3efc41-e0d9-4585-88c5-8ebee4e77a9a',
  OperationType: {
    CREATE: 'create',
    UPDATE: 'update',
    DELETE: 'delete',
    LIST: 'list',
    GET: 'get',
    WRITE: 'write',
  },
  handleFirestoreError: vi.fn((err: unknown) => {
    throw err instanceof Error ? err : new Error(String(err));
  }),
}));

import {
  bootstrapSuperAdminAllowlist,
  evaluateAdminAllowlistDocument,
  verifyFirebaseAdminAccess,
} from '../src/lib/firestoreStore';
import {
  evaluateServerAdminDocument,
  fetchFirestoreDocumentRestDetailed,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
} from '../server/firebaseAuthVerify';

const SUPER_ADMIN_UID = 'YRsrSym3t7eve9BOvQkKjzRakEq2';
const SUPER_ADMIN_EMAIL = 'kingsleyajayi112@gmail.com';

function createMockFirebaseUser(overrides?: Partial<{
  uid: string;
  email: string | null;
  emailVerified: boolean;
  claims: Record<string, unknown>;
  reloadImpl: () => Promise<void>;
}>): User {
  const claims = overrides?.claims ?? { email_verified: true };
  return {
    uid: overrides?.uid ?? SUPER_ADMIN_UID,
    email: overrides?.email !== undefined ? overrides.email : SUPER_ADMIN_EMAIL,
    emailVerified: overrides?.emailVerified ?? true,
    reload: vi.fn(overrides?.reloadImpl ?? (async () => {})),
    getIdToken: vi.fn(async () => 'mock-id-token'),
    getIdTokenResult: vi.fn(async () => ({
      token: 'mock-id-token',
      claims,
    })),
  } as unknown as User;
}

describe('ORBITINVEST Super Admin Authentication & Firestore Verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, col: string, id: string) => ({
      path: `${col}/${id}`,
      id,
    }));
  });

  it('uses exclusively pelagic-topic-q01dl and ai-studio-eb3efc41-e0d9-4585-88c5-8ebee4e77a9a across all active config files', () => {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const appletConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      projectId: string;
      authDomain: string;
      storageBucket: string;
      firestoreDatabaseId: string;
    };
    const firebaseJson = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'firebase.json'), 'utf8')
    ) as { firestore?: { database?: string } };
    const firebaserc = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), '.firebaserc'), 'utf8')
    ) as { projects?: { default?: string } };

    expect(appletConfig.projectId).toBe('pelagic-topic-q01dl');
    expect(appletConfig.authDomain).toBe('pelagic-topic-q01dl.firebaseapp.com');
    expect(appletConfig.storageBucket).toBe('pelagic-topic-q01dl.firebasestorage.app');
    expect(appletConfig.firestoreDatabaseId).toBe('ai-studio-eb3efc41-e0d9-4585-88c5-8ebee4e77a9a');
    expect(firebaseJson.firestore?.database).toBe('ai-studio-eb3efc41-e0d9-4585-88c5-8ebee4e77a9a');
    expect(firebaserc.projects?.default).toBe('pelagic-topic-q01dl');
    expect(FIREBASE_PROJECT_ID).toBe(appletConfig.projectId);
    expect(FIRESTORE_DATABASE_ID).toBe(appletConfig.firestoreDatabaseId);
  });

  it('authorizes the existing Super Admin when Document ID and uid field both match YRsrSym3t7eve9BOvQkKjzRakEq2', async () => {
    mockGetDocFromServer.mockResolvedValue({
      exists: () => true,
      data: () => ({
        uid: SUPER_ADMIN_UID,
        role: 'super_admin',
        status: 'active',
        email: SUPER_ADMIN_EMAIL,
      }),
    });

    const user = createMockFirebaseUser();
    const res = await verifyFirebaseAdminAccess(user);

    expect(mockDoc).toHaveBeenCalledWith(expect.anything(), 'admins', SUPER_ADMIN_UID);
    expect(res.uid).toBe(SUPER_ADMIN_UID);
    expect(res.adminDocPath).toBe(`admins/${SUPER_ADMIN_UID}`);
    expect(res.adminDocExists).toBe(true);
    expect(res.adminDocUid).toBe(SUPER_ADMIN_UID);
    expect(res.adminDocUidMatches).toBe(true);
    expect(res.adminDocStatus).toBe('active');
    expect(res.allowlistRole).toBe('super_admin');
    expect(res.allowlistActive).toBe(true);
    expect(res.isAuthorizedAdmin).toBe(true);
    expect(res.isSuperAdmin).toBe(true);
    expect(res.lookupError).toBeNull();
    expect(res.projectId).toBe('pelagic-topic-q01dl');
    expect(res.firestoreDatabaseId).toBe('ai-studio-eb3efc41-e0d9-4585-88c5-8ebee4e77a9a');
  });

  it('rejects access when the internal uid field does not match the signed-in Firebase Auth UID', async () => {
    mockGetDocFromServer.mockResolvedValue({
      exists: () => true,
      data: () => ({
        uid: 'DIFFERENT_UID_12345',
        role: 'super_admin',
        status: 'active',
      }),
    });

    const user = createMockFirebaseUser();
    const res = await verifyFirebaseAdminAccess(user);

    expect(res.adminDocExists).toBe(true);
    expect(res.adminDocUidMatches).toBe(false);
    expect(res.allowlistActive).toBe(false);
    expect(res.isAuthorizedAdmin).toBe(false);
    expect(res.isSuperAdmin).toBe(false);
  });

  it('rejects access when admin document status is not active or role is invalid', () => {
    const inactive = evaluateAdminAllowlistDocument(
      { uid: SUPER_ADMIN_UID, role: 'super_admin', status: 'suspended' },
      SUPER_ADMIN_UID
    );
    expect(inactive.allowlistActive).toBe(false);

    const badRole = evaluateAdminAllowlistDocument(
      { uid: SUPER_ADMIN_UID, role: 'viewer', status: 'active' },
      SUPER_ADMIN_UID
    );
    expect(badRole.allowlistActive).toBe(false);
  });

  it('rejects non-admin accounts with no matching admins/{uid} document', async () => {
    mockGetDocFromServer.mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });

    const user = createMockFirebaseUser({
      uid: 'regularCustomerUid999',
      email: 'investor@example.com',
    });
    const res = await verifyFirebaseAdminAccess(user);

    expect(res.adminDocExists).toBe(false);
    expect(res.isAuthorizedAdmin).toBe(false);
    expect(res.isSuperAdmin).toBe(false);
  });

  it('rejects unverified email accounts even if an active admins/{uid} document exists', async () => {
    mockGetDocFromServer.mockResolvedValue({
      exists: () => true,
      data: () => ({
        uid: SUPER_ADMIN_UID,
        role: 'super_admin',
        status: 'active',
      }),
    });

    const user = createMockFirebaseUser({
      emailVerified: false,
      claims: { email_verified: false },
    });
    const res = await verifyFirebaseAdminAccess(user);

    expect(res.emailVerified).toBe(false);
    expect(res.isAuthorizedAdmin).toBe(false);
    expect(res.isSuperAdmin).toBe(false);
  });

  it('recovers cleanly via getDoc fallback when getDocFromServer hits a transient offline error', async () => {
    mockGetDocFromServer.mockRejectedValue(
      new Error('Failed to get document because the client is offline.')
    );
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        uid: SUPER_ADMIN_UID,
        role: 'super_admin',
        status: 'active',
      }),
    });

    const user = createMockFirebaseUser();
    const res = await verifyFirebaseAdminAccess(user);

    expect(mockGetDocFromServer).toHaveBeenCalledTimes(1);
    expect(mockGetDoc).toHaveBeenCalledTimes(1);
    expect(res.isAuthorizedAdmin).toBe(true);
    expect(res.isSuperAdmin).toBe(true);
    expect(res.lookupError).toBeNull();
  });

  it('validates server-side admin document UID, status, and role strictly', () => {
    expect(
      evaluateServerAdminDocument(
        { uid: SUPER_ADMIN_UID, role: 'super_admin', status: 'active' },
        SUPER_ADMIN_UID
      )
    ).toEqual({ isAdmin: true, isSuperAdmin: true, role: 'super_admin' });

    expect(
      evaluateServerAdminDocument(
        { uid: 'OTHER_UID', role: 'super_admin', status: 'active' },
        SUPER_ADMIN_UID
      )
    ).toEqual({ isAdmin: false, isSuperAdmin: false, role: null });

    expect(
      evaluateServerAdminDocument(
        { uid: SUPER_ADMIN_UID, role: 'analyst', status: 'active' },
        SUPER_ADMIN_UID
      )
    ).toEqual({ isAdmin: false, isSuperAdmin: false, role: null });

    expect(
      evaluateServerAdminDocument(
        { uid: SUPER_ADMIN_UID, role: 'super_admin', status: 'disabled' },
        SUPER_ADMIN_UID
      )
    ).toEqual({ isAdmin: false, isSuperAdmin: false, role: null });
  });

  it('surfaces permission-denied explicitly instead of disguising it as document-not-found', async () => {
    const permErr = Object.assign(new Error('Missing or insufficient permissions.'), {
      code: 'permission-denied',
    });
    mockGetDocFromServer.mockRejectedValue(permErr);

    const user = createMockFirebaseUser();
    const res = await verifyFirebaseAdminAccess(user);

    expect(res.httpStatus).toBe(403);
    expect(res.permissionDenied).toBe(true);
    expect(res.lookupError).toContain('PERMISSION_DENIED');
    expect(res.isAuthorizedAdmin).toBe(false);
  });

  it('preserves strict firestore.rules self-read and Super Admin validation without weakening rules', () => {
    const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
    const rulesContent = fs.readFileSync(rulesPath, 'utf8');

    expect(rulesContent).toContain('match /admins/{adminUid}');
    expect(rulesContent).toContain('allow get: if isValidId(adminUid) && (isOwner(adminUid) || isAdmin());');
    expect(rulesContent).toContain("get(/databases/$(database)/documents/admins/$(request.auth.uid)).data.role == 'super_admin'");
    expect(rulesContent).toContain("get(/databases/$(database)/documents/admins/$(request.auth.uid)).data.status == 'active'");
  });

  it('queries Firestore REST API exclusively against pelagic-topic-q01dl and named DB (never default) and decodes 200/404/403 accurately', async () => {
    const expectedResourcePath = `projects/pelagic-topic-q01dl/databases/ai-studio-eb3efc41-e0d9-4585-88c5-8ebee4e77a9a/documents/admins/${SUPER_ADMIN_UID}`;
    const expectedUrl = `https://firestore.googleapis.com/v1/${expectedResourcePath}`;

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      // 200 OK
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            name: expectedResourcePath,
            fields: {
              uid: { stringValue: SUPER_ADMIN_UID },
              role: { stringValue: 'super_admin' },
              status: { stringValue: 'active' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      const okRes = await fetchFirestoreDocumentRestDetailed('admins', SUPER_ADMIN_UID, 'test-id-token');
      expect(fetchSpy).toHaveBeenLastCalledWith(
        expectedUrl,
        expect.objectContaining({
          headers: expect.objectContaining({
            Accept: 'application/json',
            Authorization: 'Bearer test-id-token',
          }),
        })
      );
      expect(expectedUrl).not.toContain('(default)');
      expect(okRes.httpStatus).toBe(200);
      expect(okRes.exists).toBe(true);
      expect(okRes.resourcePath).toBe(expectedResourcePath);
      expect(okRes.data).toEqual({
        uid: SUPER_ADMIN_UID,
        role: 'super_admin',
        status: 'active',
      });
      expect(okRes.errorMessage).toBeNull();

      // 404 NOT_FOUND preserves verbatim Google Firestore error message
      const verbatim404 = `Document "${expectedResourcePath}" not found.`;
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 404, message: verbatim404, status: 'NOT_FOUND' },
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        )
      );
      const notFoundRes = await fetchFirestoreDocumentRestDetailed('admins', SUPER_ADMIN_UID, 'test-id-token');
      expect(notFoundRes.httpStatus).toBe(404);
      expect(notFoundRes.exists).toBe(false);
      expect(notFoundRes.permissionDenied).toBe(false);
      expect(notFoundRes.resourcePath).toBe(expectedResourcePath);
      expect(notFoundRes.errorMessage).toBe(verbatim404);

      // 403 PERMISSION_DENIED
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 403, message: 'Missing or insufficient permissions.', status: 'PERMISSION_DENIED' },
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        )
      );
      const deniedRes = await fetchFirestoreDocumentRestDetailed('admins', SUPER_ADMIN_UID, 'test-id-token');
      expect(deniedRes.httpStatus).toBe(403);
      expect(deniedRes.exists).toBe(false);
      expect(deniedRes.permissionDenied).toBe(true);
      expect(deniedRes.errorMessage).toBe('Missing or insufficient permissions.');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('cross-checks client Web SDK when server REST reports 404 and authorizes immediately if client SDK finds active doc', async () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {};
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    try {
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            httpStatus: 404,
            adminDocExists: false,
            adminDocUid: null,
            adminDocUidMatches: false,
            adminDocStatus: null,
            allowlistRole: null,
            allowlistActive: false,
            permissionDenied: false,
            firestoreErrorMessage: `Document "projects/pelagic-topic-q01dl/databases/ai-studio-eb3efc41-e0d9-4585-88c5-8ebee4e77a9a/documents/admins/${SUPER_ADMIN_UID}" not found.`,
            lookupError: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      mockGetDocFromServer.mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          uid: SUPER_ADMIN_UID,
          role: 'super_admin',
          status: 'active',
        }),
      });

      const user = createMockFirebaseUser();
      const res = await verifyFirebaseAdminAccess(user);

      expect(res.verificationSource).toBe('client_sdk');
      expect(res.httpStatus).toBe(200);
      expect(res.adminDocExists).toBe(true);
      expect(res.isAuthorizedAdmin).toBe(true);
      expect(res.isSuperAdmin).toBe(true);
      expect(res.firestoreErrorMessage).toBeNull();
    } finally {
      fetchSpy.mockRestore();
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it('preserves verbatim 404 diagnostics when both server REST and Web SDK confirm not found, and never fabricates 404 on offline errors', async () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {};
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    try {
      const verbatim404 = `Document "projects/pelagic-topic-q01dl/databases/ai-studio-eb3efc41-e0d9-4585-88c5-8ebee4e77a9a/documents/admins/${SUPER_ADMIN_UID}" not found.`;
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            httpStatus: 404,
            adminDocExists: false,
            adminDocUid: null,
            adminDocUidMatches: false,
            adminDocStatus: null,
            allowlistRole: null,
            allowlistActive: false,
            permissionDenied: false,
            firestoreErrorMessage: verbatim404,
            lookupError: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
      mockGetDocFromServer.mockResolvedValueOnce({
        exists: () => false,
        data: () => undefined,
      });

      const notFoundCheck = await verifyFirebaseAdminAccess(createMockFirebaseUser());
      expect(notFoundCheck.httpStatus).toBe(404);
      expect(notFoundCheck.verificationSource).toBe('server_rest');
      expect(notFoundCheck.firestoreErrorMessage).toBe(verbatim404);
      expect(notFoundCheck.isAuthorizedAdmin).toBe(false);

      // Server returns 401 + Client SDK is offline -> must NOT fabricate httpStatus 404
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: 'Token verification failed' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        )
      );
      mockGetDocFromServer.mockRejectedValueOnce(new Error('Failed to get document because the client is offline.'));
      mockGetDoc.mockRejectedValue(new Error('Failed to get document because the client is offline.'));

      const offlineCheck = await verifyFirebaseAdminAccess(createMockFirebaseUser());
      expect(offlineCheck.httpStatus).toBeNull();
      expect(offlineCheck.lookupError).toContain('Server admin-verify failed (HTTP 401: Token verification failed)');
      expect(offlineCheck.lookupError).toContain('client is offline');
      expect(offlineCheck.isAuthorizedAdmin).toBe(false);
    } finally {
      fetchSpy.mockRestore();
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it('activates designated Super Admin via POST /api/auth/admin-bootstrap and rejects non-owner accounts', async () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {};
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    try {
      // Non-owner UID must be rejected immediately without hitting server
      const intruder = createMockFirebaseUser({
        uid: 'otherUserUid1234567890123456',
        email: 'other@example.com',
      });
      await expect(bootstrapSuperAdminAllowlist(intruder)).rejects.toThrow(/restricted/i);
      expect(fetchSpy).not.toHaveBeenCalled();

      // Designated verified owner activates via server REST route
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            uid: SUPER_ADMIN_UID,
            email: SUPER_ADMIN_EMAIL,
            emailVerified: true,
            signInProvider: 'google.com',
            httpStatus: 200,
            adminDocExists: true,
            adminDocUid: SUPER_ADMIN_UID,
            adminDocUidMatches: true,
            adminDocStatus: 'active',
            allowlistRole: 'super_admin',
            allowlistActive: true,
            isAuthorizedAdmin: true,
            isSuperAdmin: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      const owner = createMockFirebaseUser();
      const activated = await bootstrapSuperAdminAllowlist(owner);

      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/auth/admin-bootstrap',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer mock-id-token',
          }),
        })
      );
      expect(activated.isAuthorizedAdmin).toBe(true);
      expect(activated.isSuperAdmin).toBe(true);
      expect(activated.httpStatus).toBe(200);
      expect(activated.adminDocExists).toBe(true);
    } finally {
      fetchSpy.mockRestore();
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it('skips redundant user.reload() and forced token refresh when email is already verified, unless forceRefresh is true', async () => {
    mockGetDocFromServer.mockResolvedValue({
      exists: () => true,
      data: () => ({
        uid: SUPER_ADMIN_UID,
        role: 'super_admin',
        status: 'active',
      }),
    });

    const user = createMockFirebaseUser({ emailVerified: true });
    const fastRes = await verifyFirebaseAdminAccess(user);
    expect(fastRes.isAuthorizedAdmin).toBe(true);
    expect(user.reload).not.toHaveBeenCalled();
    expect(user.getIdTokenResult).toHaveBeenCalledWith(false);

    vi.clearAllMocks();
    mockGetDocFromServer.mockResolvedValue({
      exists: () => true,
      data: () => ({
        uid: SUPER_ADMIN_UID,
        role: 'super_admin',
        status: 'active',
      }),
    });

    const forcedRes = await verifyFirebaseAdminAccess(user, { forceRefresh: true });
    expect(forcedRes.isAuthorizedAdmin).toBe(true);
    expect(user.reload).toHaveBeenCalledTimes(1);
    expect(user.getIdTokenResult).toHaveBeenCalledWith(true);
  });

  it('coalesces concurrent verifyFirebaseAdminAccess calls for the same UID into a single lookup', async () => {
    let resolveDoc!: (val: unknown) => void;
    mockGetDocFromServer.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDoc = resolve;
        })
    );

    const user = createMockFirebaseUser();
    const p1 = verifyFirebaseAdminAccess(user);
    const p2 = verifyFirebaseAdminAccess(user);

    // Wait a tick for getIdTokenResult to resolve and reach getDocFromServer
    await new Promise((r) => setTimeout(r, 10));
    resolveDoc({
      exists: () => true,
      data: () => ({
        uid: SUPER_ADMIN_UID,
        role: 'super_admin',
        status: 'active',
      }),
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.isAuthorizedAdmin).toBe(true);
    expect(r2.isAuthorizedAdmin).toBe(true);
    expect(mockGetDocFromServer).toHaveBeenCalledTimes(1);
  });
});
