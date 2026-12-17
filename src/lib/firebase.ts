import { initializeApp, getApps, deleteApp } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  getDocsFromCache,
  DocumentReference,
  DocumentSnapshot,
  Query,
  QuerySnapshot,
  DocumentData,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createFirestoreInstance() {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const FIRESTORE_QUOTA_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
export const FIRESTORE_PRICING_URL = 'https://firebase.google.com/pricing#cloud-firestore';
export const BOOTSTRAPPED_ADMIN_EMAIL = 'd32mbd@gmail.com';
export const USERNAME_EMAIL_DOMAIN = 'erapor-sd.local';
export const PRODUCTION_APP_URL = 'https://raportsdendapglnews.netlify.app';
export const PRODUCTION_APP_HOST = 'raportsdendapglnews.netlify.app';

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._\-]/g, '');
}

export function identifierToAuthEmail(usernameOrEmail: string): {
  username: string;
  authEmail: string;
  isRawEmail: boolean;
} {
  const trimmed = usernameOrEmail.trim().toLowerCase();
  if (trimmed.includes('@')) {
    const uname = trimmed.split('@')[0] || trimmed;
    return { username: normalizeUsername(uname), authEmail: trimmed, isRawEmail: true };
  }
  const cleanUser = normalizeUsername(trimmed);
  return {
    username: cleanUser,
    authEmail: `${cleanUser}@${USERNAME_EMAIL_DOMAIN}`,
    isRawEmail: false,
  };
}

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
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function unwrapFirestoreErrorMessage(error: unknown): string {
  let raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string') {
      raw = parsed.error;
    }
  } catch {
    // not JSON
  }
  return raw;
}

export function isQuotaExceededError(error: unknown): boolean {
  const lower = unwrapFirestoreErrorMessage(error).toLowerCase();
  return (
    lower.includes('resource-exhausted') ||
    lower.includes('quota') ||
    lower.includes('free daily read') ||
    lower.includes('free daily write')
  );
}

export function isOfflineOrTransientError(error: unknown): boolean {
  const lower = unwrapFirestoreErrorMessage(error).toLowerCase();
  return (
    lower.includes('unavailable') ||
    lower.includes('offline') ||
    lower.includes('network') ||
    lower.includes('deadline-exceeded')
  );
}

export async function withFirestoreRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const shouldRetry = attempt < maxRetries && isOfflineOrTransientError(err);
      if (!shouldRetry) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 650 * (attempt + 1)));
    }
  }
  throw lastErr;
}

export async function getDocWithCacheFallback<T = DocumentData>(
  ref: DocumentReference<T>
): Promise<DocumentSnapshot<T>> {
  try {
    return await withFirestoreRetry(() => getDoc(ref), 1);
  } catch (err) {
    if (isQuotaExceededError(err) || isOfflineOrTransientError(err)) {
      try {
        const cached = await getDocFromCache(ref);
        if (cached.exists()) {
          return cached;
        }
      } catch {
        // cache miss
      }
    }
    throw err;
  }
}

export async function getDocsWithCacheFallback<T = DocumentData>(
  q: Query<T>,
  options?: { allowEmptyCache?: boolean }
): Promise<QuerySnapshot<T>> {
  try {
    return await withFirestoreRetry(() => getDocs(q), 1);
  } catch (err) {
    if (isQuotaExceededError(err) || isOfflineOrTransientError(err)) {
      try {
        const cached = await getDocsFromCache(q);
        if (!cached.empty || options?.allowEmptyCache) {
          return cached;
        }
      } catch {
        // cache miss
      }
    }
    throw err;
  }
}

export function extractReadableFirestoreError(
  error: unknown,
  actionLabel = 'Menyimpan data ke Cloud'
): string {
  const raw = unwrapFirestoreErrorMessage(error);
  const lower = raw.toLowerCase();

  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return `${actionLabel} ditolak oleh izin keamanan Cloud. Pastikan akun Anda aktif, ditugaskan pada kelas & mata pelajaran ini, status nilai tidak dikunci Admin, dan struktur data sudah valid.`;
  }
  if (lower.includes('unauthenticated')) {
    return `${actionLabel} gagal karena sesi login telah berakhir. Silakan keluar lalu masuk kembali.`;
  }
  if (isQuotaExceededError(error)) {
    const isReadAction = /memuat|membaca|mengambil|cek|sinkron/i.test(actionLabel);
    if (isReadAction) {
      return `${actionLabel} melebihi batas kuota transaksi harian Cloud Firestore. Kuota gratis direset otomatis setiap hari sekitar pukul 15.00 WIB (tengah malam waktu Pasifik), atau Admin dapat meningkatkan paket ke Blaze di Firebase Console.`;
    }
    return `${actionLabel} melebihi batas kuota transaksi harian Cloud Firestore. Kuota gratis direset otomatis setiap hari sekitar pukul 15.00 WIB, atau coba kembali beberapa saat lagi.`;
  }
  if (lower.includes('unavailable') || lower.includes('offline') || lower.includes('network')) {
    return `${actionLabel} gagal karena koneksi internet ke server Cloud terputus. Periksa jaringan Anda lalu coba lagi.`;
  }
  return `${actionLabel} gagal: ${raw}`;
}

export function reportFirestoreActionError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  actionLabel = 'Menyimpan data ke Cloud'
): string {
  try {
    handleFirestoreError(error, operationType, path);
  } catch (wrapped) {
    return extractReadableFirestoreError(wrapped, actionLabel);
  }
  return extractReadableFirestoreError(error, actionLabel);
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Koneksi Firestore offline. Periksa konfigurasi Firebase.');
    } else if (isQuotaExceededError(error)) {
      console.warn('Kuota harian Firestore tercapai saat memeriksa koneksi server.');
    }
  }
}
testConnection();

/**
 * Membuat akun Username + Password guru menggunakan secondary Firebase app instance
 * agar sesi Admin yang sedang aktif tidak ikut ter-logout.
 */
export async function provisionTeacherUsernameAccount(
  authEmail: string,
  password: string
): Promise<{ status: 'created' | 'already-exists' | 'provider-disabled' | 'error'; uid?: string; message?: string }> {
  const appName = 'SecondaryStaffProvisioner';
  const existingApp = getApps().find((item) => item.name === appName);
  const secondaryApp = existingApp ?? initializeApp(firebaseConfig, appName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const credential = await createUserWithEmailAndPassword(secondaryAuth, authEmail.trim().toLowerCase(), password);
    const createdUid = credential.user.uid;
    await signOut(secondaryAuth);
    return { status: 'created', uid: createdUid };
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: string }).code) : '';
    if (code === 'auth/email-already-in-use') {
      return { status: 'already-exists', message: 'Username tersebut sudah terdaftar di Firebase Auth.' };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        status: 'provider-disabled',
        message: 'Provider Email/Password belum diaktifkan di Firebase Console.',
      };
    }
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Gagal membuat akun login Firebase.',
    };
  } finally {
    try {
      if (!existingApp) {
        await deleteApp(secondaryApp);
      }
    } catch {
      // ignore cleanup errors
    }
  }
}

export function encodeEmailToDocId(identifier: string): string {
  const normalized = identifier.trim().toLowerCase();
  let hex = '';
  for (let i = 0; i < normalized.length; i += 1) {
    hex += normalized.charCodeAt(i).toString(16).padStart(2, '0');
  }
  return `inv_${hex}`.slice(0, 120);
}

export function slugifyAcademicYear(academicYear: string): string {
  return academicYear.replace(/[^a-zA-Z0-9]/g, '_');
}
