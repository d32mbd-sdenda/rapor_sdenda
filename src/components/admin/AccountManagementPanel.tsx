import React, { useCallback, useEffect, useState } from 'react';
import { Info, KeyRound, Pencil, Trash2, UserPlus, X } from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../../contexts/AuthContext';
import {
  db,
  encodeEmailToDocId,
  getDocsWithCacheFallback,
  identifierToAuthEmail,
  OperationType,
  provisionTeacherUsernameAccount,
  reportFirestoreActionError,
} from '../../lib/firebase';
import { SchoolClass, StaffInvite, Subject, UserProfile, UserRole } from '../../types/erapor';

export function AccountManagementPanel() {
  const { userProfile, authReady } = useAuth();
  const [invites, setInvites] = useState<StaffInvite[]>([]);
  const [activeUsers, setActiveUsers] = useState<UserProfile[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);

  const [usernameInput, setUsernameInput] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [nip, setNip] = useState('');
  const [role, setRole] = useState<UserRole>('wali_kelas');
  const [assignedClassId, setAssignedClassId] = useState('');
  const [assignedClassIds, setAssignedClassIds] = useState<string[]>([]);
  const [assignedSubjects, setAssignedSubjects] = useState<string[]>([]);
  const [editingInviteId, setEditingInviteId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  const loadAccountData = useCallback(async () => {
    if (!authReady || !userProfile?.uid) return;
    try {
      const [classSnap, subjectSnap, inviteSnap, userSnap] = await Promise.all([
        getDocsWithCacheFallback(query(collection(db, 'classes'), limit(100)), { allowEmptyCache: true }),
        getDocsWithCacheFallback(
          query(collection(db, 'subjects'), where('order', '>=', 0), limit(100)),
          { allowEmptyCache: true }
        ),
        getDocsWithCacheFallback(query(collection(db, 'staffInvites'), limit(200)), { allowEmptyCache: true }),
        getDocsWithCacheFallback(query(collection(db, 'users'), limit(200)), { allowEmptyCache: true }),
      ]);

      const classList = classSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SchoolClass, 'id'>),
      }));
      classList.sort((a, b) => a.gradeLevel - b.gradeLevel || a.name.localeCompare(b.name));
      setClasses(classList);
      setAssignedClassId((prev) => prev || (classList[0]?.id ?? ''));

      const subjectList = subjectSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Subject, 'id'>),
      }));
      subjectList.sort((a, b) => a.order - b.order);
      setSubjects(subjectList);

      setInvites(inviteSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StaffInvite, 'id'>) })));
      setActiveUsers(userSnap.docs.map((d) => ({ ...(d.data() as UserProfile), uid: d.id })));
    } catch (err) {
      setFeedback({
        type: 'error',
        text: reportFirestoreActionError(err, OperationType.LIST, 'staffInvites', 'Memuat manajemen akun'),
      });
    }
  }, [authReady, userProfile?.uid]);

  useEffect(() => {
    void loadAccountData();
  }, [loadAccountData]);

  const parsedIdentifier = identifierToAuthEmail(usernameInput);

  const toggleClassSelection = (classId: string) => {
    setAssignedClassIds((prev) =>
      prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId]
    );
  };

  const toggleSubjectSelection = (subjectId: string) => {
    setAssignedSubjects((prev) =>
      prev.includes(subjectId) ? prev.filter((id) => id !== subjectId) : [...prev, subjectId]
    );
  };

  const resetForm = () => {
    setEditingInviteId(null);
    setUsernameInput('');
    setPassword('');
    setDisplayName('');
    setNip('');
    setRole('wali_kelas');
    setAssignedClassId(classes[0]?.id || '');
    setAssignedClassIds([]);
    setAssignedSubjects([]);
  };

  const handleStartEdit = (inv: StaffInvite) => {
    setFeedback(null);
    setEditingInviteId(inv.id);
    setDisplayName(inv.displayName);
    setNip(inv.nip || '');
    setRole(inv.role);
    setUsernameInput(inv.email.endsWith('@erapor-sd.local') ? inv.username || inv.email.split('@')[0] : inv.email);
    setPassword('');
    setAssignedClassId(inv.assignedClassId || classes[0]?.id || '');
    setAssignedClassIds(Array.isArray(inv.assignedClassIds) ? inv.assignedClassIds : []);
    setAssignedSubjects(Array.isArray(inv.assignedSubjects) ? inv.assignedSubjects : []);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !displayName.trim()) return;

    const { username, authEmail, isRawEmail } = identifierToAuthEmail(usernameInput);
    if (!username || username.length < 3) {
      setFeedback({
        type: 'error',
        text: 'Username minimal 3 karakter (huruf, angka, titik, atau garis bawah).',
      });
      return;
    }

    const existingInvite =
      (editingInviteId ? invites.find((i) => i.id === editingInviteId) : undefined) ||
      invites.find(
        (i) => i.email.toLowerCase() === authEmail || (i.username && i.username.toLowerCase() === username)
      );

    if (!isRawEmail && !existingInvite && password.trim().length < 6) {
      setFeedback({
        type: 'error',
        text: 'Untuk akun Username baru, kata sandi awal wajib diisi minimal 6 karakter agar guru dapat langsung login.',
      });
      return;
    }

    if (role === 'wali_kelas' && !assignedClassId) {
      setFeedback({
        type: 'error',
        text: 'Pilih kelas yang diampu untuk akun Wali Kelas.',
      });
      return;
    }

    if (role === 'guru_mapel' && (assignedClassIds.length === 0 || assignedSubjects.length === 0)) {
      setFeedback({
        type: 'error',
        text: 'Pilih minimal 1 kelas dan 1 mata pelajaran untuk Guru Mapel.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    const inviteId = existingInvite?.id || encodeEmailToDocId(authEmail);

    try {
      let authNotice = '';
      let noticeType: 'success' | 'warning' = 'success';
      let provisionedUid: string | undefined;

      if (password.trim().length >= 6) {
        const res = await provisionTeacherUsernameAccount(authEmail, password.trim());
        if (res.status === 'created' && res.uid) {
          provisionedUid = res.uid;
          authNotice = ` Akun login Username "${username}" siap digunakan langsung tanpa verifikasi email.`;
        } else if (res.status === 'already-exists') {
          authNotice = ' Akun login sudah terdaftar sebelumnya; profil penugasan berhasil diperbarui.';
        } else if (res.status === 'provider-disabled') {
          noticeType = 'warning';
          authNotice =
            ' Catatan: Data penugasan disimpan, namun provider Email/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method) sehingga login Username + Password belum dapat dipakai.';
        } else if (res.status === 'error') {
          noticeType = 'warning';
          authNotice = ` Penugasan tersimpan, namun pembuatan kata sandi Auth gagal: ${res.message || 'kesalahan tidak diketahui'}.`;
        }
      }

      const basePayload = {
        username: username.slice(0, 60),
        email: authEmail,
        displayName: displayName.trim().slice(0, 100),
        nip: nip.trim().slice(0, 30),
        role,
        assignedClassId: role === 'wali_kelas' ? assignedClassId : '',
        assignedClassIds: role === 'guru_mapel' ? assignedClassIds.slice(0, 24) : [],
        assignedSubjects: role === 'guru_mapel' ? assignedSubjects.slice(0, 20) : [],
        isActive: true,
        updatedAt: serverTimestamp(),
      };

      if (existingInvite) {
        await updateDoc(doc(db, 'staffInvites', inviteId), basePayload);
      } else {
        await setDoc(doc(db, 'staffInvites', inviteId), {
          ...basePayload,
          createdBy: userProfile.uid,
          createdAt: serverTimestamp(),
        });
      }

      let syncedUid = provisionedUid;
      if (provisionedUid) {
        await setDoc(doc(db, 'users', provisionedUid), {
          uid: provisionedUid,
          username: basePayload.username,
          email: basePayload.email,
          displayName: basePayload.displayName,
          nip: basePayload.nip,
          role: basePayload.role,
          assignedClassId: basePayload.assignedClassId,
          assignedClassIds: basePayload.assignedClassIds,
          assignedSubjects: basePayload.assignedSubjects,
          inviteId,
          provisionedByAdmin: true,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existingUser = activeUsers.find(
          (u) =>
            u.email.toLowerCase() === authEmail ||
            (u.username && u.username.toLowerCase() === username)
        );
        if (existingUser) {
          syncedUid = existingUser.uid;
          await updateDoc(doc(db, 'users', existingUser.uid), {
            username: basePayload.username,
            displayName: basePayload.displayName,
            nip: basePayload.nip,
            role: basePayload.role,
            assignedClassId: basePayload.assignedClassId,
            assignedClassIds: basePayload.assignedClassIds,
            assignedSubjects: basePayload.assignedSubjects,
            provisionedByAdmin:
              authEmail.endsWith('@erapor-sd.local') || Boolean(existingUser.provisionedByAdmin),
            isActive: true,
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (role === 'wali_kelas' && assignedClassId) {
        await updateDoc(doc(db, 'classes', assignedClassId), {
          ...(syncedUid ? { waliKelasUid: syncedUid } : {}),
          waliKelasName: basePayload.displayName,
          waliKelasNip: basePayload.nip,
          updatedAt: serverTimestamp(),
        });
      }

      resetForm();
      await loadAccountData();
      setFeedback({
        type: noticeType,
        text: `Akun guru ${basePayload.displayName} (@${basePayload.username}) berhasil ${existingInvite ? 'diperbarui' : 'disimpan'}.${authNotice}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: reportFirestoreActionError(err, OperationType.WRITE, `staffInvites/${inviteId}`, 'Menyimpan akun guru'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteInvite = async (inv: StaffInvite) => {
    try {
      await deleteDoc(doc(db, 'staffInvites', inv.id));
      const matchedUser = activeUsers.find(
        (u) =>
          u.email.toLowerCase() === inv.email.toLowerCase() ||
          (inv.username && u.username?.toLowerCase() === inv.username.toLowerCase())
      );
      if (matchedUser && matchedUser.uid !== userProfile?.uid) {
        await deleteDoc(doc(db, 'users', matchedUser.uid));
      }
      if (editingInviteId === inv.id) {
        resetForm();
      }
      await loadAccountData();
      setFeedback({
        type: 'success',
        text: `Akses akun ${inv.displayName} telah dihapus.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: reportFirestoreActionError(err, OperationType.DELETE, `staffInvites/${inv.id}`, 'Menghapus akun guru'),
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 flex items-start gap-3 text-xs text-sky-900">
        <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Akun Guru Berbasis Username (Praktis & Aman)</p>
          <p className="mt-1 text-sky-800">
            Cukup buat <strong>Username</strong> singkat (misal <code className="font-mono-num">guru4a</code> atau <code className="font-mono-num">siti.aminah</code>) dan <strong>Kata Sandi</strong> agar guru langsung dapat masuk tanpa perlu verifikasi email. Anda tetap dapat memasukkan alamat email Google (<code className="font-mono-num">@guru.sd.belajar.id</code>) bila guru login dengan Google.
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-center justify-between gap-4 ${
            feedback.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-900'
              : feedback.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="font-semibold underline shrink-0">
            Tutup
          </button>
        </div>
      )}

      <form onSubmit={handleCreateAccount} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-slate-900">
            {editingInviteId ? 'Edit Penugasan & Profil Guru' : 'Daftarkan Akun Guru & Penugasan'}
          </h2>
          {editingInviteId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              <X className="w-3.5 h-3.5" />
              Batal Edit
            </button>
          )}
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap & Gelar</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Siti Aminah, S.Pd."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">NIP (Opsional)</label>
            <input
              type="text"
              value={nip}
              onChange={(e) => setNip(e.target.value)}
              placeholder="198703122015032001"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Peran Pengguna</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="wali_kelas">Wali Kelas</option>
              <option value="guru_mapel">Guru Mata Pelajaran (PJOK/Agama/Inggris/Mulok)</option>
              <option value="admin">Admin / Operator Sekolah</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Username Login (atau Email Google)
            </label>
            <input
              type="text"
              required
              disabled={Boolean(editingInviteId)}
              autoCapitalize="none"
              autoCorrect="off"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="guru4a"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num disabled:bg-slate-100 disabled:text-slate-500"
            />
            {usernameInput.trim().length > 0 && (
              <p className="mt-1 text-[11px] text-slate-500 font-mono-num">
                {parsedIdentifier.isRawEmail
                  ? `Login Google / Email: ${parsedIdentifier.authEmail}`
                  : `Username terdaftar: ${parsedIdentifier.username || '-'}`}
              </p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {editingInviteId ? 'Kata Sandi (Opsional saat edit)' : 'Kata Sandi Awal (Min. 6 karakter)'}
            </label>
            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                minLength={6}
                required={!parsedIdentifier.isRawEmail && !editingInviteId}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  editingInviteId
                    ? 'Kosongkan jika tidak mengubah akun Auth'
                    : parsedIdentifier.isRawEmail
                    ? 'Opsional jika login Google'
                    : 'Minimal 6 karakter'
                }
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          {role === 'wali_kelas' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kelas yang Diampu</label>
              <select
                value={assignedClassId}
                onChange={(e) => setAssignedClassId(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- Pilih Kelas --</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    Kelas {c.name} (Fase {c.fase})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {role === 'guru_mapel' && (
          <div className="grid md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
            <div>
              <p className="text-xs font-semibold text-slate-700 mb-2">
                Pilih Kelas yang Diajar:
              </p>
              <div className="flex flex-wrap gap-2">
                {classes.map((c) => {
                  const checked = assignedClassIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleClassSelection(c.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                        checked
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Kelas {c.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-700 mb-2">
                Pilih Mata Pelajaran yang Diampu:
              </p>
              <div className="flex flex-wrap gap-2">
                {subjects.map((s) => {
                  const checked = assignedSubjects.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleSubjectSelection(s.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                        checked
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {s.code} - {s.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2">
          {editingInviteId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              Batal
            </button>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors disabled:opacity-60"
          >
            <UserPlus className="w-4 h-4" />
            {submitting
              ? 'Menyimpan...'
              : editingInviteId
              ? 'Simpan Perubahan Penugasan'
              : 'Daftarkan Akun Guru'}
          </button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Daftar Akun Guru & Penugasan ({invites.length})
          </h3>
          <span className="text-xs text-slate-500">Login menggunakan Username atau Google</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-4 font-semibold">Nama Guru</th>
                <th className="py-3 px-4 font-semibold">Username Login</th>
                <th className="py-3 px-4 font-semibold">Peran</th>
                <th className="py-3 px-4 font-semibold">Penugasan Kelas / Mapel</th>
                <th className="py-3 px-4 font-semibold">Status Akun</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {invites.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Belum ada akun guru yang didaftarkan. Gunakan formulir di atas untuk membuat Username Wali Kelas atau Guru Mapel.
                  </td>
                </tr>
              ) : (
                invites.map((inv) => {
                  const displayUsername = inv.username || inv.email.split('@')[0];
                  const isInternalLocal = inv.email.endsWith('@erapor-sd.local');
                  const matchedUser = activeUsers.find(
                    (u) =>
                      u.email.toLowerCase() === inv.email.toLowerCase() ||
                      (inv.username && u.username?.toLowerCase() === inv.username.toLowerCase())
                  );
                  const assignedClassLabel =
                    inv.role === 'wali_kelas'
                      ? classes.find((c) => c.id === inv.assignedClassId)?.name || inv.assignedClassId || '-'
                      : inv.role === 'guru_mapel'
                      ? `${(inv.assignedClassIds || []).length} Kelas · ${(inv.assignedSubjects || []).length} Mapel`
                      : 'Akses Penuh Sekolah';

                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {inv.displayName}
                        {inv.nip && <div className="text-slate-400 font-mono-num">NIP {inv.nip}</div>}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-mono-num font-semibold text-slate-900">@{displayUsername}</div>
                        {!isInternalLocal && (
                          <div className="text-[11px] text-slate-500">{inv.email}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {inv.role === 'admin'
                          ? 'Admin'
                          : inv.role === 'wali_kelas'
                          ? 'Wali Kelas'
                          : 'Guru Mapel'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{assignedClassLabel}</td>
                      <td className="py-2.5 px-4">
                        {matchedUser ? (
                          <span className="text-emerald-700 font-medium">
                            {matchedUser.provisionedByAdmin ? 'Aktif (Username)' : 'Aktif Terhubung'}
                          </span>
                        ) : (
                          <span className="text-slate-500">Siap Login</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(inv)}
                          className="p-1.5 text-slate-400 hover:text-sky-600 rounded mr-1"
                          aria-label={`Edit ${inv.displayName}`}
                          title="Edit penugasan kelas/mapel"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteInvite(inv)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                          aria-label={`Hapus ${inv.displayName}`}
                          title="Hapus akun"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
