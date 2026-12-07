import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import {
  createServerEmailVerificationProof,
  verifyServerEmailVerificationProof,
} from './security';

interface AppletFirebaseConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function loadCanonicalFirebaseConfig(): { projectId: string; firestoreDatabaseId: string } {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as AppletFirebaseConfig;
  const projectId = String(raw.projectId || '').trim();
  const firestoreDatabaseId = String(raw.firestoreDatabaseId || '').trim();
  if (!projectId || !firestoreDatabaseId || firestoreDatabaseId === '(default)') {
    throw new Error(
      'Invalid firebase-applet-config.json: explicit projectId and named firestoreDatabaseId are required.'
    );
  }
  return { projectId, firestoreDatabaseId };
}

const CANONICAL_FIREBASE = loadCanonicalFirebaseConfig();
export const FIREBASE_PROJECT_ID = CANONICAL_FIREBASE.projectId;
export const FIRESTORE_DATABASE_ID = CANONICAL_FIREBASE.firestoreDatabaseId;
export const INITIAL_ADMIN_EMAIL = 'kingsleyajayi112@gmail.com';
export const DESIGNATED_SUPER_ADMIN_UID = 'YRsrSym3t7eve9BOvQkKjzRakEq2';
const SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;

let inFlightCertFetch: Promise<Record<string, string>> | null = null;

async function fetchFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && now < certCache.expiresAtMs) {
    return certCache.certs;
  }
  if (inFlightCertFetch) {
    return inFlightCertFetch;
  }

  const run = (async () => {
    const res = await fetch(SECURETOKEN_CERTS_URL, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Unable to fetch Firebase public X.509 certificates (${res.status}).`);
    }
    const certs = (await res.json()) as Record<string, string>;
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600 * 1000;

    certCache = {
      certs,
      expiresAtMs: Date.now() + ttlMs,
    };
    return certs;
  })();

  inFlightCertFetch = run;
  try {
    return await run;
  } finally {
    if (inFlightCertFetch === run) {
      inFlightCertFetch = null;
    }
  }
}

export function warmFirebasePublicCerts(): void {
  void fetchFirebasePublicCerts().catch(() => {
    // Non-fatal pre-warm failure; will retry on next token verification
  });
}

export interface VerifiedFirebaseTokenClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  signInProvider?: string;
  admin: boolean;
  superAdmin: boolean;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  options?: { allowUnverifiedEmail?: boolean }
): Promise<VerifiedFirebaseTokenClaims> {
  if (!idToken || typeof idToken !== 'string' || idToken.split('.').length !== 3) {
    throw new Error('Invalid Firebase ID token format.');
  }

  const decodedComplete = jwt.decode(idToken, { complete: true }) as
    | { header?: { kid?: string; alg?: string }; payload?: Record<string, unknown> }
    | null;
  const kid = decodedComplete?.header?.kid;
  const alg = decodedComplete?.header?.alg;

  if (!kid || alg !== 'RS256') {
    throw new Error('Firebase ID token missing valid RS256 key identifier.');
  }

  let certs = await fetchFirebasePublicCerts();
  let pem = certs[kid];
  if (!pem) {
    certCache = null;
    certs = await fetchFirebasePublicCerts();
    pem = certs[kid];
  }
  if (!pem) {
    throw new Error('Firebase signing certificate not found for token key ID.');
  }

  const publicKey = crypto.createPublicKey(pem);
  const payload = jwt.verify(idToken, publicKey, {
    algorithms: ['RS256'],
    audience: FIREBASE_PROJECT_ID,
    issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
    clockTolerance: 30,
  }) as Record<string, unknown>;

  const uid = String(payload.sub || '').trim();
  const email = String(payload.email || '').trim().toLowerCase();
  const emailVerified = payload.email_verified === true;
  const authTime = Number(payload.auth_time || 0);
  const nowSec = Math.floor(Date.now() / 1000);

  if (!uid || uid.length > 128) {
    throw new Error('Firebase ID token subject (uid) is missing or invalid.');
  }
  if (!email) {
    throw new Error('Firebase account must include an email address.');
  }
  if (!emailVerified && !options?.allowUnverifiedEmail) {
    throw new Error('Firebase account email address is not verified.');
  }
  if (!Number.isFinite(authTime) || authTime <= 0 || authTime > nowSec + 300) {
    throw new Error('Invalid Firebase authentication timestamp.');
  }

  const firebaseMeta = (payload.firebase as Record<string, unknown> | undefined) || {};
  const superAdminClaim = payload.super_admin === true;
  const adminClaim = payload.admin === true || superAdminClaim;

  return {
    uid,
    email,
    emailVerified,
    name: typeof payload.name === 'string' ? payload.name.trim() : undefined,
    signInProvider:
      typeof firebaseMeta.sign_in_provider === 'string'
        ? firebaseMeta.sign_in_provider
        : undefined,
    admin: adminClaim,
    superAdmin: superAdminClaim,
  };
}

export function isUidInAdminAllowlistEnv(uid: string): boolean {
  const raw = (process.env.ADMIN_FIREBASE_UIDS || '').trim();
  if (!raw) return false;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .includes(uid);
}

interface FirestoreRestValue {
  stringValue?: string;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  nullValue?: null;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

export function decodeFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((v) => decodeFirestoreValue(v));
  }
  if ('mapValue' in val) {
    return decodeFirestoreFields(val.mapValue?.fields || {});
  }
  return undefined;
}

export function decodeFirestoreFields(
  fields: Record<string, FirestoreRestValue> | undefined
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

export interface FirestoreRestDocumentResult {
  httpStatus: number;
  exists: boolean;
  permissionDenied: boolean;
  data: Record<string, unknown> | null;
  errorMessage: string | null;
  resourcePath: string;
}

export async function fetchFirestoreDocumentRestDetailed(
  collectionPath: string,
  documentId: string,
  idToken?: string
): Promise<FirestoreRestDocumentResult> {
  const safeCol = collectionPath.replace(/^\/+|\/+$/g, '');
  const safeId = encodeURIComponent(documentId);
  const resourcePath = `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/${safeCol}/${safeId}`;
  const url = `https://firestore.googleapis.com/v1/${resourcePath}`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  const res = await fetch(url, { headers });
  if (res.status === 404) {
    let errText = `Document "${resourcePath}" not found.`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) errText = errJson.error.message;
    } catch {
      // ignore non-JSON body
    }
    return {
      httpStatus: 404,
      exists: false,
      permissionDenied: false,
      data: null,
      errorMessage: errText,
      resourcePath,
    };
  }
  if (res.status === 403) {
    let errText = 'Missing or insufficient permissions.';
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) errText = errJson.error.message;
    } catch {
      // ignore non-JSON body
    }
    return {
      httpStatus: 403,
      exists: false,
      permissionDenied: true,
      data: null,
      errorMessage: errText,
      resourcePath,
    };
  }
  if (!res.ok) {
    let errText = `Firestore REST error (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) errText = errJson.error.message;
    } catch {
      // ignore non-JSON body
    }
    return {
      httpStatus: res.status,
      exists: false,
      permissionDenied: false,
      data: null,
      errorMessage: errText,
      resourcePath,
    };
  }
  const json = (await res.json()) as { fields?: Record<string, FirestoreRestValue> };
  return {
    httpStatus: 200,
    exists: true,
    permissionDenied: false,
    data: decodeFirestoreFields(json.fields),
    errorMessage: null,
    resourcePath,
  };
}

export async function fetchFirestoreDocumentRest(
  collectionPath: string,
  documentId: string,
  idToken?: string
): Promise<Record<string, unknown> | null> {
  const result = await fetchFirestoreDocumentRestDetailed(collectionPath, documentId, idToken);
  if (result.exists) {
    return result.data;
  }
  if (result.httpStatus === 404 || result.httpStatus === 403) {
    return null;
  }
  throw new Error(result.errorMessage || `Firestore REST error (${result.httpStatus})`);
}

export function evaluateServerAdminDocument(
  adminDoc: Record<string, unknown> | null,
  expectedUid: string
): { isAdmin: boolean; isSuperAdmin: boolean; role: 'super_admin' | 'admin' | null } {
  if (!adminDoc) {
    return { isAdmin: false, isSuperAdmin: false, role: null };
  }
  const status = typeof adminDoc.status === 'string' ? adminDoc.status.trim() : '';
  const role = typeof adminDoc.role === 'string' ? adminDoc.role.trim() : '';
  const docUid = typeof adminDoc.uid === 'string' ? adminDoc.uid.trim() : '';
  const uidMatches = !docUid || docUid === expectedUid.trim();

  if (status === 'active' && uidMatches && (role === 'super_admin' || role === 'admin')) {
    return {
      isAdmin: true,
      isSuperAdmin: role === 'super_admin',
      role,
    };
  }
  return { isAdmin: false, isSuperAdmin: false, role: null };
}

export interface ServerAdminVerificationResult {
  uid: string;
  uidLength: number;
  email: string;
  emailVerified: boolean;
  signInProvider: string | null;
  projectId: string;
  firestoreDatabaseId: string;
  adminDocPath: string;
  resourcePath: string;
  verificationSource: 'server_rest';
  httpStatus: number;
  adminDocExists: boolean;
  adminDocUid: string | null;
  adminDocUidMatches: boolean;
  adminDocStatus: string | null;
  allowlistRole: string | null;
  allowlistActive: boolean;
  hasAdminClaim: boolean;
  hasSuperAdminClaim: boolean;
  isAuthorizedAdmin: boolean;
  isSuperAdmin: boolean;
  permissionDenied: boolean;
  firestoreErrorMessage: string | null;
  lookupError: string | null;
}

export async function verifyAuthenticatedAdminFromServer(
  idToken: string
): Promise<ServerAdminVerificationResult> {
  const claims = await verifyFirebaseIdToken(idToken, { allowUnverifiedEmail: true });
  const adminDocPath = `admins/${claims.uid}`;
  const docRes = await fetchFirestoreDocumentRestDetailed('admins', claims.uid, idToken);

  const rawUid =
    docRes.data && typeof docRes.data.uid === 'string' ? docRes.data.uid.trim() : null;
  const adminDocStatus =
    docRes.data && typeof docRes.data.status === 'string' ? docRes.data.status.trim() : null;
  const allowlistRole =
    docRes.data && typeof docRes.data.role === 'string' ? docRes.data.role.trim() : null;
  const adminDocUidMatches =
    docRes.exists && (rawUid === null || rawUid === '' || rawUid === claims.uid);

  const evaluated = evaluateServerAdminDocument(docRes.data, claims.uid);
  const allowlistActive = evaluated.isAdmin;
  const isAuthorizedAdmin = Boolean(
    claims.emailVerified && (claims.admin || claims.superAdmin || allowlistActive)
  );
  const isSuperAdmin = Boolean(
    claims.emailVerified && (claims.superAdmin || evaluated.isSuperAdmin)
  );

  const lookupError = docRes.permissionDenied
    ? `PERMISSION_DENIED (HTTP 403): ${docRes.errorMessage || 'Missing or insufficient permissions.'}`
    : docRes.httpStatus !== 200 && docRes.httpStatus !== 404
      ? `HTTP ${docRes.httpStatus}: ${docRes.errorMessage || 'Firestore REST lookup failed.'}`
      : null;

  return {
    uid: claims.uid,
    uidLength: claims.uid.length,
    email: claims.email,
    emailVerified: claims.emailVerified,
    signInProvider: claims.signInProvider || null,
    projectId: FIREBASE_PROJECT_ID,
    firestoreDatabaseId: FIRESTORE_DATABASE_ID,
    adminDocPath,
    resourcePath: docRes.resourcePath,
    verificationSource: 'server_rest',
    httpStatus: docRes.httpStatus,
    adminDocExists: docRes.exists,
    adminDocUid: rawUid,
    adminDocUidMatches,
    adminDocStatus,
    allowlistRole,
    allowlistActive,
    hasAdminClaim: claims.admin,
    hasSuperAdminClaim: claims.superAdmin,
    isAuthorizedAdmin,
    isSuperAdmin,
    permissionDenied: docRes.permissionDenied,
    firestoreErrorMessage: docRes.errorMessage,
    lookupError,
  };
}

export async function bootstrapDesignatedSuperAdminFromServer(
  idToken: string
): Promise<ServerAdminVerificationResult> {
  const claims = await verifyFirebaseIdToken(idToken);
  if (
    !claims.emailVerified ||
    claims.uid !== DESIGNATED_SUPER_ADMIN_UID ||
    claims.email !== INITIAL_ADMIN_EMAIL
  ) {
    const err = new Error(
      'Super Admin allowlist bootstrap is restricted to the designated verified owner account.'
    );
    (err as { statusCode?: number }).statusCode = 403;
    throw err;
  }

  const existingCheck = await fetchFirestoreDocumentRestDetailed('admins', claims.uid, idToken);
  if (existingCheck.exists) {
    return verifyAuthenticatedAdminFromServer(idToken);
  }
  if (existingCheck.httpStatus !== 404) {
    throw new Error(
      existingCheck.errorMessage ||
        `Unable to inspect admins/${claims.uid} before bootstrap (HTTP ${existingCheck.httpStatus}).`
    );
  }

  const nowIso = new Date().toISOString();
  const safeId = encodeURIComponent(claims.uid);
  const resourcePath = `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/admins/${safeId}`;
  const url = `https://firestore.googleapis.com/v1/${resourcePath}?currentDocument.exists=false`;

  const createRes = await fetch(url, {
    method: 'PATCH',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      fields: {
        uid: { stringValue: claims.uid },
        email: { stringValue: claims.email },
        role: { stringValue: 'super_admin' },
        totpEnabled: { booleanValue: false },
        status: { stringValue: 'active' },
        createdAt: { timestampValue: nowIso },
        updatedAt: { timestampValue: nowIso },
      },
    }),
  });

  if (!createRes.ok && createRes.status !== 409) {
    let errText = `Firestore bootstrap create failed (HTTP ${createRes.status}).`;
    try {
      const errJson = (await createRes.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) errText = errJson.error.message;
    } catch {
      // ignore non-JSON body
    }
    const err = new Error(errText);
    (err as { statusCode?: number }).statusCode = createRes.status;
    throw err;
  }

  return verifyAuthenticatedAdminFromServer(idToken);
}

export async function resolveServerAdminRole(
  claims: VerifiedFirebaseTokenClaims,
  idToken: string
): Promise<{ isAdmin: boolean; isSuperAdmin: boolean; role: 'super_admin' | 'admin' | null }> {
  if (!claims.emailVerified) {
    return { isAdmin: false, isSuperAdmin: false, role: null };
  }
  if (claims.superAdmin) {
    return { isAdmin: true, isSuperAdmin: true, role: 'super_admin' };
  }
  try {
    const docRes = await fetchFirestoreDocumentRestDetailed('admins', claims.uid, idToken);
    if (docRes.exists && docRes.data) {
      const evaluated = evaluateServerAdminDocument(docRes.data, claims.uid);
      if (evaluated.isAdmin) {
        return evaluated;
      }
      // Explicitly fail closed when admins/{uid} exists with revoked/inactive status
      return { isAdmin: false, isSuperAdmin: false, role: null };
    }
  } catch {
    // Fail closed if Firestore REST lookup cannot confirm active admin allowlist status
    return { isAdmin: false, isSuperAdmin: false, role: null };
  }
  if (claims.admin) {
    return { isAdmin: true, isSuperAdmin: false, role: 'admin' };
  }
  return { isAdmin: false, isSuperAdmin: false, role: null };
}

export interface ServerCustomerEmailVerificationStatus {
  verified: boolean;
  method: 'firebase' | 'otp_proof' | 'admin_or_legacy_verified' | 'none';
  uid: string;
  email: string;
}

/**
 * Authoritative server-side email verification check.
 * Accepts:
 *  1) Firebase Auth native signed `email_verified === true` JWT claim (Google/Apple OAuth, Firebase-verified accounts),
 *  2) Server-signed HMAC-SHA256 `emailVerificationProof` bound to (uid, email) issued exclusively after 6-digit OTP verification, or
 *  3) Admin-set or legacy `users/{uid}.emailVerified === true` (which Firestore rules now forbid clients from writing directly).
 */
export async function verifyCustomerEmailStatusFromServer(
  idToken: string
): Promise<ServerCustomerEmailVerificationStatus> {
  const claims = await verifyFirebaseIdToken(idToken, { allowUnverifiedEmail: true });
  if (claims.emailVerified) {
    return {
      verified: true,
      method: 'firebase',
      uid: claims.uid,
      email: claims.email,
    };
  }
  const userDoc = await fetchFirestoreDocumentRest('users', claims.uid, idToken).catch(() => null);
  if (userDoc) {
    if (verifyServerEmailVerificationProof(claims.uid, claims.email, userDoc.emailVerificationProof)) {
      return {
        verified: true,
        method: 'otp_proof',
        uid: claims.uid,
        email: claims.email,
      };
    }
    if (userDoc.emailVerified === true) {
      return {
        verified: true,
        method: 'admin_or_legacy_verified',
        uid: claims.uid,
        email: claims.email,
      };
    }
  }
  return {
    verified: false,
    method: 'none',
    uid: claims.uid,
    email: claims.email,
  };
}

/**
 * Verifies a Firebase ID token for a customer action, accepting EITHER:
 * - Firebase Auth's native `email_verified === true` claim (Google/Apple OAuth, existing accounts),
 * - Server-signed HMAC-SHA256 6-digit OTP proof persisted in `users/{uid}.emailVerificationProof`, or
 * - Admin/legacy verified `users/{uid}.emailVerified === true` (blocked from client self-writes in firestore.rules).
 */
export async function verifyVerifiedCustomerIdToken(
  idToken: string
): Promise<VerifiedFirebaseTokenClaims> {
  const claims = await verifyFirebaseIdToken(idToken, { allowUnverifiedEmail: true });
  const status = await verifyCustomerEmailStatusFromServer(idToken);
  if (status.verified) {
    return {
      ...claims,
      emailVerified: true,
    };
  }
  throw new Error('Please verify your email address using the 6-digit verification code before continuing.');
}

/**
 * Creates or updates `users/{uid}` in Firestore via the Firestore REST API (commit with server REQUEST_TIME)
 * immediately after the server verifies a 6-digit email OTP challenge.
 * Persists a server-signed HMAC-SHA256 `emailVerificationProof` while keeping `emailVerified` locked against
 * direct client-side elevation in Firestore Security Rules.
 */
export async function markUserEmailVerifiedInFirestoreRest(params: {
  idToken: string;
  uid: string;
  email: string;
  fullName?: string;
  phone?: string;
  preferredLanguage?: string;
}): Promise<{ synced: boolean; proof?: string; error?: string }> {
  const safeUid = params.uid.trim();
  const normalizedEmail = params.email.trim().toLowerCase().slice(0, 254);
  const allowedLangs = new Set([
    'en', 'es', 'fr', 'de', 'pt', 'ru', 'it', 'nl', 'pl', 'uk',
    'zh-CN', 'hi', 'bn', 'ur', 'ja', 'id', 'vi', 'ko', 'th', 'tr',
    'ar', 'fa', 'he', 'sw', 'am', 'ta', 'ms',
  ]);
  const preferredLanguage =
    params.preferredLanguage && allowedLangs.has(params.preferredLanguage)
      ? params.preferredLanguage
      : 'en';
  const fullName = (
    params.fullName?.trim() ||
    normalizedEmail.split('@')[0] ||
    'Investor'
  ).slice(0, 120);
  const phone = (params.phone || '').trim().slice(0, 40);
  const verificationProof = createServerEmailVerificationProof(safeUid, normalizedEmail);

  const docName = `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/users/${encodeURIComponent(safeUid)}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents:commit`;

  const existingRes = await fetchFirestoreDocumentRestDetailed('users', safeUid, params.idToken);

  let writes: Array<Record<string, unknown>>;
  if (existingRes.exists && existingRes.data) {
    if (
      existingRes.data.emailVerified === true ||
      verifyServerEmailVerificationProof(safeUid, normalizedEmail, existingRes.data.emailVerificationProof)
    ) {
      return { synced: true, proof: verificationProof };
    }
    writes = [
      {
        update: {
          name: docName,
          fields: {
            emailVerificationProof: { stringValue: verificationProof },
            emailVerificationMethod: { stringValue: 'otp' },
          },
        },
        updateMask: {
          fieldPaths: ['emailVerificationProof', 'emailVerificationMethod'],
        },
        updateTransforms: [
          {
            fieldPath: 'updatedAt',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
    ];
  } else {
    writes = [
      {
        update: {
          name: docName,
          fields: {
            uid: { stringValue: safeUid },
            fullName: { stringValue: fullName },
            email: { stringValue: normalizedEmail },
            phone: { stringValue: phone },
            emailVerified: { booleanValue: false },
            emailVerificationMethod: { stringValue: 'otp' },
            emailVerificationProof: { stringValue: verificationProof },
            status: { stringValue: 'active' },
            preferredLanguage: { stringValue: preferredLanguage },
          },
        },
        updateTransforms: [
          {
            fieldPath: 'createdAt',
            setToServerValue: 'REQUEST_TIME',
          },
          {
            fieldPath: 'updatedAt',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
    ];
  }

  const commitRes = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.idToken}`,
    },
    body: JSON.stringify({ writes }),
  });

  if (!commitRes.ok) {
    let errMsg = `Firestore REST commit failed (HTTP ${commitRes.status})`;
    try {
      const errJson = (await commitRes.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) errMsg = errJson.error.message;
    } catch {
      // ignore non-JSON body
    }
    return { synced: false, error: errMsg };
  }

  return { synced: true, proof: verificationProof };
}
