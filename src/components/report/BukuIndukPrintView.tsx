import React, { useEffect, useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import {
  collection,
  doc,
  limit,
  query,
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
import { isSubjectApplicableForGrade } from '../../lib/kompetensi';
import {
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

export function BukuIndukPrintView() {
  const { userProfile, schoolSettings, authReady } = useAuth();
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');

  const [grades, setGrades] = useState<StudentGrade[]>([]);
  const [reports, setReports] = useState<StudentReport[]>([]);
  const [kokAssessments, setKokAssessments] = useState<KokurikulerAssessment[]>([]);

  const [viewMode, setViewMode] = useState<'individual' | 'register'>('individual');
  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>('A4');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady || !userProfile?.uid) return;
    let isMounted = true;

    const loadRefs = async () => {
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

        const subjectSnap = await getDocsWithCacheFallback(
          query(collection(db, 'subjects'), where('order', '>=', 0), limit(100)),
          { allowEmptyCache: true }
        );
        if (!isMounted) return;
        const subjectList = subjectSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Subject, 'id'>),
        }));
        subjectList.sort((a, b) => a.order - b.order);
        setSubjects(subjectList);
      } catch (err) {
        if (isMounted) {
          setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'classes', 'Memuat kelas & mapel'));
        }
      }
    };

    void loadRefs();
    return () => {
      isMounted = false;
    };
  }, [authReady, userProfile?.uid, userProfile?.role, userProfile?.assignedClassId]);

  useEffect(() => {
    if (!authReady || !userProfile?.uid || !selectedClassId) return;
    let isMounted = true;

    const loadStudents = async () => {
      try {
        const snap = await getDocsWithCacheFallback(
          query(collection(db, 'students'), where('classId', '==', selectedClassId), limit(150)),
          { allowEmptyCache: true }
        );
        if (!isMounted) return;
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }))
          .filter((s) => s.isActive);
        list.sort((a, b) => a.nis.localeCompare(b.nis) || a.name.localeCompare(b.name));
        setStudents(list);
        setSelectedStudentId((prev) =>
          list.length > 0 ? (list.some((s) => s.id === prev) ? prev : list[0].id) : ''
        );
      } catch (err) {
        if (isMounted) {
          setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'students', 'Memuat daftar siswa'));
        }
      }
    };

    void loadStudents();
    return () => {
      isMounted = false;
    };
  }, [authReady, userProfile?.uid, selectedClassId]);

  useEffect(() => {
    if (!authReady || !userProfile?.uid || !selectedClassId) return;
    let isMounted = true;
    setErrorMsg(null);

    // Admin can fetch full historical records across classes for an individual student,
    // while Wali Kelas scopes queries strictly to assigned classId to match security rules.
    const isAdminIndividual = userProfile.role === 'admin' && viewMode === 'individual' && selectedStudentId;

    const gradesQuery = isAdminIndividual
      ? query(collection(db, 'grades'), where('studentId', '==', selectedStudentId), limit(400))
      : query(collection(db, 'grades'), where('classId', '==', selectedClassId), limit(500));

    const reportsQuery = isAdminIndividual
      ? query(collection(db, 'studentReports'), where('studentId', '==', selectedStudentId), limit(60))
      : query(collection(db, 'studentReports'), where('classId', '==', selectedClassId), limit(150));

    const kokQuery = isAdminIndividual
      ? query(collection(db, 'kokurikulerAssessments'), where('studentId', '==', selectedStudentId), limit(60))
      : query(collection(db, 'kokurikulerAssessments'), where('classId', '==', selectedClassId), limit(150));

    const loadRecords = async () => {
      try {
        const [gradeSnap, reportSnap, kokSnap] = await Promise.all([
          getDocsWithCacheFallback(gradesQuery, { allowEmptyCache: true }),
          getDocsWithCacheFallback(reportsQuery, { allowEmptyCache: true }),
          getDocsWithCacheFallback(kokQuery, { allowEmptyCache: true }),
        ]);
        if (!isMounted) return;
        setGrades(gradeSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudentGrade, 'id'>) })));
        setReports(reportSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudentReport, 'id'>) })));
        setKokAssessments(
          kokSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<KokurikulerAssessment, 'id'>) }))
        );
      } catch (err) {
        if (isMounted) {
          setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'grades', 'Memuat data buku induk'));
        }
      }
    };

    void loadRecords();
    return () => {
      isMounted = false;
    };
  }, [authReady, userProfile?.uid, userProfile?.role, selectedClassId, selectedStudentId, viewMode]);

  const currentClass = classes.find((c) => c.id === selectedClassId);
  const currentStudent = students.find((s) => s.id === selectedStudentId);

  const displaySubjects = useMemo(() => {
    const recordedSubjectIds = new Set(
      grades.filter((g) => g.studentId === selectedStudentId).map((g) => g.subjectId)
    );
    return subjects.filter(
      (subj) =>
        recordedSubjectIds.has(subj.id) ||
        isSubjectApplicableForGrade(subj, currentClass?.gradeLevel)
    );
  }, [subjects, grades, selectedStudentId, currentClass?.gradeLevel]);

  // Build period columns (AcademicYear + Semester pairs recorded for the student)
  const recordedPeriods = useMemo(() => {
    const periodKeys = new Set<string>();
    const activePeriodKey = `${schoolSettings?.academicYear || '2026/2027'}__${schoolSettings?.semester || '1'}`;
    periodKeys.add(activePeriodKey);

    grades
      .filter((g) => g.studentId === selectedStudentId)
      .forEach((g) => periodKeys.add(`${g.academicYear}__${g.semester}`));
    reports
      .filter((r) => r.studentId === selectedStudentId)
      .forEach((r) => periodKeys.add(`${r.academicYear}__${r.semester}`));

    return Array.from(periodKeys)
      .sort()
      .map((key) => {
        const [academicYear, semester] = key.split('__');
        return { key, academicYear, semester };
      });
  }, [grades, reports, selectedStudentId, schoolSettings]);

  const pageCss =
    viewMode === 'register'
      ? paperSize === 'A4'
        ? '@page { size: 297mm 210mm; margin: 8mm 10mm; }'
        : '@page { size: 330mm 215mm; margin: 8mm 10mm; }'
      : paperSize === 'A4'
      ? '@page { size: 210mm 297mm; margin: 8mm 10mm; }'
      : '@page { size: 215mm 330mm; margin: 8mm 10mm; }';

  const fullStudentAddr = currentStudent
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

  return (
    <div className="space-y-5">
      <style>{pageCss}</style>

      {/* Controls */}
      {errorMsg && (
        <div className="no-print p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="font-semibold underline shrink-0">
            Tutup
          </button>
        </div>
      )}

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

          {viewMode === 'individual' && (
            <select
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white min-w-[210px]"
              aria-label="Pilih peserta didik"
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nis} — {s.name}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'individual', label: 'Lembar Induk Per Siswa' },
              { id: 'register', label: 'Buku Register Induk (Lanskap)' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id as typeof viewMode)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  viewMode === m.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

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
                {sz}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          disabled={students.length === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Printer className="w-4 h-4" />
          Cetak Buku Induk ({paperSize})
        </button>
      </div>

      {/* MODE 1: LEMBAR BUKU INDUK INDIVIDUAL */}
      {viewMode === 'individual' && (
        !currentStudent ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Pilih peserta didik untuk mencetak Lembar Buku Induk.
          </div>
        ) : (
          <div
            className={`print-only-container bg-white border border-slate-200 rounded-xl shadow-xs mx-auto p-8 sm:p-10 text-black text-[9.5pt] leading-snug ${
              paperSize === 'A4' ? 'max-w-[210mm]' : 'max-w-[215mm]'
            }`}
          >
            <div className="text-center border-b-2 border-black pb-2.5 mb-4">
              <h2 className="text-sm font-bold uppercase tracking-wide">
                BUKU INDUK REGISTER PESERTA DIDIK SEKOLAH DASAR
              </h2>
              <p className="text-xs font-semibold uppercase mt-0.5">
                {schoolSettings?.schoolName || 'SEKOLAH DASAR'} · NPSN {schoolSettings?.npsn || '-'}
              </p>
              <p className="text-[8.5pt] text-slate-700">
                {schoolSettings?.address || '-'}, {schoolSettings?.village || ''}, {schoolSettings?.district || ''}, {schoolSettings?.city || ''}
              </p>
            </div>

            <div className="flex items-start justify-between gap-4 mb-4">
              <div className="space-y-1 text-[9.5pt]">
                <p>
                  <strong>Nomor Induk Siswa (NIS):</strong>{' '}
                  <span className="font-mono-num">{currentStudent.nis}</span>
                </p>
                <p>
                  <strong>NISN:</strong>{' '}
                  <span className="font-mono-num">{currentStudent.nisn || '-'}</span>
                </p>
                <p>
                  <strong>Kelas / Fase Saat Ini:</strong> Kelas {currentClass?.name || currentStudent.className} / Fase {currentStudent.fase}
                </p>
              </div>
              <div className="w-[24mm] h-[32mm] border border-black flex flex-col items-center justify-center text-[7.5pt] text-slate-500 shrink-0">
                <span>Pas Foto</span>
                <span>3 × 4</span>
              </div>
            </div>

            {/* A. Biodata Pribadi & Orang Tua */}
            <p className="text-[9.5pt] font-bold uppercase bg-slate-100 border border-black px-2.5 py-1">
              A. Keterangan Pribadi, Orang Tua / Wali & Perkembangan Masuk Sekolah
            </p>
            <table className="rapor-identity-table w-full border-collapse border border-black text-[9pt] mb-4 print:mb-2">
              <tbody>
                {[
                  ['1. Nama Lengkap Peserta Didik', currentStudent.name.toUpperCase()],
                  ['2. Nama Panggilan', currentStudent.nickname || '-'],
                  ['3. Jenis Kelamin', currentStudent.gender === 'L' ? 'Laki-Laki' : 'Perempuan'],
                  [
                    '4. Tempat, Tanggal Lahir',
                    `${currentStudent.birthPlace || '-'}, ${formatIndoDate(currentStudent.birthDate)}`,
                  ],
                  ['5. Agama', currentStudent.religion || '-'],
                  [
                    '6. Status / Anak Ke',
                    `${currentStudent.familyStatus || '-'} (Anak ke-${currentStudent.childOrder ?? '-'})`,
                  ],
                  ['7. Alamat Peserta Didik', fullStudentAddr],
                  ['8. Sekolah Asal (TK/RA/KB)', currentStudent.previousSchool || '-'],
                  [
                    '9. Diterima di Sekolah Ini',
                    `Di Kelas ${currentStudent.acceptedClass || currentStudent.className} · Pada Tanggal ${currentStudent.acceptedDate || '-'}`,
                  ],
                  [
                    '10. Nama Ayah / Pekerjaan',
                    `${currentStudent.fatherName || currentStudent.parentName || '-'} (${currentStudent.fatherJob || '-'})`,
                  ],
                  [
                    '11. Nama Ibu / Pekerjaan',
                    `${currentStudent.motherName || '-'} (${currentStudent.motherJob || '-'})`,
                  ],
                  [
                    '12. Alamat & Telepon Orang Tua',
                    `${
                      currentStudent.parentAddressSameAsStudent !== false
                        ? fullStudentAddr
                        : currentStudent.parentAddress || '-'
                    } · Telp: ${currentStudent.phone || '-'}`,
                  ],
                  [
                    '13. Nama Wali / Pekerjaan / Telp',
                    `${currentStudent.guardianName || '-'} (${currentStudent.guardianJob || '-'}) · ${currentStudent.guardianPhone || '-'}`,
                  ],
                ].map(([label, value]) => (
                  <tr key={label}>
                    <td className="border border-black py-1 px-2.5 w-60 font-medium">{label}</td>
                    <td className="border border-black py-1 px-2.5">{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* B. Rekap Nilai Historis */}
            <p className="text-[9.5pt] font-bold uppercase bg-slate-100 border border-black px-2.5 py-1">
              B. Rekapitulasi Capaian Hasil Belajar Intrakurikuler, Kokurikuler & Kehadiran
            </p>
            <table className="rapor-grades-table w-full border-collapse border border-black text-[8.5pt] mb-5 print:mb-3">
              <thead>
                <tr className="bg-slate-50">
                  <th className="border border-black py-1.5 px-2 text-center w-8">No</th>
                  <th className="border border-black py-1.5 px-2.5 text-left">Mata Pelajaran</th>
                  {recordedPeriods.map((p) => (
                    <th key={p.key} className="border border-black py-1.5 px-2 text-center font-mono-num">
                      TA {p.academicYear}
                      <div className="text-[7.5pt] font-normal">Sem {p.semester}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {displaySubjects.map((subj, idx) => (
                  <tr key={subj.id}>
                    <td className="border border-black py-1 px-2 text-center font-mono-num">{idx + 1}</td>
                    <td className="border border-black py-1 px-2.5">{subj.name}</td>
                    {recordedPeriods.map((p) => {
                      const g = grades.find(
                        (item) =>
                          item.studentId === currentStudent.id &&
                          item.subjectId === subj.id &&
                          item.academicYear === p.academicYear &&
                          item.semester === p.semester
                      );
                      return (
                        <td
                          key={p.key}
                          className="border border-black py-1 px-2 text-center font-mono-num font-semibold"
                        >
                          {g ? g.finalScore : '-'}
                        </td>
                      );
                    })}
                  </tr>
                ))}

                <tr className="bg-slate-50 font-semibold">
                  <td colSpan={2} className="border border-black py-1 px-2.5">
                    Rata-Rata Nilai Intrakurikuler
                  </td>
                  {recordedPeriods.map((p) => {
                    const periodGrades = grades.filter(
                      (item) =>
                        item.studentId === currentStudent.id &&
                        item.academicYear === p.academicYear &&
                        item.semester === p.semester
                    );
                    const avg =
                      periodGrades.length > 0
                        ? (
                            periodGrades.reduce((acc, g) => acc + g.finalScore, 0) / periodGrades.length
                          ).toFixed(1)
                        : '-';
                    return (
                      <td key={p.key} className="border border-black py-1 px-2 text-center font-mono-num">
                        {avg}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td colSpan={2} className="border border-black py-1 px-2.5 font-medium">
                    Capaian Kokurikuler
                  </td>
                  {recordedPeriods.map((p) => {
                    const kok = kokAssessments.find(
                      (item) =>
                        item.studentId === currentStudent.id &&
                        item.academicYear === p.academicYear &&
                        item.semester === p.semester
                    );
                    return (
                      <td key={p.key} className="border border-black py-1 px-2 text-center">
                        {kok ? kok.overallPredicate : '-'}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td colSpan={2} className="border border-black py-1 px-2.5 font-medium">
                    Ketidakhadiran (S / I / A)
                  </td>
                  {recordedPeriods.map((p) => {
                    const rep = reports.find(
                      (item) =>
                        item.studentId === currentStudent.id &&
                        item.academicYear === p.academicYear &&
                        item.semester === p.semester
                    );
                    return (
                      <td key={p.key} className="border border-black py-1 px-2 text-center font-mono-num">
                        {rep ? `${rep.sickDays} / ${rep.permissionDays} / ${rep.absentDays}` : '0 / 0 / 0'}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td colSpan={2} className="border border-black py-1 px-2.5 font-medium">
                    Keterangan Naik / Tinggal / Lulus
                  </td>
                  {recordedPeriods.map((p) => {
                    const rep = reports.find(
                      (item) =>
                        item.studentId === currentStudent.id &&
                        item.academicYear === p.academicYear &&
                        item.semester === p.semester
                    );
                    return (
                      <td key={p.key} className="border border-black py-1 px-2 text-center">
                        {p.semester === '2' ? rep?.promotionStatus || 'Naik Kelas' : 'Berjalan'}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>

            <div className="flex justify-end pt-2 print-signature-block print-avoid-break text-[9pt]">
              <div className="text-center w-64">
                <p>
                  {schoolSettings?.reportCity || 'Pamoyanan'}, {schoolSettings?.reportDate || ''}
                </p>
                <p>{schoolSettings?.isPrincipalPlt ? 'Plt. Kepala Sekolah' : 'Kepala Sekolah'}</p>
                <div className="h-14" />
                <p className="font-bold underline">{schoolSettings?.principalName || '-'}</p>
                <p className="font-mono-num">NIP. {schoolSettings?.principalNip || '-'}</p>
              </div>
            </div>
          </div>
        )
      )}

      {/* MODE 2: REGISTER BUKU INDUK KOLEKTIF (LANSKAP) */}
      {viewMode === 'register' && (
        <div className="print-only-container bg-white border border-slate-200 rounded-xl p-6 overflow-x-auto text-black">
          <div className="text-center mb-4">
            <h2 className="text-sm font-bold uppercase tracking-wide">
              REGISTER BUKU INDUK PESERTA DIDIK
            </h2>
            <p className="text-xs font-semibold mt-0.5">
              {schoolSettings?.schoolName || 'SEKOLAH DASAR'} (NPSN {schoolSettings?.npsn || '-'}) · Kelas {currentClass?.name || '-'} · TA {schoolSettings?.academicYear || '2026/2027'}
            </p>
          </div>

          {students.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Belum ada peserta didik aktif di kelas ini.
            </div>
          ) : (
            <table className="w-full border-collapse border border-black text-[9.5px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-black py-2 px-1.5 text-center w-8">No</th>
                  <th className="border border-black py-2 px-2 text-center">NIS / NISN</th>
                  <th className="border border-black py-2 px-2 text-left">Nama Peserta Didik</th>
                  <th className="border border-black py-2 px-1.5 text-center">L/P</th>
                  <th className="border border-black py-2 px-2 text-left">Tempat, Tgl Lahir</th>
                  <th className="border border-black py-2 px-2 text-center">Agama</th>
                  <th className="border border-black py-2 px-2 text-left">Sekolah Asal & Tgl Masuk</th>
                  <th className="border border-black py-2 px-2 text-left">Nama Ayah / Ibu</th>
                  <th className="border border-black py-2 px-2 text-left">Alamat & No. Telepon</th>
                </tr>
              </thead>
              <tbody>
                {students.map((st, idx) => {
                  const addr = [st.address, st.rtRw ? `RT/RW ${st.rtRw}` : '', st.village, st.district, st.city]
                    .filter(Boolean)
                    .join(', ');
                  return (
                    <tr key={st.id} className="print-avoid-break">
                      <td className="border border-black py-1.5 px-1.5 text-center font-mono-num">{idx + 1}</td>
                      <td className="border border-black py-1.5 px-2 text-center font-mono-num whitespace-nowrap">
                        {st.nis}
                        {st.nisn && <div className="text-[8.5px]">{st.nisn}</div>}
                      </td>
                      <td className="border border-black py-1.5 px-2 font-semibold uppercase">{st.name}</td>
                      <td className="border border-black py-1.5 px-1.5 text-center">{st.gender}</td>
                      <td className="border border-black py-1.5 px-2">
                        {st.birthPlace || '-'}, {formatIndoDate(st.birthDate)}
                      </td>
                      <td className="border border-black py-1.5 px-2 text-center">{st.religion || '-'}</td>
                      <td className="border border-black py-1.5 px-2">
                        <div>{st.previousSchool || '-'}</div>
                        {st.acceptedDate && <div className="text-[8.5px]">{st.acceptedDate}</div>}
                      </td>
                      <td className="border border-black py-1.5 px-2">
                        <div>Ayah: {st.fatherName || st.parentName || '-'}</div>
                        <div>Ibu: {st.motherName || '-'}</div>
                      </td>
                      <td className="border border-black py-1.5 px-2">
                        <div>{addr || '-'}</div>
                        {st.phone && <div className="font-mono-num text-[8.5px]">Telp: {st.phone}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          <div className="mt-6 print:mt-3 flex justify-end text-[9.5px] print-signature-block print-avoid-break">
            <div className="text-center w-64">
              <p>
                {schoolSettings?.reportCity || 'Pamoyanan'}, {schoolSettings?.reportDate || ''}
              </p>
              <p>{schoolSettings?.isPrincipalPlt ? 'Plt. Kepala Sekolah' : 'Kepala Sekolah'}</p>
              <div className="h-14" />
              <p className="font-bold underline">{schoolSettings?.principalName || '-'}</p>
              <p className="font-mono-num">NIP. {schoolSettings?.principalNip || '-'}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
