import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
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
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Excel import states
  const tpFileInputRef = useRef<HTMLInputElement | null>(null);
  const gradeFileInputRef = useRef<HTMLInputElement | null>(null);
  const [tpImportPreview, setTpImportPreview] = useState<ParsedTpImportRow[]>([]);
  const [tpImportErrors, setTpImportErrors] = useState<string[]>([]);
  const [tpReplaceExisting, setTpReplaceExisting] = useState(false);
  const [importingTp, setImportingTp] = useState(false);

  const [gradeImportPreview, setGradeImportPreview] = useState<ParsedGradeImportRow[]>([]);
  const [gradeImportUnmatched, setGradeImportUnmatched] = useState<string[]>([]);
  const [gradeImportWarnings, setGradeImportWarnings] = useState<string[]>([]);
  const [gradeImportErrors, setGradeImportErrors] = useState<string[]>([]);

  const academicYear = schoolSettings?.academicYear || '2026/2027';
  const semester = schoolSettings?.semester || '1';
  const isLocked = Boolean(schoolSettings?.isGradesLocked) && userProfile?.role !== 'admin';

  const assignedClassIdsKey = (userProfile?.assignedClassIds || []).join(',');
  const assignedSubjectsKey = (userProfile?.assignedSubjects || []).join(',');

  // Load allowed classes & subjects based on RBAC
  useEffect(() => {
    if (!authReady || !userProfile?.uid) return;
    let isMounted = true;
    setErrorMsg(null);

    const loadClassesAndSubjects = async () => {
      try {
        if (userProfile.role === 'admin') {
          const snap = await getDocsWithCacheFallback(query(collection(db, 'classes'), limit(100)), {
            allowEmptyCache: true,
          });
          if (!isMounted) return;
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }));
          list.sort((a, b) => a.gradeLevel - b.gradeLevel || a.name.localeCompare(b.name));
          setClasses(list);
          setSelectedClassId((prev) =>
            list.length > 0 ? (list.some((c) => c.id === prev) ? prev : list[0].id) : ''
          );
        } else if (userProfile.role === 'wali_kelas' && userProfile.assignedClassId) {
          const snap = await getDocWithCacheFallback(doc(db, 'classes', userProfile.assignedClassId));
          if (!isMounted) return;
          if (snap.exists()) {
            const cls = { id: snap.id, ...(snap.data() as Omit<SchoolClass, 'id'>) };
            setClasses([cls]);
            setSelectedClassId(cls.id);
          } else {
            setClasses([]);
            setSelectedClassId('');
          }
        } else if (userProfile.role === 'guru_mapel' && (userProfile.assignedClassIds || []).length > 0) {
          const ids = userProfile.assignedClassIds || [];
          const docs = await Promise.all(
            ids.map((cid) => getDocWithCacheFallback(doc(db, 'classes', cid)).catch(() => null))
          );
          if (!isMounted) return;
          const list = docs
            .filter((d): d is NonNullable<typeof d> => Boolean(d && d.exists()))
            .map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }));
          list.sort((a, b) => a.gradeLevel - b.gradeLevel || a.name.localeCompare(b.name));
          setClasses(list);
          setSelectedClassId((prev) =>
            list.length > 0 ? (list.some((c) => c.id === prev) ? prev : list[0].id) : ''
          );
        } else {
          setClasses([]);
          setSelectedClassId('');
        }
      } catch (err) {
        if (isMounted) {
          setErrorMsg(reportFirestoreActionError(err, OperationType.GET, 'classes', 'Memuat data kelas'));
        }
      }

      try {
        const subjectSnap = await getDocsWithCacheFallback(
          query(collection(db, 'subjects'), where('order', '>=', 0), limit(100)),
          { allowEmptyCache: true }
        );
        if (!isMounted) return;
        let list = subjectSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) }));
        if (userProfile.role === 'guru_mapel') {
          const allowed = userProfile.assignedSubjects || [];
          list = list.filter((s) => allowed.includes(s.id));
        }
        list.sort((a, b) => a.order - b.order);
        setSubjects(list);
        setSelectedSubjectId((prev) =>
          list.length > 0 ? (list.some((s) => s.id === prev) ? prev : list[0].id) : ''
        );
      } catch (err) {
        if (isMounted) {
          setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'subjects', 'Memuat mata pelajaran'));
        }
      }
    };

    void loadClassesAndSubjects();

    return () => {
      isMounted = false;
    };
  }, [
    authReady,
    userProfile?.uid,
    userProfile?.role,
    userProfile?.assignedClassId,
    assignedClassIdsKey,
    assignedSubjectsKey,
  ]);

  // Subscribe to students in selected class
  useEffect(() => {
    if (!authReady || !userProfile?.uid || !selectedClassId) {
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
      (err) => {
        setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'students', 'Memuat daftar siswa'));
      }
    );
    return unsub;
  }, [authReady, userProfile?.uid, selectedClassId]);

  // Subscribe to TPs & Grades for (selectedClassId, selectedSubjectId, academicYear, semester)
  useEffect(() => {
    if (!authReady || !userProfile?.uid || !selectedClassId || !selectedSubjectId) {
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
      (err) => {
        setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'learningObjectives', 'Memuat Tujuan Pembelajaran'));
      }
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
      (err) => {
        setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'grades', 'Memuat daftar nilai'));
      }
    );

    return () => {
      unsubTps();
      unsubGrades();
    };
  }, [authReady, userProfile?.uid, selectedClassId, selectedSubjectId, academicYear, semester]);

  // Reset drafts & pending excel previews cleanly when class/subject changes
  useEffect(() => {
    setDrafts({});
    setErrorMsg(null);
    setTpImportPreview([]);
    setTpImportErrors([]);
    setGradeImportPreview([]);
    setGradeImportUnmatched([]);
    setGradeImportWarnings([]);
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
    if (tps.length >= 50) {
      setErrorMsg('Maksimal 50 Tujuan Pembelajaran (TP) per mata pelajaran.');
      return;
    }

    setErrorMsg(null);
    setFeedback(null);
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
      setErrorMsg(
        reportFirestoreActionError(
          err,
          OperationType.CREATE,
          `learningObjectives/${tpId}`,
          'Menambahkan Tujuan Pembelajaran'
        )
      );
    }
  };

  const handleDeleteTp = async (tpId: string) => {
    if (isLocked) return;
    setErrorMsg(null);
    try {
      await deleteDoc(doc(db, 'learningObjectives', tpId));
      setFeedback('Tujuan Pembelajaran dihapus.');
    } catch (err) {
      setErrorMsg(
        reportFirestoreActionError(
          err,
          OperationType.DELETE,
          `learningObjectives/${tpId}`,
          'Menghapus Tujuan Pembelajaran'
        )
      );
    }
  };

  const saveDraftsToCloud = async (
    sourceDrafts: Record<string, DraftGradeRow>,
    forceAll = false
  ): Promise<boolean> => {
    if (!userProfile || !selectedClassId || !selectedSubjectId) {
      setErrorMsg('Pilih kelas dan mata pelajaran terlebih dahulu sebelum menyimpan nilai.');
      return false;
    }
    if (isLocked) {
      setErrorMsg('Input nilai sedang dikunci oleh Admin Sekolah.');
      return false;
    }
    const currentClass = classes.find((c) => c.id === selectedClassId);
    const currentSubject = subjects.find((s) => s.id === selectedSubjectId);
    if (!currentClass || !currentSubject) {
      setErrorMsg('Data kelas atau mata pelajaran tidak ditemukan atau tidak termasuk penugasan Anda.');
      return false;
    }

    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);

    try {
      const yearSlug = slugifyAcademicYear(academicYear);
      let gradedCount = 0;

      const payloads: Array<{ id: string; data: Record<string, unknown> }> = [];
      const savedIds: string[] = [];

      students.forEach((student) => {
        const row = sourceDrafts[student.id];
        if (!row) return;
        const { tpScores, formativeAvg, summative, finalScore } = computeRowMetrics(student, row);
        const hasAnyScore = finalScore > 0 || tpScores.length > 0;
        if (hasAnyScore) gradedCount += 1;

        if (forceAll || row.dirty) {
          const gradeId = `${yearSlug}_${semester}_${selectedClassId}_${selectedSubjectId}_${student.id}`;
          const desc =
            row.competencyDescription.trim() ||
            buildCompetencyDescription(student.name, tps, tpScores, finalScore).competencyDescription;

          payloads.push({
            id: gradeId,
            data: {
              academicYear,
              semester,
              classId: selectedClassId,
              subjectId: selectedSubjectId,
              studentId: student.id,
              tpScores: tpScores.slice(0, 25),
              formativeAvg,
              summativeScore: summative,
              finalScore,
              highestTpDesc: (row.highestTpDesc || '').slice(0, 350),
              lowestTpDesc: (row.lowestTpDesc || '').slice(0, 350),
              competencyDescription: desc.slice(0, 800),
              teacherUid: userProfile.uid,
              teacherName: (userProfile.displayName || 'Guru').slice(0, 100),
              updatedAt: serverTimestamp(),
            },
          });
          savedIds.push(student.id);
        }
      });

      // Firestore limits cross-document rules lookups (exists/get) to 20 per batch.
      // Each grade write triggers up to 3 cross-doc lookups; batching max 5 students keeps every commit safely under the limit.
      const GRADE_BATCH_SIZE = 5;
      for (let i = 0; i < payloads.length; i += GRADE_BATCH_SIZE) {
        const chunk = payloads.slice(i, i + GRADE_BATCH_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((item) => {
          batch.set(doc(db, 'grades', item.id), item.data);
        });
        await batch.commit();
      }

      const { percentage, status } = computeProgressStatus(gradedCount, students.length);
      const progressId = `${yearSlug}_${semester}_${selectedClassId}_${selectedSubjectId}`;
      await setDoc(doc(db, 'gradeProgress', progressId), {
        academicYear,
        semester,
        classId: selectedClassId,
        className: currentClass.name.slice(0, 30),
        subjectId: selectedSubjectId,
        subjectName: currentSubject.name.slice(0, 80),
        totalStudents: students.length,
        gradedStudents: gradedCount,
        percentage,
        status,
        lastTeacherName: (userProfile.displayName || 'Guru').slice(0, 100),
        updatedBy: userProfile.uid,
        updatedAt: serverTimestamp(),
      });

      const savedSet = new Set(savedIds);
      const cleaned: Record<string, DraftGradeRow> = {};
      Object.keys(sourceDrafts).forEach((k) => {
        cleaned[k] = savedSet.has(k) ? { ...sourceDrafts[k], dirty: false } : sourceDrafts[k];
      });
      setDrafts(cleaned);
      setFeedback(
        `Nilai ${currentSubject.name} Kelas ${currentClass.name} (${gradedCount}/${students.length} siswa) tersimpan ke Cloud & progres monitoring diperbarui.`
      );
      return true;
    } catch (err) {
      setErrorMsg(
        reportFirestoreActionError(err, OperationType.WRITE, 'grades', 'Menyimpan nilai ke Cloud')
      );
      return false;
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
    if (file.size === 0) {
      setTpImportPreview([]);
      setTpImportErrors(['Berkas yang dipilih kosong (0 byte). Pilih file Excel (.xlsx/.xls/.csv) yang valid.']);
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      const { valid, errors } = await parseTpExcelFile(buffer, file.name);
      setTpImportPreview(valid);
      setTpImportErrors(errors);
    } catch (err) {
      console.error('Error parsing TP Excel file:', err);
      setTpImportPreview([]);
      const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
      setTpImportErrors([
        `Gagal membaca file Excel "${file.name}". Pastikan berkas berformat .xlsx/.xls/.ods/.csv, tidak rusak, dan tidak diproteksi password${detail}.`,
      ]);
    }
  };

  const handleConfirmTpImport = async () => {
    if (!userProfile || !selectedClassId || !selectedSubjectId || tpImportPreview.length === 0 || isLocked) return;
    setImportingTp(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const TP_BATCH_SIZE = 10;
      if (tpReplaceExisting && tps.length > 0) {
        for (let i = 0; i < tps.length; i += TP_BATCH_SIZE) {
          const delBatch = writeBatch(db);
          tps.slice(i, i + TP_BATCH_SIZE).forEach((oldTp) => {
            delBatch.delete(doc(db, 'learningObjectives', oldTp.id));
          });
          await delBatch.commit();
        }
      }

      const startOrder = tpReplaceExisting ? 1 : tps.length + 1;
      const baseStamp = Date.now();
      const toInsert = tpImportPreview
        .map((item, idx) => ({ item, orderVal: startOrder + idx, idx }))
        .filter((entry) => entry.orderVal <= 50);

      for (let i = 0; i < toInsert.length; i += TP_BATCH_SIZE) {
        const insBatch = writeBatch(db);
        toInsert.slice(i, i + TP_BATCH_SIZE).forEach(({ item, orderVal, idx }) => {
          const tpId = `tp_${baseStamp}_${idx}`;
          insBatch.set(doc(db, 'learningObjectives', tpId), {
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
        });
        await insBatch.commit();
      }

      const insertedCount = toInsert.length;
      const skippedCount = tpImportPreview.length - insertedCount;
      setTpImportPreview([]);
      setTpImportErrors([]);
      setFeedback(
        skippedCount > 0
          ? `Berhasil mengimpor ${insertedCount} Tujuan Pembelajaran (${skippedCount} baris dilewati karena batas maksimal 50 TP per mata pelajaran; centang "Ganti semua TP lama" jika ingin menimpa).`
          : `Berhasil mengimpor ${insertedCount} Tujuan Pembelajaran dari Excel ke Cloud.`
      );
    } catch (err) {
      setErrorMsg(
        reportFirestoreActionError(
          err,
          OperationType.WRITE,
          'learningObjectives',
          'Mengimpor Tujuan Pembelajaran ke Cloud'
        )
      );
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
    setErrorMsg(null);
    setFeedback(null);
    if (file.size === 0) {
      setGradeImportPreview([]);
      setGradeImportUnmatched([]);
      setGradeImportWarnings([]);
      setGradeImportErrors(['Berkas yang dipilih kosong (0 byte). Pilih file Excel (.xlsx/.xls/.csv) yang valid.']);
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      const { matched, unmatchedNames, warnings, errors } = await parseGradeExcelFile(
        buffer,
        students,
        tps,
        file.name
      );
      setGradeImportPreview(matched);
      setGradeImportUnmatched(unmatchedNames);
      setGradeImportWarnings(warnings);
      setGradeImportErrors(errors);
    } catch (err) {
      console.error('Error parsing Grade Excel file:', err);
      setGradeImportPreview([]);
      setGradeImportUnmatched([]);
      setGradeImportWarnings([]);
      setGradeImportErrors([
        `Gagal membaca file Excel "${file.name}". Pastikan berkas berformat .xlsx/.xls/.ods/.csv yang valid dan tidak diproteksi password.`,
      ]);
    }
  };

  const buildMergedDraftsFromImport = (): {
    merged: Record<string, DraftGradeRow>;
    importedWithValuesCount: number;
  } => {
    const nextDrafts: Record<string, DraftGradeRow> = { ...drafts };
    let importedWithValuesCount = 0;

    gradeImportPreview.forEach((item) => {
      if (!item.hasImportedValues) return;
      importedWithValuesCount += 1;
      nextDrafts[item.student.id] = {
        tpMap: item.tpMap,
        summativeScore: item.summativeScore,
        highestTpDesc: item.highestTpDesc,
        lowestTpDesc: item.lowestTpDesc,
        competencyDescription: item.competencyDescription,
        dirty: true,
      };
    });

    return { merged: nextDrafts, importedWithValuesCount };
  };

  const handleApplyGradeImport = async (saveDirectly: boolean) => {
    if (gradeImportPreview.length === 0) return;
    const { merged, importedWithValuesCount } = buildMergedDraftsFromImport();

    if (importedWithValuesCount === 0) {
      setErrorMsg(
        'File Excel cocok dengan daftar siswa, tetapi belum ada angka nilai pada kolom TP maupun Sumatif yang terisi.'
      );
      return;
    }

    setDrafts(merged);

    if (saveDirectly) {
      const ok = await saveDraftsToCloud(merged, false);
      if (ok) {
        setGradeImportPreview([]);
        setGradeImportUnmatched([]);
        setGradeImportWarnings([]);
        setGradeImportErrors([]);
      }
    } else {
      setGradeImportPreview([]);
      setGradeImportUnmatched([]);
      setGradeImportWarnings([]);
      setGradeImportErrors([]);
      setFeedback(
        `${importedWithValuesCount} nilai siswa berhasil dimuat ke tabel dari Excel. Periksa kembali lalu klik "Simpan Semua Nilai".`
      );
    }
  };

  const unsavedCount = useMemo(
    () => Object.values(drafts).filter((d) => d.dirty).length,
    [drafts]
  );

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
                    accept=".xlsx,.xls,.xlsm,.xlsb,.ods,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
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
                  accept=".xlsx,.xls,.xlsm,.xlsb,.ods,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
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
                  {saving
                    ? 'Menyimpan ke Cloud...'
                    : unsavedCount > 0
                    ? `Simpan Semua Nilai (${unsavedCount})`
                    : 'Simpan Semua Nilai'}
                </button>
              </div>
            )}
          </div>

          {(gradeImportErrors.length > 0 ||
            gradeImportWarnings.length > 0 ||
            gradeImportPreview.length > 0 ||
            gradeImportUnmatched.length > 0) && (
            <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3">
              {gradeImportErrors.length > 0 && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
                  {gradeImportErrors.map((err, i) => (
                    <p key={i}>{err}</p>
                  ))}
                </div>
              )}

              {gradeImportWarnings.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    {gradeImportWarnings.map((warn, i) => (
                      <p key={i}>{warn}</p>
                    ))}
                  </div>
                </div>
              )}

              {gradeImportUnmatched.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <strong>{gradeImportUnmatched.length} baris dilewati</strong> karena NIS/NISN/Nama tidak ditemukan di kelas {selectedClassObj?.name}:{' '}
                  {gradeImportUnmatched.slice(0, 5).join(', ')}
                  {gradeImportUnmatched.length > 5 ? ` (+${gradeImportUnmatched.length - 5} lainnya)` : ''}
                </div>
              )}

              {gradeImportPreview.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                  <div className="text-xs text-emerald-950">
                    <strong>
                      {gradeImportPreview.filter((r) => r.hasImportedValues).length} siswa memiliki nilai
                    </strong>{' '}
                    ({gradeImportPreview.length} dari {students.length} siswa cocok) dari file Excel. Nilai TP, Sumatif, Nilai Akhir, dan deskripsi capaian siap diterapkan.
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setGradeImportPreview([]);
                        setGradeImportUnmatched([]);
                        setGradeImportWarnings([]);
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
                      {saving ? 'Menyimpan...' : 'Terapkan & Simpan ke Cloud'}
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
