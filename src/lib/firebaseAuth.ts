import {
  AuthProvider,
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  multiFactor,
  OAuthProvider,
  reload,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
  UserCredential,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { emitIdempotentNotification } from './notificationService';

export interface FirebaseAuthResult {
  user: User;
  idToken: string;
  providerId: string;
}

export function mapFirebaseAuthError(error: unknown): {
  message: string;
  code: string;
  requiresConsoleConfig?: boolean;
} {
  const errObj = error as { code?: string; message?: string };
  const code = String(errObj?.code || '');

  switch (code) {
    case 'auth/email-already-in-use':
      return {
        code,
        message:
          'An account already exists with this email address. Please sign in with your existing method or reset your password.',
      };
    case 'auth/account-exists-with-different-credential':
      return {
        code,
        message:
          'An account already exists with the same email under a different sign-in provider. Sign in using your original provider first.',
      };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        code,
        message: 'Invalid email address or password.',
      };
    case 'auth/too-many-requests':
      return {
        code,
        message: 'Too many authentication attempts. Please wait a few minutes before retrying.',
      };
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'Sign-in popup was closed before completing authentication.',
      };
    case 'auth/popup-blocked':
      return {
        code,
        message:
          'Your browser blocked the sign-in popup. Please allow popups for this site and try again.',
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        requiresConsoleConfig: true,
        message:
          'This sign-in provider is not yet enabled in Firebase Console (Authentication -> Sign-in method).',
      };
    case 'auth/unauthorized-domain':
      return {
        code,
        requiresConsoleConfig: true,
        message:
          'This domain is not yet listed under Firebase Console -> Authentication -> Settings -> Authorized domains.',
      };
    case 'auth/weak-password':
      return {
        code,
        message: 'Password must meet Firebase complexity requirements (minimum 8 characters recommended).',
      };
    case 'auth/user-disabled':
      return {
        code,
        message: 'This investor account has been disabled. Contact compliance support.',
      };
    default: {
      const rawMsg = error instanceof Error ? error.message : '';
      if (rawMsg.includes('Pending promise was never set')) {
        return {
          code: code || 'auth/popup-assertion',
          message:
            'The sign-in popup was interrupted by the browser. Please click Sign In once more to continue.',
        };
      }
      return {
        code: code || 'auth/unknown',
        message: rawMsg || 'Authentication could not be completed. Please try again.',
      };
    }
  }
}

/**
 * Checks whether a signed-in Firebase user has completed email verification either via
 * Firebase Auth (Google/Apple OAuth or existing Firebase-verified accounts) OR via
 * ORBITINVEST's server-validated 6-digit email OTP (cryptographically verified by
 * GET /api/auth/verification-status using the server-signed HMAC proof).
 */
export async function isFirebaseUserVerifiedForApp(user: User): Promise<boolean> {
  if (user.emailVerified) return true;
  try {
    const idToken = await user.getIdToken(false);
    if (!idToken) return false;
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      const res = await fetch('/api/auth/verification-status', {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        cache: 'no-store',
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { verified?: boolean };
      return body?.verified === true;
    }
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists() && snap.data()?.emailVerified === true) {
      return true;
    }
  } catch {
    // Fail closed if server verification cannot confirm verified status
  }
  return false;
}

/**
 * Registers a new email/password account in Firebase Authentication WITHOUT sending
 * a Firebase email verification link. Verification is handled exclusively by the
 * ORBITINVEST 6-digit Resend OTP flow.
 */
export async function firebaseRegisterWithEmail(params: {
  fullName: string;
  email: string;
  password: string;
}): Promise<{ user: User; idToken: string }> {
  const cred = await createUserWithEmailAndPassword(auth, params.email.trim(), params.password);
  if (params.fullName.trim()) {
    await updateProfile(cred.user, { displayName: params.fullName.trim() }).catch(() => {});
  }
  const idToken = await cred.user.getIdToken(false);
  void emitIdempotentNotification({
    userId: cred.user.uid,
    eventType: 'account_registered',
    entityId: cred.user.uid,
    title: 'Welcome to ORBITINVEST',
    message:
      'Your ORBITINVEST investor account has been created. Complete email verification to unlock deposits, investments, and tier rewards.',
    severity: 'info',
    category: 'account',
    actionTab: 'overview',
    sendEmail: false,
  }).catch(() => {});
  return { user: cred.user, idToken };
}

export async function firebaseSignInWithEmail(params: {
  email: string;
  password: string;
}): Promise<FirebaseAuthResult> {
  const cred: UserCredential = await signInWithEmailAndPassword(
    auth,
    params.email.trim(),
    params.password
  );
  if (!cred.user.emailVerified) {
    await reload(cred.user).catch(() => {});
  }
  const verified = await isFirebaseUserVerifiedForApp(cred.user);
  if (!verified) {
    const err = new Error(
      'Please verify your email address with the 6-digit verification code sent to your inbox before accessing your ORBITINVEST account.'
    ) as Error & { code?: string; requiresOtpVerification?: boolean };
    err.code = 'auth/email-not-verified';
    err.requiresOtpVerification = true;
    throw err;
  }
  const idToken = await cred.user.getIdToken(false);
  return { user: cred.user, idToken, providerId: 'password' };
}

export async function firebaseReloadAndCheckVerified(): Promise<FirebaseAuthResult | null> {
  const user = auth.currentUser;
  if (!user) return null;
  await reload(user).catch(() => {});
  const verified = await isFirebaseUserVerifiedForApp(user);
  if (!verified) return null;
  const idToken = await user.getIdToken(true);
  return {
    user,
    idToken,
    providerId: user.providerData[0]?.providerId || 'password',
  };
}

export async function firebaseSendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

let activePopupSignIn: Promise<FirebaseAuthResult> | null = null;

function isPendingPromiseAssertionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return msg.includes('Pending promise was never set') || msg.includes('INTERNAL ASSERTION FAILED');
}

async function runSerializedPopupSignIn(
  provider: AuthProvider,
  providerId: 'google.com' | 'apple.com',
  unverifiedMessage: string
): Promise<FirebaseAuthResult> {
  if (activePopupSignIn) {
    return activePopupSignIn;
  }

  const run = (async (): Promise<FirebaseAuthResult> => {
    try {
      const cred = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
      if (!cred.user.emailVerified) {
        await signOut(auth);
        throw new Error(unverifiedMessage);
      }
      const idToken = await cred.user.getIdToken(false);
      return { user: cred.user, idToken, providerId };
    } catch (err) {
      if (isPendingPromiseAssertionError(err)) {
        // Safari/WebKit sometimes fires a late duplicate authEvent after auth.currentUser is already populated.
        await new Promise((resolve) => setTimeout(resolve, 250));
        const currentUser = auth.currentUser;
        if (currentUser && currentUser.emailVerified) {
          const idToken = await currentUser.getIdToken(false);
          return {
            user: currentUser,
            idToken,
            providerId: currentUser.providerData[0]?.providerId || providerId,
          };
        }
      }
      throw err;
    }
  })();

  activePopupSignIn = run;
  try {
    return await run;
  } finally {
    if (activePopupSignIn === run) {
      activePopupSignIn = null;
    }
  }
}

export async function firebaseSignInWithGoogle(): Promise<FirebaseAuthResult> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return runSerializedPopupSignIn(
    provider,
    'google.com',
    'Google account email must be verified to sign in.'
  );
}

export async function firebaseSignInWithApple(): Promise<FirebaseAuthResult> {
  const provider = new OAuthProvider('apple.com');
  provider.addScope('email');
  provider.addScope('name');
  return runSerializedPopupSignIn(
    provider,
    'apple.com',
    'Apple ID email must be verified before accessing your portfolio.'
  );
}

export async function firebaseSignOut(): Promise<void> {
  if (auth.currentUser) {
    await signOut(auth);
  }
}

export function getFirebaseMfaStatus(user: User | null): {
  enrolledCount: number;
  factors: Array<{ uid: string; factorId: string; displayName: string | null }>;
} {
  if (!user) return { enrolledCount: 0, factors: [] };
  try {
    const enrolled = multiFactor(user).enrolledFactors || [];
    return {
      enrolledCount: enrolled.length,
      factors: enrolled.map((f) => ({
        uid: f.uid,
        factorId: f.factorId,
        displayName: f.displayName ?? null,
      })),
    };
  } catch {
    return { enrolledCount: 0, factors: [] };
  }
}

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

