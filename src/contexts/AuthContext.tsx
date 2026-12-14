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
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  identifierToAuthEmail,
  OperationType,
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
  clearAuthError: () => void;
  loginWithGoogle: () => Promise<void>;
  loginWithUsername: (usernameOrEmail: string, password: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  reloadVerificationStatus: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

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
  const didSyncCurriculumRef = useRef(false);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
    setUnauthorizedDomain(null);
  }, []);

  const resolveUserProfile = useCallback(async (user: User) => {
    setNeedsEmailVerification(false);
    setUnregisteredEmail(null);

    const userRef = doc(db, 'users', user.uid);
    let userSnap;
    try {
      userSnap = await getDoc(userRef);
    } catch (err) {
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
          setUserProfile({
            ...data,
            uid: user.uid,
            role: 'admin',
            isActive: true,
            provisionedByAdmin: true,
          });
          return;
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
        }
      }
      if (!data.isActive) {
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
      setUserProfile({ ...data, uid: user.uid });
      return;
    }

    if (!user.emailVerified) {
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
        setUserProfile({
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
        });
      } catch (err) {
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
      inviteDocs = await getDocs(inviteQuery);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'staffInvites');
    }

    if (!inviteDocs.empty) {
      const inviteDoc = inviteDocs.docs[0];
      const invite = inviteDoc.data() as StaffInvite;
      if (!invite.isActive) {
        setAuthError('Akun Anda belum diaktifkan oleh Admin Sekolah.');
        setUserProfile(null);
        return;
      }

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
        provisionedByAdmin: false,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(userRef, createdProfile);
        setUserProfile({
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
          provisionedByAdmin: false,
          isActive: true,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
      }
      return;
    }

    setUnregisteredEmail(normalizedEmail || 'Akun tidak terdaftar');
    setUserProfile(null);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      setUnauthorizedDomain(null);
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
        setAuthError(err instanceof Error ? err.message : 'Gagal memuat profil pengguna.');
      } finally {
        setAuthReady(true);
      }
    });

    return unsubscribe;
  }, [resolveUserProfile]);

  useEffect(() => {
    if (!authReady || !firebaseUser || !userProfile) {
      return;
    }
    if (!firebaseUser.emailVerified && !userProfile.provisionedByAdmin) {
      return;
    }

    const settingsRef = doc(db, 'schoolSettings', 'main');
    const unsubscribe = onSnapshot(
      settingsRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data() as Omit<SchoolSettings, 'id'>;
          setSchoolSettings({ id: snapshot.id, ...data });
          if (
            userProfile.role === 'admin' &&
            data.curriculumVersion !== CURRICULUM_VERSION &&
            !didSyncCurriculumRef.current
          ) {
            didSyncCurriculumRef.current = true;
            void syncCurriculumStructureToFirestore({
              uid: userProfile.uid,
              defaultSchoolSettings: DEFAULT_SCHOOL_SETTINGS,
            });
          }
        } else {
          setSchoolSettings({
            ...DEFAULT_SCHOOL_SETTINGS,
            updatedBy: userProfile.uid,
          });
          if (userProfile.role === 'admin' && !didSyncCurriculumRef.current) {
            didSyncCurriculumRef.current = true;
            void syncCurriculumStructureToFirestore({
              uid: userProfile.uid,
              defaultSchoolSettings: DEFAULT_SCHOOL_SETTINGS,
            });
          }
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'schoolSettings/main');
      }
    );

    return unsubscribe;
  }, [authReady, firebaseUser, userProfile]);

  const loginWithGoogle = async () => {
    setAuthError(null);
    setUnauthorizedDomain(null);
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
    await auth.currentUser.reload();
    if (auth.currentUser.emailVerified) {
      await resolveUserProfile(auth.currentUser);
    } else {
      setAuthError('Email Anda belum terverifikasi. Silakan klik tautan verifikasi di kotak masuk email Anda.');
    }
  };

  const refreshProfile = async () => {
    if (!auth.currentUser) return;
    await resolveUserProfile(auth.currentUser);
  };

  const logout = async () => {
    setAuthError(null);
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
        clearAuthError,
        loginWithGoogle,
        loginWithUsername,
        resendVerificationEmail,
        reloadVerificationStatus,
        logout,
        refreshProfile,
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
