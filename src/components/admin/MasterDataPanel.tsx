import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Download, Eye, EyeOff, FileSpreadsheet, Plus, RefreshCw, Save, Trash2, Upload } from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_SCHOOL_SETTINGS, useAuth } from '../../contexts/AuthContext';
import { db, handleFirestoreError, OperationType, reportFirestoreActionError } from '../../lib/firebase';
import { syncCurriculumStructureToFirestore } from '../../lib/curriculumSync';
import {
  ALL_GRADE_LEVELS,
  CURRICULUM_VERSION,
  getEffectiveRaporGroup,
  getEffectiveSubjectGradeLevels,
  getFaseFromGradeLevel,
} from '../../lib/kompetensi';
import {
  buildStudentTemplateCsv,
  buildStudentsCsv,
  downloadCsvFile,
  ParsedImportStudent,
  parseStudentsCsv,
} from '../../lib/studentCsv';
import {
  CoverLogoFrame,
  CoverLogoPlacement,
  SchoolClass,
  SemesterType,
  Student,
  Subject,
  SubjectCategory,
  SubjectRaporGroup,
} from '../../types/erapor';
import { CoverLogoEditor } from './CoverLogoEditor';

export function MasterDataPanel() {
  const { userProfile, schoolSettings, authReady, refreshSchoolSettings } = useAuth();
  const [activeTab, setActiveTab] = useState<'school' | 'classes' | 'subjects' | 'students'>('school');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // School settings state
  const [schoolName, setSchoolName] = useState(DEFAULT_SCHOOL_SETTINGS.schoolName);
  const [npsn, setNpsn] = useState(DEFAULT_SCHOOL_SETTINGS.npsn);
  const [nss, setNss] = useState(DEFAULT_SCHOOL_SETTINGS.nss || '');
  const [address, setAddress] = useState(DEFAULT_SCHOOL_SETTINGS.address);
  const [village, setVillage] = useState(DEFAULT_SCHOOL_SETTINGS.village || '');
  const [district, setDistrict] = useState(DEFAULT_SCHOOL_SETTINGS.district || '');
  const [city, setCity] = useState(DEFAULT_SCHOOL_SETTINGS.city || '');
  const [province, setProvince] = useState(DEFAULT_SCHOOL_SETTINGS.province || '');
  const [website, setWebsite] = useState(DEFAULT_SCHOOL_SETTINGS.website || '');
  const [schoolEmail, setSchoolEmail] = useState(DEFAULT_SCHOOL_SETTINGS.email || '');
  const [coverLogoUrl, setCoverLogoUrl] = useState(DEFAULT_SCHOOL_SETTINGS.coverLogoUrl || '');
  const [coverLogoSizeMm, setCoverLogoSizeMm] = useState(DEFAULT_SCHOOL_SETTINGS.coverLogoSizeMm || 44);
  const [coverLogoFrame, setCoverLogoFrame] = useState<CoverLogoFrame>(DEFAULT_SCHOOL_SETTINGS.coverLogoFrame || 'none');
  const [coverTopLogoUrl, setCoverTopLogoUrl] = useState(DEFAULT_SCHOOL_SETTINGS.coverTopLogoUrl || '');
  const [coverTopLogoSizeMm, setCoverTopLogoSizeMm] = useState(DEFAULT_SCHOOL_SETTINGS.coverTopLogoSizeMm || 38);
  const [coverTopLogoFrame, setCoverTopLogoFrame] = useState<CoverLogoFrame>(
    DEFAULT_SCHOOL_SETTINGS.coverTopLogoFrame || 'none'
  );
  const [hideMiddleLogo, setHideMiddleLogo] = useState(Boolean(DEFAULT_SCHOOL_SETTINGS.hideMiddleLogo));
  const [principalName, setPrincipalName] = useState(DEFAULT_SCHOOL_SETTINGS.principalName);
  const [principalNip, setPrincipalNip] = useState(DEFAULT_SCHOOL_SETTINGS.principalNip || '');
  const [isPrincipalPlt, setIsPrincipalPlt] = useState(false);
  const [academicYear, setAcademicYear] = useState(DEFAULT_SCHOOL_SETTINGS.academicYear);
  const [semester, setSemester] = useState<SemesterType>('1');
  const [reportDate, setReportDate] = useState(DEFAULT_SCHOOL_SETTINGS.reportDate || '');
  const [reportCity, setReportCity] = useState(DEFAULT_SCHOOL_SETTINGS.reportCity || '');

  // Master lists
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [students, setStudents] = useState<Student[]>([]);

  // New class form
  const [newClassName, setNewClassName] = useState('');
  const [newClassLevel, setNewClassLevel] = useState(1);
  const [newWaliName, setNewWaliName] = useState('');
  const [newWaliNip, setNewWaliNip] = useState('');

  // New subject form
  const [newSubjCode, setNewSubjCode] = useState('');
  const [newSubjName, setNewSubjName] = useState('');
  const [newSubjCat, setNewSubjCat] = useState<SubjectCategory>('Wajib');
  const [newSubjIsMapel, setNewSubjIsMapel] = useState(false);
  const [newSubjRaporGroup, setNewSubjRaporGroup] = useState<SubjectRaporGroup>('wajib');
  const [newSubjGradeLevels, setNewSubjGradeLevels] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [newSubjShowInRapor, setNewSubjShowInRapor] = useState(true);
  const [syncingCurriculum, setSyncingCurriculum] = useState(false);

  // Complete Student biodata form
  const [studentClassFilter, setStudentClassFilter] = useState('ALL');
  const [showStudentForm, setShowStudentForm] = useState(false);
  const [newNis, setNewNis] = useState('');
  const [newNisn, setNewNisn] = useState('');
  const [newStudentName, setNewStudentName] = useState('');
  const [newNickname, setNewNickname] = useState('');
  const [newBirthPlace, setNewBirthPlace] = useState('');
  const [newBirthDate, setNewBirthDate] = useState('');
  const [newGender, setNewGender] = useState<'L' | 'P'>('L');
  const [newReligion, setNewReligion] = useState('Islam');
  const [newFamilyStatus, setNewFamilyStatus] = useState('Anak Kandung');
  const [newChildOrder, setNewChildOrder] = useState(1);
  const [newStudentClassId, setNewStudentClassId] = useState('');
  const [newAddrStreet, setNewAddrStreet] = useState('');
  const [newRtRw, setNewRtRw] = useState('');
  const [newAddrVillage, setNewAddrVillage] = useState('');
  const [newAddrDistrict, setNewAddrDistrict] = useState('');
  const [newAddrCity, setNewAddrCity] = useState('');
  const [newFatherName, setNewFatherName] = useState('');
  const [newFatherJob, setNewFatherJob] = useState('');
  const [newMotherName, setNewMotherName] = useState('');
  const [newMotherJob, setNewMotherJob] = useState('');
  const [newGuardianName, setNewGuardianName] = useState('');
  const [newGuardianJob, setNewGuardianJob] = useState('');
  const [newGuardianPhone, setNewGuardianPhone] = useState('');
  const [newGuardianAddress, setNewGuardianAddress] = useState('');
  const [newPrevSchool, setNewPrevSchool] = useState('');
  const [newAcceptedDate, setNewAcceptedDate] = useState('');
  const [newAcceptedClass, setNewAcceptedClass] = useState('');
  const [sameParentAddr, setSameParentAddr] = useState(true);
  const [newParentAddr, setNewParentAddr] = useState('');
  const [newPhone, setNewPhone] = useState('');

  // CSV Import Preview
  const [importPreview, setImportPreview] = useState<ParsedImportStudent[]>([]);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (schoolSettings) {
      setSchoolName(schoolSettings.schoolName || '');
      setNpsn(schoolSettings.npsn || '');
      setNss(schoolSettings.nss || '');
      setAddress(schoolSettings.address || '');
      setVillage(schoolSettings.village || '');
      setDistrict(schoolSettings.district || '');
      setCity(schoolSettings.city || '');
      setProvince(schoolSettings.province || '');
      setWebsite(schoolSettings.website || '');
      setSchoolEmail(schoolSettings.email || '');
      setCoverLogoUrl(schoolSettings.coverLogoUrl || '');
      setCoverLogoSizeMm(schoolSettings.coverLogoSizeMm || 44);
      setCoverLogoFrame(schoolSettings.coverLogoFrame || 'none');
      setCoverTopLogoUrl(schoolSettings.coverTopLogoUrl || '');
      setCoverTopLogoSizeMm(schoolSettings.coverTopLogoSizeMm || 38);
      setCoverTopLogoFrame(schoolSettings.coverTopLogoFrame || 'none');
      setHideMiddleLogo(Boolean(schoolSettings.hideMiddleLogo));
      setPrincipalName(schoolSettings.principalName || '');
      setPrincipalNip(schoolSettings.principalNip || '');
      setIsPrincipalPlt(Boolean(schoolSettings.isPrincipalPlt));
      setAcademicYear(schoolSettings.academicYear || '2026/2027');
      setSemester(schoolSettings.semester || '1');
      setReportDate(schoolSettings.reportDate || '');
      setReportCity(schoolSettings.reportCity || '');
    }
  }, [schoolSettings]);

  useEffect(() => {
    if (!authReady || !userProfile?.uid) return;
    if (activeTab === 'school') return;

    const unsubs: Array<() => void> = [];

    if (activeTab === 'classes' || activeTab === 'students') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'classes'), limit(100)),
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }));
            list.sort((a, b) => a.gradeLevel - b.gradeLevel || a.name.localeCompare(b.name));
            setClasses(list);
            if (list.length > 0 && !newStudentClassId) {
              setNewStudentClassId(list[0].id);
            }
          },
          (err) => {
            setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'classes', 'Memuat daftar kelas'));
          }
        )
      );
    }

    if (activeTab === 'subjects') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'subjects'), where('order', '>=', 0), limit(100)),
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) }));
            list.sort((a, b) => a.order - b.order);
            setSubjects(list);
          },
          (err) => {
            setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'subjects', 'Memuat mata pelajaran'));
          }
        )
      );
    }

    if (activeTab === 'students') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'students'), limit(500)),
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }));
            list.sort((a, b) => a.className.localeCompare(b.className) || a.name.localeCompare(b.name));
            setStudents(list);
          },
          (err) => {
            setErrorMsg(reportFirestoreActionError(err, OperationType.LIST, 'students', 'Memuat daftar siswa'));
          }
        )
      );
    }

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [authReady, userProfile?.uid, userProfile?.role, activeTab]);

  const handleSaveSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    setSaving(true);
    setNotice(null);
    try {
      await setDoc(doc(db, 'schoolSettings', 'main'), {
        schoolName: schoolName.trim().slice(0, 120),
        npsn: npsn.trim().slice(0, 20),
        nss: nss.trim().slice(0, 30),
        address: address.trim().slice(0, 250),
        village: village.trim().slice(0, 80),
        district: district.trim().slice(0, 80),
        city: city.trim().slice(0, 80),
        province: province.trim().slice(0, 80),
        website: website.trim().slice(0, 120),
        email: schoolEmail.trim().slice(0, 120),
        coverLogoUrl: coverLogoUrl.slice(0, 200000),
        coverLogoSizeMm: Math.max(16, Math.min(80, Math.round(coverLogoSizeMm))),
        coverLogoFrame,
        coverLogoPlacement: 'center' as CoverLogoPlacement,
        coverTopLogoUrl: coverTopLogoUrl.slice(0, 200000),
        coverTopLogoSizeMm: Math.max(16, Math.min(80, Math.round(coverTopLogoSizeMm))),
        coverTopLogoFrame,
        hideMiddleLogo,
        principalName: principalName.trim().slice(0, 100),
        principalNip: principalNip.trim().slice(0, 30),
        isPrincipalPlt,
        academicYear: academicYear.trim().slice(0, 20),
        semester,
        reportDate: reportDate.trim().slice(0, 40),
        reportCity: reportCity.trim().slice(0, 80),
        isGradesLocked: Boolean(schoolSettings?.isGradesLocked),
        curriculumVersion: schoolSettings?.curriculumVersion || CURRICULUM_VERSION,
        updatedBy: userProfile.uid,
        updatedAt: serverTimestamp(),
      });
      await refreshSchoolSettings(true);
      setNotice('Identitas sekolah, logo cover rapor, dan periode aktif berhasil disimpan.');
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.WRITE, 'schoolSettings/main', 'Menyimpan identitas sekolah'));
    } finally {
      setSaving(false);
    }
  };

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) return;
    setErrorMsg(null);
    const cleanId = `kelas_${newClassName.trim().toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    try {
      await setDoc(doc(db, 'classes', cleanId), {
        name: newClassName.trim().slice(0, 30),
        gradeLevel: Number(newClassLevel),
        fase: getFaseFromGradeLevel(Number(newClassLevel)),
        waliKelasUid: '',
        waliKelasName: newWaliName.trim().slice(0, 100),
        waliKelasNip: newWaliNip.trim().slice(0, 30),
        academicYear,
        updatedAt: serverTimestamp(),
      });
      setNewClassName('');
      setNewWaliName('');
      setNewWaliNip('');
      setNotice(`Kelas ${newClassName} berhasil ditambahkan.`);
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.CREATE, `classes/${cleanId}`, 'Menambahkan kelas'));
    }
  };

  const handleDeleteClass = async (classId: string) => {
    setErrorMsg(null);
    try {
      await deleteDoc(doc(db, 'classes', classId));
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.DELETE, `classes/${classId}`, 'Menghapus kelas'));
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubjCode.trim() || !newSubjName.trim()) return;
    const cleanId = `mapel_${newSubjCode.trim().toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    const sortedGrades = [...newSubjGradeLevels].sort((a, b) => a - b);
    try {
      await setDoc(doc(db, 'subjects', cleanId), {
        code: newSubjCode.trim().toUpperCase().slice(0, 20),
        name: newSubjName.trim().slice(0, 80),
        category: newSubjCat,
        isMapelTeacher: newSubjIsMapel,
        order: subjects.length + 1,
        gradeLevels: sortedGrades.length > 0 ? sortedGrades : [1, 2, 3, 4, 5, 6],
        raporGroup: newSubjRaporGroup,
        showInRapor: newSubjShowInRapor,
        updatedAt: serverTimestamp(),
      });
      setNewSubjCode('');
      setNewSubjName('');
      setNotice(`Mata pelajaran ${newSubjName} berhasil ditambahkan.`);
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.CREATE, `subjects/${cleanId}`, 'Menambahkan mata pelajaran'));
    }
  };

  const handleToggleSubjectGrade = async (subj: Subject, grade: number) => {
    const current = getEffectiveSubjectGradeLevels(subj);
    const next = current.includes(grade)
      ? current.filter((g) => g !== grade)
      : [...current, grade].sort((a, b) => a - b);
    if (next.length === 0) return;
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'subjects', subj.id), {
        gradeLevels: next,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.UPDATE, `subjects/${subj.id}`, 'Mengubah jenjang mata pelajaran'));
    }
  };

  const handleChangeSubjectRaporGroup = async (subj: Subject, group: SubjectRaporGroup) => {
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'subjects', subj.id), {
        raporGroup: group,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.UPDATE, `subjects/${subj.id}`, 'Mengubah kelompok rapor'));
    }
  };

  const handleToggleSubjectRaporVisibility = async (subj: Subject) => {
    const current = subj.showInRapor !== false;
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'subjects', subj.id), {
        showInRapor: !current,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.UPDATE, `subjects/${subj.id}`, 'Mengubah tampilan rapor'));
    }
  };

  const handleSyncStandardCurriculum = async () => {
    if (!userProfile) return;
    setSyncingCurriculum(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await syncCurriculumStructureToFirestore({
        uid: userProfile.uid,
        defaultSchoolSettings: DEFAULT_SCHOOL_SETTINGS,
        forceResetDefaultNames: true,
      });
      setNotice(
        'Struktur muatan mata pelajaran Kurikulum Merdeka (Kelas 1–2, 3–4 + IPAS & B. Inggris, 5–6 + Koding & KA, serta Basa Sunda Mulok Pilihan 1) berhasil diterapkan tanpa menghapus nilai yang sudah ada.'
      );
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.WRITE, 'subjects', 'Sinkronisasi struktur kurikulum'));
    } finally {
      setSyncingCurriculum(false);
    }
  };

  const handleDeleteSubject = async (subjectId: string) => {
    setErrorMsg(null);
    try {
      await deleteDoc(doc(db, 'subjects', subjectId));
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.DELETE, `subjects/${subjectId}`, 'Menghapus mata pelajaran'));
    }
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetClass = classes.find((c) => c.id === newStudentClassId);
    if (!newNis.trim() || !newStudentName.trim() || !targetClass) return;

    const cleanId = `std_${Date.now()}_${newNis.trim().replace(/[^a-zA-Z0-9]/g, '')}`;
    const composedStudentAddr = [
      newAddrStreet.trim(),
      newRtRw.trim() ? `RT/RW ${newRtRw.trim()}` : '',
      newAddrVillage.trim(),
      newAddrDistrict.trim(),
      newAddrCity.trim(),
    ]
      .filter(Boolean)
      .join(', ');

    const finalParentAddr = sameParentAddr ? composedStudentAddr : newParentAddr.trim();
    const primaryParent = newFatherName.trim() || newMotherName.trim() || newGuardianName.trim();

    try {
      await setDoc(doc(db, 'students', cleanId), {
        nis: newNis.trim().slice(0, 20),
        nisn: newNisn.trim().slice(0, 20),
        name: newStudentName.trim().slice(0, 100),
        nickname: newNickname.trim().slice(0, 60),
        birthPlace: newBirthPlace.trim().slice(0, 80),
        birthDate: newBirthDate.trim().slice(0, 20),
        gender: newGender,
        religion: newReligion.trim().slice(0, 30),
        familyStatus: newFamilyStatus.trim().slice(0, 40),
        childOrder: Math.max(1, Math.min(30, Number(newChildOrder) || 1)),
        classId: targetClass.id,
        className: targetClass.name,
        fase: targetClass.fase,
        previousSchool: newPrevSchool.trim().slice(0, 100),
        acceptedDate: newAcceptedDate.trim().slice(0, 30),
        acceptedClass: (newAcceptedClass.trim() || targetClass.name).slice(0, 30),
        address: newAddrStreet.trim().slice(0, 200),
        rtRw: newRtRw.trim().slice(0, 20),
        village: newAddrVillage.trim().slice(0, 80),
        district: newAddrDistrict.trim().slice(0, 80),
        city: newAddrCity.trim().slice(0, 80),
        fatherName: newFatherName.trim().slice(0, 100),
        fatherJob: newFatherJob.trim().slice(0, 80),
        motherName: newMotherName.trim().slice(0, 100),
        motherJob: newMotherJob.trim().slice(0, 80),
        guardianName: newGuardianName.trim().slice(0, 100),
        guardianAddress: newGuardianAddress.trim().slice(0, 250),
        guardianPhone: newGuardianPhone.trim().slice(0, 30),
        guardianJob: newGuardianJob.trim().slice(0, 80),
        parentName: primaryParent.slice(0, 100),
        parentAddressSameAsStudent: sameParentAddr,
        parentAddress: finalParentAddr.slice(0, 250),
        phone: newPhone.trim().slice(0, 30),
        isActive: true,
        updatedAt: serverTimestamp(),
      });
      setNewNis('');
      setNewNisn('');
      setNewStudentName('');
      setNewNickname('');
      setNewBirthPlace('');
      setNewBirthDate('');
      setNewPrevSchool('');
      setNewAcceptedDate('');
      setNewAcceptedClass('');
      setNewAddrStreet('');
      setNewRtRw('');
      setNewAddrVillage('');
      setNewAddrDistrict('');
      setNewAddrCity('');
      setNewFatherName('');
      setNewFatherJob('');
      setNewMotherName('');
      setNewMotherJob('');
      setNewGuardianName('');
      setNewGuardianJob('');
      setNewGuardianPhone('');
      setNewGuardianAddress('');
      setNewParentAddr('');
      setNewPhone('');
      setShowStudentForm(false);
      setNotice(`Siswa ${newStudentName} berhasil ditambahkan ke Kelas ${targetClass.name}.`);
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.CREATE, `students/${cleanId}`, 'Menambahkan data siswa'));
    }
  };

  const handleDeleteStudent = async (studentId: string) => {
    setErrorMsg(null);
    try {
      await deleteDoc(doc(db, 'students', studentId));
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.DELETE, `students/${studentId}`, 'Menghapus data siswa'));
    }
  };

  const filteredStudents =
    studentClassFilter === 'ALL'
      ? students
      : students.filter((s) => s.classId === studentClassFilter);

  const handleExportStudents = () => {
    const csv = buildStudentsCsv(filteredStudents);
    downloadCsvFile(`Data_Siswa_ERapor_${studentClassFilter === 'ALL' ? 'Semua' : studentClassFilter}.csv`, csv);
    setNotice(`Berhasil mengekspor ${filteredStudents.length} data siswa ke berkas CSV.`);
  };

  const handleDownloadTemplate = () => {
    const defaultCls = classes[0]?.name || '4A';
    const csv = buildStudentTemplateCsv(defaultCls);
    downloadCsvFile('Template_Impor_Siswa_ERapor.csv', csv);
  };

  const handleCsvFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const { valid, errors } = parseStudentsCsv(text, classes, newStudentClassId);
      setImportPreview(valid);
      setImportErrors(errors);
    };
    reader.readAsText(file, 'UTF-8');
    e.target.value = '';
  };

  const handleConfirmImport = async () => {
    if (importPreview.length === 0) return;
    setImporting(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const chunkSize = 15;
      for (let i = 0; i < importPreview.length; i += chunkSize) {
        const chunk = importPreview.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        chunk.forEach((st, idx) => {
          const cleanNis = st.nis.replace(/[^a-zA-Z0-9]/g, '');
          const studentId = `std_${st.classId}_${cleanNis || `${Date.now()}_${idx}`}`;
          batch.set(doc(db, 'students', studentId), {
            ...st,
            isActive: true,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
      setNotice(`Berhasil mengimpor ${importPreview.length} data siswa ke Cloud Firestore.`);
      setImportPreview([]);
      setImportErrors([]);
    } catch (err) {
      setErrorMsg(reportFirestoreActionError(err, OperationType.WRITE, 'students_import', 'Mengimpor data siswa'));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Segmented Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-fit">
        {[
          { id: 'school', label: 'Identitas & Tahun Ajaran' },
          { id: 'classes', label: `Data Kelas (${classes.length})` },
          { id: 'subjects', label: `Mata Pelajaran (${subjects.length})` },
          { id: 'students', label: `Data Siswa (${students.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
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

      {notice && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-semibold underline">
            Tutup
          </button>
        </div>
      )}

      {activeTab === 'school' && (
        <form onSubmit={handleSaveSchool} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nama Sekolah</label>
              <input
                type="text"
                required
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NPSN</label>
              <input
                type="text"
                required
                value={npsn}
                onChange={(e) => setNpsn(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NSS (Opsional)</label>
              <input
                type="text"
                value={nss}
                onChange={(e) => setNss(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Alamat Lengkap Sekolah</label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Desa / Kelurahan</label>
              <input
                type="text"
                value={village}
                onChange={(e) => setVillage(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kecamatan</label>
              <input
                type="text"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kabupaten / Kota</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Provinsi</label>
              <input
                type="text"
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Website Sekolah</label>
              <input
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://sdn.sch.id"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">E-mail Sekolah</label>
              <input
                type="email"
                value={schoolEmail}
                onChange={(e) => setSchoolEmail(e.target.value)}
                placeholder="sekolah@gmail.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nama Kepala Sekolah</label>
              <input
                type="text"
                required
                value={principalName}
                onChange={(e) => setPrincipalName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPrincipalPlt}
                  onChange={(e) => setIsPrincipalPlt(e.target.checked)}
                  className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                <span>Kepala Sekolah Plt. (Pelaksana Tugas)</span>
              </label>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NIP Kepala Sekolah</label>
              <input
                type="text"
                value={principalNip}
                onChange={(e) => setPrincipalNip(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tahun Pelajaran Aktif</label>
              <input
                type="text"
                required
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                placeholder="2026/2027"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Semester Aktif</label>
              <select
                value={semester}
                onChange={(e) => setSemester(e.target.value as SemesterType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="1">1 (Ganjil)</option>
                <option value="2">2 (Genap / Kenaikan Kelas)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kota & Tanggal Cetak Rapor</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={reportCity}
                  onChange={(e) => setReportCity(e.target.value)}
                  placeholder="Kota"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                  placeholder="19 Desember 2026"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          <CoverLogoEditor
            schoolName={schoolName || DEFAULT_SCHOOL_SETTINGS.schoolName}
            value={{
              topLogoUrl: coverTopLogoUrl,
              topSizeMm: coverTopLogoSizeMm,
              topFrame: coverTopLogoFrame,
              centerLogoUrl: coverLogoUrl,
              centerSizeMm: coverLogoSizeMm,
              centerFrame: coverLogoFrame,
              hideMiddleLogo,
            }}
            onChange={(next) => {
              setCoverTopLogoUrl(next.topLogoUrl);
              setCoverTopLogoSizeMm(next.topSizeMm);
              setCoverTopLogoFrame(next.topFrame);
              setCoverLogoUrl(next.centerLogoUrl);
              setCoverLogoSizeMm(next.centerSizeMm);
              setCoverLogoFrame(next.centerFrame);
              setHideMiddleLogo(next.hideMiddleLogo);
            }}
          />

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Menyimpan...' : 'Simpan Identitas Sekolah'}
            </button>
          </div>
        </form>
      )}

      {activeTab === 'classes' && (
        <div className="space-y-4">
          <form onSubmit={handleAddClass} className="bg-white border border-slate-200 rounded-xl p-5 grid sm:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nama Kelas</label>
              <input
                type="text"
                required
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                placeholder="Misal: 4B"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tingkat & Fase</label>
              <select
                value={newClassLevel}
                onChange={(e) => setNewClassLevel(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value={1}>Kelas 1 (Fase A)</option>
                <option value={2}>Kelas 2 (Fase A)</option>
                <option value={3}>Kelas 3 (Fase B)</option>
                <option value={4}>Kelas 4 (Fase B)</option>
                <option value={5}>Kelas 5 (Fase C)</option>
                <option value={6}>Kelas 6 (Fase C)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nama Wali Kelas</label>
              <input
                type="text"
                value={newWaliName}
                onChange={(e) => setNewWaliName(e.target.value)}
                placeholder="Nama lengkap & gelar"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NIP Wali Kelas</label>
              <input
                type="text"
                value={newWaliNip}
                onChange={(e) => setNewWaliNip(e.target.value)}
                placeholder="NIP (opsional)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
            >
              <Plus className="w-4 h-4" />
              Tambah Kelas
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Kelas</th>
                  <th className="py-3 px-4 font-semibold">Tingkat</th>
                  <th className="py-3 px-4 font-semibold">Fase</th>
                  <th className="py-3 px-4 font-semibold">Wali Kelas</th>
                  <th className="py-3 px-4 font-semibold">NIP</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {classes.map((cls) => (
                  <tr key={cls.id}>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{cls.name}</td>
                    <td className="py-2.5 px-4 font-mono-num">Kelas {cls.gradeLevel}</td>
                    <td className="py-2.5 px-4 font-medium text-sky-700">Fase {cls.fase}</td>
                    <td className="py-2.5 px-4">{cls.waliKelasName || '-'}</td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-500">{cls.waliKelasNip || '-'}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteClass(cls.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                        aria-label={`Hapus kelas ${cls.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'subjects' && (
        <div className="space-y-4">
          <div className="bg-sky-50 border border-sky-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1 text-xs text-sky-950">
              <p className="font-semibold">
                Struktur Muatan Kurikulum Merdeka SD per Jenjang Kelas
              </p>
              <p className="text-sky-800 leading-relaxed">
                <strong>Kelas 1–2:</strong> PAI & Budi Pekerti, Pend. Pancasila, B. Indonesia, Matematika, PJOK, Seni & Budaya, Basa Sunda (Mulok Pilihan 1).{' '}
                <strong>Kelas 3–4:</strong> + IPAS & Bahasa Inggris.{' '}
                <strong>Kelas 5–6:</strong> + Koding dan Kecerdasan Artifisial.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSyncStandardCurriculum}
              disabled={syncingCurriculum}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingCurriculum ? 'animate-spin' : ''}`} />
              {syncingCurriculum ? 'Menyinkronkan...' : 'Terapkan Struktur Baku (Kls 1–6)'}
            </button>
          </div>

          <form onSubmit={handleAddSubject} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="grid sm:grid-cols-6 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kode Mapel</label>
                <input
                  type="text"
                  required
                  value={newSubjCode}
                  onChange={(e) => setNewSubjCode(e.target.value)}
                  placeholder="KKA / BSU"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg uppercase"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Mata Pelajaran</label>
                <input
                  type="text"
                  required
                  value={newSubjName}
                  onChange={(e) => setNewSubjName(e.target.value)}
                  placeholder="Misal: Basa Sunda / Koding & KA"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pengampu</label>
                <select
                  value={newSubjCat}
                  onChange={(e) => {
                    const val = e.target.value as SubjectCategory;
                    setNewSubjCat(val);
                    setNewSubjIsMapel(val !== 'Wajib');
                    if (val === 'Mulok') setNewSubjRaporGroup('pilihan');
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Wajib">Wajib (Wali Kelas)</option>
                  <option value="Mapel Khusus">Mapel Khusus (Guru Mapel)</option>
                  <option value="Mulok">Muatan Lokal (Guru Mapel)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kelompok di Rapor</label>
                <select
                  value={newSubjRaporGroup}
                  onChange={(e) => setNewSubjRaporGroup(e.target.value as SubjectRaporGroup)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="wajib">Mata Pelajaran Wajib</option>
                  <option value="pilihan">Mata Pelajaran Pilihan</option>
                </select>
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
              >
                <Plus className="w-4 h-4" />
                Tambah Mapel
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-slate-700">Berlaku di Jenjang:</span>
                {ALL_GRADE_LEVELS.map((g) => {
                  const active = newSubjGradeLevels.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() =>
                        setNewSubjGradeLevels((prev) =>
                          prev.includes(g) ? (prev.length > 1 ? prev.filter((x) => x !== g) : prev) : [...prev, g].sort((a, b) => a - b)
                        )
                      }
                      className={`px-2.5 py-1 rounded-md border font-mono-num font-semibold transition-colors ${
                        active
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Kls {g}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setNewSubjGradeLevels([1, 2, 3, 4, 5, 6])}
                  className="text-sky-700 hover:underline font-medium ml-1"
                >
                  1–6
                </button>
                <button
                  type="button"
                  onClick={() => setNewSubjGradeLevels([3, 4, 5, 6])}
                  className="text-sky-700 hover:underline font-medium"
                >
                  3–6
                </button>
                <button
                  type="button"
                  onClick={() => setNewSubjGradeLevels([5, 6])}
                  className="text-sky-700 hover:underline font-medium"
                >
                  5–6
                </button>
              </div>

              <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={newSubjShowInRapor}
                  onChange={(e) => setNewSubjShowInRapor(e.target.checked)}
                  className="rounded border-slate-300 text-sky-600"
                />
                Tampilkan secara default di Cetak Rapor
              </label>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Kode</th>
                  <th className="py-3 px-4 font-semibold">Mata Pelajaran</th>
                  <th className="py-3 px-4 font-semibold">Kelompok Rapor</th>
                  <th className="py-3 px-4 font-semibold">Jenjang Kelas (Klik untuk ubah)</th>
                  <th className="py-3 px-4 font-semibold">Tampil di Rapor</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {subjects.map((subj) => {
                  const grades = getEffectiveSubjectGradeLevels(subj);
                  const raporGroup = getEffectiveRaporGroup(subj);
                  const isVisible = subj.showInRapor !== false;
                  return (
                    <tr key={subj.id}>
                      <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900">{subj.code}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{subj.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {subj.category === 'Mulok' ? 'Mulok Pilihan 1 · ' : `${subj.category} · `}
                          {subj.isMapelTeacher ? 'Guru Mapel' : 'Wali Kelas'}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <select
                          value={raporGroup}
                          onChange={(e) => handleChangeSubjectRaporGroup(subj, e.target.value as SubjectRaporGroup)}
                          className="px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
                          aria-label={`Kelompok rapor ${subj.name}`}
                        >
                          <option value="wajib">Mapel Wajib</option>
                          <option value="pilihan">Mapel Pilihan</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-1">
                          {ALL_GRADE_LEVELS.map((g) => {
                            const active = grades.includes(g);
                            return (
                              <button
                                key={g}
                                type="button"
                                onClick={() => handleToggleSubjectGrade(subj, g)}
                                title={`Toggle Kelas ${g} untuk ${subj.name}`}
                                className={`w-6 h-6 rounded text-[11px] font-mono-num font-semibold border transition-colors inline-flex items-center justify-center ${
                                  active
                                    ? 'bg-sky-600 text-white border-sky-600'
                                    : 'bg-slate-50 text-slate-400 border-slate-200 hover:border-slate-300'
                                }`}
                              >
                                {g}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <button
                          type="button"
                          onClick={() => handleToggleSubjectRaporVisibility(subj)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                            isVisible
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                          }`}
                        >
                          {isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          {isVisible ? 'Tampil' : 'Sembunyi'}
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteSubject(subj.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                          aria-label={`Hapus ${subj.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'students' && (
        <div className="space-y-4">
          {/* Toolbar Ekspor, Impor CSV & Tambah Siswa */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                Manajemen Biodata Peserta Didik
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Mendukung impor/ekspor massal format Excel CSV lengkap (NIS, NISN, TTL, Agama, Alamat, Ayah/Ibu/Wali, No. Telepon).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-slate-600" />
                Template CSV
              </button>
              <button
                type="button"
                onClick={handleExportStudents}
                disabled={filteredStudents.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-sky-600" />
                Ekspor CSV ({filteredStudents.length})
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={classes.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Impor CSV
              </button>
              <button
                type="button"
                onClick={() => setShowStudentForm((prev) => !prev)}
                disabled={classes.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                {showStudentForm ? 'Tutup Form' : 'Tambah Siswa'}
              </button>
            </div>
          </div>

          {/* Preview Impor CSV */}
          {(importPreview.length > 0 || importErrors.length > 0) && (
            <div className="bg-white border border-sky-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-sm font-bold text-slate-900">
                    Pratinjau Impor CSV ({importPreview.length} siswa siap disimpan)
                  </h4>
                  {importErrors.length > 0 && (
                    <p className="text-xs text-red-600 mt-0.5">
                      {importErrors.slice(0, 3).join(' · ')}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setImportPreview([]);
                      setImportErrors([]);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmImport}
                    disabled={importing || importPreview.length === 0}
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                  >
                    {importing ? 'Mengimpor...' : `Simpan ${importPreview.length} Siswa ke Cloud`}
                  </button>
                </div>
              </div>

              {importPreview.length > 0 && (
                <div className="max-h-56 overflow-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">NIS / NISN</th>
                        <th className="py-2 px-3">Nama Siswa (Panggilan)</th>
                        <th className="py-2 px-3">Kelas</th>
                        <th className="py-2 px-3">TTL · L/P · Agama</th>
                        <th className="py-2 px-3">Ayah / Ibu</th>
                        <th className="py-2 px-3">No. Telepon</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {importPreview.slice(0, 15).map((st, idx) => (
                        <tr key={idx}>
                          <td className="py-1.5 px-3 font-mono-num">{st.nis} / {st.nisn || '-'}</td>
                          <td className="py-1.5 px-3 font-medium">{st.name} {st.nickname ? `(${st.nickname})` : ''}</td>
                          <td className="py-1.5 px-3">{st.className}</td>
                          <td className="py-1.5 px-3">{st.birthPlace}, {st.birthDate} · {st.gender} · {st.religion}</td>
                          <td className="py-1.5 px-3">{st.fatherName || '-'} / {st.motherName || '-'}</td>
                          <td className="py-1.5 px-3 font-mono-num">{st.phone || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Form Lengkap Input Siswa */}
          {showStudentForm && (
            <form onSubmit={handleAddStudent} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <h4 className="font-display text-sm font-bold text-slate-900">
                Tambah Biodata Peserta Didik Lengkap
              </h4>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">NIS *</label>
                  <input
                    type="text"
                    required
                    value={newNis}
                    onChange={(e) => setNewNis(e.target.value)}
                    placeholder="20260401"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">NISN</label>
                  <input
                    type="text"
                    value={newNisn}
                    onChange={(e) => setNewNisn(e.target.value)}
                    placeholder="0159876543"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap Siswa *</label>
                  <input
                    type="text"
                    required
                    value={newStudentName}
                    onChange={(e) => setNewStudentName(e.target.value)}
                    placeholder="Nama sesuai akta/ijazah"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Panggilan</label>
                  <input
                    type="text"
                    value={newNickname}
                    onChange={(e) => setNewNickname(e.target.value)}
                    placeholder="Panggilan"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kelas *</label>
                  <select
                    value={newStudentClassId}
                    onChange={(e) => setNewStudentClassId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>Kelas {c.name} (Fase {c.fase})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tempat Lahir</label>
                  <input
                    type="text"
                    value={newBirthPlace}
                    onChange={(e) => setNewBirthPlace(e.target.value)}
                    placeholder="Jakarta"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Lahir</label>
                  <input
                    type="date"
                    value={newBirthDate}
                    onChange={(e) => setNewBirthDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jenis Kelamin & Agama</label>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={newGender}
                      onChange={(e) => setNewGender(e.target.value as 'L' | 'P')}
                      className="px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="L">Laki-laki</option>
                      <option value="P">Perempuan</option>
                    </select>
                    <select
                      value={newReligion}
                      onChange={(e) => setNewReligion(e.target.value)}
                      className="px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="Islam">Islam</option>
                      <option value="Kristen">Kristen</option>
                      <option value="Katolik">Katolik</option>
                      <option value="Hindu">Hindu</option>
                      <option value="Buddha">Buddha</option>
                      <option value="Konghucu">Konghucu</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status dalam Keluarga</label>
                  <select
                    value={newFamilyStatus}
                    onChange={(e) => setNewFamilyStatus(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Anak Kandung">Anak Kandung</option>
                    <option value="Anak Tiri">Anak Tiri</option>
                    <option value="Anak Angkat">Anak Angkat</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Anak Ke</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={newChildOrder}
                    onChange={(e) => setNewChildOrder(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Alamat (Jl./Kp)</label>
                  <input
                    type="text"
                    value={newAddrStreet}
                    onChange={(e) => setNewAddrStreet(e.target.value)}
                    placeholder="Jl. Merdeka / Kp. Baru No. 5"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">RT / RW</label>
                  <input
                    type="text"
                    value={newRtRw}
                    onChange={(e) => setNewRtRw(e.target.value)}
                    placeholder="002/005"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Desa / Kelurahan</label>
                  <input
                    type="text"
                    value={newAddrVillage}
                    onChange={(e) => setNewAddrVillage(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kecamatan</label>
                  <input
                    type="text"
                    value={newAddrDistrict}
                    onChange={(e) => setNewAddrDistrict(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kabupaten / Kota</label>
                  <input
                    type="text"
                    value={newAddrCity}
                    onChange={(e) => setNewAddrCity(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">No. Telepon Orang Tua</label>
                  <input
                    type="text"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="0812..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sekolah Asal (TK/KB/RA)</label>
                  <input
                    type="text"
                    value={newPrevSchool}
                    onChange={(e) => setNewPrevSchool(e.target.value)}
                    placeholder="KB DELIMA"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Diterima Tanggal &amp; Di Kelas</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newAcceptedDate}
                      onChange={(e) => setNewAcceptedDate(e.target.value)}
                      placeholder="15 Juli 2026"
                      className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={newAcceptedClass}
                      onChange={(e) => setNewAcceptedClass(e.target.value)}
                      placeholder="Kelas I"
                      className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama &amp; Pekerjaan Ayah</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newFatherName}
                      onChange={(e) => setNewFatherName(e.target.value)}
                      placeholder="Nama Ayah"
                      className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={newFatherJob}
                      onChange={(e) => setNewFatherJob(e.target.value)}
                      placeholder="Pekerjaan"
                      className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama &amp; Pekerjaan Ibu</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newMotherName}
                      onChange={(e) => setNewMotherName(e.target.value)}
                      placeholder="Nama Ibu"
                      className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={newMotherJob}
                      onChange={(e) => setNewMotherJob(e.target.value)}
                      placeholder="Pekerjaan"
                      className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama &amp; Pekerjaan Wali (Opsional)</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newGuardianName}
                      onChange={(e) => setNewGuardianName(e.target.value)}
                      placeholder="Nama Wali"
                      className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={newGuardianJob}
                      onChange={(e) => setNewGuardianJob(e.target.value)}
                      placeholder="Pekerjaan Wali"
                      className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Alamat &amp; Telepon Wali (Opsional)</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newGuardianAddress}
                      onChange={(e) => setNewGuardianAddress(e.target.value)}
                      placeholder="Alamat Wali"
                      className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={newGuardianPhone}
                      onChange={(e) => setNewGuardianPhone(e.target.value)}
                      placeholder="Telp Wali"
                      className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Alamat Orang Tua</label>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 mb-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sameParentAddr}
                      onChange={(e) => setSameParentAddr(e.target.checked)}
                      className="rounded border-slate-300 text-sky-600"
                    />
                    <span>Sama dengan alamat siswa</span>
                  </label>
                  {!sameParentAddr && (
                    <input
                      type="text"
                      value={newParentAddr}
                      onChange={(e) => setNewParentAddr(e.target.value)}
                      placeholder="Alamat lengkap orang tua"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowStudentForm(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
                >
                  <Save className="w-3.5 h-3.5" />
                  Simpan Data Siswa
                </button>
              </div>
            </form>
          )}

          {/* Tabel Daftar Siswa */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-700">
                Daftar Peserta Didik ({filteredStudents.length})
              </span>
              <select
                value={studentClassFilter}
                onChange={(e) => setStudentClassFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="ALL">Semua Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>Kelas {c.name}</option>
                ))}
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">NIS / NISN</th>
                    <th className="py-3 px-4 font-semibold">Nama Siswa (Panggilan)</th>
                    <th className="py-3 px-4 font-semibold">TTL / L/P / Agama</th>
                    <th className="py-3 px-4 font-semibold">Kelas</th>
                    <th className="py-3 px-4 font-semibold">Orang Tua & Telepon</th>
                    <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredStudents.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono-num text-slate-600 whitespace-nowrap">
                        {st.nis}{st.nisn ? ` / ${st.nisn}` : ''}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{st.name}</div>
                        {st.nickname && <div className="text-[11px] text-slate-400">Panggilan: {st.nickname}</div>}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        <div>{st.birthPlace || '-'}, {st.birthDate || '-'}</div>
                        <div className="text-[11px] text-slate-500">
                          {st.gender} · {st.religion || '-'} {st.familyStatus ? `· ${st.familyStatus} ke-${st.childOrder || 1}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        Kelas {st.className} · Fase {st.fase}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        <div>{st.fatherName || st.parentName || '-'} / {st.motherName || '-'}</div>
                        <div className="text-[11px] font-mono-num text-slate-400">{st.phone || '-'}</div>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteStudent(st.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                          aria-label={`Hapus ${st.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
