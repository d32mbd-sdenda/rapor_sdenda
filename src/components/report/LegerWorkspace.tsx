import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, Printer } from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { useAuth } from '../../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { filterSubjectsForClass } from '../../lib/kompetensi';
import { buildLegerRows, exportLegerXlsx } from '../../lib/legerXlsx';
import {
  KokurikulerAssessment,
  SchoolClass,
  Student,
  StudentGrade,
  StudentReport,
  Subject,
} from '../../types/erapor';

export function LegerWorkspace() {
  const { userProfile, schoolSettings, authReady } = useAuth();
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [grades, setGrades] = useState<StudentGrade[]>([]);
  const [reports, setReports] = useState<StudentReport[]>([]);
  const [kokurikulerAssessments, setKokurikulerAssessments] = useState<KokurikulerAssessment[]>([]);
  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>('A4');
  const [exporting, setExporting] = useState(false);

  const academicYear = schoolSettings?.academicYear || '2026/2027';
  const semester = schoolSettings?.semester || '1';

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

    const unsubKok = onSnapshot(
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
      unsubKok();
    };
  }, [authReady, userProfile, selectedClassId, academicYear, semester]);

  const currentClass = classes.find((c) => c.id === selectedClassId);

  const classSubjects = useMemo(
    () => filterSubjectsForClass(subjects, currentClass),
    [subjects, currentClass]
  );

  const legerRows = useMemo(
    () => buildLegerRows(students, classSubjects, grades, reports, kokurikulerAssessments),
    [students, classSubjects, grades, reports, kokurikulerAssessments]
  );

  const classStats = useMemo(() => {
    const validAvgs = legerRows.filter((r) => r.averageScore > 0).map((r) => r.averageScore);
    const classAvg =
      validAvgs.length > 0
        ? (validAvgs.reduce((acc, v) => acc + v, 0) / validAvgs.length).toFixed(1)
        : '0.0';
    const highestAvg = validAvgs.length > 0 ? Math.max(...validAvgs).toFixed(1) : '0.0';

    const subjectAverages: Record<string, string> = {};
    classSubjects.forEach((s) => {
      const vals = legerRows
        .map((r) => r.scoresBySubject[s.id])
        .filter((v): v is number => typeof v === 'number');
      subjectAverages[s.id] =
        vals.length > 0 ? (vals.reduce((acc, v) => acc + v, 0) / vals.length).toFixed(1) : '-';
    });

    return { classAvg, highestAvg, subjectAverages };
  }, [legerRows, classSubjects]);

  const handleDownloadXlsx = async () => {
    if (!currentClass || legerRows.length === 0) return;
    setExporting(true);
    try {
      await exportLegerXlsx({
        schoolSettings,
        schoolClass: currentClass,
        academicYear,
        semester,
        subjects: classSubjects,
        rows: legerRows,
      });
    } finally {
      setExporting(false);
    }
  };

  const landscapeCss =
    paperSize === 'A4'
      ? '@page { size: 297mm 210mm; margin: 10mm 12mm; }'
      : '@page { size: 330mm 215mm; margin: 10mm 12mm; }';

  return (
    <div className="space-y-5">
      <style>{landscapeCss}</style>

      {/* Toolbar */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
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

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['A4', 'F4'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setPaperSize(sz)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  paperSize === sz ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Lanskap {sz}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-600 font-mono-num">
            {legerRows.length} siswa · Rata-rata Kelas: <strong className="text-slate-900">{classStats.classAvg}</strong> · Tertinggi: <strong className="text-emerald-700">{classStats.highestAvg}</strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadXlsx}
            disabled={exporting || legerRows.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {exporting ? 'Menyiapkan XLSX...' : 'Unduh Leger (.xlsx Lanskap)'}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            disabled={legerRows.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            Cetak Lanskap
          </button>
        </div>
      </div>

      {/* Printable & Previewable Matrix */}
      <div className="print-only-container bg-white border border-slate-200 rounded-xl p-6 overflow-x-auto">
        <div className="text-center mb-4">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-900">
            LEGER NILAI HASIL BELAJAR PESERTA DIDIK
          </h2>
          <p className="text-xs font-semibold text-slate-700 mt-0.5">
            {schoolSettings?.schoolName || 'SEKOLAH DASAR'} · Kelas {currentClass?.name || '-'} (Fase {currentClass?.fase || '-'}) · Semester {semester === '1' ? '1 (Ganjil)' : '2 (Genap)'} · TA {academicYear}
          </p>
        </div>

        {legerRows.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            Belum ada data siswa aktif pada kelas ini.
          </div>
        ) : (
          <table className="w-full border-collapse border border-slate-800 text-[10.5px]">
            <thead>
              <tr className="bg-slate-800 text-white">
                <th rowSpan={2} className="border border-slate-600 py-2 px-1.5 text-center w-8">No</th>
                <th rowSpan={2} className="border border-slate-600 py-2 px-2 text-center">NIS</th>
                <th rowSpan={2} className="border border-slate-600 py-2 px-2.5 text-left min-w-[160px]">
                  Nama Peserta Didik
                </th>
                <th rowSpan={2} className="border border-slate-600 py-2 px-1.5 text-center w-8">L/P</th>
                <th colSpan={classSubjects.length} className="border border-slate-600 py-1.5 px-2 text-center">
                  Nilai Akhir Mata Pelajaran
                </th>
                <th colSpan={3} className="border border-slate-600 py-1.5 px-2 text-center">
                  Rekap
                </th>
                <th colSpan={3} className="border border-slate-600 py-1.5 px-2 text-center">
                  Absensi
                </th>
                <th rowSpan={2} className="border border-slate-600 py-2 px-2 text-center">
                  Kokurikuler
                </th>
                <th rowSpan={2} className="border border-slate-600 py-2 px-2 text-left min-w-[130px]">
                  Ekstrakurikuler
                </th>
              </tr>
              <tr className="bg-slate-700 text-white">
                {classSubjects.map((s) => (
                  <th
                    key={s.id}
                    title={s.name}
                    className="border border-slate-600 py-1.5 px-1.5 text-center font-mono-num min-w-[42px]"
                  >
                    {s.code}
                  </th>
                ))}
                <th className="border border-slate-600 py-1.5 px-1.5 text-center">Jml</th>
                <th className="border border-slate-600 py-1.5 px-1.5 text-center">Rata2</th>
                <th className="border border-slate-600 py-1.5 px-1.5 text-center">Rank</th>
                <th className="border border-slate-600 py-1.5 px-1.5 text-center">S</th>
                <th className="border border-slate-600 py-1.5 px-1.5 text-center">I</th>
                <th className="border border-slate-600 py-1.5 px-1.5 text-center">A</th>
              </tr>
            </thead>
            <tbody>
              {legerRows.map((row, idx) => (
                <tr key={row.student.id} className={idx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                  <td className="border border-slate-300 py-1.5 px-1.5 text-center font-mono-num">
                    {row.no}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-2 text-center font-mono-num">
                    {row.student.nis}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-2.5 font-medium text-slate-900">
                    {row.student.name}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-1.5 text-center">
                    {row.student.gender}
                  </td>
                  {classSubjects.map((s) => {
                    const val = row.scoresBySubject[s.id];
                    return (
                      <td
                        key={s.id}
                        className={`border border-slate-300 py-1.5 px-1.5 text-center font-mono-num ${
                          typeof val === 'number' && val < 70 ? 'text-red-700 font-semibold' : ''
                        }`}
                      >
                        {val === null ? '-' : val}
                      </td>
                    );
                  })}
                  <td className="border border-slate-300 py-1.5 px-1.5 text-center font-mono-num font-semibold">
                    {row.totalScore > 0 ? row.totalScore : '-'}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-1.5 text-center font-mono-num font-bold text-sky-800">
                    {row.averageScore > 0 ? row.averageScore.toFixed(1) : '-'}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-1.5 text-center font-mono-num font-semibold">
                    {row.rank > 0 ? row.rank : '-'}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-1.5 text-center font-mono-num">
                    {row.sickDays}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-1.5 text-center font-mono-num">
                    {row.permissionDays}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-1.5 text-center font-mono-num">
                    {row.absentDays}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-2 text-center">
                    {row.kokurikulerPredicate}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-2">{row.ekskulLabel}</td>
                </tr>
              ))}
              <tr className="bg-slate-200 font-bold text-slate-900">
                <td colSpan={4} className="border border-slate-400 py-2 px-3 text-right">
                  Rata-Rata Nilai Kelas
                </td>
                {classSubjects.map((s) => (
                  <td key={s.id} className="border border-slate-400 py-2 px-1.5 text-center font-mono-num">
                    {classStats.subjectAverages[s.id]}
                  </td>
                ))}
                <td className="border border-slate-400 py-2 px-1.5 text-center">-</td>
                <td className="border border-slate-400 py-2 px-1.5 text-center font-mono-num">
                  {classStats.classAvg}
                </td>
                <td colSpan={6} className="border border-slate-400 py-2 px-2" />
              </tr>
            </tbody>
          </table>
        )}

        <div className="mt-6 grid grid-cols-2 gap-8 text-[10.5px] print-avoid-break">
          <div>
            <p>Mengetahui,</p>
            <p>{schoolSettings?.isPrincipalPlt ? 'Plt. Kepala Sekolah' : 'Kepala Sekolah'}</p>
            <div className="h-14" />
            <p className="font-bold underline">{schoolSettings?.principalName || '-'}</p>
            <p className="font-mono-num">NIP. {schoolSettings?.principalNip || '-'}</p>
          </div>
          <div className="text-right">
            <p>
              {schoolSettings?.reportCity || 'Pamoyanan'}, {schoolSettings?.reportDate || ''}
            </p>
            <p>Wali Kelas {currentClass?.name || '-'}</p>
            <div className="h-14" />
            <p className="font-bold underline">{currentClass?.waliKelasName || userProfile?.displayName || '-'}</p>
            <p className="font-mono-num">NIP. {currentClass?.waliKelasNip || userProfile?.nip || '-'}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
