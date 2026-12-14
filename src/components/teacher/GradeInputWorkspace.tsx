import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileSpreadsheet,
  Lock,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { useAuth } from '../../contexts/AuthContext';
import { db, handleFirestoreError, OperationType, slugifyAcademicYear } from '../../lib/firebase';
import {
  downloadGradeTemplateXlsx,
  downloadTpTemplateXlsx,
  parseGradeExcelFile,
  ParsedGradeImportRow,
  ParsedTpImportRow,
  parseTpExcelFile,
} from '../../lib/gradeExcel';
import {
  buildCompetencyDescription,
  clampScore,
  computeProgressStatus,
  filterSubjectsForClass,
} from '../../lib/kompetensi';
import {
  LearningObjective,
  SchoolClass,
  Student,
  StudentGrade,
  Subject,
  TpScoreItem,
} from '../../types/erapor';

interface DraftGradeRow {
  tpMap: Record<string, number>;
  summativeScore: number;
  competencyDescription: string;
  highestTpDesc: string;
  lowestTpDesc: string;
  dirty: boolean;
}

export function GradeInputWorkspace() {
  const { userProfile, schoolSettings, authReady } = useAuth();
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [activeTab, setActiveTab] = useState<'grades' | 'tp'>('grades');

  const [students, setStudents] = useState<Student[]>([]);
  const [tps, setTps] = useState<LearningObjective[]>([]);
  const [savedGrades, setSavedGrades] = useState<StudentGrade[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftGradeRow>>({});

  // New TP form
  const [tpCode, setTpCode] = useState('');
  const [tpScope, setTpScope] = useState('');
  const [tpDesc, setTpDesc] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Excel import states
  const tpFileInputRef = useRef<HTMLInputElement | null>(null);
  const gradeFileInputRef = useRef<HTMLInputElement | null>(null);
  const [tpImportPreview, setTpImportPreview] = useState<ParsedTpImportRow[]>([]);
  const [tpImportErrors, setTpImportErrors] = useState<string[]>([]);
  const [tpReplaceExisting, setTpReplaceExisting] = useState(false);
  const [importingTp, setImportingTp] = useState(false);

  const [gradeImportPreview, setGradeImportPreview] = useState<ParsedGradeImportRow[]>([]);
  const [gradeImportUnmatched, setGradeImportUnmatched] = useState<string[]>([]);
  const [gradeImportErrors, setGradeImportErrors] = useState<string[]>([]);

  const academicYear = schoolSettings?.academicYear || '2026/2027';
  const semester = schoolSettings?.semester || '1';
  const isLocked = Boolean(schoolSettings?.isGradesLocked) && userProfile?.role !== 'admin';

  // Load allowed classes & subjects based on RBAC
  useEffect(() => {
    if (!authReady || !userProfile) return;

    const loadClasses = async () => {
      try {
        if (userProfile.role === 'admin') {
          const unsub = onSnapshot(
            query(collection(db, 'classes'), limit(100)),
            (snap) => {
              const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }));
              list.sort((a, b) => a.gradeLevel - b.gradeLevel || a.name.localeCompare(b.name));
              setClasses(list);
              if (list.length > 0 && !selectedClassId) setSelectedClassId(list[0].id);
            },
            (err) => handleFirestoreError(err, OperationType.LIST, 'classes')
          );
          return unsub;
        }

        if (userProfile.role === 'wali_kelas' && userProfile.assignedClassId) {
          const snap = await getDoc(doc(db, 'classes', userProfile.assignedClassId));
          if (snap.exists()) {
            const cls = { id: snap.id, ...(snap.data() as Omit<SchoolClass, 'id'>) };
            setClasses([cls]);
            setSelectedClassId(cls.id);
          }
          return;
        }

        if (userProfile.role === 'guru_mapel' && (userProfile.assignedClassIds || []).length > 0) {
          const ids = userProfile.assignedClassIds || [];
          const docs = await Promise.all(ids.map((cid) => getDoc(doc(db, 'classes', cid))));
          const list = docs
            .filter((d) => d.exists())
            .map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }));
          list.sort((a, b) => a.gradeLevel - b.gradeLevel || a.name.localeCompare(b.name));
          setClasses(list);
          if (list.length > 0 && !selectedClassId) setSelectedClassId(list[0].id);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, 'classes');
      }
    };

    const unsubPromise = loadClasses();

    const unsubSubjects = onSnapshot(
      query(collection(db, 'subjects'), where('order', '>=', 0), limit(100)),
      (snap) => {
        let list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) }));
        if (userProfile.role === 'guru_mapel') {
          const allowed = userProfile.assignedSubjects || [];
          list = list.filter((s) => allowed.includes(s.id));
        }
        list.sort((a, b) => a.order - b.order);
        setSubjects(list);
        if (list.length > 0 && !selectedSubjectId) {
          setSelectedSubjectId(list[0].id);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'subjects')
    );

    return () => {
      unsubSubjects();
      if (unsubPromise) {
        unsubPromise.then((fn) => {
          if (typeof fn === 'function') fn();
        });
      }
    };
  }, [authReady, userProfile]);

  // Subscribe to students in selected class
  useEffect(() => {
    if (!authReady || !userProfile || !selectedClassId) {
      setStudents([]);
      return;
    }

    const q = query(
      collection(db, 'students'),
      where('classId', '==', selectedClassId),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }))
          .filter((s) => s.isActive);
        list.sort((a, b) => a.name.localeCompare(b.name));
        setStudents(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'students')
    );
    return unsub;
  }, [authReady, userProfile, selectedClassId]);

  // Subscribe to TPs & Grades for (selectedClassId, selectedSubjectId, academicYear, semester)
  useEffect(() => {
    if (!authReady || !userProfile || !selectedClassId || !selectedSubjectId) {
      setTps([]);
      setSavedGrades([]);
      return;
    }

    const tpQuery = query(
      collection(db, 'learningObjectives'),
      where('classId', '==', selectedClassId),
      where('subjectId', '==', selectedSubjectId),
      where('academicYear', '==', academicYear),
      where('semester', '==', semester),
      limit(50)
    );
    const unsubTps = onSnapshot(
      tpQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LearningObjective, 'id'>) }));
        list.sort((a, b) => a.order - b.order);
        setTps(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'learningObjectives')
    );

    const gradesQuery = query(
      collection(db, 'grades'),
      where('classId', '==', selectedClassId),
      where('subjectId', '==', selectedSubjectId),
      where('academicYear', '==', academicYear),
      where('semester', '==', semester),
      limit(150)
    );
    const unsubGrades = onSnapshot(
      gradesQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudentGrade, 'id'>) }));
        setSavedGrades(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'grades')
    );

    return () => {
      unsubTps();
      unsubGrades();
    };
  }, [authReady, userProfile, selectedClassId, selectedSubjectId, academicYear, semester]);

  // Reset drafts & pending excel previews cleanly when class/subject changes
  useEffect(() => {
    setDrafts({});
    setTpImportPreview([]);
    setTpImportErrors([]);
    setGradeImportPreview([]);
    setGradeImportUnmatched([]);
    setGradeImportErrors([]);
  }, [selectedClassId, selectedSubjectId]);

  // Sync savedGrades into draft state without clobbering active unsaved edits
  useEffect(() => {
    setDrafts((prev) => {
      const nextDrafts: Record<string, DraftGradeRow> = {};
      students.forEach((student) => {
        if (prev[student.id]?.dirty) {
          nextDrafts[student.id] = prev[student.id];
          return;
        }
        const existing = savedGrades.find((g) => g.studentId === student.id);
        const tpMap: Record<string, number> = {};
        if (existing) {
          existing.tpScores.forEach((item) => {
            tpMap[item.tpId] = item.score;
          });
        }
        nextDrafts[student.id] = {
          tpMap,
          summativeScore: existing ? existing.summativeScore : 0,
          competencyDescription: existing ? existing.competencyDescription : '',
          highestTpDesc: existing?.highestTpDesc || '',
          lowestTpDesc: existing?.lowestTpDesc || '',
          dirty: false,
        };
      });
      return nextDrafts;
    });
  }, [students, savedGrades]);

  const computeRowMetrics = (student: Student, row: DraftGradeRow) => {
    const tpScores: TpScoreItem[] = tps
      .filter((tp) => typeof row.tpMap[tp.id] === 'number' && !Number.isNaN(row.tpMap[tp.id]))
      .map((tp) => ({ tpId: tp.id, code: tp.code, score: clampScore(row.tpMap[tp.id]) }));

    const formativeAvg =
      tpScores.length > 0
        ? Math.round(tpScores.reduce((acc, item) => acc + item.score, 0) / tpScores.length)
        : 0;
    const summative = clampScore(row.summativeScore);
    const finalScore =
      tpScores.length > 0 && summative > 0
        ? Math.round((formativeAvg + summative) / 2)
        : tpScores.length > 0
        ? formativeAvg
        : summative;

    return { tpScores, formativeAvg, summative, finalScore };
  };

  const handleScoreChange = (student: Student, tpId: string | 'SUMMATIVE', rawValue: string) => {
    const num = rawValue === '' ? 0 : clampScore(Number(rawValue));
    setDrafts((prev) => {
      const current = prev[student.id] || {
        tpMap: {},
        summativeScore: 0,
        competencyDescription: '',
        highestTpDesc: '',
        lowestTpDesc: '',
        dirty: false,
      };
      const updatedRow: DraftGradeRow = {
        ...current,
        tpMap: tpId === 'SUMMATIVE' ? current.tpMap : { ...current.tpMap, [tpId]: num },
        summativeScore: tpId === 'SUMMATIVE' ? num : current.summativeScore,
        dirty: true,
      };
      const { tpScores, finalScore } = computeRowMetrics(student, updatedRow);
      const generated = buildCompetencyDescription(student.name, tps, tpScores, finalScore);
      return {
        ...prev,
        [student.id]: {
          ...updatedRow,
          highestTpDesc: generated.highestTpDesc,
          lowestTpDesc: generated.lowestTpDesc,
          competencyDescription: generated.competencyDescription,
        },
      };
    });
  };

  const handleRegenerateDescription = (student: Student) => {
    setDrafts((prev) => {
      const current = prev[student.id];
      if (!current) return prev;
      const { tpScores, finalScore } = computeRowMetrics(student, current);
      const generated = buildCompetencyDescription(student.name, tps, tpScores, finalScore);
      return {
        ...prev,
        [student.id]: {
          ...current,
          highestTpDesc: generated.highestTpDesc,
          lowestTpDesc: generated.lowestTpDesc,
          competencyDescription: generated.competencyDescription,
          dirty: true,
        },
      };
    });
  };

  const handleDescChange = (studentId: string, val: string) => {
    setDrafts((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] || {
          tpMap: {},
          summativeScore: 0,
          highestTpDesc: '',
          lowestTpDesc: '',
          competencyDescription: '',
        }),
        competencyDescription: val.slice(0, 800),
        dirty: true,
      },
    }));
  };

  const handleAddTp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !selectedClassId || !selectedSubjectId || isLocked) return;
    if (!tpCode.trim() || !tpScope.trim() || !tpDesc.trim()) return;

    const tpId = `tp_${Date.now()}`;
    try {
      await setDoc(doc(db, 'learningObjectives', tpId), {
        classId: selectedClassId,
        subjectId: selectedSubjectId,
        semester,
        academicYear,
        code: tpCode.trim().slice(0, 20),
        scope: tpScope.trim().slice(0, 120),
        description: tpDesc.trim().slice(0, 300),
        order: tps.length + 1,
        createdBy: userProfile.uid,
        updatedAt: serverTimestamp(),
      });
      setTpCode('');
      setTpScope('');
      setTpDesc('');
      setFeedback('Tujuan Pembelajaran (TP) berhasil ditambahkan.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `learningObjectives/${tpId}`);
    }
  };

  const handleDeleteTp = async (tpId: string) => {
    if (isLocked) return;
    try {
      await deleteDoc(doc(db, 'learningObjectives', tpId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `learningObjectives/${tpId}`);
    }
  };

  const saveDraftsToCloud = async (sourceDrafts: Record<string, DraftGradeRow>, forceAll = false) => {
    if (!userProfile || !selectedClassId || !selectedSubjectId || isLocked) return;
    const currentClass = classes.find((c) => c.id === selectedClassId);
    const currentSubject = subjects.find((s) => s.id === selectedSubjectId);
    if (!currentClass || !currentSubject) return;

    setSaving(true);
    setFeedback(null);

    try {
      const batch = writeBatch(db);
      const yearSlug = slugifyAcademicYear(academicYear);
      let gradedCount = 0;

      students.forEach((student) => {
        const row = sourceDrafts[student.id];
        if (!row) return;
        const { tpScores, formativeAvg, summative, finalScore } = computeRowMetrics(student, row);
        const hasAnyScore = finalScore > 0 || tpScores.length > 0;
        if (hasAnyScore) gradedCount += 1;

        if (forceAll || row.dirty || hasAnyScore) {
          const gradeId = `${yearSlug}_${semester}_${selectedClassId}_${selectedSubjectId}_${student.id}`;
          const desc =
            row.competencyDescription.trim() ||
            buildCompetencyDescription(student.name, tps, tpScores, finalScore).competencyDescription;

          batch.set(doc(db, 'grades', gradeId), {
            academicYear,
            semester,
            classId: selectedClassId,
            subjectId: selectedSubjectId,
            studentId: student.id,
            tpScores: tpScores.slice(0, 15),
            formativeAvg,
            summativeScore: summative,
            finalScore,
            highestTpDesc: (row.highestTpDesc || '').slice(0, 350),
            lowestTpDesc: (row.lowestTpDesc || '').slice(0, 350),
            competencyDescription: desc.slice(0, 800),
            teacherUid: userProfile.uid,
            teacherName: userProfile.displayName.slice(0, 100),
            updatedAt: serverTimestamp(),
          });
        }
      });

      const { percentage, status } = computeProgressStatus(gradedCount, students.length);
      const progressId = `${yearSlug}_${semester}_${selectedClassId}_${selectedSubjectId}`;
      batch.set(doc(db, 'gradeProgress', progressId), {
        academicYear,
        semester,
        classId: selectedClassId,
        className: currentClass.name,
        subjectId: selectedSubjectId,
        subjectName: currentSubject.name,
        totalStudents: students.length,
        gradedStudents: gradedCount,
        percentage,
        status,
        lastTeacherName: userProfile.displayName.slice(0, 100),
        updatedBy: userProfile.uid,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      const cleaned: Record<string, DraftGradeRow> = {};
      Object.keys(sourceDrafts).forEach((k) => {
        cleaned[k] = { ...sourceDrafts[k], dirty: false };
      });
      setDrafts(cleaned);
      setFeedback(`Nilai ${currentSubject.name} Kelas ${currentClass.name} (${gradedCount}/${students.length} siswa) tersimpan & progres monitoring diperbarui.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'grades');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAllGrades = async () => {
    await saveDraftsToCloud(drafts, false);
  };

  const selectedClassObj = useMemo(
    () => classes.find((c) => c.id === selectedClassId),
    [classes, selectedClassId]
  );

  const classSubjects = useMemo(
    () => filterSubjectsForClass(subjects, selectedClassObj),
    [subjects, selectedClassObj]
  );

  useEffect(() => {
    if (classSubjects.length === 0) return;
    if (!classSubjects.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(classSubjects[0].id);
    }
  }, [classSubjects, selectedSubjectId]);

  const selectedSubjectObj = useMemo(
    () => classSubjects.find((s) => s.id === selectedSubjectId) || subjects.find((s) => s.id === selectedSubjectId),
    [classSubjects, subjects, selectedSubjectId]
  );

  const handleDownloadTpTemplate = async () => {
    if (!selectedClassObj || !selectedSubjectObj) return;
    await downloadTpTemplateXlsx(selectedClassObj.name, selectedSubjectObj.name, tps);
  };

  const handleTpFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const buffer = await file.arrayBuffer();
      const { valid, errors } = await parseTpExcelFile(buffer);
      setTpImportPreview(valid);
      setTpImportErrors(errors);
    } catch {
      setTpImportPreview([]);
      setTpImportErrors(['Gagal membaca file Excel (.xlsx). Pastikan berkas tidak rusak atau berformat .xlsx.']);
    }
  };

  const handleConfirmTpImport = async () => {
    if (!userProfile || !selectedClassId || !selectedSubjectId || tpImportPreview.length === 0 || isLocked) return;
    setImportingTp(true);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      if (tpReplaceExisting) {
        tps.forEach((oldTp) => {
          batch.delete(doc(db, 'learningObjectives', oldTp.id));
        });
      }
      const startOrder = tpReplaceExisting ? 1 : tps.length + 1;
      const baseStamp = Date.now();
      let insertedCount = 0;

      tpImportPreview.forEach((item, idx) => {
        const orderVal = startOrder + idx;
        if (orderVal > 50) return;
        const tpId = `tp_${baseStamp}_${idx}`;
        batch.set(doc(db, 'learningObjectives', tpId), {
          classId: selectedClassId,
          subjectId: selectedSubjectId,
          semester,
          academicYear,
          code: item.code.slice(0, 20),
          scope: item.scope.slice(0, 120),
          description: item.description.slice(0, 300),
          order: orderVal,
          createdBy: userProfile.uid,
          updatedAt: serverTimestamp(),
        });
        insertedCount += 1;
      });

      await batch.commit();
      setTpImportPreview([]);
      setTpImportErrors([]);
      setFeedback(`Berhasil mengimpor ${insertedCount} Tujuan Pembelajaran dari Excel ke Cloud.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'learningObjectives');
    } finally {
      setImportingTp(false);
    }
  };

  const handleDownloadGradeTemplate = async () => {
    if (!selectedClassObj || !selectedSubjectObj) return;
    await downloadGradeTemplateXlsx({
      className: selectedClassObj.name,
      subjectName: selectedSubjectObj.name,
      academicYear,
      semester,
      students,
      tps,
      existingGrades: drafts,
    });
  };

  const handleGradeFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const buffer = await file.arrayBuffer();
      const { matched, unmatchedNames, errors } = await parseGradeExcelFile(buffer, students, tps);
      setGradeImportPreview(matched);
      setGradeImportUnmatched(unmatchedNames);
      setGradeImportErrors(errors);
    } catch {
      setGradeImportPreview([]);
      setGradeImportUnmatched([]);
      setGradeImportErrors(['Gagal membaca file Excel (.xlsx). Pastikan menggunakan template .xlsx yang valid.']);
    }
  };

  const buildMergedDraftsFromImport = (): Record<string, DraftGradeRow> => {
    const nextDrafts: Record<string, DraftGradeRow> = { ...drafts };
    gradeImportPreview.forEach((item) => {
      nextDrafts[item.student.id] = {
        tpMap: item.tpMap,
        summativeScore: item.summativeScore,
        highestTpDesc: item.highestTpDesc,
        lowestTpDesc: item.lowestTpDesc,
        competencyDescription: item.competencyDescription,
        dirty: true,
      };
    });
    return nextDrafts;
  };

  const handleApplyGradeImport = async (saveDirectly: boolean) => {
    if (gradeImportPreview.length === 0) return;
    const merged = buildMergedDraftsFromImport();
    setDrafts(merged);
    const importedCount = gradeImportPreview.length;
    setGradeImportPreview([]);
    setGradeImportUnmatched([]);
    setGradeImportErrors([]);

    if (saveDirectly) {
      await saveDraftsToCloud(merged, true);
    } else {
      setFeedback(`${importedCount} nilai siswa berhasil dimuat ke tabel dari Excel. Periksa kembali lalu klik "Simpan Semua Nilai".`);
    }
  };

  return (
    <div className="space-y-5">
      {isLocked && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-3 text-xs text-amber-900">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>Nilai Dikunci:</strong> Admin Sekolah telah mengunci input nilai untuk periode ini. Anda hanya dapat melihat data tanpa mengubahnya.
          </span>
        </div>
      )}

      {/* Filter Bar: Kelas & Mata Pelajaran */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Kelas</label>
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="px-3 py-2 text-sm font-medium border border-slate-300 rounded-lg bg-white text-slate-900"
            >
              {classes.length === 0 && <option value="">Belum ada kelas ditugaskan</option>}
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  Kelas {c.name} (Fase {c.fase})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Mata Pelajaran</label>
            <select
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              className="px-3 py-2 text-sm font-medium border border-slate-300 rounded-lg bg-white text-slate-900 min-w-[220px]"
            >
              {classSubjects.length === 0 && <option value="">Belum ada mapel ditugaskan</option>}
              {classSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start lg:self-end">
          <button
            type="button"
            onClick={() => setActiveTab('grades')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'grades'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Input Nilai & Deskripsi
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tp')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'tp'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tujuan Pembelajaran ({tps.length})
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="font-semibold underline">
            Tutup
          </button>
        </div>
      )}

      {activeTab === 'tp' && (
        <div className="space-y-4">
          {!isLocked && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Kelola & Import Tujuan Pembelajaran (TP)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tambahkan TP satu per satu atau unggah massal menggunakan template Excel (.xlsx).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadTpTemplate}
                    disabled={!selectedClassId || !selectedSubjectId}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Unduh Template TP (.xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={() => tpFileInputRef.current?.click()}
                    disabled={!selectedClassId || !selectedSubjectId}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Import TP dari Excel
                  </button>
                  <input
                    ref={tpFileInputRef}
                    type="file"
                    accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={handleTpFileChange}
                    className="hidden"
                  />
                </div>
              </div>

              {(tpImportErrors.length > 0 || tpImportPreview.length > 0) && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  {tpImportErrors.length > 0 && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
                      <p className="font-semibold">Catatan Validasi File Excel TP:</p>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {tpImportErrors.slice(0, 6).map((err, i) => (
                          <li key={i}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {tpImportPreview.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-900">
                          Pratinjau Import: {tpImportPreview.length} Tujuan Pembelajaran siap disimpan
                        </p>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={tpReplaceExisting}
                            onChange={(e) => setTpReplaceExisting(e.target.checked)}
                            className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                          />
                          <span>Ganti semua TP lama ({tps.length} TP) dengan daftar baru ini</span>
                        </label>
                      </div>

                      <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-lg bg-white">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                            <tr>
                              <th className="py-2 px-3 w-24">Kode</th>
                              <th className="py-2 px-3 w-48">Lingkup Materi</th>
                              <th className="py-2 px-3">Rumusan TP</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {tpImportPreview.map((item, idx) => (
                              <tr key={idx}>
                                <td className="py-1.5 px-3 font-mono-num font-semibold text-sky-700">{item.code}</td>
                                <td className="py-1.5 px-3 text-slate-800">{item.scope}</td>
                                <td className="py-1.5 px-3 text-slate-600">{item.description}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setTpImportPreview([]);
                            setTpImportErrors([]);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-lg"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmTpImport}
                          disabled={importingTp}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {importingTp ? 'Mengimpor...' : `Simpan ${tpImportPreview.length} TP ke Cloud`}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <form onSubmit={handleAddTp} className="grid sm:grid-cols-6 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kode TP</label>
                  <input
                    type="text"
                    required
                    value={tpCode}
                    onChange={(e) => setTpCode(e.target.value)}
                    placeholder="TP 1"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Lingkup Materi</label>
                  <input
                    type="text"
                    required
                    value={tpScope}
                    onChange={(e) => setTpScope(e.target.value)}
                    placeholder="Misal: Bilangan Cacah"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Rumusan Tujuan Pembelajaran</label>
                  <input
                    type="text"
                    required
                    value={tpDesc}
                    onChange={(e) => setTpDesc(e.target.value)}
                    placeholder="Peserta didik mampu..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!selectedClassId || !selectedSubjectId}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  Tambah TP
                </button>
              </form>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold w-24">Kode</th>
                  <th className="py-3 px-4 font-semibold w-56">Lingkup Materi</th>
                  <th className="py-3 px-4 font-semibold">Rumusan Tujuan Pembelajaran</th>
                  {!isLocked && <th className="py-3 px-4 font-semibold text-right w-20">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {tps.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      Belum ada Tujuan Pembelajaran untuk kelas dan mata pelajaran ini. Tambahkan TP atau impor dari Excel agar deskripsi rapor tersusun otomatis.
                    </td>
                  </tr>
                ) : (
                  tps.map((tp) => (
                    <tr key={tp.id}>
                      <td className="py-2.5 px-4 font-mono-num font-semibold text-sky-700">{tp.code}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-800">{tp.scope}</td>
                      <td className="py-2.5 px-4 text-slate-600">{tp.description}</td>
                      {!isLocked && (
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteTp(tp.id)}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                            aria-label={`Hapus ${tp.code}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'grades' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              <strong>Kelas {selectedClassObj?.name || '-'}</strong> · {students.length} Peserta Didik · {tps.length} TP Aktif
            </div>
            {!isLocked && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadGradeTemplate}
                  disabled={students.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Template Nilai (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => gradeFileInputRef.current?.click()}
                  disabled={students.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import Nilai Excel
                </button>
                <input
                  ref={gradeFileInputRef}
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={handleGradeFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={handleSaveAllGrades}
                  disabled={saving || students.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Menyimpan ke Cloud...' : 'Simpan Semua Nilai'}
                </button>
              </div>
            )}
          </div>

          {(gradeImportErrors.length > 0 || gradeImportPreview.length > 0 || gradeImportUnmatched.length > 0) && (
            <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3">
              {gradeImportErrors.length > 0 && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
                  {gradeImportErrors.map((err, i) => (
                    <p key={i}>{err}</p>
                  ))}
                </div>
              )}

              {gradeImportUnmatched.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <strong>{gradeImportUnmatched.length} baris dilewati</strong> karena NIS/Nama tidak ditemukan di kelas {selectedClassObj?.name}:{' '}
                  {gradeImportUnmatched.slice(0, 5).join(', ')}
                  {gradeImportUnmatched.length > 5 ? ` (+${gradeImportUnmatched.length - 5} lainnya)` : ''}
                </div>
              )}

              {gradeImportPreview.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                  <div className="text-xs text-emerald-950">
                    <strong>{gradeImportPreview.length} dari {students.length} siswa cocok</strong> dari file Excel. Nilai TP, Sumatif, Nilai Akhir, dan deskripsi capaian siap diterapkan.
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setGradeImportPreview([]);
                        setGradeImportUnmatched([]);
                        setGradeImportErrors([]);
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white rounded-lg"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyGradeImport(false)}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                    >
                      Terapkan ke Tabel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyGradeImport(true)}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Terapkan & Simpan ke Cloud
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {students.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Belum ada peserta didik aktif di kelas ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-3 font-semibold w-10">No</th>
                    <th className="py-3 px-3 font-semibold min-w-[180px]">Nama Peserta Didik</th>
                    {tps.map((tp) => (
                      <th key={tp.id} className="py-3 px-2 font-semibold text-center w-20" title={tp.description}>
                        {tp.code}
                      </th>
                    ))}
                    <th className="py-3 px-2 font-semibold text-center w-20">Sumatif</th>
                    <th className="py-3 px-2 font-semibold text-center w-20">Nilai Akhir</th>
                    <th className="py-3 px-3 font-semibold min-w-[320px]">
                      Capaian Kompetensi Rapor (Otomatis & Dapat Diedit)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {students.map((student, idx) => {
                    const row = drafts[student.id] || {
                      tpMap: {},
                      summativeScore: 0,
                      competencyDescription: '',
                      highestTpDesc: '',
                      lowestTpDesc: '',
                      dirty: false,
                    };
                    const { finalScore } = computeRowMetrics(student, row);

                    return (
                      <tr key={student.id} className="align-top hover:bg-slate-50/70">
                        <td className="py-3 px-3 font-mono-num text-slate-500">{idx + 1}</td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-900">{student.name}</div>
                          <div className="text-slate-400 font-mono-num">NIS {student.nis}</div>
                        </td>
                        {tps.map((tp) => (
                          <td key={tp.id} className="py-2.5 px-2 text-center">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              disabled={isLocked}
                              value={row.tpMap[tp.id] ?? ''}
                              onChange={(e) => handleScoreChange(student, tp.id, e.target.value)}
                              placeholder="0"
                              className="w-16 px-2 py-1.5 text-center font-mono-num border border-slate-300 rounded-md focus:ring-2 focus:ring-sky-500 disabled:bg-slate-100"
                            />
                          </td>
                        ))}
                        <td className="py-2.5 px-2 text-center">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            disabled={isLocked}
                            value={row.summativeScore || ''}
                            onChange={(e) => handleScoreChange(student, 'SUMMATIVE', e.target.value)}
                            placeholder="0"
                            className="w-16 px-2 py-1.5 text-center font-mono-num border border-slate-300 rounded-md focus:ring-2 focus:ring-sky-500 disabled:bg-slate-100"
                          />
                        </td>
                        <td className="py-3 px-2 text-center">
                          <span className="inline-block font-mono-num text-sm font-bold text-slate-900">
                            {finalScore}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-start gap-2">
                            <textarea
                              rows={2}
                              disabled={isLocked}
                              value={row.competencyDescription}
                              onChange={(e) => handleDescChange(student.id, e.target.value)}
                              placeholder="Narasi capaian kompetensi otomatis terisi saat nilai diinput..."
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:ring-2 focus:ring-sky-500 disabled:bg-slate-100"
                            />
                            {!isLocked && (
                              <button
                                type="button"
                                onClick={() => handleRegenerateDescription(student)}
                                title="Susun ulang narasi otomatis dari TP tertinggi & terendah"
                                className="p-1.5 text-sky-600 hover:bg-sky-50 border border-sky-200 rounded-md shrink-0"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
