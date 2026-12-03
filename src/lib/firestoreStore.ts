import { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { LanguageCode } from '../types';

export interface FirebaseAdminCheckResult {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  signInProvider: string | null;
  hasAdminClaim: boolean;
  hasSuperAdminClaim: boolean;
  allowlistActive: boolean;
  allowlistRole: string | null;
  isAuthorizedAdmin: boolean;
  isSuperAdmin: boolean;
  isBootstrapCandidate: boolean;
  projectId: string;
  firestoreDatabaseId: string;
  adminDocPath: string;
  resourcePath: string;
  verificationSource: 'server_rest' | 'client_sdk' | 'none';
  httpStatus: number | null;
  adminDocExists: boolean;
  adminDocUid: string | null;
  adminDocUidMatches: boolean;
  adminDocStatus: string | null;
  permissionDenied: boolean;
  firestoreErrorMessage: string | null;
  lookupError: string | null;
}

export function evaluateAdminAllowlistDocument(
  data: Record<string, unknown> | undefined,
  expectedUid: string
): {
  adminDocExists: boolean;
  adminDocUid: string | null;
  adminDocUidMatches: boolean;
  adminDocStatus: string | null;
  allowlistRole: string | null;
  allowlistActive: boolean;
} {
  if (!data) {
    return {
      adminDocExists: false,
      adminDocUid: null,
      adminDocUidMatches: false,
      adminDocStatus: null,
      allowlistRole: null,
      allowlistActive: false,
    };
  }
  const normalizedExpectedUid = expectedUid.trim();
  const rawUid = typeof data.uid === 'string' ? data.uid.trim() : null;
  const adminDocUidMatches = rawUid === null || rawUid === '' || rawUid === normalizedExpectedUid;
  const adminDocStatus = typeof data.status === 'string' ? data.status.trim() : null;
  const allowlistRole = typeof data.role === 'string' ? data.role.trim() : null;
  const allowlistActive = Boolean(
    adminDocStatus === 'active' &&
      (allowlistRole === 'super_admin' || allowlistRole === 'admin') &&
      adminDocUidMatches
  );

  return {
    adminDocExists: true,
    adminDocUid: rawUid,
    adminDocUidMatches,
    adminDocStatus,
    allowlistRole,
    allowlistActive,
  };
}

export async function syncVerifiedUserProfileToFirestore(params: {
  firebaseUser: User;
  fullName?: string;
  phone?: string;
  preferredLanguage?: LanguageCode;
  legacyUserId?: number;
}): Promise<void> {
  const { firebaseUser } = params;
  if (!firebaseUser.email) return;

  const ref = doc(db, 'users', firebaseUser.uid);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      // Only create a brand-new verified doc directly from the client for OAuth / Firebase-verified users.
      // Email/password registrations are created and marked verified server-side after 6-digit OTP verification.
      if (!firebaseUser.emailVerified) return;
      await setDoc(ref, {
        uid: firebaseUser.uid,
        fullName: (params.fullName || firebaseUser.displayName || firebaseUser.email.split('@')[0] || 'Investor').slice(0, 120),
        email: firebaseUser.email.toLowerCase().slice(0, 254),
        phone: (params.phone || firebaseUser.phoneNumber || '').slice(0, 40),
        emailVerified: true,
        status: 'active',
        preferredLanguage: params.preferredLanguage || 'en',
        ...(typeof params.legacyUserId === 'number' ? { legacyUserId: params.legacyUserId } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (params.fullName || params.phone !== undefined || params.preferredLanguage) {
      const existing = snap.data();
      const hasOtpProof =
        typeof existing.emailVerificationProof === 'string' &&
        /^v1\.[0-9a-f]{64}$/.test(existing.emailVerificationProof);
      const isVerified = Boolean(
        firebaseUser.emailVerified || existing.emailVerified === true || hasOtpProof
      );
      if (isVerified && existing.status === 'active') {
        await setDoc(
          ref,
          {
            ...existing,
            ...(params.fullName ? { fullName: params.fullName.slice(0, 120) } : {}),
            ...(params.phone !== undefined ? { phone: params.phone.slice(0, 40) } : {}),
            ...(params.preferredLanguage ? { preferredLanguage: params.preferredLanguage } : {}),
            updatedAt: serverTimestamp(),
          },
          { merge: false }
        );
      }
    }
  } catch (error) {
    // Non-fatal in hybrid mode when rules deny suspended/unverified updates; still surface cleanly if needed
    console.warn('Firestore profile sync skipped:', error instanceof Error ? error.message : error);
  }
}

const inFlightAdminChecks = new Map<string, Promise<FirebaseAdminCheckResult>>();

export async function verifyFirebaseAdminAccess(
  user: User,
  options?: { forceRefresh?: boolean }
): Promise<FirebaseAdminCheckResult> {
  const forceRefresh = Boolean(options?.forceRefresh);
  if (!forceRefresh) {
    const existing = inFlightAdminChecks.get(user.uid);
    if (existing) {
      return existing;
    }
  }

  const run = runVerifyFirebaseAdminAccess(user, forceRefresh);
  if (!forceRefresh) {
    inFlightAdminChecks.set(user.uid, run);
  }
  try {
    return await run;
  } finally {
    if (!forceRefresh && inFlightAdminChecks.get(user.uid) === run) {
      inFlightAdminChecks.delete(user.uid);
    }
  }
}

async function runVerifyFirebaseAdminAccess(
  user: User,
  forceRefresh: boolean
): Promise<FirebaseAdminCheckResult> {
  if ((forceRefresh || !user.emailVerified) && typeof user.reload === 'function') {
    await user.reload().catch(() => {
      // Non-fatal if offline or token reload is throttled
    });
  }

  const tokenResult = await user.getIdTokenResult(forceRefresh);
  const emailVerified = Boolean(
    user.emailVerified || tokenResult.claims?.email_verified === true
  );
  const signInProvider =
    (typeof tokenResult.signInProvider === 'string' && tokenResult.signInProvider) ||
    (Array.isArray(user.providerData) && user.providerData[0]?.providerId) ||
    null;
  const hasAdminClaim = tokenResult.claims?.admin === true;
  const hasSuperAdminClaim = tokenResult.claims?.super_admin === true;

  const adminDocPath = `admins/${user.uid}`;
  const resourcePath = `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/${adminDocPath}`;
  let allowlistActive = false;
  let allowlistRole: string | null = null;
  let adminDocExists = false;
  let adminDocUid: string | null = null;
  let adminDocUidMatches = false;
  let adminDocStatus: string | null = null;
  let httpStatus: number | null = null;
  let permissionDenied = false;
  let firestoreErrorMessage: string | null = null;
  let lookupError: string | null = null;
  let verificationSource: 'server_rest' | 'client_sdk' | 'none' = 'none';
  let resolvedViaServerRest = false;
  let serverApiError: string | null = null;

  // Primary path: Authenticated HTTPS verification through our Express server -> Firestore REST API
  // Uses the signed-in user's own Firebase ID token (100% enforced by firestore.rules),
  // explicitly targets project pelagic-topic-q01dl and named database ai-studio-eb3efc41-e0d9-4585-88c5-8ebee4e77a9a.
  if (typeof window !== 'undefined' && typeof fetch === 'function' && tokenResult.token) {
    try {
      const serverRes = await fetch('/api/auth/admin-verify', {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${tokenResult.token}`,
        },
        cache: 'no-store',
      });
      if (serverRes.ok) {
        const data = (await serverRes.json()) as Partial<FirebaseAdminCheckResult>;
        if (typeof data.httpStatus === 'number') {
          resolvedViaServerRest = true;
          verificationSource = 'server_rest';
          httpStatus = data.httpStatus;
          adminDocExists = Boolean(data.adminDocExists);
          adminDocUid = typeof data.adminDocUid === 'string' ? data.adminDocUid : null;
          adminDocUidMatches = Boolean(data.adminDocUidMatches);
          adminDocStatus = typeof data.adminDocStatus === 'string' ? data.adminDocStatus : null;
          allowlistRole = typeof data.allowlistRole === 'string' ? data.allowlistRole : null;
          allowlistActive = Boolean(data.allowlistActive);
          permissionDenied = Boolean(data.permissionDenied);
          firestoreErrorMessage =
            typeof data.firestoreErrorMessage === 'string' ? data.firestoreErrorMessage : null;
          lookupError = typeof data.lookupError === 'string' ? data.lookupError : null;
        }
      } else {
        let bodyMsg = `HTTP ${serverRes.status}`;
        try {
          const errJson = (await serverRes.json()) as { error?: string };
          if (errJson?.error) bodyMsg = `HTTP ${serverRes.status}: ${errJson.error}`;
        } catch {
          // ignore non-JSON error body
        }
        serverApiError = `Server admin-verify failed (${bodyMsg})`;
      }
    } catch (err) {
      serverApiError = `Server admin-verify unreachable (${err instanceof Error ? err.message : String(err)})`;
    }
  }

  // Secondary/fallback path:
  // 1) If server REST was not used or failed, run full Web SDK lookup.
  // 2) If server REST returned 404, run a fast 4s-bounded Web SDK cross-check so a client-visible doc still authorizes.
  const shouldCrossCheckSdk = !resolvedViaServerRest || (httpStatus === 404 && !adminDocExists);
  if (shouldCrossCheckSdk) {
    const readAdminDocWithRetry = async () => {
      const adminRef = doc(db, 'admins', user.uid);
      const isTransient = (err: unknown) => {
        const m = (err instanceof Error ? err.message : String(err)).toLowerCase();
        return m.includes('offline') || m.includes('unavailable') || m.includes('deadline');
      };

      try {
        return await getDocFromServer(adminRef);
      } catch (serverErr) {
        if (!isTransient(serverErr)) {
          throw serverErr;
        }
        try {
          return await getDoc(adminRef);
        } catch (cacheErr) {
          if (!isTransient(cacheErr)) {
            throw cacheErr;
          }
          await new Promise((resolve) => setTimeout(resolve, 600));
          return await getDoc(adminRef);
        }
      }
    };

    try {
      let adminSnap;
      if (resolvedViaServerRest) {
        const boundedSdkPromise = readAdminDocWithRetry().catch(() => null);
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        const timeoutPromise = new Promise<null>((resolve) => {
          timeoutId = setTimeout(() => resolve(null), 4000);
        });
        adminSnap = await Promise.race([boundedSdkPromise, timeoutPromise]);
        if (timeoutId !== undefined) clearTimeout(timeoutId);
      } else {
        adminSnap = await readAdminDocWithRetry();
      }

      if (adminSnap) {
        if (adminSnap.exists()) {
          verificationSource = 'client_sdk';
          httpStatus = 200;
          permissionDenied = false;
          lookupError = null;
          firestoreErrorMessage = null;
          const evaluated = evaluateAdminAllowlistDocument(
            adminSnap.data() as Record<string, unknown>,
            user.uid
          );
          adminDocExists = evaluated.adminDocExists;
          adminDocUid = evaluated.adminDocUid;
          adminDocUidMatches = evaluated.adminDocUidMatches;
          adminDocStatus = evaluated.adminDocStatus;
          allowlistRole = evaluated.allowlistRole;
          allowlistActive = evaluated.allowlistActive;
        } else if (!resolvedViaServerRest) {
          verificationSource = 'client_sdk';
          httpStatus = 404;
          firestoreErrorMessage = `Document "${resourcePath}" not found.`;
        }
      }
    } catch (error) {
      if (!resolvedViaServerRest) {
        verificationSource = 'client_sdk';
        const msg = error instanceof Error ? error.message : String(error);
        const code = String((error as { code?: string })?.code || '').toLowerCase();
        if (
          code.includes('permission-denied') ||
          msg.toLowerCase().includes('permission') ||
          msg.includes('PERMISSION_DENIED')
        ) {
          httpStatus = 403;
          permissionDenied = true;
          firestoreErrorMessage = msg;
          lookupError = `PERMISSION_DENIED: ${msg}`;
        } else {
          firestoreErrorMessage = msg;
          lookupError = serverApiError ? `${serverApiError}; Client SDK: ${msg}` : msg;
          console.warn(
            `[ORBITINVEST] Admin verification lookup warning for ${adminDocPath} (${FIRESTORE_DATABASE_ID}):`,
            lookupError
          );
          try {
            handleFirestoreError(error, OperationType.GET, adminDocPath);
          } catch {
            // Keep structured diagnostics in lookupError without crashing UI state
          }
        }
      }
    }
  }

  const emailLower = (user.email || '').toLowerCase();
  const isAuthorizedAdmin = Boolean(
    emailVerified && (hasAdminClaim || hasSuperAdminClaim || allowlistActive)
  );
  const isSuperAdmin = Boolean(
    emailVerified && (hasSuperAdminClaim || (allowlistActive && allowlistRole === 'super_admin'))
  );
  const isBootstrapCandidate = Boolean(
    emailVerified &&
      emailLower === 'kingsleyajayi112@gmail.com' &&
      user.uid === 'YRsrSym3t7eve9BOvQkKjzRakEq2' &&
      !isAuthorizedAdmin
  );

  return {
    uid: user.uid,
    email: user.email,
    emailVerified,
    signInProvider,
    hasAdminClaim,
    hasSuperAdminClaim,
    allowlistActive,
    allowlistRole,
    isAuthorizedAdmin,
    isSuperAdmin,
    isBootstrapCandidate,
    projectId: FIREBASE_PROJECT_ID,
    firestoreDatabaseId: FIRESTORE_DATABASE_ID,
    adminDocPath,
    resourcePath,
    verificationSource,
    httpStatus,
    adminDocExists,
    adminDocUid,
    adminDocUidMatches,
    adminDocStatus,
    permissionDenied,
    firestoreErrorMessage,
    lookupError,
  };
}

export async function bootstrapSuperAdminAllowlist(user: User): Promise<FirebaseAdminCheckResult> {
  const emailLower = (user.email || '').trim().toLowerCase();
  if (
    !user.emailVerified ||
    emailLower !== 'kingsleyajayi112@gmail.com' ||
    user.uid !== 'YRsrSym3t7eve9BOvQkKjzRakEq2'
  ) {
    throw new Error(
      'Super Admin activation is restricted to the designated verified owner account.'
    );
  }

  const idToken = await user.getIdToken(true);
  let serverErrMsg: string | null = null;

  if (typeof window !== 'undefined' && typeof fetch === 'function' && idToken) {
    try {
      const res = await fetch('/api/auth/admin-bootstrap', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as Partial<FirebaseAdminCheckResult>;
        if (data.isAuthorizedAdmin) {
          return {
            uid: user.uid,
            email: user.email,
            emailVerified: true,
            signInProvider: data.signInProvider ?? null,
            hasAdminClaim: Boolean(data.hasAdminClaim),
            hasSuperAdminClaim: Boolean(data.hasSuperAdminClaim),
            allowlistActive: Boolean(data.allowlistActive),
            allowlistRole: typeof data.allowlistRole === 'string' ? data.allowlistRole : 'super_admin',
            isAuthorizedAdmin: true,
            isSuperAdmin: Boolean(data.isSuperAdmin),
            isBootstrapCandidate: false,
            projectId: FIREBASE_PROJECT_ID,
            firestoreDatabaseId: FIRESTORE_DATABASE_ID,
            adminDocPath: `admins/${user.uid}`,
            resourcePath:
              typeof data.resourcePath === 'string'
                ? data.resourcePath
                : `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/admins/${user.uid}`,
            verificationSource: 'server_rest',
            httpStatus: typeof data.httpStatus === 'number' ? data.httpStatus : 200,
            adminDocExists: true,
            adminDocUid: user.uid,
            adminDocUidMatches: true,
            adminDocStatus: 'active',
            permissionDenied: false,
            firestoreErrorMessage: null,
            lookupError: null,
          };
        }
      } else {
        try {
          const errJson = (await res.json()) as { error?: string };
          serverErrMsg = errJson?.error || `HTTP ${res.status}`;
        } catch {
          serverErrMsg = `HTTP ${res.status}`;
        }
      }
    } catch (err) {
      serverErrMsg = err instanceof Error ? err.message : String(err);
    }
  }

  // Client Web SDK fallback if server REST route failed or was unavailable
  try {
    const adminRef = doc(db, 'admins', user.uid);
    const existing = await getDocFromServer(adminRef).catch(() => null);
    if (!existing || !existing.exists()) {
      await setDoc(adminRef, {
        uid: user.uid,
        email: emailLower,
        role: 'super_admin',
        totpEnabled: false,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return await verifyFirebaseAdminAccess(user);
  } catch (sdkErr) {
    const sdkMsg = sdkErr instanceof Error ? sdkErr.message : String(sdkErr);
    throw new Error(
      serverErrMsg
        ? `Unable to activate Super Admin document (Server: ${serverErrMsg}; Client SDK: ${sdkMsg}).`
        : `Unable to activate Super Admin document: ${sdkMsg}`
    );
  }
}

export interface ExportBundlePayload {
  bundleGeneratedFrom: string;
  expectedCollectionDocCount: number;
  expectedPublicBundleCount: number;
  collections: Record<string, Array<Record<string, unknown> & { docId: string }>>;
  publicState: {
    bootstrap: { bundleId: string; payload: Record<string, unknown>; updatedAt: string };
    intelligence: { bundleId: string; payload: Record<string, unknown>; updatedAt: string };
  };
}

export interface FirestoreMigrationResult {
  collectionsImported: number;
  documentsWritten: number;
  publicBundlesWritten: number;
  verifiedSampleReads: Array<{ path: string; exists: boolean }>;
  startedAt: string;
  completedAt: string;
}

export async function importVerifiedExportBundleToFirestore(
  bundle: ExportBundlePayload,
  onProgress?: (msg: string) => void
): Promise<FirestoreMigrationResult> {
  const startedAt = new Date().toISOString();
  const APPEND_ONLY_COLLECTIONS = new Set([
    'auditLogs',
    'intelligenceCorrections',
    'syncLogs',
    'transactions',
    'investmentTransactions',
    'idempotencyRecords',
    'depositReceipts',
  ]);

  const entries: Array<{ col: string; docId: string; payload: Record<string, unknown> }> = [];

  for (const [colName, docs] of Object.entries(bundle.collections)) {
    for (const rawDoc of docs) {
      const { docId, ...rest } = rawDoc;
      if (!docId) continue;
      const docRef = doc(db, colName, String(docId));
      if (APPEND_ONLY_COLLECTIONS.has(colName)) {
        try {
          const existing = await getDocFromServer(docRef);
          if (existing.exists()) {
            continue;
          }
        } catch {
          // Proceed with create attempt if server check unavailable
        }
      }
      entries.push({ col: colName, docId: String(docId), payload: rest });
    }
  }

  // Firestore writeBatch hard limit is 500 ops per batch; use 400 safely for headroom
  const BATCH_LIMIT = 400;
  let documentsWritten = 0;

  for (let i = 0; i < entries.length; i += BATCH_LIMIT) {
    const chunk = entries.slice(i, i + BATCH_LIMIT);
    const batch = writeBatch(db);
    for (const item of chunk) {
      batch.set(doc(db, item.col, item.docId), item.payload, { merge: false });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `batch[${i}:${i + chunk.length}]`);
    }
    documentsWritten += chunk.length;
    onProgress?.(`Committed ${documentsWritten} / ${entries.length} collection records...`);
  }

  // Commit both publicState bundles separately so 215KB intelligence bundle stays well inside payload limits
  const bundles = [bundle.publicState.bootstrap, bundle.publicState.intelligence];
  let publicBundlesWritten = 0;
  for (const b of bundles) {
    try {
      await setDoc(doc(db, 'publicState', b.bundleId), b, { merge: false });
      publicBundlesWritten++;
      onProgress?.(`Committed publicState/${b.bundleId}...`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `publicState/${b.bundleId}`);
    }
  }

  // Post-import verification via getDocFromServer across critical documents
  const verificationTargets = [
    ['platformSettings', 'default'],
    ['paymentMethods', 'bank_transfer'],
    ['investmentPlans', 'TMS'],
    ['investmentPlans', 'OMP'],
    ['investmentPlans', 'CMBX'],
    ['combinedAllocationPresets', 'PRESET_50_50'],
    ['strategyProfiles', 'STRAT_RECURRING'],
    ['systemConfig', 'adminSettings'],
    ['publicState', 'bootstrap'],
    ['publicState', 'intelligence'],
  ] as const;

  const verifiedSampleReads: Array<{ path: string; exists: boolean }> = [];
  for (const [colName, docId] of verificationTargets) {
    try {
      const snap = await getDocFromServer(doc(db, colName, docId));
      verifiedSampleReads.push({ path: `${colName}/${docId}`, exists: snap.exists() });
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `${colName}/${docId}`);
    }
  }

  return {
    collectionsImported: Object.keys(bundle.collections).length,
    documentsWritten,
    publicBundlesWritten,
    verifiedSampleReads,
    startedAt,
    completedAt: new Date().toISOString(),
  };
}
