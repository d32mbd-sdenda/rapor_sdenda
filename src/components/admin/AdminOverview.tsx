import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  DatabaseZap,
  Lock,
  MinusCircle,
  RefreshCw,
  Search,
  Unlock,
} from 'lucide-react';
import {
  collection,
  doc,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_SCHOOL_SETTINGS, useAuth } from '../../contexts/AuthContext';
import {
  db,
  getDocsWithCacheFallback,
  OperationType,
  reportFirestoreActionError,
  slugifyAcademicYear,
} from '../../lib/firebase';
import {
  CURRICULUM_VERSION,
  DEFAULT_SUBJECTS,
  isSubjectApplicableForGrade,
} from '../../lib/kompetensi';
import {
  GradeProgress,
  ProgressStatus,
  SchoolClass,
  Student,
  Subject,
} from '../../types/erapor';

export function AdminOverview() {
  const { userProfile, schoolSettings, authReady, refreshSchoolSettings } = useAuth();
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [progressList, setProgressList] = useState<GradeProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [togglingLock, setTogglingLock] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [classFilter, setClassFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ProgressStatus>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const academicYear = schoolSettings?.academicYear || '2026/2027';
  const semester = schoolSettings?.semester || '1';
  const isLocked = Boolean(schoolSettings?.isGradesLocked);

  const loadMonitoringData = useCallback(async () => {
    if (!authReady || !userProfile?.uid) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [classSnap, subjectSnap, studentSnap, progressSnap] = await Promise.all([
        getDocsWithCacheFallback(query(collection(db, 'classes'), limit(100)), { allowEmptyCache: true }),
        getDocsWithCacheFallback(
          query(collection(db, 'subjects'), where('order', '>=', 0), limit(100)),
          { allowEmptyCache: true }
        ),
        getDocsWithCacheFallback(query(collection(db, 'students'), limit(500)), { allowEmptyCache: true }),
        getDocsWithCacheFallback(
          query(
            collection(db, 'gradeProgress'),
            where('academicYear', '==', academicYear),
            where('semester', '==', semester),
            limit(300)
          ),
          { allowEmptyCache: true }
        ),
      ]);

      const classList = classSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SchoolClass, 'id'>),
      }));
      classList.sort((a, b) => a.gradeLevel - b.gradeLevel || a.name.localeCompare(b.name));
      setClasses(classList);

      const subjectList = subjectSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Subject, 'id'>),
      }));
      subjectList.sort((a, b) => a.order - b.order);
      setSubjects(subjectList);

      setStudents(studentSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) })));
      setProgressList(
        progressSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GradeProgress, 'id'>) }))
      );
    } catch (err) {
      setErrorMsg(
        reportFirestoreActionError(err, OperationType.LIST, 'gradeProgress', 'Memuat monitoring nilai')
      );
    } finally {
      setLoading(false);
    }
  }, [authReady, userProfile?.uid, academicYear, semester]);

  useEffect(() => {
    void loadMonitoringData();
  }, [loadMonitoringData]);

  const combinedRows = useMemo(() => {
    const progressMap = new Map<string, GradeProgress>();
    progressList.forEach((p) => {
      progressMap.set(`${p.classId}_${p.subjectId}`, p);
    });

    const studentCountByClass = new Map<string, number>();
    students.forEach((s) => {
      if (s.isActive) {
        studentCountByClass.set(s.classId, (studentCountByClass.get(s.classId) || 0) + 1);
      }
    });

    const rows: Array<{
      key: string;
      classId: string;
      className: string;
      fase: string;
      subjectId: string;
      subjectName: string;
      subjectCode: string;
      totalStudents: number;
      gradedStudents: number;
      percentage: number;
      status: ProgressStatus;
      lastTeacherName: string;
    }> = [];

    classes.forEach((cls) => {
      const totalInClass = studentCountByClass.get(cls.id) || 0;
      subjects
        .filter((subj) => isSubjectApplicableForGrade(subj, cls.gradeLevel))
        .forEach((subj) => {
          const key = `${cls.id}_${subj.id}`;
          const existing = progressMap.get(key);
          rows.push({
            key,
            classId: cls.id,
            className: cls.name,
            fase: cls.fase,
            subjectId: subj.id,
            subjectName: subj.name,
            subjectCode: subj.code,
            totalStudents: existing ? existing.totalStudents : totalInClass,
            gradedStudents: existing ? existing.gradedStudents : 0,
            percentage: existing ? existing.percentage : 0,
            status: existing ? existing.status : 'Belum Mulai',
            lastTeacherName: existing ? existing.lastTeacherName : '-',
          });
        });
    });

    return rows;
  }, [classes, subjects, students, progressList]);

  const filteredRows = useMemo(() => {
    return combinedRows.filter((row) => {
      if (classFilter !== 'ALL' && row.classId !== classFilter) return false;
      if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        if (
          !row.className.toLowerCase().includes(q) &&
          !row.subjectName.toLowerCase().includes(q) &&
          !row.lastTeacherName.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [combinedRows, classFilter, statusFilter, searchTerm]);

  const summaryStats = useMemo(() => {
    const totalSlots = combinedRows.length;
    const completedSlots = combinedRows.filter((r) => r.status === 'Selesai').length;
    const inProgressSlots = combinedRows.filter((r) => r.status === 'Proses').length;
    const notStartedSlots = Math.max(0, totalSlots - completedSlots - inProgressSlots);
    const avgPercentage =
      totalSlots > 0
        ? Math.round(combinedRows.reduce((acc, r) => acc + r.percentage, 0) / totalSlots)
        : 0;

    return { totalSlots, completedSlots, inProgressSlots, notStartedSlots, avgPercentage };
  }, [combinedRows]);

  const classChartStats = useMemo(() => {
    return classes.map((cls) => {
      const classRows = combinedRows.filter((r) => r.classId === cls.id);
      const pct =
        classRows.length > 0
          ? Math.round(classRows.reduce((acc, r) => acc + r.percentage, 0) / classRows.length)
          : 0;
      const done = classRows.filter((r) => r.status === 'Selesai').length;
      const proc = classRows.filter((r) => r.status === 'Proses').length;
      const none = Math.max(0, classRows.length - done - proc);
      return {
        id: cls.id,
        name: cls.name,
        fase: cls.fase,
        percentage: pct,
        doneCount: done,
        processCount: proc,
        notStartedCount: none,
        totalSubjects: classRows.length,
      };
    });
  }, [classes, combinedRows]);

  const subjectChartStats = useMemo(() => {
    return subjects.map((subj) => {
      const rows = combinedRows.filter((r) => r.subjectId === subj.id);
      const pct =
        rows.length > 0
          ? Math.round(rows.reduce((acc, r) => acc + r.percentage, 0) / rows.length)
          : 0;
      return {
        id: subj.id,
        code: subj.code,
        name: subj.name,
        percentage: pct,
      };
    });
  }, [subjects, combinedRows]);

  // SVG Donut geometry
  const donutMetrics = useMemo(() => {
    const r = 52;
    const circumference = 2 * Math.PI * r;
    const total = Math.max(1, summaryStats.totalSlots);
    const doneLen = (summaryStats.completedSlots / total) * circumference;
    const procLen = (summaryStats.inProgressSlots / total) * circumference;
    return { r, circumference, doneLen, procLen };
  }, [summaryStats]);

  const handleToggleLock = async () => {
    if (!userProfile) return;
    setTogglingLock(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const settingsRef = doc(db, 'schoolSettings', 'main');
      if (!schoolSettings?.schoolName) {
        await setDoc(settingsRef, {
          schoolName: DEFAULT_SCHOOL_SETTINGS.schoolName,
          npsn: DEFAULT_SCHOOL_SETTINGS.npsn,
          address: DEFAULT_SCHOOL_SETTINGS.address,
          principalName: DEFAULT_SCHOOL_SETTINGS.principalName,
          principalNip: DEFAULT_SCHOOL_SETTINGS.principalNip,
          isPrincipalPlt: false,
          academicYear,
          semester,
          reportDate: DEFAULT_SCHOOL_SETTINGS.reportDate,
          reportCity: DEFAULT_SCHOOL_SETTINGS.reportCity,
          isGradesLocked: !isLocked,
          curriculumVersion: CURRICULUM_VERSION,
          updatedBy: userProfile.uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(settingsRef, {
          isGradesLocked: !isLocked,
          updatedBy: userProfile.uid,
          updatedAt: serverTimestamp(),
        });
      }
      await refreshSchoolSettings(true);
      setFeedback(
        !isLocked
          ? 'Input nilai berhasil dikunci. Guru tidak dapat mengubah nilai sampai dibuka kembali.'
          : 'Kunci nilai dibuka. Guru dapat kembali menginput dan memperbarui nilai.'
      );
    } catch (err) {
      setErrorMsg(
        reportFirestoreActionError(err, OperationType.UPDATE, 'schoolSettings/main', 'Mengubah kunci nilai')
      );
    } finally {
      setTogglingLock(false);
    }
  };

  const handleSeedSampleData = async () => {
    if (!userProfile) return;
    setSeeding(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const batch = writeBatch(db);
      const settingsRef = doc(db, 'schoolSettings', 'main');
      batch.set(settingsRef, {
        schoolName: schoolSettings?.schoolName || DEFAULT_SCHOOL_SETTINGS.schoolName,
        npsn: schoolSettings?.npsn || DEFAULT_SCHOOL_SETTINGS.npsn,
        nss: schoolSettings?.nss || DEFAULT_SCHOOL_SETTINGS.nss,
        address: schoolSettings?.address || DEFAULT_SCHOOL_SETTINGS.address,
        village: schoolSettings?.village || DEFAULT_SCHOOL_SETTINGS.village,
        district: schoolSettings?.district || DEFAULT_SCHOOL_SETTINGS.district,
        city: schoolSettings?.city || DEFAULT_SCHOOL_SETTINGS.city,
        province: schoolSettings?.province || DEFAULT_SCHOOL_SETTINGS.province,
        website: schoolSettings?.website || DEFAULT_SCHOOL_SETTINGS.website,
        email: schoolSettings?.email || DEFAULT_SCHOOL_SETTINGS.email,
        principalName: schoolSettings?.principalName || DEFAULT_SCHOOL_SETTINGS.principalName,
        principalNip: schoolSettings?.principalNip || DEFAULT_SCHOOL_SETTINGS.principalNip,
        isPrincipalPlt: Boolean(schoolSettings?.isPrincipalPlt),
        academicYear,
        semester,
        reportDate: schoolSettings?.reportDate || DEFAULT_SCHOOL_SETTINGS.reportDate,
        reportCity: schoolSettings?.reportCity || DEFAULT_SCHOOL_SETTINGS.reportCity,
        isGradesLocked: false,
        curriculumVersion: CURRICULUM_VERSION,
        updatedBy: userProfile.uid,
        updatedAt: serverTimestamp(),
      });

      const sampleClasses = [
        { id: 'kelas_1a', name: '1A', gradeLevel: 1, fase: 'A', waliKelasName: 'Siti Aminah, S.Pd.', waliKelasNip: '198703122015032001' },
        { id: 'kelas_2a', name: '2A', gradeLevel: 2, fase: 'A', waliKelasName: 'Budi Santoso, S.Pd.', waliKelasNip: '198901152019031002' },
        { id: 'kelas_3a', name: '3A', gradeLevel: 3, fase: 'B', waliKelasName: 'Ratna Dewi, S.Pd.', waliKelasNip: '199004222019032004' },
        { id: 'kelas_4a', name: '4A', gradeLevel: 4, fase: 'B', waliKelasName: 'Dedi Kurniawan, S.Pd.', waliKelasNip: '198611082014021003' },
        { id: 'kelas_5a', name: '5A', gradeLevel: 5, fase: 'C', waliKelasName: 'Nurul Hidayah, S.Pd.', waliKelasNip: '199108172020122005' },
        { id: 'kelas_6a', name: '6A', gradeLevel: 6, fase: 'C', waliKelasName: 'Hendra Wijaya, S.Pd.', waliKelasNip: '198502192011011001' },
      ];

      sampleClasses.forEach((cls) => {
        batch.set(doc(db, 'classes', cls.id), {
          name: cls.name,
          gradeLevel: cls.gradeLevel,
          fase: cls.fase,
          waliKelasUid: '',
          waliKelasName: cls.waliKelasName,
          waliKelasNip: cls.waliKelasNip,
          academicYear,
          updatedAt: serverTimestamp(),
        });
      });

      DEFAULT_SUBJECTS.forEach((subj) => {
        batch.set(doc(db, 'subjects', subj.id), {
          code: subj.code,
          name: subj.name,
          category: subj.category,
          isMapelTeacher: subj.isMapelTeacher,
          order: subj.order,
          gradeLevels: subj.gradeLevels || [1, 2, 3, 4, 5, 6],
          raporGroup: subj.raporGroup || 'wajib',
          showInRapor: subj.showInRapor !== false,
          updatedAt: serverTimestamp(),
        });
      });

      await batch.commit();

      const batch2 = writeBatch(db);
      const sampleStudents = [
        { id: 'std_1a_1', nis: '20260101', nisn: '0181234501', name: 'Aisyah Putri Rahma', nickname: 'Aisyah', birthPlace: 'Jakarta', birthDate: '2019-04-12', gender: 'P', religion: 'Islam', familyStatus: 'Anak Kandung', childOrder: 1, classId: 'kelas_1a', className: '1A', fase: 'A', previousSchool: 'TK Tunas Bangsa', fatherName: 'Rahmat Hidayat', motherName: 'Sri Wahyuni', phone: '081211110001' },
        { id: 'std_1a_2', nis: '20260102', nisn: '0181234502', name: 'Bagas Pratama Putra', nickname: 'Bagas', birthPlace: 'Bekasi', birthDate: '2019-08-21', gender: 'L', religion: 'Islam', familyStatus: 'Anak Kandung', childOrder: 2, classId: 'kelas_1a', className: '1A', fase: 'A', previousSchool: 'KB Delima', fatherName: 'Agus Salim', motherName: 'Lestari Dewi', phone: '081211110002' },
        { id: 'std_4a_1', nis: '20230401', nisn: '0159876501', name: 'Cahya Ramadhani', nickname: 'Cahya', birthPlace: 'Jakarta', birthDate: '2016-06-14', gender: 'P', religion: 'Islam', familyStatus: 'Anak Kandung', childOrder: 1, classId: 'kelas_4a', className: '4A', fase: 'B', previousSchool: 'TK Pertiwi', fatherName: 'Hendro Wijoyo', motherName: 'Rina Marlina', phone: '081211110003' },
        { id: 'std_4a_2', nis: '20230402', nisn: '0159876502', name: 'Dimas Aditya Saputra', nickname: 'Dimas', birthPlace: 'Depok', birthDate: '2016-02-09', gender: 'L', religion: 'Kristen', familyStatus: 'Anak Kandung', childOrder: 1, classId: 'kelas_4a', className: '4A', fase: 'B', previousSchool: 'TK Harapan', fatherName: 'Yohanes Saputra', motherName: 'Wulandari', phone: '081211110004' },
        { id: 'std_4a_3', nis: '20230403', nisn: '0159876503', name: 'Elena Kirana Putri', nickname: 'Elena', birthPlace: 'Jakarta', birthDate: '2016-11-30', gender: 'P', religion: 'Katolik', familyStatus: 'Anak Kandung', childOrder: 2, classId: 'kelas_4a', className: '4A', fase: 'B', previousSchool: 'TK Santa Maria', fatherName: 'Joko Susilo', motherName: 'Maria Goreti', phone: '081211110005' },
        { id: 'std_6a_1', nis: '20210601', nisn: '0134567801', name: 'Fajar Maulana', nickname: 'Fajar', birthPlace: 'Bogor', birthDate: '2014-05-18', gender: 'L', religion: 'Islam', familyStatus: 'Anak Kandung', childOrder: 1, classId: 'kelas_6a', className: '6A', fase: 'C', previousSchool: 'RA Al-Ikhlas', fatherName: 'Bambang Maulana', motherName: 'Kartini', phone: '081211110006' },
        { id: 'std_6a_2', nis: '20210602', nisn: '0134567802', name: 'Gita Puspitasari', nickname: 'Gita', birthPlace: 'Jakarta', birthDate: '2014-09-03', gender: 'P', religion: 'Islam', familyStatus: 'Anak Kandung', childOrder: 3, classId: 'kelas_6a', className: '6A', fase: 'C', previousSchool: 'TK Melati', fatherName: 'Sutrisno', motherName: 'Siti Aminah', phone: '081211110007' },
      ];

      sampleStudents.forEach((st) => {
        batch2.set(doc(db, 'students', st.id), {
          nis: st.nis,
          nisn: st.nisn,
          name: st.name,
          nickname: st.nickname,
          birthPlace: st.birthPlace,
          birthDate: st.birthDate,
          gender: st.gender,
          religion: st.religion,
          familyStatus: st.familyStatus,
          childOrder: st.childOrder,
          classId: st.classId,
          className: st.className,
          fase: st.fase,
          previousSchool: st.previousSchool,
          acceptedDate: '15 Juli 2026',
          acceptedClass: st.className,
          address: 'Jl. Merdeka No. 12',
          rtRw: '003/005',
          village: 'Merdeka',
          district: 'Gambir',
          city: 'Jakarta Pusat',
          fatherName: st.fatherName,
          fatherJob: 'Wiraswasta',
          motherName: st.motherName,
          motherJob: 'Ibu Rumah Tangga',
          guardianName: '',
          guardianAddress: '',
          guardianPhone: '',
          guardianJob: '',
          parentName: st.fatherName,
          parentAddressSameAsStudent: true,
          parentAddress: 'Jl. Merdeka No. 12, RT 003/005, Merdeka, Gambir, Jakarta Pusat',
          phone: st.phone,
          isActive: true,
          updatedAt: serverTimestamp(),
        });
      });

      const yearSlug = slugifyAcademicYear(academicYear);
      batch2.set(doc(db, 'learningObjectives', 'tp_4a_mtk_1'), {
        classId: 'kelas_4a',
        subjectId: 'mapel_mtk',
        semester,
        academicYear,
        code: 'TP 1',
        scope: 'Bilangan Cacah hingga 10.000',
        description: 'Membaca, menulis, dan membandingkan bilangan cacah sampai 10.000 dengan tepat',
        order: 1,
        createdBy: userProfile.uid,
        updatedAt: serverTimestamp(),
      });
      batch2.set(doc(db, 'learningObjectives', 'tp_4a_mtk_2'), {
        classId: 'kelas_4a',
        subjectId: 'mapel_mtk',
        semester,
        academicYear,
        code: 'TP 2',
        scope: 'Pecahan Senilai',
        description: 'Mengidentifikasi pecahan senilai dan membandingkan pecahan berpenyebut sama',
        order: 2,
        createdBy: userProfile.uid,
        updatedAt: serverTimestamp(),
      });

      batch2.set(doc(db, 'kokurikulerActivities', 'kok_1a_sample'), {
        academicYear,
        semester,
        classId: 'kelas_1a',
        title: 'Aku Cinta Bersih: Cuci Tangan dan Jaga Kebersihan Diri',
        theme: 'Aku Cinta Bersih & Hidup Sehat',
        description: 'Pembiasaan hidup bersih dan tanggung jawab pribadi di kelas.',
        dimensions: [
          { dimension: 'Kemandirian', subDimension: 'Bertanggung jawab' },
          { dimension: 'Kesehatan', subDimension: 'Hidup bersih dan sehat' },
        ],
        createdBy: userProfile.uid,
        updatedAt: serverTimestamp(),
      });

      // Sample progress across classes to illustrate real-time dashboard charts
      const sampleProgress = [
        { classId: 'kelas_1a', className: '1A', subjectId: 'mapel_bin', subjectName: 'Bahasa Indonesia', totalStudents: 2, gradedStudents: 2, percentage: 100, status: 'Selesai', lastTeacherName: 'Siti Aminah, S.Pd.' },
        { classId: 'kelas_1a', className: '1A', subjectId: 'mapel_mtk', subjectName: 'Matematika', totalStudents: 2, gradedStudents: 2, percentage: 100, status: 'Selesai', lastTeacherName: 'Siti Aminah, S.Pd.' },
        { classId: 'kelas_4a', className: '4A', subjectId: 'mapel_mtk', subjectName: 'Matematika', totalStudents: 3, gradedStudents: 2, percentage: 67, status: 'Proses', lastTeacherName: 'Dedi Kurniawan, S.Pd.' },
        { classId: 'kelas_4a', className: '4A', subjectId: 'mapel_ipas', subjectName: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', totalStudents: 3, gradedStudents: 3, percentage: 100, status: 'Selesai', lastTeacherName: 'Dedi Kurniawan, S.Pd.' },
        { classId: 'kelas_6a', className: '6A', subjectId: 'mapel_pjok', subjectName: 'PJOK', totalStudents: 2, gradedStudents: 1, percentage: 50, status: 'Proses', lastTeacherName: 'Guru PJOK' },
      ];

      sampleProgress.forEach((p) => {
        batch2.set(doc(db, 'gradeProgress', `${yearSlug}_${semester}_${p.classId}_${p.subjectId}`), {
          academicYear,
          semester,
          ...p,
          updatedBy: userProfile.uid,
          updatedAt: serverTimestamp(),
        });
      });

      await batch2.commit();
      await refreshSchoolSettings(true);
      await loadMonitoringData();
      setFeedback('Data contoh Kurikulum Merdeka (Kelas 1A–6A, 10 Mapel per Jenjang, Siswa, TP, dan Progres) berhasil dimuat.');
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.WRITE, 'batchSeed', 'Memuat data contoh SD'));
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action & Lock Control */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Monitoring Progres Pengisian Nilai
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Ringkasan ketuntasan pengisian nilai setiap kelas dan mata pelajaran dari Cloud.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void loadMonitoringData()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
          {classes.length === 0 && (
            <button
              type="button"
              onClick={handleSeedSampleData}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <DatabaseZap className="w-4 h-4" />
              {seeding ? 'Memuat Data...' : 'Muat Data Contoh SD'}
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleLock}
            disabled={togglingLock}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              isLocked
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-amber-600 text-white hover:bg-amber-700'
            }`}
          >
            {isLocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            {togglingLock
              ? 'Memproses...'
              : isLocked
              ? 'Buka Kunci Nilai'
              : 'Kunci Semua Nilai'}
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
        <div className="p-3.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900 flex items-center justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="font-semibold underline">
            Tutup
          </button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Rombel & Siswa</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 font-mono-num">
            {classes.length} <span className="text-sm font-normal text-slate-500">kelas</span> · {students.filter((s) => s.isActive).length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Ketuntasan Input Sekolah</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-sky-700 font-mono-num">
            {summaryStats.avgPercentage}%
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Mapel Selesai Diisi</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-emerald-700 font-mono-num">
            {summaryStats.completedSlots} <span className="text-sm font-normal text-slate-500">/ {summaryStats.totalSlots}</span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Sedang Proses Input</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-amber-700 font-mono-num">
            {summaryStats.inProgressSlots} <span className="text-sm font-normal text-slate-500">slot mapel</span>
          </p>
        </div>
      </div>

      {/* Illustrative Charts Grid */}
      {classes.length > 0 && (
        <div className="grid lg:grid-cols-12 gap-5">
          {/* 1. Donut Chart Status Pengisian Keseluruhan */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                Distribusi Status Penilaian
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Proporsi seluruh slot Kelas × Mata Pelajaran
              </p>
            </div>

            <div className="my-5 flex items-center justify-center">
              <svg viewBox="0 0 140 140" className="w-40 h-40">
                <circle
                  cx="70"
                  cy="70"
                  r={donutMetrics.r}
                  fill="none"
                  stroke="#e2e8f0"
                  strokeWidth="16"
                />
                {summaryStats.inProgressSlots > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={donutMetrics.r}
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth="16"
                    strokeDasharray={`${donutMetrics.procLen} ${donutMetrics.circumference}`}
                    strokeDashoffset={-donutMetrics.doneLen}
                    transform="rotate(-90 70 70)"
                  />
                )}
                {summaryStats.completedSlots > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={donutMetrics.r}
                    fill="none"
                    stroke="#059669"
                    strokeWidth="16"
                    strokeDasharray={`${donutMetrics.doneLen} ${donutMetrics.circumference}`}
                    transform="rotate(-90 70 70)"
                  />
                )}
                <text
                  x="70"
                  y="68"
                  textAnchor="middle"
                  className="font-mono-num"
                  fontSize="22"
                  fontWeight="700"
                  fill="#0f172a"
                >
                  {summaryStats.avgPercentage}%
                </text>
                <text x="70" y="85" textAnchor="middle" fontSize="10" fill="#64748b">
                  Rata-rata
                </text>
              </svg>
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                  Selesai
                </span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {summaryStats.completedSlots} slot
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-xs bg-sky-600 inline-block" />
                  Sedang Proses
                </span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {summaryStats.inProgressSlots} slot
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 inline-block" />
                  Belum Mulai
                </span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {summaryStats.notStartedSlots} slot
                </span>
              </div>
            </div>
          </div>

          {/* 2. Column Chart Progres per Kelas */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Grafik Ketuntasan per Rombongan Belajar
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Perbandingan persentase penyelesaian nilai lintas Fase A, B, dan C
                </p>
              </div>
              <span className="text-xs font-mono-num text-slate-500">
                TA {academicYear} · Sem {semester}
              </span>
            </div>

            <div className="overflow-x-auto pb-2">
              <div className="min-w-[440px] flex items-end gap-4 h-52 pt-6 px-2 border-b border-slate-200">
                {classChartStats.map((cls) => {
                  const barHeight = Math.max(6, cls.percentage);
                  return (
                    <div key={cls.id} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                      <span className="font-mono-num text-xs font-bold text-slate-800">
                        {cls.percentage}%
                      </span>
                      <div className="w-full max-w-[44px] h-36 bg-slate-100 rounded-t-lg flex items-end overflow-hidden border border-slate-200/70">
                        <div
                          className={`w-full transition-all duration-300 rounded-t-md ${
                            cls.percentage === 100
                              ? 'bg-emerald-600'
                              : cls.percentage > 0
                              ? 'bg-sky-600'
                              : 'bg-slate-300'
                          }`}
                          style={{ height: `${barHeight}%` }}
                          title={`Kelas ${cls.name}: ${cls.percentage}% (${cls.doneCount} selesai, ${cls.processCount} proses)`}
                        />
                      </div>
                      <div className="text-center">
                        <p className="text-xs font-semibold text-slate-900">Kls {cls.name}</p>
                        <p className="text-[11px] text-slate-400">Fase {cls.fase}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Horizontal Subject Mini-Bars */}
            {subjectChartStats.length > 0 && (
              <div className="mt-5 pt-4 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-700 mb-3">
                  Rata-Rata Progres per Mata Pelajaran
                </p>
                <div className="grid sm:grid-cols-3 gap-x-5 gap-y-2.5">
                  {subjectChartStats.map((subj) => (
                    <div key={subj.id} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-slate-700 truncate max-w-[140px]" title={subj.name}>
                          {subj.code} · {subj.name}
                        </span>
                        <span className="font-mono-num text-slate-600">{subj.percentage}%</span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            subj.percentage === 100
                              ? 'bg-emerald-600'
                              : subj.percentage > 0
                              ? 'bg-sky-600'
                              : 'bg-slate-300'
                          }`}
                          style={{ width: `${subj.percentage}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Detailed Real-Time Progress Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
              aria-label="Filter kelas"
            >
              <option value="ALL">Semua Kelas</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  Kelas {c.name} (Fase {c.fase})
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['ALL', 'Belum Mulai', 'Proses', 'Selesai'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === status
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {status === 'ALL' ? 'Semua' : status}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari kelas, mapel, atau guru..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Memuat data monitoring real-time...
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada data kelas atau mata pelajaran. Gunakan menu Master Data Sekolah atau klik &ldquo;Muat Data Contoh SD&rdquo;.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Kelas / Fase</th>
                  <th className="py-3 px-4 font-semibold">Mata Pelajaran</th>
                  <th className="py-3 px-4 font-semibold text-right">Siswa Dinilai</th>
                  <th className="py-3 px-4 font-semibold w-44">Progres</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Penginput Terakhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredRows.map((row) => (
                  <tr key={row.key} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      Kelas {row.className} · Fase {row.fase}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{row.subjectName}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-slate-700">
                      {row.gradedStudents} / {row.totalStudents}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              row.status === 'Selesai'
                                ? 'bg-emerald-600'
                                : row.status === 'Proses'
                                ? 'bg-sky-600'
                                : 'bg-slate-300'
                            }`}
                            style={{ width: `${row.percentage}%` }}
                          />
                        </div>
                        <span className="font-mono-num w-9 text-right text-slate-700">
                          {row.percentage}%
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {row.status === 'Selesai' ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Selesai
                        </span>
                      ) : row.status === 'Proses' ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-sky-700">
                          <Clock className="w-3.5 h-3.5" />
                          Proses
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-500">
                          <MinusCircle className="w-3.5 h-3.5" />
                          Belum Mulai
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{row.lastTeacherName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
