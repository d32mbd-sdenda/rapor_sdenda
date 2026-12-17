import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import {
  User,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  sendEmailVerification,
  signOut,
  onAuthStateChanged,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  extractReadableFirestoreError,
  getDocWithCacheFallback,
  handleFirestoreError,
  identifierToAuthEmail,
  isOfflineOrTransientError,
  isQuotaExceededError,
  OperationType,
  USERNAME_EMAIL_DOMAIN,
  withFirestoreRetry,
} from '../lib/firebase';
import { CURRICULUM_VERSION } from '../lib/kompetensi';
import { syncCurriculumStructureToFirestore } from '../lib/curriculumSync';
import { SchoolSettings, StaffInvite, UserProfile } from '../types/erapor';

interface AuthContextValue {
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  schoolSettings: SchoolSettings | null;
  authReady: boolean;
  needsEmailVerification: boolean;
  unregisteredEmail: string | null;
  unauthorizedDomain: string | null;
  authError: string | null;
  quotaExceeded: boolean;
  clearAuthError: () => void;
  loginWithGoogle: () => Promise<void>;
  loginWithUsername: (usernameOrEmail: string, password: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  reloadVerificationStatus: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshSchoolSettings: (forceServer?: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const PROFILE_CACHE_PREFIX = 'erapor_profile_cache_v1_';
const SETTINGS_CACHE_KEY = 'erapor_school_settings_cache_v1';
const CACHE_TTL_MS = 15 * 60 * 1000;

interface CachedProfileRecord {
  profile: UserProfile;
  cachedAt: number;
}

interface CachedSettingsRecord {
  settings: SchoolSettings;
  cachedAt: number;
}

function readCachedProfileRecord(uid: string): CachedProfileRecord | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedProfileRecord> & Partial<UserProfile>;
    if (parsed && parsed.profile && parsed.profile.uid === uid && parsed.profile.role) {
      return {
        profile: parsed.profile,
        cachedAt: typeof parsed.cachedAt === 'number' ? parsed.cachedAt : 0,
      };
    }
    if (parsed && parsed.uid === uid && parsed.role) {
      return {
        profile: parsed as UserProfile,
        cachedAt: 0,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedProfile(profile: UserProfile): void {
  if (typeof window === 'undefined' || !profile.uid) return;
  try {
    const serializable: UserProfile = {
      uid: profile.uid,
      username: profile.username,
      email: profile.email,
      displayName: profile.displayName,
      nip: profile.nip,
      role: profile.role,
      assignedClassId: profile.assignedClassId || '',
      assignedClassIds: Array.isArray(profile.assignedClassIds) ? profile.assignedClassIds : [],
      assignedSubjects: Array.isArray(profile.assignedSubjects) ? profile.assignedSubjects : [],
      inviteId: profile.inviteId,
      provisionedByAdmin: Boolean(profile.provisionedByAdmin),
      isActive: Boolean(profile.isActive),
    };
    const record: CachedProfileRecord = {
      profile: serializable,
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(`${PROFILE_CACHE_PREFIX}${profile.uid}`, JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
}

function clearCachedProfile(uid?: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${uid}`);
  } catch {
    // ignore storage errors
  }
}

function readCachedSchoolSettingsRecord(): CachedSettingsRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SETTINGS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedSettingsRecord> & Partial<SchoolSettings>;
    if (parsed && parsed.settings && parsed.settings.schoolName) {
      return {
        settings: parsed.settings,
        cachedAt: typeof parsed.cachedAt === 'number' ? parsed.cachedAt : 0,
      };
    }
    if (parsed && parsed.schoolName) {
      return {
        settings: parsed as SchoolSettings,
        cachedAt: 0,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedSchoolSettings(settings: SchoolSettings): void {
  if (typeof window === 'undefined') return;
  try {
    const { updatedAt: _omitUpdatedAt, ...serializable } = settings;
    const record: CachedSettingsRecord = {
      settings: serializable as SchoolSettings,
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
}

export const DEFAULT_SCHOOL_SETTINGS: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'> = {
  id: 'main',
  schoolName: 'SD Negeri Nusantara 01',
  npsn: '20100001',
  nss: '101010101001',
  address: 'Jl. Pendidikan No. 1, Kel. Merdeka',
  postalCode: '10110',
  village: 'Merdeka',
  district: 'Gambir',
  city: 'Jakarta Pusat',
  province: 'DKI Jakarta',
  website: 'http://',
  email: 'sdn.nusantara01@gmail.com',
  coverLogoUrl: '',
  coverLogoSizeMm: 44,
  coverLogoFrame: 'none',
  coverLogoPlacement: 'center',
  coverTopLogoUrl: '',
  coverTopLogoSizeMm: 38,
  coverTopLogoFrame: 'none',
  hideMiddleLogo: false,
  principalName: 'Drs. H. Ahmad Fauzi, M.Pd.',
  principalNip: '196805121992031004',
  isPrincipalPlt: false,
  academicYear: '2026/2027',
  semester: '1',
  reportDate: '19 Desember 2026',
  reportCity: 'Jakarta',
  isGradesLocked: false,
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [unregisteredEmail, setUnregisteredEmail] = useState<string | null>(null);
  const [unauthorizedDomain, setUnauthorizedDomain] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const didSyncCurriculumRef = useRef(false);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
    setUnauthorizedDomain(null);
    setQuotaExceeded(false);
  }, []);

  const resolveUserProfile = useCallback(async (user: User, options?: { forceServer?: boolean }) => {
    setNeedsEmailVerification(false);
    setUnregisteredEmail(null);
    setQuotaExceeded(false);

    const cachedRecord = readCachedProfileRecord(user.uid);
    const isFreshCache =
      !options?.forceServer &&
      cachedRecord !== null &&
      cachedRecord.profile.isActive &&
      (user.emailVerified || Boolean(cachedRecord.profile.provisionedByAdmin)) &&
      Date.now() - cachedRecord.cachedAt < CACHE_TTL_MS;

    if (isFreshCache && cachedRecord) {
      setUserProfile(cachedRecord.profile);
      return;
    }

    const userRef = doc(db, 'users', user.uid);
    let userSnap;
    try {
      userSnap = await getDocWithCacheFallback(userRef);
    } catch (err) {
      if (isQuotaExceededError(err) || isOfflineOrTransientError(err)) {
        if (
          cachedRecord &&
          cachedRecord.profile.isActive &&
          (user.emailVerified || cachedRecord.profile.provisionedByAdmin)
        ) {
          setUserProfile(cachedRecord.profile);
          return;
        }
      }
      if (isQuotaExceededError(err)) {
        setQuotaExceeded(true);
      }
      handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
    }

    const normalizedEmail = (user.email || '').trim().toLowerCase();
    const isBootstrappedAdminUser =
      user.emailVerified && normalizedEmail === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

    if (userSnap.exists()) {
      const data = userSnap.data() as UserProfile;
      if (isBootstrappedAdminUser && (data.role !== 'admin' || !data.isActive)) {
        try {
          await setDoc(
            userRef,
            {
              role: 'admin',
              isActive: true,
              provisionedByAdmin: true,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
          const resolvedAdmin: UserProfile = {
            ...data,
            uid: user.uid,
            role: 'admin',
            isActive: true,
            provisionedByAdmin: true,
          };
          writeCachedProfile(resolvedAdmin);
          setUserProfile(resolvedAdmin);
          return;
        } catch (err) {
          if (isQuotaExceededError(err)) {
            if (data.role === 'admin' && data.isActive) {
              const fallbackAdmin: UserProfile = { ...data, uid: user.uid };
              writeCachedProfile(fallbackAdmin);
              setUserProfile(fallbackAdmin);
              return;
            }
            setQuotaExceeded(true);
          }
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
        }
      }
      if (!data.isActive) {
        clearCachedProfile(user.uid);
        setAuthError('Akun Anda sedang dinonaktifkan oleh Admin Sekolah.');
        setUserProfile(null);
        return;
      }
      // Akun username yang dibuat langsung oleh Admin (provisionedByAdmin: true) tidak perlu verifikasi email eksternal
      if (!user.emailVerified && !data.provisionedByAdmin) {
        setNeedsEmailVerification(true);
        setUserProfile(null);
        return;
      }
      const resolvedProfile: UserProfile = { ...data, uid: user.uid };
      writeCachedProfile(resolvedProfile);
      setUserProfile(resolvedProfile);
      return;
    }

    const isLocalUsernameAccount = normalizedEmail.endsWith(`@${USERNAME_EMAIL_DOMAIN}`);
    if (!user.emailVerified && !isLocalUsernameAccount) {
      setNeedsEmailVerification(true);
      setUserProfile(null);
      return;
    }

    if (isBootstrappedAdminUser) {
      const newAdmin: Record<string, unknown> = {
        uid: user.uid,
        username: 'admin',
        email: normalizedEmail,
        displayName: (user.displayName || 'Admin Sekolah').slice(0, 100),
        nip: '',
        role: 'admin',
        assignedClassId: '',
        assignedClassIds: [],
        assignedSubjects: [],
        provisionedByAdmin: true,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(userRef, newAdmin);
        const resolvedAdmin: UserProfile = {
          uid: user.uid,
          username: 'admin',
          email: normalizedEmail,
          displayName: String(newAdmin.displayName),
          nip: '',
          role: 'admin',
          assignedClassId: '',
          assignedClassIds: [],
          assignedSubjects: [],
          provisionedByAdmin: true,
          isActive: true,
        };
        writeCachedProfile(resolvedAdmin);
        setUserProfile(resolvedAdmin);
      } catch (err) {
        if (isQuotaExceededError(err)) {
          setQuotaExceeded(true);
        }
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
      }
      return;
    }

    // Cek undangan staff yang didaftarkan oleh Admin
    let inviteDocs;
    try {
      const inviteQuery = query(
        collection(db, 'staffInvites'),
        where('email', '==', normalizedEmail),
        limit(1)
      );
      inviteDocs = await withFirestoreRetry(() => getDocs(inviteQuery), 1);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setQuotaExceeded(true);
      }
      handleFirestoreError(err, OperationType.LIST, 'staffInvites');
    }

    if (!inviteDocs.empty) {
      const inviteDoc = inviteDocs.docs[0];
      const invite = inviteDoc.data() as StaffInvite;
      if (!invite.isActive) {
        clearCachedProfile(user.uid);
        setAuthError('Akun Anda belum diaktifkan oleh Admin Sekolah.');
        setUserProfile(null);
        return;
      }

      const isProvisionedByAdmin = !user.emailVerified && isLocalUsernameAccount;
      const createdProfile: Record<string, unknown> = {
        uid: user.uid,
        username: invite.username || normalizedEmail.split('@')[0],
        email: normalizedEmail,
        displayName: (invite.displayName || user.displayName || 'Guru').slice(0, 100),
        nip: (invite.nip || '').slice(0, 30),
        role: invite.role,
        assignedClassId: invite.assignedClassId || '',
        assignedClassIds: Array.isArray(invite.assignedClassIds) ? invite.assignedClassIds.slice(0, 24) : [],
        assignedSubjects: Array.isArray(invite.assignedSubjects) ? invite.assignedSubjects.slice(0, 20) : [],
        inviteId: inviteDoc.id,
        provisionedByAdmin: isProvisionedByAdmin,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(userRef, createdProfile);
        const resolvedStaff: UserProfile = {
          uid: user.uid,
          username: String(createdProfile.username),
          email: normalizedEmail,
          displayName: String(createdProfile.displayName),
          nip: String(createdProfile.nip),
          role: invite.role,
          assignedClassId: invite.assignedClassId || '',
          assignedClassIds: Array.isArray(invite.assignedClassIds) ? invite.assignedClassIds : [],
          assignedSubjects: Array.isArray(invite.assignedSubjects) ? invite.assignedSubjects : [],
          inviteId: inviteDoc.id,
          provisionedByAdmin: isProvisionedByAdmin,
          isActive: true,
        };
        writeCachedProfile(resolvedStaff);
        setUserProfile(resolvedStaff);
      } catch (err) {
        if (isQuotaExceededError(err)) {
          setQuotaExceeded(true);
        }
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
      }
      return;
    }

    clearCachedProfile(user.uid);
    setUnregisteredEmail(normalizedEmail || 'Akun tidak terdaftar');
    setUserProfile(null);
  }, []);

  const refreshSchoolSettings = useCallback(
    async (forceServer = false) => {
      if (!userProfile?.uid) return;
      const cachedRecord = readCachedSchoolSettingsRecord();
      if (
        !forceServer &&
        cachedRecord &&
        Date.now() - cachedRecord.cachedAt < CACHE_TTL_MS
      ) {
        setSchoolSettings(cachedRecord.settings);
        return;
      }

      const settingsRef = doc(db, 'schoolSettings', 'main');
      try {
        const snapshot = await getDocWithCacheFallback(settingsRef);
        if (snapshot.exists()) {
          const data = snapshot.data() as Omit<SchoolSettings, 'id'>;
          const nextSettings: SchoolSettings = { id: snapshot.id, ...data };
          setSchoolSettings(nextSettings);
          writeCachedSchoolSettings(nextSettings);
          if (
            userProfile.role === 'admin' &&
            data.curriculumVersion !== CURRICULUM_VERSION &&
            !didSyncCurriculumRef.current
          ) {
            didSyncCurriculumRef.current = true;
            void syncCurriculumStructureToFirestore({
              uid: userProfile.uid,
              defaultSchoolSettings: DEFAULT_SCHOOL_SETTINGS,
            }).catch((err) => console.warn('Sync kurikulum gagal:', err));
          }
        } else {
          const fallbackSettings: SchoolSettings = {
            ...DEFAULT_SCHOOL_SETTINGS,
            updatedBy: userProfile.uid,
          };
          setSchoolSettings(fallbackSettings);
          if (userProfile.role === 'admin' && !didSyncCurriculumRef.current) {
            didSyncCurriculumRef.current = true;
            void syncCurriculumStructureToFirestore({
              uid: userProfile.uid,
              defaultSchoolSettings: DEFAULT_SCHOOL_SETTINGS,
            }).catch((err) => console.warn('Sync kurikulum gagal:', err));
          }
        }
      } catch (err) {
        console.warn('Gagal memuat pengaturan sekolah dari Cloud, menggunakan cache lokal:', err);
        setSchoolSettings(
          cachedRecord?.settings || {
            ...DEFAULT_SCHOOL_SETTINGS,
            updatedBy: userProfile.uid,
          }
        );
      }
    },
    [userProfile?.uid, userProfile?.role]
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      setUnauthorizedDomain(null);
      setQuotaExceeded(false);
      if (!user) {
        setUserProfile(null);
        setSchoolSettings(null);
        setNeedsEmailVerification(false);
        setUnregisteredEmail(null);
        setAuthReady(true);
        return;
      }

      try {
        await resolveUserProfile(user);
      } catch (err) {
        if (isQuotaExceededError(err)) {
          setQuotaExceeded(true);
        }
        setAuthError(extractReadableFirestoreError(err, 'Memuat profil pengguna'));
      } finally {
        setAuthReady(true);
      }
    });

    return unsubscribe;
  }, [resolveUserProfile]);

  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !userProfile?.uid) {
      return;
    }
    if (!firebaseUser.emailVerified && !userProfile.provisionedByAdmin) {
      return;
    }

    const cachedRecord = readCachedSchoolSettingsRecord();
    if (cachedRecord) {
      setSchoolSettings((prev) => prev || cachedRecord.settings);
    }

    void refreshSchoolSettings(false);
  }, [
    authReady,
    firebaseUser?.uid,
    firebaseUser?.emailVerified,
    userProfile?.uid,
    userProfile?.role,
    userProfile?.provisionedByAdmin,
    refreshSchoolSettings,
  ]);

  const loginWithGoogle = async () => {
    setAuthError(null);
    setUnauthorizedDomain(null);
    setQuotaExceeded(false);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await signInWithPopup(auth, provider);
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: string }).code) : '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Jendela login Google ditutup sebelum selesai.');
      } else if (code === 'auth/unauthorized-domain') {
        const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
        setUnauthorizedDomain(currentHost || 'domain-publish-anda');
        setAuthError(
          `Domain "${currentHost || 'halaman ini'}" belum diizinkan pada Firebase Authentication (Authorized Domains) untuk login Google.`
        );
      } else {
        setAuthError(err instanceof Error ? err.message : 'Gagal masuk dengan Google.');
      }
    }
  };

  const loginWithUsername = async (usernameOrEmail: string, password: string) => {
    setAuthError(null);
    setUnauthorizedDomain(null);
    setQuotaExceeded(false);
    const { authEmail } = identifierToAuthEmail(usernameOrEmail);
    try {
      await signInWithEmailAndPassword(auth, authEmail, password);
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: string }).code) : '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setAuthError('Username atau kata sandi tidak sesuai. Pastikan akun sudah dibuat oleh Admin Sekolah.');
      } else if (code === 'auth/operation-not-allowed') {
        setAuthError('Login Username/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password). Atau gunakan login Google.');
      } else {
        setAuthError(err instanceof Error ? err.message : 'Gagal masuk dengan username dan kata sandi.');
      }
    }
  };

  const resendVerificationEmail = async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal mengirim ulang email verifikasi.');
    }
  };

  const reloadVerificationStatus = async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    setQuotaExceeded(false);
    try {
      await auth.currentUser.reload();
      if (auth.currentUser.emailVerified) {
        await resolveUserProfile(auth.currentUser);
      } else {
        setAuthError('Email Anda belum terverifikasi. Silakan klik tautan verifikasi di kotak masuk email Anda.');
      }
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setQuotaExceeded(true);
      }
      setAuthError(extractReadableFirestoreError(err, 'Memuat profil pengguna'));
    }
  };

  const refreshProfile = async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    setQuotaExceeded(false);
    try {
      await resolveUserProfile(auth.currentUser, { forceServer: true });
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setQuotaExceeded(true);
      }
      setAuthError(extractReadableFirestoreError(err, 'Memuat profil pengguna'));
    }
  };

  const logout = async () => {
    setAuthError(null);
    setQuotaExceeded(false);
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        userProfile,
        schoolSettings,
        authReady,
        needsEmailVerification,
        unregisteredEmail,
        unauthorizedDomain,
        authError,
        quotaExceeded,
        clearAuthError,
        loginWithGoogle,
        loginWithUsername,
        resendVerificationEmail,
        reloadVerificationStatus,
        logout,
        refreshProfile,
        refreshSchoolSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider');
  }
  return ctx;
}
