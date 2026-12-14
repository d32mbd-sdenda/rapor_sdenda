import React, { useEffect, useMemo, useState } from 'react';
import { Check, ListChecks, Printer, Save } from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  formatGradeRangeLabel,
  getDefaultRaporSubjectIdsForClass,
  getEffectiveRaporGroup,
  getEffectiveSubjectGradeLevels,
  isSubjectApplicableForGrade,
} from '../../lib/kompetensi';
import {
  KokurikulerActivity,
  KokurikulerAssessment,
  SchoolClass,
  Student,
  StudentGrade,
  StudentReport,
  Subject,
} from '../../types/erapor';

function formatIndoDate(raw?: string): string {
  if (!raw) return '-';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

const PAPER_SPECS = {
  A4: {
    label: 'A4 (210 × 297 mm)',
    widthMm: 210,
    heightMm: 297,
    printHeightMm: 296.4,
    paddingVmm: 13,
    paddingHmm: 15,
    subjectBudgetMm: 199,
    moveOutRowHeightClass: 'h-[47mm]',
    moveInSpacingClass: 'space-y-2.5',
    coverPaddingY: 'py-6',
    schoolIdGap: 'space-y-8',
    studentRowPad: 'py-[3px]',
    closingGap: 'space-y-2.5',
    closingHeadPad: 'py-1',
    kokurikulerCellPad: 'px-3 py-2 text-[8.75pt] leading-snug',
    kokurikulerMinHeight: 'min-h-[18mm]',
    ekskulRowPad: 'py-1.5',
    absenceRowPad: 'py-1',
    noteMinHeight: 'min-h-[60px]',
    parentBoxHeight: 'h-14',
    decisionPad: 'p-2 text-[8.75pt]',
    signaturePt: 'pt-1.5',
    signatureHeight: 'h-14',
  },
  F4: {
    label: 'F4 / Folio (215 × 330 mm)',
    widthMm: 215,
    heightMm: 330,
    printHeightMm: 329.4,
    paddingVmm: 13,
    paddingHmm: 15,
    subjectBudgetMm: 232,
    moveOutRowHeightClass: 'h-[58mm]',
    moveInSpacingClass: 'space-y-3.5',
    coverPaddingY: 'py-10',
    schoolIdGap: 'space-y-10',
    studentRowPad: 'py-1',
    closingGap: 'space-y-4',
    closingHeadPad: 'py-1.5',
    kokurikulerCellPad: 'p-3 text-[9pt] leading-relaxed',
    kokurikulerMinHeight: 'min-h-[24mm]',
    ekskulRowPad: 'py-2',
    absenceRowPad: 'py-1.5',
    noteMinHeight: 'min-h-[76px]',
    parentBoxHeight: 'h-16',
    decisionPad: 'p-2.5 text-[9pt]',
    signaturePt: 'pt-3',
    signatureHeight: 'h-16',
  },
} as const;

type SubjectTableItem =
  | { kind: 'group'; title: string }
  | { kind: 'row'; num: number; subject: Subject; grade?: StudentGrade };

function estimateSubjectRowMm(description: string): number {
  const paragraphs = (description || 'Nilai belum diinput oleh guru pengampu.').split('\n');
  const totalLines = paragraphs.reduce(
    (sum, p) => sum + Math.max(1, Math.ceil(Math.max(1, p.length) / 54)),
    0
  );
  return Math.max(12.5, totalLines * 3.9 + 4.5);
}

export function RaporPrintView() {
  const { userProfile, schoolSettings, authReady } = useAuth();
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');

  const [grades, setGrades] = useState<StudentGrade[]>([]);
  const [reports, setReports] = useState<StudentReport[]>([]);
  const [kokurikulerActivities, setKokurikulerActivities] = useState<KokurikulerActivity[]>([]);
  const [kokurikulerAssessments, setKokurikulerAssessments] = useState<KokurikulerAssessment[]>([]);

  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>('A4');
  const [printMode, setPrintMode] = useState<'rapor' | 'pelengkap' | 'all'>('all');
  const [previewZoom, setPreviewZoom] = useState<0.75 | 0.9 | 1>(0.9);
  const [showSubjectSelector, setShowSubjectSelector] = useState(false);
  const [selectedRaporSubjectIds, setSelectedRaporSubjectIds] = useState<string[]>([]);
  const [savingSubjects, setSavingSubjects] = useState(false);
  const [subjectNotice, setSubjectNotice] = useState<string | null>(null);

  const academicYear = schoolSettings?.academicYear || '2026/2027';
  const semester = schoolSettings?.semester || '1';
  const spec = PAPER_SPECS[paperSize];

  useEffect(() => {
    if (!authReady || !userProfile) return;

    const loadClasses = async () => {
      if (userProfile.role === 'admin') {
        return onSnapshot(
          query(collection(db, 'classes'), limit(100)),
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }));
            list.sort((a, b) => a.gradeLevel - b.gradeLevel || a.name.localeCompare(b.name));
            setClasses(list);
            if (list.length > 0 && !selectedClassId) setSelectedClassId(list[0].id);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'classes')
        );
      }
      if (userProfile.role === 'wali_kelas' && userProfile.assignedClassId) {
        const snap = await getDoc(doc(db, 'classes', userProfile.assignedClassId));
        if (snap.exists()) {
          const cls = { id: snap.id, ...(snap.data() as Omit<SchoolClass, 'id'>) };
          setClasses([cls]);
          setSelectedClassId(cls.id);
        }
      }
      return undefined;
    };

    const unsubPromise = loadClasses();

    const unsubSubjects = onSnapshot(
      query(collection(db, 'subjects'), where('order', '>=', 0), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) }));
        list.sort((a, b) => a.order - b.order);
        setSubjects(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'subjects')
    );

    return () => {
      unsubSubjects();
      unsubPromise.then((fn) => {
        if (typeof fn === 'function') fn();
      });
    };
  }, [authReady, userProfile]);

  useEffect(() => {
    if (!authReady || !userProfile || !selectedClassId) return;

    const unsubStudents = onSnapshot(
      query(collection(db, 'students'), where('classId', '==', selectedClassId), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }))
          .filter((s) => s.isActive);
        list.sort((a, b) => a.name.localeCompare(b.name));
        setStudents(list);
        if (list.length > 0 && !list.some((s) => s.id === selectedStudentId)) {
          setSelectedStudentId(list[0].id);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'students')
    );

    const unsubGrades = onSnapshot(
      query(
        collection(db, 'grades'),
        where('classId', '==', selectedClassId),
        where('academicYear', '==', academicYear),
        where('semester', '==', semester),
        limit(500)
      ),
      (snap) => {
        setGrades(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudentGrade, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'grades')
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
      (err) => handleFirestoreError(err, OperationType.LIST, 'studentReports')
    );

    const unsubKokAct = onSnapshot(
      query(
        collection(db, 'kokurikulerActivities'),
        where('classId', '==', selectedClassId),
        where('academicYear', '==', academicYear),
        where('semester', '==', semester),
        limit(20)
      ),
      (snap) => {
        setKokurikulerActivities(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<KokurikulerActivity, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'kokurikulerActivities')
    );

    const unsubKokAssess = onSnapshot(
      query(
        collection(db, 'kokurikulerAssessments'),
        where('classId', '==', selectedClassId),
        where('academicYear', '==', academicYear),
        where('semester', '==', semester),
        limit(200)
      ),
      (snap) => {
        setKokurikulerAssessments(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<KokurikulerAssessment, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'kokurikulerAssessments')
    );

    return () => {
      unsubStudents();
      unsubGrades();
      unsubReports();
      unsubKokAct();
      unsubKokAssess();
    };
  }, [authReady, userProfile, selectedClassId, academicYear, semester]);

  const currentClass = classes.find((c) => c.id === selectedClassId);
  const currentStudent = students.find((s) => s.id === selectedStudentId);
  const studentGrades = grades.filter((g) => g.studentId === selectedStudentId);
  const studentReport = reports.find((r) => r.studentId === selectedStudentId);
  const studentKokAssessments = kokurikulerAssessments.filter((a) => a.studentId === selectedStudentId);

  const classRaporKey = currentClass?.raporSubjectIds?.join(',') || '';
  const allSubjectsKey = subjects.map((s) => s.id).join(',');

  useEffect(() => {
    if (subjects.length === 0) return;
    setSelectedRaporSubjectIds(getDefaultRaporSubjectIdsForClass(subjects, currentClass));
    setSubjectNotice(null);
  }, [selectedClassId, currentClass?.gradeLevel, classRaporKey, allSubjectsKey]);

  const toggleRaporSubject = (subjectId: string) => {
    setSubjectNotice(null);
    setSelectedRaporSubjectIds((prev) =>
      prev.includes(subjectId) ? prev.filter((id) => id !== subjectId) : [...prev, subjectId]
    );
  };

  const handleResetSubjectsByGrade = () => {
    if (!currentClass) return;
    const defaults = subjects
      .filter((s) => s.showInRapor !== false && isSubjectApplicableForGrade(s, currentClass.gradeLevel))
      .map((s) => s.id);
    setSelectedRaporSubjectIds(defaults);
    setSubjectNotice(`Daftar mapel disesuaikan ke struktur standar Kelas ${currentClass.gradeLevel}.`);
  };

  const handleSelectAllSubjects = () => {
    setSelectedRaporSubjectIds(subjects.map((s) => s.id));
    setSubjectNotice('Semua mata pelajaran dipilih untuk tampil di rapor.');
  };

  const handleSaveClassRaporSubjects = async () => {
    if (!selectedClassId || selectedRaporSubjectIds.length === 0) return;
    setSavingSubjects(true);
    setSubjectNotice(null);
    try {
      await updateDoc(doc(db, 'classes', selectedClassId), {
        raporSubjectIds: selectedRaporSubjectIds,
        updatedAt: serverTimestamp(),
      });
      setClasses((prev) =>
        prev.map((c) => (c.id === selectedClassId ? { ...c, raporSubjectIds: selectedRaporSubjectIds } : c))
      );
      setSubjectNotice(
        `Pilihan ${selectedRaporSubjectIds.length} mata pelajaran untuk Kelas ${currentClass?.name || ''} tersimpan ke Cloud.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `classes/${selectedClassId}`);
    } finally {
      setSavingSubjects(false);
    }
  };

  const displayedSubjects = useMemo(() => {
    const selectedSet = new Set(selectedRaporSubjectIds);
    return subjects.filter((s) => selectedSet.has(s.id));
  }, [subjects, selectedRaporSubjectIds]);

  const wajibSubjects = displayedSubjects.filter((s) => getEffectiveRaporGroup(s) === 'wajib');
  const pilihanSubjects = displayedSubjects.filter((s) => getEffectiveRaporGroup(s) === 'pilihan');

  // Paginate Laporan Hasil Belajar subject rows precisely according to paper height (A4 vs F4)
  const subjectPages = useMemo(() => {
    const items: SubjectTableItem[] = [];
    if (wajibSubjects.length > 0) {
      items.push({ kind: 'group', title: 'Mata Pelajaran Wajib' });
      wajibSubjects.forEach((subj, idx) => {
        const grade = studentGrades.find((g) => g.subjectId === subj.id);
        items.push({ kind: 'row', num: idx + 1, subject: subj, grade });
      });
    }
    if (pilihanSubjects.length > 0) {
      items.push({ kind: 'group', title: 'Mata Pelajaran Pilihan' });
      pilihanSubjects.forEach((subj, idx) => {
        const grade = studentGrades.find((g) => g.subjectId === subj.id);
        items.push({ kind: 'row', num: idx + 1, subject: subj, grade });
      });
    }

    if (items.length === 0) return [[]] as SubjectTableItem[][];

    const pages: SubjectTableItem[][] = [];
    let currentPage: SubjectTableItem[] = [];
    let usedMm = 0;

    items.forEach((item) => {
      const estMm =
        item.kind === 'group'
          ? 7.5
          : estimateSubjectRowMm(
              item.grade?.competencyDescription || 'Nilai belum diinput oleh guru pengampu.'
            );

      if (currentPage.length > 0 && usedMm + estMm > spec.subjectBudgetMm) {
        const last = currentPage[currentPage.length - 1];
        if (last && last.kind === 'group') {
          currentPage.pop();
          pages.push(currentPage);
          currentPage = [last, item];
          usedMm = 7.5 + estMm;
        } else {
          pages.push(currentPage);
          currentPage = [item];
          usedMm = estMm;
        }
      } else {
        currentPage.push(item);
        usedMm += estMm;
      }
    });

    if (currentPage.length > 0) {
      pages.push(currentPage);
    }

    return pages;
  }, [wajibSubjects, pilihanSubjects, studentGrades, spec.subjectBudgetMm]);

  const pageCss = `
    @page {
      size: ${spec.widthMm}mm ${spec.heightMm}mm;
      margin: 0;
    }
    .rapor-sheet {
      width: ${spec.widthMm}mm;
      min-height: ${spec.heightMm}mm;
      padding: ${spec.paddingVmm}mm ${spec.paddingHmm}mm;
      box-sizing: border-box;
    }
    @media print {
      .rapor-sheet {
        width: ${spec.widthMm}mm !important;
        height: ${spec.printHeightMm}mm !important;
        min-height: ${spec.printHeightMm}mm !important;
        max-height: ${spec.printHeightMm}mm !important;
        padding: ${spec.paddingVmm}mm ${spec.paddingHmm}mm !important;
        overflow: hidden !important;
      }
    }
  `;

  const fullStudentAddress = currentStudent
    ? [
        currentStudent.address,
        currentStudent.rtRw ? `RT/RW ${currentStudent.rtRw}` : '',
        currentStudent.village,
        currentStudent.district,
        currentStudent.city,
      ]
        .filter(Boolean)
        .join(', ') || '-'
    : '-';

  const parentAddressDisplay = currentStudent
    ? currentStudent.parentAddressSameAsStudent !== false
      ? fullStudentAddress
      : currentStudent.parentAddress || '-'
    : '-';

  const schoolShortAddr =
    schoolSettings?.address || schoolSettings?.city || schoolSettings?.district || '-';

  const coverLogoUrl = schoolSettings?.coverLogoUrl || '';
  const coverLogoSizeMm = schoolSettings?.coverLogoSizeMm || 44;
  const coverLogoFrame = schoolSettings?.coverLogoFrame || 'none';
  const coverLogoPlacement = schoolSettings?.coverLogoPlacement || 'center';

  const coverTopLogoUrl = schoolSettings?.coverTopLogoUrl || '';
  const coverTopLogoSizeMm = schoolSettings?.coverTopLogoSizeMm || 38;
  const coverTopLogoFrame = schoolSettings?.coverTopLogoFrame || 'none';
  const hideMiddleLogo = Boolean(schoolSettings?.hideMiddleLogo);

  const effectiveTopLogoUrl =
    coverTopLogoUrl ||
    (!coverTopLogoUrl && (coverLogoPlacement === 'top' || coverLogoPlacement === 'top_only') ? coverLogoUrl : '');
  const effectiveTopLogoSize = coverTopLogoUrl ? coverTopLogoSizeMm : coverLogoSizeMm;
  const effectiveTopLogoFrame = coverTopLogoUrl ? coverTopLogoFrame : coverLogoFrame;

  const effectiveCenterLogoUrl =
    coverLogoUrl && (coverTopLogoUrl || coverLogoPlacement === 'center') ? coverLogoUrl : '';
  const shouldHideMiddleLogo =
    hideMiddleLogo || (!coverTopLogoUrl && coverLogoPlacement === 'top_only');

  const getLogoFrameClass = (frame: 'none' | 'square' | 'circle') =>
    frame === 'circle'
      ? 'rounded-full border-2 border-slate-800 bg-white'
      : frame === 'square'
      ? 'rounded-2xl border-2 border-slate-800 bg-white'
      : '';

  const renderLogoBox = (url: string, sizeMm: number, frame: 'none' | 'square' | 'circle', alt: string) => (
    <div
      className={`flex items-center justify-center overflow-hidden ${getLogoFrameClass(frame)}`}
      style={{
        width: `${sizeMm}mm`,
        height: `${sizeMm}mm`,
      }}
    >
      <img
        src={url}
        alt={alt}
        className="w-full h-full object-contain"
      />
    </div>
  );

  const renderRaporMetadataHeader = () => {
    if (!currentStudent) return null;
    return (
      <div className="grid grid-cols-12 gap-x-4 text-[9.5pt] mb-3 shrink-0">
        <div className="col-span-7">
          <table className="w-full">
            <tbody>
              <tr>
                <td className="py-0.5 w-24">Nama Murid</td>
                <td className="py-0.5 w-3">:</td>
                <td className="py-0.5 font-semibold uppercase">{currentStudent.name}</td>
              </tr>
              <tr>
                <td className="py-0.5">NIS/NISN</td>
                <td className="py-0.5">:</td>
                <td className="py-0.5 font-mono-num">
                  {currentStudent.nis} / {currentStudent.nisn || '-'}
                </td>
              </tr>
              <tr>
                <td className="py-0.5">Sekolah</td>
                <td className="py-0.5">:</td>
                <td className="py-0.5 uppercase">{schoolSettings?.schoolName || '-'}</td>
              </tr>
              <tr>
                <td className="py-0.5 align-top">Alamat</td>
                <td className="py-0.5 align-top">:</td>
                <td className="py-0.5">{schoolShortAddr}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="col-span-5">
          <table className="w-full">
            <tbody>
              <tr>
                <td className="py-0.5 w-24">Kelas</td>
                <td className="py-0.5 w-3">:</td>
                <td className="py-0.5">Kelas {currentClass?.name || currentStudent.className}</td>
              </tr>
              <tr>
                <td className="py-0.5">Fase</td>
                <td className="py-0.5">:</td>
                <td className="py-0.5">{currentStudent.fase}</td>
              </tr>
              <tr>
                <td className="py-0.5">Semester</td>
                <td className="py-0.5">:</td>
                <td className="py-0.5">{semester}</td>
              </tr>
              <tr>
                <td className="py-0.5">Tahun Ajaran</td>
                <td className="py-0.5">:</td>
                <td className="py-0.5 font-mono-num">{academicYear}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderPageFooter = (pageNum: number) => {
    if (!currentStudent) return null;
    return (
      <div className="mt-auto pt-2 border-t border-black/40 flex items-center justify-between text-[8pt] italic text-slate-800 shrink-0">
        <span>
          Kelas {currentClass?.name || currentStudent.className} &nbsp;|&nbsp; {currentStudent.name.toUpperCase()} &nbsp;|&nbsp; {currentStudent.nis}
        </span>
        <span className="not-italic font-mono-num">Halaman : {pageNum}</span>
      </div>
    );
  };

  const renderSheetLabel = (sheetIdx: number, title: string) => (
    <div className="no-print flex items-center justify-between text-[11px] font-medium text-slate-600 px-1 mb-1.5" style={{ width: `${spec.widthMm}mm` }}>
      <span>
        Lembar {sheetIdx} · {title}
      </span>
      <span className="font-mono-num text-slate-500">{spec.label}</span>
    </div>
  );

  const kokurikulerText =
    studentKokAssessments.length > 0
      ? studentKokAssessments.map((a) => a.narrative).join('\n\n')
      : kokurikulerActivities.length > 0
      ? `Pada semester ini, ananda mengikuti kegiatan kokurikuler ${kokurikulerActivities[0].title} dengan baik dalam penguatan dimensi profil lulusan.`
      : 'Belum ada penilaian kokurikuler yang diinput untuk semester ini.';

  const showPelengkap = printMode === 'all' || printMode === 'pelengkap';
  const showRapor = printMode === 'all' || printMode === 'rapor';
  const pelengkapCount = showPelengkap ? 5 : 0;
  const raporFinalPageNum = subjectPages.length + 1;
  const totalPhysicalSheets =
    pelengkapCount + (showRapor ? subjectPages.length + 1 : 0);

  return (
    <div className="space-y-5">
      <style>{pageCss}</style>

      {/* Toolbar Controls */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white"
            aria-label="Pilih kelas"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                Kelas {c.name} (Fase {c.fase})
              </option>
            ))}
          </select>

          <select
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white min-w-[200px]"
            aria-label="Pilih peserta didik"
          >
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.nis})
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['A4', 'F4'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setPaperSize(sz)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  paperSize === sz ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Kertas {sz}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'all', label: 'Lengkap (Cover + Pelengkap + Rapor)' },
              { id: 'pelengkap', label: 'Cover & Pelengkap' },
              { id: 'rapor', label: 'Laporan Hasil Belajar' },
            ].map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setPrintMode(mode.id as typeof printMode)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  printMode === mode.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {([
              { val: 0.75, label: '75%' },
              { val: 0.9, label: '90%' },
              { val: 1, label: '100%' },
            ] as const).map((z) => (
              <button
                key={z.val}
                type="button"
                onClick={() => setPreviewZoom(z.val)}
                className={`px-2.5 py-1.5 text-xs font-mono-num font-semibold rounded-md transition-colors ${
                  previewZoom === z.val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowSubjectSelector((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
              showSubjectSelector
                ? 'bg-sky-50 text-sky-700 border-sky-300'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <ListChecks className="w-4 h-4 text-sky-600" />
            Pilih Mapel Rapor ({selectedRaporSubjectIds.length}/{subjects.length})
          </button>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs text-slate-500 font-mono-num hidden sm:inline">
            Total {totalPhysicalSheets} lembar {paperSize}
          </span>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!currentStudent}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            Cetak / Simpan PDF ({paperSize})
          </button>
        </div>
      </div>

      {/* Interactive Subject Picker for Rapor Print */}
      {showSubjectSelector && (
        <div className="no-print bg-white border border-sky-200 rounded-xl p-4 space-y-3 shadow-xs">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                Pilih Mata Pelajaran Tampil di Cetak Rapor — Kelas {currentClass?.name || '-'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Centang mata pelajaran yang ditampilkan pada tabel Laporan Hasil Belajar dan simpan agar berlaku otomatis untuk seluruh siswa di kelas ini.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResetSubjectsByGrade}
                disabled={!currentClass}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Sesuai Struktur Kelas {currentClass?.gradeLevel || ''}
              </button>
              <button
                type="button"
                onClick={handleSelectAllSubjects}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Pilih Semua
              </button>
              <button
                type="button"
                onClick={handleSaveClassRaporSubjects}
                disabled={savingSubjects || !selectedClassId || selectedRaporSubjectIds.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {savingSubjects ? 'Menyimpan...' : 'Simpan Pilihan Kelas'}
              </button>
            </div>
          </div>

          {subjectNotice && (
            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{subjectNotice}</span>
            </div>
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {subjects.map((subj) => {
              const checked = selectedRaporSubjectIds.includes(subj.id);
              const group = getEffectiveRaporGroup(subj);
              const rangeLabel = formatGradeRangeLabel(getEffectiveSubjectGradeLevels(subj));
              return (
                <label
                  key={subj.id}
                  className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'bg-sky-50/70 border-sky-300 text-slate-900'
                      : 'bg-slate-50/60 border-slate-200 text-slate-500 hover:bg-slate-100/70'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRaporSubject(subj.id)}
                    className="mt-0.5 rounded border-slate-300 text-sky-600"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 leading-snug">
                      {subj.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px]">
                      <span className="font-mono-num px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                        {subj.code}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-medium ${
                          group === 'pilihan'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-sky-100 text-sky-800'
                        }`}
                      >
                        {group === 'pilihan'
                          ? subj.category === 'Mulok'
                            ? 'Mulok Pilihan'
                            : 'Mapel Pilihan'
                          : 'Wajib'}
                      </span>
                      <span className="text-slate-500">{rangeLabel}</span>
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {!currentStudent ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Pilih kelas dan peserta didik untuk melihat pratinjau cetak Rapor resmi.
        </div>
      ) : (
        <div className="rapor-sheet-stage bg-slate-200/75 border border-slate-300 rounded-xl p-4 sm:p-8 overflow-x-auto">
          <div
            className="rapor-sheet-zoom print-only-container flex flex-col items-center gap-7 mx-auto text-black text-[10pt] leading-snug"
            style={{ zoom: previewZoom }}
          >
            {/* ================= LEMBAR 1: COVER ================= */}
            {showPelengkap && (
              <div className="rapor-page-wrapper flex flex-col items-center">
                {renderSheetLabel(1, 'Cover Rapor')}
                <article
                  className={`rapor-sheet bg-white border border-slate-300 shadow-sm flex flex-col items-center justify-between text-center ${spec.coverPaddingY}`}
                >
                  <div className="space-y-4 flex flex-col items-center">
                    {/* Logo 1: Atas */}
                    {effectiveTopLogoUrl ? (
                      renderLogoBox(
                        effectiveTopLogoUrl,
                        effectiveTopLogoSize,
                        effectiveTopLogoFrame,
                        'Logo Instansi / Daerah'
                      )
                    ) : (
                      <svg viewBox="0 0 120 130" className="w-36 h-40" aria-hidden="true">
                        <path
                          d="M16 14 H104 V62 C104 90 60 110 60 110 C60 110 16 90 16 62 Z"
                          fill="#facc15"
                          stroke="#0f172a"
                          strokeWidth="2.5"
                        />
                        <path d="M16 44 L60 22 L104 44 V62 C104 88 60 106 60 106 C60 106 16 88 16 62 Z" fill="#0284c7" />
                        <path d="M30 48 L60 28 L90 48 Z" fill="#15803d" stroke="#0f172a" strokeWidth="1.5" />
                        <path d="M34 62 Q42 84 60 92 Q78 84 86 62" fill="none" stroke="#facc15" strokeWidth="4" strokeLinecap="round" />
                        <path d="M10 102 Q60 124 110 102 L106 114 Q60 132 14 114 Z" fill="#fef08a" stroke="#0f172a" strokeWidth="2" />
                        <text x="60" y="114" textAnchor="middle" fontSize="8" fontWeight="700" fill="#0f172a">
                          TUT WURI HANDAYANI
                        </text>
                      </svg>
                    )}

                    <div className="space-y-1">
                      <h2 className="text-xl font-bold tracking-wider uppercase">SEKOLAH DASAR</h2>
                      <p className="text-lg font-bold">( SD )</p>
                    </div>

                    {/* Logo 2: Sekolah Tengah */}
                    {!shouldHideMiddleLogo && (
                      effectiveCenterLogoUrl ? (
                        <div className="my-2 flex flex-col items-center gap-2">
                          {renderLogoBox(
                            effectiveCenterLogoUrl,
                            coverLogoSizeMm,
                            coverLogoFrame,
                            `Logo ${schoolSettings?.schoolName || 'Sekolah'}`
                          )}
                        </div>
                      ) : (
                        <div className="my-3 w-40 h-40 border-2 border-slate-800 rounded-2xl bg-slate-50 flex flex-col items-center justify-center p-3">
                          <svg viewBox="0 0 80 80" className="w-20 h-20" aria-hidden="true">
                            <path d="M14 14 H66 V42 C66 58 40 70 40 70 C40 70 14 58 14 42 Z" fill="#dc2626" stroke="#0f172a" strokeWidth="2" />
                            <path d="M24 44 C30 38 36 38 40 42 C44 38 50 38 56 44 V54 C50 50 44 50 40 54 C36 50 30 50 24 54 Z" fill="#ffffff" />
                            <path d="M40 18 L43 32 L40 36 L37 32 Z" fill="#facc15" />
                          </svg>
                          <span className="mt-1.5 text-[8pt] font-bold uppercase leading-tight text-slate-900">
                            {schoolSettings?.schoolName || 'SEKOLAH DASAR'}
                          </span>
                        </div>
                      )
                    )}
                  </div>

                  <div className="w-full max-w-[130mm] space-y-6 my-4">
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold">Nama Peserta Didik</p>
                      <div className="border-2 border-black py-2.5 px-4 text-sm font-bold uppercase tracking-wide">
                        {currentStudent.name}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-xs font-bold">NISN / NIS</p>
                      <div className="border-2 border-black py-2.5 px-4 text-sm font-bold font-mono-num">
                        {currentStudent.nisn || '-'} / {currentStudent.nis}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1 pt-4">
                    <p className="text-sm font-bold uppercase tracking-wide">
                      KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH
                    </p>
                    <p className="text-sm font-bold uppercase tracking-wide">REPUBLIK INDONESIA</p>
                  </div>
                </article>
              </div>
            )}

            {/* ================= LEMBAR 2: IDENTITAS SEKOLAH ================= */}
            {showPelengkap && (
              <div className="rapor-page-wrapper flex flex-col items-center">
                {renderSheetLabel(2, 'Identitas Sekolah')}
                <article className={`rapor-sheet bg-white border border-slate-300 shadow-sm flex flex-col pt-6 ${spec.schoolIdGap}`}>
                  <div className="text-center space-y-1 mt-4">
                    <h2 className="text-base font-bold uppercase">SEKOLAH DASAR</h2>
                    <p className="text-base font-bold">( SD )</p>
                  </div>

                  <table className="w-full max-w-[155mm] mx-auto text-[10.5pt]">
                    <tbody>
                      {[
                        ['Nama Sekolah', schoolSettings?.schoolName || '-'],
                        ['NPSN', schoolSettings?.npsn || '-'],
                        ['NIS/NSS/NDS', schoolSettings?.nss || '-'],
                        ['Alamat Sekolah', schoolSettings?.address || '-'],
                        ['Kelurahan / Desa', schoolSettings?.village || '-'],
                        ['Kecamatan', schoolSettings?.district || '-'],
                        ['Kota/Kabupaten', schoolSettings?.city || '-'],
                        ['Provinsi', schoolSettings?.province || '-'],
                        ['Website', schoolSettings?.website || 'http://'],
                        ['E-mail', schoolSettings?.email || '-'],
                      ].map(([label, val]) => (
                        <tr key={label}>
                          <td className="py-2 w-48 align-top">{label}</td>
                          <td className="py-2 w-5 align-top">:</td>
                          <td className="py-2 align-top font-medium">{val}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </article>
              </div>
            )}

            {/* ================= LEMBAR 3: IDENTITAS PESERTA DIDIK ================= */}
            {showPelengkap && (
              <div className="rapor-page-wrapper flex flex-col items-center">
                {renderSheetLabel(3, 'Identitas Peserta Didik (1–17)')}
                <article className="rapor-sheet bg-white border border-slate-300 shadow-sm flex flex-col justify-between">
                  <div className="space-y-4">
                    <h2 className="text-center text-sm font-bold uppercase tracking-wide">
                      IDENTITAS PESERTA DIDIK
                    </h2>

                    <table className="w-full text-[9.5pt]">
                      <tbody>
                        <tr>
                          <td className={`${spec.studentRowPad} w-6`}>1.</td>
                          <td className={`${spec.studentRowPad} w-56`}>Nama Lengkap Peserta Didik</td>
                          <td className={`${spec.studentRowPad} w-4`}>:</td>
                          <td className={`${spec.studentRowPad} font-semibold uppercase`}>{currentStudent.name}</td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>2.</td>
                          <td className={spec.studentRowPad}>Nomor Induk/NISN</td>
                          <td className={spec.studentRowPad}>:</td>
                          <td className={`${spec.studentRowPad} font-mono-num`}>
                            {currentStudent.nis} / {currentStudent.nisn || '-'}
                          </td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>3.</td>
                          <td className={spec.studentRowPad}>Tempat ,Tanggal Lahir</td>
                          <td className={spec.studentRowPad}>:</td>
                          <td className={spec.studentRowPad}>
                            {currentStudent.birthPlace || '-'}, {formatIndoDate(currentStudent.birthDate)}
                          </td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>4.</td>
                          <td className={spec.studentRowPad}>Jenis Kelamin</td>
                          <td className={spec.studentRowPad}>:</td>
                          <td className={spec.studentRowPad}>{currentStudent.gender === 'L' ? 'Laki-Laki' : 'Perempuan'}</td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>5.</td>
                          <td className={spec.studentRowPad}>Agama</td>
                          <td className={spec.studentRowPad}>:</td>
                          <td className={spec.studentRowPad}>{currentStudent.religion || '-'}</td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>6.</td>
                          <td className={spec.studentRowPad}>Status dalam Keluarga</td>
                          <td className={spec.studentRowPad}>:</td>
                          <td className={spec.studentRowPad}>{currentStudent.familyStatus || '-'}</td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>7.</td>
                          <td className={spec.studentRowPad}>Anak ke</td>
                          <td className={spec.studentRowPad}>:</td>
                          <td className={`${spec.studentRowPad} font-mono-num`}>{currentStudent.childOrder ?? '-'}</td>
                        </tr>
                        <tr>
                          <td className={`${spec.studentRowPad} align-top`}>8.</td>
                          <td className={`${spec.studentRowPad} align-top`}>Alamat Peserta Didik</td>
                          <td className={`${spec.studentRowPad} align-top`}>:</td>
                          <td className={spec.studentRowPad}>{fullStudentAddress}</td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>9.</td>
                          <td className={spec.studentRowPad}>Nomor Telepon Rumah</td>
                          <td className={spec.studentRowPad}>:</td>
                          <td className={`${spec.studentRowPad} font-mono-num`}>{currentStudent.phone || '-'}</td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>10.</td>
                          <td className={spec.studentRowPad}>Sekolah Asal</td>
                          <td className={spec.studentRowPad}>:</td>
                          <td className={spec.studentRowPad}>{currentStudent.previousSchool || '-'}</td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>11.</td>
                          <td className={spec.studentRowPad}>Diterima di sekolah ini</td>
                          <td className={spec.studentRowPad}>:</td>
                          <td className={spec.studentRowPad} />
                        </tr>
                        <tr>
                          <td className="py-0.5" />
                          <td className="py-0.5 pl-4">Di kelas</td>
                          <td className="py-0.5">:</td>
                          <td className="py-0.5">{currentStudent.acceptedClass || currentClass?.name || '-'}</td>
                        </tr>
                        <tr>
                          <td className="py-0.5" />
                          <td className="py-0.5 pl-4">Pada tanggal</td>
                          <td className="py-0.5">:</td>
                          <td className="py-0.5">{currentStudent.acceptedDate || '-'}</td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>12.</td>
                          <td className={spec.studentRowPad}>Nama Orang Tua</td>
                          <td className={spec.studentRowPad} />
                          <td className={spec.studentRowPad} />
                        </tr>
                        <tr>
                          <td className="py-0.5" />
                          <td className="py-0.5 pl-4">a. Ayah</td>
                          <td className="py-0.5">:</td>
                          <td className="py-0.5 uppercase">{currentStudent.fatherName || currentStudent.parentName || '-'}</td>
                        </tr>
                        <tr>
                          <td className="py-0.5" />
                          <td className="py-0.5 pl-4">b. Ibu</td>
                          <td className="py-0.5">:</td>
                          <td className="py-0.5 uppercase">{currentStudent.motherName || '-'}</td>
                        </tr>
                        <tr>
                          <td className={`${spec.studentRowPad} align-top`}>13.</td>
                          <td className={`${spec.studentRowPad} align-top`}>Alamat Orang Tua</td>
                          <td className={`${spec.studentRowPad} align-top`}>:</td>
                          <td className={spec.studentRowPad}>{parentAddressDisplay}</td>
                        </tr>
                        <tr>
                          <td className="py-0.5" />
                          <td className="py-0.5 pl-4">Nomor Telepon Rumah</td>
                          <td className="py-0.5">:</td>
                          <td className="py-0.5 font-mono-num">{currentStudent.phone || '-'}</td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>14.</td>
                          <td className={spec.studentRowPad}>Pekerjaan Orang Tua :</td>
                          <td className={spec.studentRowPad} />
                          <td className={spec.studentRowPad} />
                        </tr>
                        <tr>
                          <td className="py-0.5" />
                          <td className="py-0.5 pl-4">a. Ayah</td>
                          <td className="py-0.5">:</td>
                          <td className="py-0.5">{currentStudent.fatherJob || '-'}</td>
                        </tr>
                        <tr>
                          <td className="py-0.5" />
                          <td className="py-0.5 pl-4">b. Ibu</td>
                          <td className="py-0.5">:</td>
                          <td className="py-0.5">{currentStudent.motherJob || '-'}</td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>15.</td>
                          <td className={spec.studentRowPad}>Nama Wali Siswa</td>
                          <td className={spec.studentRowPad}>:</td>
                          <td className={spec.studentRowPad}>{currentStudent.guardianName || '-'}</td>
                        </tr>
                        <tr>
                          <td className={`${spec.studentRowPad} align-top`}>16.</td>
                          <td className={`${spec.studentRowPad} align-top`}>Alamat Wali Peserta Didik</td>
                          <td className={`${spec.studentRowPad} align-top`}>:</td>
                          <td className={spec.studentRowPad}>{currentStudent.guardianAddress || '-'}</td>
                        </tr>
                        <tr>
                          <td className="py-0.5" />
                          <td className="py-0.5 pl-4">Nomor Telepon Rumah</td>
                          <td className="py-0.5">:</td>
                          <td className="py-0.5 font-mono-num">{currentStudent.guardianPhone || '-'}</td>
                        </tr>
                        <tr>
                          <td className={spec.studentRowPad}>17.</td>
                          <td className={spec.studentRowPad}>Pekerjaan Wali Peserta Didik</td>
                          <td className={spec.studentRowPad}>:</td>
                          <td className={spec.studentRowPad}>{currentStudent.guardianJob || '-'}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div className="pt-4 grid grid-cols-12 items-end gap-4 print-avoid-break">
                    <div className="col-span-5 flex justify-end pr-4">
                      <div className="w-[28mm] h-[36mm] border border-slate-500 bg-slate-100 flex flex-col items-center justify-center text-slate-400">
                        <span className="text-[8pt]">Pas Foto</span>
                        <span className="text-[8pt]">3 × 4 cm</span>
                      </div>
                    </div>
                    <div className="col-span-7 pl-8 text-[9.5pt]">
                      <p>
                        {schoolSettings?.reportCity || 'Pamoyanan'},{' '}
                        {currentStudent.acceptedDate || schoolSettings?.reportDate || '15 Juli 2026'}
                      </p>
                      <p>{schoolSettings?.isPrincipalPlt ? 'Plt. Kepala Sekolah' : 'Kepala Sekolah'}</p>
                      <div className="h-14" />
                      <p className="font-bold underline">{schoolSettings?.principalName || '-'}</p>
                      <p className="font-mono-num text-[9pt]">NIP. {schoolSettings?.principalNip || '-'}</p>
                    </div>
                  </div>
                </article>
              </div>
            )}

            {/* ================= LEMBAR 4: KETERANGAN PINDAH KELUAR ================= */}
            {showPelengkap && (
              <div className="rapor-page-wrapper flex flex-col items-center">
                {renderSheetLabel(4, 'Keterangan Pindah Sekolah (Keluar)')}
                <article className="rapor-sheet bg-white border border-slate-300 shadow-sm flex flex-col space-y-4">
                  <h2 className="text-center text-sm font-bold uppercase tracking-wide">
                    KETERANGAN PINDAH SEKOLAH
                  </h2>

                  <p className="text-[9.5pt]">
                    Nama Peserta Didik &nbsp;&nbsp; : &nbsp;&nbsp;
                    <span className="font-semibold uppercase">{currentStudent.name}</span>
                  </p>

                  <table className="w-full border-collapse border border-black text-[9pt]">
                    <thead>
                      <tr>
                        <th colSpan={4} className="border border-black py-1.5 px-2 text-center font-bold">
                          KELUAR
                        </th>
                      </tr>
                      <tr>
                        <th className="border border-black py-2 px-2 text-center w-24">Tanggal</th>
                        <th className="border border-black py-2 px-2 text-center w-28">
                          Kelas yang ditinggalkan
                        </th>
                        <th className="border border-black py-2 px-2 text-center">
                          Sebab-sebab Keluar atau Atas Permintaan (Tertulis)
                        </th>
                        <th className="border border-black py-2 px-2 text-center w-52">
                          Tanda Tangan Kepala Sekolah, Stempel Sekolah, dan Tanda Tangan Orang Tua/Wali
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {[1, 2, 3].map((rowIdx) => (
                        <tr key={rowIdx}>
                          <td className={`border border-black p-2 align-top ${spec.moveOutRowHeightClass}`} />
                          <td className="border border-black p-2 align-top" />
                          <td className="border border-black p-2 align-top" />
                          <td className="border border-black p-2.5 align-top text-[8.5pt] space-y-2.5">
                            <div>
                              <p>..................................., ................</p>
                              <p>Kepala Sekolah,</p>
                              <div className="h-10" />
                              <p>..................................................</p>
                              <p>NIP.</p>
                            </div>
                            <div className="pt-0.5">
                              <p>Orang Tua/Wali,</p>
                              <div className="h-9" />
                              <p>..................................................</p>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </article>
              </div>
            )}

            {/* ================= LEMBAR 5: KETERANGAN PINDAH MASUK ================= */}
            {showPelengkap && (
              <div className="rapor-page-wrapper flex flex-col items-center">
                {renderSheetLabel(5, 'Keterangan Pindah Sekolah (Masuk)')}
                <article className="rapor-sheet bg-white border border-slate-300 shadow-sm flex flex-col space-y-4">
                  <h2 className="text-center text-sm font-bold uppercase tracking-wide">
                    KETERANGAN PINDAH SEKOLAH
                  </h2>

                  <p className="text-[9.5pt]">
                    Nama Peserta Didik &nbsp;&nbsp; : &nbsp;&nbsp;
                    <span className="font-semibold uppercase">{currentStudent.name}</span>
                  </p>

                  <table className="w-full border-collapse border border-black text-[9pt]">
                    <thead>
                      <tr>
                        <th className="border border-black py-1.5 px-2 text-center w-10">NO</th>
                        <th colSpan={3} className="border border-black py-1.5 px-2 text-center font-bold">
                          MASUK
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {[1, 2, 3].map((blockIdx) => (
                        <tr key={blockIdx}>
                          <td className="border border-black py-2 px-2 align-top text-center font-mono-num">
                            <div className={`${spec.moveInSpacingClass} pt-1`}>
                              <p>1.</p>
                              <p>2.</p>
                              <p>3.</p>
                              <p>4.</p>
                              <p>&nbsp;</p>
                              <p>&nbsp;</p>
                              <p>5.</p>
                            </div>
                          </td>
                          <td className="border border-black py-2 px-3 align-top w-44">
                            <div className={`${spec.moveInSpacingClass} pt-1`}>
                              <p>Nama Siswa</p>
                              <p>Nomor Induk</p>
                              <p>Nama Sekolah</p>
                              <p>Masuk di Sekolah ini:</p>
                              <p className="pl-3">a. Tanggal</p>
                              <p className="pl-3">b. Di Kelas</p>
                              <p>Tahun Pelajaran</p>
                            </div>
                          </td>
                          <td className="border border-black py-2 px-3 align-top">
                            <div className={`${spec.moveInSpacingClass} pt-1`}>
                              <p className="border-b border-black/70 h-4" />
                              <p className="border-b border-black/70 h-4" />
                              <p className="border-b border-black/70 h-4" />
                              <p className="h-4" />
                              <p className="border-b border-black/70 h-4" />
                              <p className="border-b border-black/70 h-4" />
                              <p className="border-b border-black/70 h-4" />
                            </div>
                          </td>
                          <td className="border border-black p-3 align-top w-52 text-[8.5pt]">
                            <p>..................................., ................</p>
                            <p>Kepala Sekolah,</p>
                            <div className={paperSize === 'A4' ? 'h-20' : 'h-24'} />
                            <p>..................................................</p>
                            <p>NIP.</p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </article>
              </div>
            )}

            {/* ================= RAPOR HAL 1..N: LAPORAN HASIL BELAJAR ================= */}
            {showRapor &&
              subjectPages.map((pageItems, pageIdx) => {
                const raporPageNum = pageIdx + 1;
                const sheetNum = pelengkapCount + raporPageNum;
                return (
                  <div key={pageIdx} className="rapor-page-wrapper flex flex-col items-center">
                    {renderSheetLabel(
                      sheetNum,
                      subjectPages.length > 1
                        ? `Laporan Hasil Belajar (Hal ${raporPageNum}/${raporFinalPageNum})`
                        : `Laporan Hasil Belajar (Hal 1/${raporFinalPageNum})`
                    )}
                    <article className="rapor-sheet bg-white border border-slate-300 shadow-sm flex flex-col justify-between">
                      <div>
                        {renderRaporMetadataHeader()}

                        <div className="w-full border-t-[1.5px] border-black mt-1 mb-4" />

                        <h2 className="text-center text-sm font-bold uppercase tracking-wide mb-3.5">
                          {pageIdx === 0 ? 'LAPORAN HASIL BELAJAR' : 'LAPORAN HASIL BELAJAR (LANJUTAN)'}
                        </h2>

                        <table className="w-full border-collapse border border-black text-[9pt]">
                          <thead>
                            <tr className="bg-slate-100">
                              <th className="border border-black py-2 px-2 text-center w-10">No</th>
                              <th className="border border-black py-2 px-2.5 text-left w-44">Mata Pelajaran</th>
                              <th className="border border-black py-2 px-2 text-center w-20">Nilai Akhir</th>
                              <th className="border border-black py-2 px-3 text-left">Capaian Kompetensi</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pageItems.map((item, itemIdx) =>
                              item.kind === 'group' ? (
                                <tr key={`grp_${itemIdx}_${item.title}`}>
                                  <td colSpan={4} className="border border-black py-1.5 px-2.5 font-bold bg-slate-50">
                                    {item.title}
                                  </td>
                                </tr>
                              ) : (
                                <tr key={item.subject.id} className="print-avoid-break">
                                  <td className="border border-black py-2 px-2 text-center font-mono-num align-middle">
                                    {item.num}
                                  </td>
                                  <td className="border border-black py-2 px-2.5 align-middle">{item.subject.name}</td>
                                  <td className="border border-black py-2 px-2 text-center font-mono-num font-semibold align-middle">
                                    {item.grade ? item.grade.finalScore : '-'}
                                  </td>
                                  <td className="border border-black py-2 px-3 text-[8.5pt] leading-snug whitespace-pre-line align-top">
                                    {item.grade?.competencyDescription || 'Nilai belum diinput oleh guru pengampu.'}
                                  </td>
                                </tr>
                              )
                            )}
                          </tbody>
                        </table>
                      </div>

                      {renderPageFooter(raporPageNum)}
                    </article>
                  </div>
                );
              })}

            {/* ================= RAPOR HAL PENUTUP: KOKURIKULER, EKSKUL, ABSENSI, TTD ================= */}
            {showRapor && (
              <div className="rapor-page-wrapper flex flex-col items-center">
                {renderSheetLabel(
                  pelengkapCount + raporFinalPageNum,
                  `Kokurikuler, Ekskul & Pengesahan (Hal ${raporFinalPageNum}/${raporFinalPageNum})`
                )}
                <article className="rapor-sheet bg-white border border-slate-300 shadow-sm flex flex-col justify-between">
                  <div>
                    {renderRaporMetadataHeader()}

                    <div className="w-full border-t-[1.5px] border-black mt-1 mb-4" />

                    <div className={spec.closingGap}>
                      {/* Kokurikuler Box */}
                      <table className="w-full border-collapse border border-black text-[9pt] print-avoid-break">
                        <thead>
                          <tr className="bg-slate-100">
                            <th className={`border border-black ${spec.closingHeadPad} px-3 text-center font-bold`}>
                              Kokurikuler
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td className={`border border-black ${spec.kokurikulerCellPad} whitespace-pre-line align-top`}>
                              <div className={spec.kokurikulerMinHeight}>{kokurikulerText}</div>
                            </td>
                          </tr>
                        </tbody>
                      </table>

                      {/* Ekstrakurikuler */}
                      <table className="w-full border-collapse border border-black text-[9pt] print-avoid-break">
                        <thead>
                          <tr className="bg-slate-100">
                            <th className={`border border-black ${spec.closingHeadPad} px-2 text-center w-10`}>No</th>
                            <th className={`border border-black ${spec.closingHeadPad} px-3 text-left w-44`}>Ekstrakurikuler</th>
                            <th className={`border border-black ${spec.closingHeadPad} px-3 text-left`}>Keterangan</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(studentReport?.extracurriculars || []).length === 0 ? (
                            <tr>
                              <td className={`border border-black ${spec.ekskulRowPad} px-2 text-center`}>1</td>
                              <td className={`border border-black ${spec.ekskulRowPad} px-3`}>-</td>
                              <td className={`border border-black ${spec.ekskulRowPad} px-3`}>-</td>
                            </tr>
                          ) : (
                            studentReport?.extracurriculars.map((ex, i) => (
                              <tr key={i}>
                                <td className={`border border-black ${spec.ekskulRowPad} px-2 text-center font-mono-num`}>{i + 1}</td>
                                <td className={`border border-black ${spec.ekskulRowPad} px-3`}>{ex.name}</td>
                                <td className={`border border-black ${spec.ekskulRowPad} px-3`}>
                                  {ex.description || `Ananda ${ex.predicate.toLowerCase()} dalam mengikuti kegiatan ${ex.name}.`}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>

                      {/* Ketidakhadiran & Catatan Wali Kelas */}
                      <div className="grid grid-cols-12 gap-4 print-avoid-break">
                        <div className="col-span-5">
                          <table className="w-full border-collapse border border-black text-[9pt]">
                            <thead>
                              <tr className="bg-slate-100">
                                <th colSpan={3} className={`border border-black ${spec.closingHeadPad} px-2.5 text-center font-bold`}>
                                  Ketidakhadiran
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              <tr>
                                <td className={`border border-black ${spec.absenceRowPad} px-2.5`}>Sakit</td>
                                <td className={`border border-black ${spec.absenceRowPad} px-1 text-center w-4`}>:</td>
                                <td className={`border border-black ${spec.absenceRowPad} px-2.5 font-mono-num`}>
                                  {studentReport?.sickDays ?? 0} hari
                                </td>
                              </tr>
                              <tr>
                                <td className={`border border-black ${spec.absenceRowPad} px-2.5`}>Izin</td>
                                <td className={`border border-black ${spec.absenceRowPad} px-1 text-center`}>:</td>
                                <td className={`border border-black ${spec.absenceRowPad} px-2.5 font-mono-num`}>
                                  {studentReport?.permissionDays ?? 0} hari
                                </td>
                              </tr>
                              <tr>
                                <td className={`border border-black ${spec.absenceRowPad} px-2.5`}>Tanpa Keterangan</td>
                                <td className={`border border-black ${spec.absenceRowPad} px-1 text-center`}>:</td>
                                <td className={`border border-black ${spec.absenceRowPad} px-2.5 font-mono-num`}>
                                  {studentReport?.absentDays ?? 0} hari
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>

                        <div className="col-span-7">
                          <table className="w-full h-full border-collapse border border-black text-[9pt]">
                            <thead>
                              <tr className="bg-slate-100">
                                <th className={`border border-black ${spec.closingHeadPad} px-2.5 text-center font-bold`}>
                                  Catatan Wali Kelas
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              <tr>
                                <td className="border border-black p-2.5 align-top">
                                  <div className={spec.noteMinHeight}>
                                    {studentReport?.homeroomNote ||
                                      'Hasil belajar ananda sudah baik. Pertahankan semangat belajar dan tingkatkan ketekunan di sekolah maupun di rumah.'}
                                  </div>
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Tanggapan Orang Tua/Wali Murid */}
                      <table className="w-full border-collapse border border-black text-[9pt] print-avoid-break">
                        <thead>
                          <tr className="bg-slate-100">
                            <th className={`border border-black ${spec.closingHeadPad} px-3 text-center font-bold`}>
                              Tanggapan Orang Tua/Wali Murid
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td className={`border border-black ${spec.parentBoxHeight} p-2`} />
                          </tr>
                        </tbody>
                      </table>

                      {/* Keputusan Naik/Tinggal Kelas (Khusus Semester 2) */}
                      {semester === '2' && (
                        <div className={`border border-black ${spec.decisionPad} print-avoid-break`}>
                          <strong>Keputusan:</strong> Berdasarkan pencapaian seluruh kompetensi pada semester ganjil dan genap, peserta didik ditetapkan:{' '}
                          <strong>
                            {studentReport?.promotionStatus || 'Naik Kelas'}
                            {studentReport?.nextGradeLabel ? ` (${studentReport.nextGradeLabel})` : ''}
                          </strong>
                          .
                        </div>
                      )}

                      {/* Tanda Tangan: Kiri Orang Tua, Tengah Kepala Sekolah, Kanan Wali Kelas */}
                      <div className={`grid grid-cols-3 gap-4 ${spec.signaturePt} text-[9.5pt] print-avoid-break`}>
                        <div className="text-center">
                          <p className="mt-4">Orang Tua Murid</p>
                          <div className={spec.signatureHeight} />
                          <p>......................................</p>
                        </div>

                        <div className="text-center">
                          <p className="mt-4">
                            {schoolSettings?.isPrincipalPlt ? 'Plt. Kepala Sekolah' : 'Kepala Sekolah'}
                          </p>
                          <div className={spec.signatureHeight} />
                          <p className="font-bold underline">
                            {schoolSettings?.principalName || 'Kepala Sekolah'}
                          </p>
                          <p className="font-mono-num text-[8.5pt]">
                            NIP. {schoolSettings?.principalNip || '-'}
                          </p>
                        </div>

                        <div className="text-center">
                          <p>
                            {schoolSettings?.reportCity || 'Pamoyanan'},{' '}
                            {schoolSettings?.reportDate || '23 Desember 2026'}
                          </p>
                          <p>Wali Kelas</p>
                          <div className={spec.signatureHeight} />
                          <p className="font-bold underline">
                            {currentClass?.waliKelasName || userProfile?.displayName}
                          </p>
                          <p className="font-mono-num text-[8.5pt]">
                            NIP. {currentClass?.waliKelasNip || userProfile?.nip || '-'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {renderPageFooter(raporFinalPageNum)}
                </article>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
