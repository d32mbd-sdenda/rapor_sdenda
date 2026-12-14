import { initializeApp, getApps, deleteApp } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const BOOTSTRAPPED_ADMIN_EMAIL = 'd32mbd@gmail.com';
export const USERNAME_EMAIL_DOMAIN = 'erapor-sd.local';
export const PRODUCTION_APP_URL = 'https://raporsdendanews.netlify.app';
export const PRODUCTION_APP_HOST = 'raporsdendanews.netlify.app';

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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Koneksi Firestore offline. Periksa konfigurasi Firebase.');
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
