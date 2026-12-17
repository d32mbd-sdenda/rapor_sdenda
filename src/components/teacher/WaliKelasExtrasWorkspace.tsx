import React, { useEffect, useState } from 'react';
import { AlertCircle, Lock, Plus, Save, Trash2 } from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../../contexts/AuthContext';
import {
  db,
  getDocsWithCacheFallback,
  getDocWithCacheFallback,
  OperationType,
  reportFirestoreActionError,
  slugifyAcademicYear,
} from '../../lib/firebase';
import {
  ExtracurricularItem,
  PromotionStatus,
  SchoolClass,
  Student,
  StudentReport,
} from '../../types/erapor';

export function WaliKelasExtrasWorkspace() {
  const { userProfile, schoolSettings, authReady } = useAuth();
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [reports, setReports] = useState<StudentReport[]>([]);

  // Active form for selected student
  const [extracurriculars, setExtracurriculars] = useState<ExtracurricularItem[]>([
    { name: 'Pramuka', predicate: 'Baik', description: 'Aktif mengikuti kegiatan kepramukaan di sekolah.' },
  ]);
  const [sickDays, setSickDays] = useState(0);
  const [permissionDays, setPermissionDays] = useState(0);
  const [absentDays, setAbsentDays] = useState(0);
  const [homeroomNote, setHomeroomNote] = useState('');
  const [promotionStatus, setPromotionStatus] = useState<PromotionStatus>('Belum Ditentukan');
  const [nextGradeLabel, setNextGradeLabel] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const academicYear = schoolSettings?.academicYear || '2026/2027';
  const semester = schoolSettings?.semester || '1';
  const isLocked = Boolean(schoolSettings?.isGradesLocked) && userProfile?.role !== 'admin';

  useEffect(() => {
    if (!authReady || !userProfile?.uid) return;
    let isMounted = true;

    const loadClasses = async () => {
      try {
        if (userProfile.role === 'admin') {
          const snap = await getDocsWithCacheFallback(query(collection(db, 'classes'), limit(100)), {
            allowEmptyCache: true,
          });
          if (!isMounted) return;
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }));
          list.sort((a, b) => a.gradeLevel - b.gradeLevel || a.name.localeCompare(b.name));
          setClasses(list);
          if (list.length > 0 && !selectedClassId) setSelectedClassId(list[0].id);
        } else if (userProfile.role === 'wali_kelas' && userProfile.assignedClassId) {
          const snap = await getDocWithCacheFallback(doc(db, 'classes', userProfile.assignedClassId));
          if (!isMounted) return;
          if (snap.exists()) {
            const cls = { id: snap.id, ...(snap.data() as Omit<SchoolClass, 'id'>) };
            setClasses([cls]);
            setSelectedClassId(cls.id);
          }
        }
      } catch (err) {
        if (isMounted) {
          setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'classes', 'Memuat daftar kelas'));
        }
      }
    };

    void loadClasses();
    return () => {
      isMounted = false;
    };
  }, [authReady, userProfile?.uid, userProfile?.role, userProfile?.assignedClassId]);

  useEffect(() => {
    if (!authReady || !userProfile?.uid || !selectedClassId) return;

    const unsubStudents = onSnapshot(
      query(collection(db, 'students'), where('classId', '==', selectedClassId), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }))
          .filter((s) => s.isActive);
        list.sort((a, b) => a.name.localeCompare(b.name));
        setStudents(list);
        setSelectedStudentId((prev) =>
          list.length > 0 ? (list.some((s) => s.id === prev) ? prev : list[0].id) : ''
        );
      },
      (err) => {
        setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'students', 'Memuat daftar siswa'));
      }
    );

    const unsubReports = onSnapshot(
      query(
        collection(db, 'studentReports'),
        where('classId', '==', selectedClassId),
        where('academicYear', '==', academicYear),
        where('semester', '==', semester),
        limit(120)
      ),
      (snap) => {
        setReports(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudentReport, 'id'>) })));
      },
      (err) => {
        setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'studentReports', 'Memuat data pelengkap'));
      }
    );

    return () => {
      unsubStudents();
      unsubReports();
    };
  }, [authReady, userProfile?.uid, selectedClassId, academicYear, semester]);

  useEffect(() => {
    if (!selectedStudentId) return;
    const existing = reports.find((r) => r.studentId === selectedStudentId);
    if (existing) {
      setExtracurriculars(
        existing.extracurriculars.length > 0
          ? existing.extracurriculars
          : [{ name: 'Pramuka', predicate: 'Baik', description: 'Aktif mengikuti kegiatan kepramukaan.' }]
      );
      setSickDays(existing.sickDays);
      setPermissionDays(existing.permissionDays);
      setAbsentDays(existing.absentDays);
      setHomeroomNote(existing.homeroomNote);
      setPromotionStatus(existing.promotionStatus);
      setNextGradeLabel(existing.nextGradeLabel || '');
    } else {
      setExtracurriculars([
        { name: 'Pramuka', predicate: 'Baik', description: 'Aktif mengikuti kegiatan kepramukaan.' },
      ]);
      setSickDays(0);
      setPermissionDays(0);
      setAbsentDays(0);
      setHomeroomNote('');
      setPromotionStatus('Belum Ditentukan');
      setNextGradeLabel('');
    }
  }, [selectedStudentId, reports]);

  const handleAddEkskul = () => {
    if (extracurriculars.length >= 5) return;
    setExtracurriculars((prev) => [
      ...prev,
      { name: '', predicate: 'Baik', description: '' },
    ]);
  };

  const handleRemoveEkskul = (idx: number) => {
    setExtracurriculars((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !selectedClassId || !selectedStudentId || isLocked) return;

    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);
    const yearSlug = slugifyAcademicYear(academicYear);
    const reportId = `${yearSlug}_${semester}_${selectedClassId}_${selectedStudentId}`;

    try {
      await setDoc(doc(db, 'studentReports', reportId), {
        academicYear,
        semester,
        classId: selectedClassId,
        studentId: selectedStudentId,
        extracurriculars: extracurriculars.filter((item) => item.name.trim()).slice(0, 5),
        sickDays: Math.max(0, Math.min(365, Math.round(Number(sickDays) || 0))),
        permissionDays: Math.max(0, Math.min(365, Math.round(Number(permissionDays) || 0))),
        absentDays: Math.max(0, Math.min(365, Math.round(Number(absentDays) || 0))),
        homeroomNote: homeroomNote.trim().slice(0, 600),
        promotionStatus,
        nextGradeLabel: nextGradeLabel.trim().slice(0, 40),
        updatedBy: userProfile.uid,
        updatedAt: serverTimestamp(),
      });
      setFeedback('Data Ekstrakurikuler, Ketidakhadiran, dan Catatan Wali Kelas berhasil disimpan.');
    } catch (err) {
      setErrorMsg(
        reportFirestoreActionError(
          err,
          OperationType.WRITE,
          `studentReports/${reportId}`,
          'Menyimpan data wali kelas'
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const selectedStudent = students.find((s) => s.id === selectedStudentId);

  return (
    <div className="space-y-5">
      {isLocked && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-3 text-xs text-amber-900">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Periode input nilai telah dikunci oleh Admin Sekolah.</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Kelas</label>
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="px-3 py-2 text-sm font-medium border border-slate-300 rounded-lg bg-white"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                Kelas {c.name} (Fase {c.fase})
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 min-w-[240px]">
          <label className="block text-xs font-medium text-slate-500 mb-1">Pilih Peserta Didik</label>
          <select
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            className="w-full px-3 py-2 text-sm font-medium border border-slate-300 rounded-lg bg-white"
          >
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} (NIS {s.nis})
              </option>
            ))}
          </select>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)} className="font-semibold underline shrink-0">
            Tutup
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="font-semibold underline shrink-0">
            Tutup
          </button>
        </div>
      )}

      {selectedStudent && (
        <form onSubmit={handleSaveReport} className="space-y-5">
          {/* Ekstrakurikuler */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Ekstrakurikuler — {selectedStudent.name}
              </h3>
              {!isLocked && extracurriculars.length < 5 && (
                <button
                  type="button"
                  onClick={handleAddEkskul}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 border border-sky-200 rounded-lg hover:bg-sky-100"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Ekskul
                </button>
              )}
            </div>

            <div className="space-y-3">
              {extracurriculars.map((item, idx) => (
                <div key={idx} className="grid sm:grid-cols-12 gap-3 items-start">
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      disabled={isLocked}
                      value={item.name}
                      onChange={(e) =>
                        setExtracurriculars((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                        )
                      }
                      placeholder="Nama Ekskul (Pramuka)"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      disabled={isLocked}
                      value={item.predicate}
                      onChange={(e) =>
                        setExtracurriculars((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, predicate: e.target.value as ExtracurricularItem['predicate'] }
                              : row
                          )
                        )
                      }
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="Sangat Baik">Sangat Baik</option>
                      <option value="Baik">Baik</option>
                      <option value="Cukup">Cukup</option>
                      <option value="Kurang">Kurang</option>
                    </select>
                  </div>
                  <div className="sm:col-span-5">
                    <input
                      type="text"
                      disabled={isLocked}
                      value={item.description}
                      onChange={(e) =>
                        setExtracurriculars((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row))
                        )
                      }
                      placeholder="Keterangan capaian kegiatan"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  {!isLocked && (
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleRemoveEkskul(idx)}
                        className="p-2 text-slate-400 hover:text-red-600"
                        aria-label="Hapus ekskul"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Ketidakhadiran & Catatan */}
          <div className="grid md:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h3 className="font-display text-sm font-bold text-slate-900">Ketidakhadiran (Hari)</h3>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Sakit</label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    disabled={isLocked}
                    value={sickDays}
                    onChange={(e) => setSickDays(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Izin</label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    disabled={isLocked}
                    value={permissionDays}
                    onChange={(e) => setPermissionDays(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Tanpa Keterangan</label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    disabled={isLocked}
                    value={absentDays}
                    onChange={(e) => setAbsentDays(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {semester === '2' && (
                <div className="pt-3 border-t border-slate-200 space-y-3">
                  <h4 className="text-xs font-semibold text-slate-800">
                    Keputusan Kenaikan Kelas (Semester Genap)
                  </h4>
                  <div className="grid grid-cols-2 gap-3">
                    <select
                      disabled={isLocked}
                      value={promotionStatus}
                      onChange={(e) => setPromotionStatus(e.target.value as PromotionStatus)}
                      className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="Belum Ditentukan">Belum Ditentukan</option>
                      <option value="Naik Kelas">Naik ke Kelas Berikutnya</option>
                      <option value="Tinggal Kelas">Tinggal di Kelas Saat Ini</option>
                      <option value="Lulus">Lulus Satuan Pendidikan</option>
                    </select>
                    <input
                      type="text"
                      disabled={isLocked}
                      value={nextGradeLabel}
                      onChange={(e) => setNextGradeLabel(e.target.value)}
                      placeholder="Misal: Kelas V (Lima)"
                      className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-slate-900">Catatan Wali Kelas</h3>
              <textarea
                rows={5}
                disabled={isLocked}
                value={homeroomNote}
                onChange={(e) => setHomeroomNote(e.target.value)}
                placeholder="Berikan apresiasi perkembangan belajar serta saran pembiasaan positif bagi ananda dan orang tua..."
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {!isLocked && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Menyimpan...' : 'Simpan Data Wali Kelas'}
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
