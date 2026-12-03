import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  Auth,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  Firestore,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import { FirebaseStorage, getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const FIREBASE_STORAGE_BUCKET = firebaseConfig.storageBucket || '';

if (!FIREBASE_PROJECT_ID || !FIRESTORE_DATABASE_ID || FIRESTORE_DATABASE_ID === '(default)') {
  throw new Error(
    '[ORBITINVEST] Invalid Firebase configuration: explicit projectId and named firestoreDatabaseId are required.'
  );
}

export const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function initFirestoreClient(): Firestore {
  // Firebase JS SDK v13 enables experimentalAutoDetectLongPolling by default:
  // uses fast native WebChannel streams and automatically falls back to long-polling only when needed.
  return getFirestore(firebaseApp, FIRESTORE_DATABASE_ID);
}

function initAuthClient(): Auth {
  if (typeof window === 'undefined') {
    return getAuth(firebaseApp);
  }
  try {
    return initializeAuth(firebaseApp, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(firebaseApp);
  }
}

function initStorageClient(): FirebaseStorage {
  return FIREBASE_STORAGE_BUCKET
    ? getStorage(firebaseApp, `gs://${FIREBASE_STORAGE_BUCKET}`)
    : getStorage(firebaseApp);
}

export const db: Firestore = initFirestoreClient();

export const auth: Auth = initAuthClient();

export const storage: FirebaseStorage = initStorageClient();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo: (currentUser?.providerData || []).map((provider) => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL,
      })),
    },
  };
  const serialized = JSON.stringify(errInfo);
  console.error('Firestore Error:', serialized);
  throw new Error(serialized);
}

export type ConnectionCheckResult = {
  reachable: boolean;
  offline: boolean;
  error?: string;
};

let connectionCheckPromise: Promise<ConnectionCheckResult> | null = null;

function isOfflineErrorMessage(msg: string): boolean {
  return (
    msg.includes('the client is offline') ||
    msg.includes('Failed to get document because the client is offline')
  );
}

export async function testConnection(): Promise<ConnectionCheckResult> {
  if (connectionCheckPromise) {
    return connectionCheckPromise;
  }

  connectionCheckPromise = (async (): Promise<ConnectionCheckResult> => {
    const attemptProbe = async () => {
      await getDocFromServer(doc(db, 'test', 'connection'));
    };

    try {
      await attemptProbe();
      return { reachable: true, offline: false };
    } catch (firstError) {
      const firstMsg = firstError instanceof Error ? firstError.message : String(firstError);
      // If the browser network/WebChannel was still waking up or switching transport, retry once
      if (isOfflineErrorMessage(firstMsg)) {
        try {
          await enableNetwork(db).catch(() => {});
          await new Promise((resolve) => setTimeout(resolve, 1500));
          await attemptProbe();
          return { reachable: true, offline: false };
        } catch (retryError) {
          const retryMsg = retryError instanceof Error ? retryError.message : String(retryError);
          if (isOfflineErrorMessage(retryMsg)) {
            console.error('Please check your Firebase configuration.', retryMsg);
          }
          connectionCheckPromise = null;
          return { reachable: false, offline: isOfflineErrorMessage(retryMsg), error: retryMsg };
        }
      }
      return { reachable: false, offline: false, error: firstMsg };
    }
  })();

  return connectionCheckPromise;
}

if (typeof window !== 'undefined') {
  void testConnection();
}
