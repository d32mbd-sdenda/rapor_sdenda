import React, { useEffect, useState } from 'react';
import { AlertCircle, Lock, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import {
  collection,
  deleteDoc,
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
} from '../../lib/firebase';
import {
  buildKokurikulerNarrative,
  KOKURIKULER_8_DIMENSIONS,
  KOKURIKULER_DIMENSION_PREDICATES,
  KOKURIKULER_OVERALL_PREDICATES,
  KOKURIKULER_THEMES_SD,
} from '../../lib/kompetensi';
import {
  KokurikulerActivity,
  KokurikulerAssessment,
  KokurikulerDimensionItem,
  KokurikulerDimensionPredicate,
  KokurikulerOverallPredicate,
  KokurikulerScoreItem,
  SchoolClass,
  Student,
} from '../../types/erapor';

export function KokurikulerWorkspace() {
  const { userProfile, schoolSettings, authReady } = useAuth();
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [activities, setActivities] = useState<KokurikulerActivity[]>([]);
  const [selectedActivityId, setSelectedActivityId] = useState('');
  const [assessments, setAssessments] = useState<KokurikulerAssessment[]>([]);

  // New activity form
  const [showNewForm, setShowNewForm] = useState(false);
  const [actTitle, setActTitle] = useState('');
  const [actTheme, setActTheme] = useState(KOKURIKULER_THEMES_SD[0]);
  const [actDesc, setActDesc] = useState('');
  const [actDims, setActDims] = useState<KokurikulerDimensionItem[]>([
    { dimension: 'Kemandirian', subDimension: 'Bertanggung jawab' },
    { dimension: 'Kesehatan', subDimension: 'Hidup bersih dan sehat' },
  ]);

  // Student assessment drafts
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [overallPredicate, setOverallPredicate] = useState<KokurikulerOverallPredicate>('Sangat Baik');
  const [scoreDrafts, setScoreDrafts] = useState<KokurikulerScoreItem[]>([]);
  const [narrative, setNarrative] = useState('');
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

    const unsubActivities = onSnapshot(
      query(
        collection(db, 'kokurikulerActivities'),
        where('classId', '==', selectedClassId),
        where('academicYear', '==', academicYear),
        where('semester', '==', semester),
        limit(20)
      ),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<KokurikulerActivity, 'id'>) }));
        setActivities(list);
        if (list.length > 0 && !list.some((a) => a.id === selectedActivityId)) {
          setSelectedActivityId(list[0].id);
        } else if (list.length === 0) {
          setSelectedActivityId('');
        }
      },
      (err) => {
        setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'kokurikulerActivities', 'Memuat kegiatan kokurikuler'));
      }
    );

    const unsubAssessments = onSnapshot(
      query(
        collection(db, 'kokurikulerAssessments'),
        where('classId', '==', selectedClassId),
        where('academicYear', '==', academicYear),
        where('semester', '==', semester),
        limit(200)
      ),
      (snap) => {
        setAssessments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<KokurikulerAssessment, 'id'>) })));
      },
      (err) => {
        setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'kokurikulerAssessments', 'Memuat penilaian kokurikuler'));
      }
    );

    return () => {
      unsubStudents();
      unsubActivities();
      unsubAssessments();
    };
  }, [authReady, userProfile?.uid, selectedClassId, academicYear, semester]);

  const activeActivity = activities.find((a) => a.id === selectedActivityId);

  useEffect(() => {
    if (!activeActivity || !selectedStudentId) return;
    const existing = assessments.find(
      (a) => a.activityId === activeActivity.id && a.studentId === selectedStudentId
    );
    if (existing) {
      setOverallPredicate(existing.overallPredicate);
      setScoreDrafts(existing.scores);
      setNarrative(existing.narrative);
    } else {
      const initialScores: KokurikulerScoreItem[] = activeActivity.dimensions.map((d) => ({
        dimension: d.dimension,
        subDimension: d.subDimension,
        predicate: 'Cakap',
      }));
      setOverallPredicate('Sangat Baik');
      setScoreDrafts(initialScores);
      setNarrative(buildKokurikulerNarrative(activeActivity.title, 'Sangat Baik', initialScores));
    }
  }, [activeActivity?.id, selectedStudentId, assessments]);

  const handleRegenerateNarrative = (
    nextOverall: KokurikulerOverallPredicate,
    nextScores: KokurikulerScoreItem[]
  ) => {
    if (!activeActivity) return;
    setNarrative(buildKokurikulerNarrative(activeActivity.title, nextOverall, nextScores));
  };

  const handleCreateActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !selectedClassId || isLocked || !actTitle.trim()) return;
    setErrorMsg(null);
    setFeedback(null);
    const activityId = `kok_${Date.now()}`;
    try {
      await setDoc(doc(db, 'kokurikulerActivities', activityId), {
        academicYear,
        semester,
        classId: selectedClassId,
        title: actTitle.trim().slice(0, 180),
        theme: actTheme.slice(0, 120),
        description: actDesc.trim().slice(0, 500),
        dimensions: actDims.slice(0, 8),
        createdBy: userProfile.uid,
        updatedAt: serverTimestamp(),
      });
      setActTitle('');
      setActDesc('');
      setShowNewForm(false);
      setSelectedActivityId(activityId);
      setFeedback('Kegiatan Kokurikuler berhasil dibuat.');
    } catch (err) {
      setErrorMsg(
        reportFirestoreActionError(
          err,
          OperationType.CREATE,
          `kokurikulerActivities/${activityId}`,
          'Membuat kegiatan kokurikuler'
        )
      );
    }
  };

  const handleDeleteActivity = async (activityId: string) => {
    if (isLocked) return;
    setErrorMsg(null);
    try {
      await deleteDoc(doc(db, 'kokurikulerActivities', activityId));
      setFeedback('Kegiatan Kokurikuler dihapus.');
    } catch (err) {
      setErrorMsg(
        reportFirestoreActionError(
          err,
          OperationType.DELETE,
          `kokurikulerActivities/${activityId}`,
          'Menghapus kegiatan kokurikuler'
        )
      );
    }
  };

  const handleSaveAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !activeActivity || !selectedStudentId || isLocked) return;
    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);
    const assessmentId = `${activeActivity.id}_${selectedStudentId}`;
    try {
      await setDoc(doc(db, 'kokurikulerAssessments', assessmentId), {
        activityId: activeActivity.id,
        classId: selectedClassId,
        studentId: selectedStudentId,
        academicYear,
        semester,
        overallPredicate,
        scores: scoreDrafts.slice(0, 8),
        narrative: narrative.trim().slice(0, 1000),
        updatedBy: userProfile.uid,
        updatedAt: serverTimestamp(),
      });
      setFeedback('Nilai Kokurikuler siswa berhasil disimpan ke Cloud.');
    } catch (err) {
      setErrorMsg(
        reportFirestoreActionError(
          err,
          OperationType.WRITE,
          `kokurikulerAssessments/${assessmentId}`,
          'Menyimpan penilaian kokurikuler'
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {isLocked && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-3 text-xs text-amber-900">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Periode input nilai telah dikunci oleh Admin Sekolah.</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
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

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Kegiatan Kokurikuler Aktif</label>
            <select
              value={selectedActivityId}
              onChange={(e) => setSelectedActivityId(e.target.value)}
              className="px-3 py-2 text-sm font-medium border border-slate-300 rounded-lg bg-white min-w-[260px]"
            >
              {activities.length === 0 && <option value="">Belum ada kegiatan kokurikuler</option>}
              {activities.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {!isLocked && (
          <button
            type="button"
            onClick={() => setShowNewForm((prev) => !prev)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
          >
            <Plus className="w-4 h-4" />
            {showNewForm ? 'Tutup Form Kegiatan' : 'Tambah Kegiatan Kokurikuler'}
          </button>
        )}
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

      {showNewForm && !isLocked && (
        <form onSubmit={handleCreateActivity} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="font-display text-sm font-bold text-slate-900">
            Pengaturan Kegiatan Kokurikuler (Penguatan 8 Dimensi Profil Lulusan)
          </h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nama Kegiatan Kokurikuler</label>
              <input
                type="text"
                required
                value={actTitle}
                onChange={(e) => setActTitle(e.target.value)}
                placeholder="Aku Cinta Bersih: Cuci Tangan dan Jaga Kebersihan Diri"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tema / Fokus Penguatan</label>
              <select
                value={actTheme}
                onChange={(e) => setActTheme(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {KOKURIKULER_THEMES_SD.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Deskripsi Kegiatan (Opsional)</label>
              <textarea
                rows={2}
                value={actDesc}
                onChange={(e) => setActDesc(e.target.value)}
                placeholder="Pembiasaan hidup bersih, tanggung jawab diri, dan kegiatan kolaboratif siswa di sekolah..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">Dimensi Profil Lulusan & Subdimensi yang Dinilai</span>
              {actDims.length < 8 && (
                <button
                  type="button"
                  onClick={() =>
                    setActDims((prev) => [
                      ...prev,
                      { dimension: KOKURIKULER_8_DIMENSIONS[0], subDimension: '' },
                    ])
                  }
                  className="text-xs font-semibold text-sky-700 hover:underline"
                >
                  + Tambah Dimensi
                </button>
              )}
            </div>
            {actDims.map((dim, idx) => (
              <div key={idx} className="grid sm:grid-cols-12 gap-2 items-center">
                <select
                  value={dim.dimension}
                  onChange={(e) =>
                    setActDims((prev) =>
                      prev.map((d, i) => (i === idx ? { ...d, dimension: e.target.value } : d))
                    )
                  }
                  className="sm:col-span-5 px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {KOKURIKULER_8_DIMENSIONS.map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={dim.subDimension}
                  onChange={(e) =>
                    setActDims((prev) =>
                      prev.map((d, i) => (i === idx ? { ...d, subDimension: e.target.value } : d))
                    )
                  }
                  placeholder="Subdimensi (misal: Bertanggung jawab / Hidup bersih dan sehat)"
                  className="sm:col-span-6 px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => setActDims((prev) => prev.filter((_, i) => i !== idx))}
                  disabled={actDims.length <= 1}
                  className="sm:col-span-1 p-2 text-slate-400 hover:text-red-600 disabled:opacity-40"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
            >
              Simpan Kegiatan Kokurikuler
            </button>
          </div>
        </form>
      )}

      {!activeActivity ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Belum ada kegiatan Kokurikuler untuk kelas dan semester ini. Klik &ldquo;Tambah Kegiatan Kokurikuler&rdquo; untuk memulai penilaian.
        </div>
      ) : (
        <form onSubmit={handleSaveAssessment} className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">{activeActivity.title}</h3>
              {activeActivity.theme && (
                <p className="text-xs text-slate-500 mt-0.5">Tema: {activeActivity.theme}</p>
              )}
            </div>
            <div className="flex items-center gap-3">
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white"
              >
                {students.map((s) => {
                  const hasSaved = assessments.some(
                    (a) => a.activityId === activeActivity.id && a.studentId === s.id
                  );
                  return (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.nis}) {hasSaved ? '✓' : ''}
                    </option>
                  );
                })}
              </select>
              {!isLocked && (
                <button
                  type="button"
                  onClick={() => handleDeleteActivity(activeActivity.id)}
                  className="p-2 text-slate-400 hover:text-red-600 border border-slate-200 rounded-lg"
                  title="Hapus kegiatan kokurikuler ini"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Capaian Umum Penguatan Profil Lulusan
            </label>
            <div className="flex flex-wrap gap-2">
              {KOKURIKULER_OVERALL_PREDICATES.map((pred) => (
                <button
                  key={pred}
                  type="button"
                  disabled={isLocked}
                  onClick={() => {
                    setOverallPredicate(pred);
                    handleRegenerateNarrative(pred, scoreDrafts);
                  }}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                    overallPredicate === pred
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {pred}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {scoreDrafts.map((item, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-lg border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="text-xs space-y-0.5">
                  <p className="font-semibold text-slate-900">Dimensi {item.dimension}</p>
                  <p className="text-slate-600">Subdimensi: {item.subDimension}</p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {KOKURIKULER_DIMENSION_PREDICATES.map((pred: KokurikulerDimensionPredicate) => (
                    <button
                      key={pred}
                      type="button"
                      disabled={isLocked}
                      onClick={() => {
                        const updated = scoreDrafts.map((row, i) =>
                          i === idx ? { ...row, predicate: pred } : row
                        );
                        setScoreDrafts(updated);
                        handleRegenerateNarrative(overallPredicate, updated);
                      }}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                        item.predicate === pred
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {pred}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Narasi Deskripsi Kokurikuler (Tampil di Rapor Halaman 2)
              </label>
              {!isLocked && (
                <button
                  type="button"
                  onClick={() => handleRegenerateNarrative(overallPredicate, scoreDrafts)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Susun Otomatis
                </button>
              )}
            </div>
            <textarea
              rows={4}
              disabled={isLocked}
              value={narrative}
              onChange={(e) => setNarrative(e.target.value)}
              placeholder="Pada semester ini, ananda menunjukkan capaian yang sangat baik dalam penguatan profil lulusan..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg leading-relaxed"
            />
          </div>

          {!isLocked && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving || !selectedStudentId}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Menyimpan...' : 'Simpan Nilai Kokurikuler'}
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
