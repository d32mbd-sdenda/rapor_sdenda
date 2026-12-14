import { SchoolClass, Student } from '../types/erapor';

export const STUDENT_CSV_HEADERS = [
  'NIS',
  'NISN',
  'Nama Siswa',
  'Nama Panggilan',
  'Kelas',
  'Tempat Lahir',
  'Tanggal Lahir',
  'Jenis Kelamin',
  'Agama',
  'Status dalam Keluarga',
  'Anak Ke',
  'Sekolah Asal',
  'Tanggal Diterima',
  'Diterima Di Kelas',
  'Alamat (Jl./Kp)',
  'RT/RW',
  'Desa',
  'Kecamatan',
  'Kab/Kota',
  'Nama Ayah',
  'Pekerjaan Ayah',
  'Nama Ibu',
  'Pekerjaan Ibu',
  'Nama Wali',
  'Pekerjaan Wali',
  'Alamat Orang Tua Sama Dengan Siswa',
  'Alamat Orang Tua',
  'No. Telepon',
] as const;

function escapeCsvCell(val: string | number | boolean | undefined | null): string {
  const str = val === undefined || val === null ? '' : String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildStudentsCsv(students: Student[]): string {
  const headerLine = STUDENT_CSV_HEADERS.map((h) => escapeCsvCell(h)).join(',');
  const lines = students.map((st) => {
    const fullStudentAddr = [st.address, st.rtRw ? `RT/RW ${st.rtRw}` : '', st.village, st.district, st.city]
      .filter(Boolean)
      .join(', ');
    const sameAddr = st.parentAddressSameAsStudent !== false;
    const parentAddr = sameAddr ? fullStudentAddr : (st.parentAddress || '');

    const row = [
      st.nis,
      st.nisn || '',
      st.name,
      st.nickname || '',
      st.className,
      st.birthPlace || '',
      st.birthDate || '',
      st.gender,
      st.religion || '',
      st.familyStatus || '',
      st.childOrder ?? '',
      st.previousSchool || '',
      st.acceptedDate || '',
      st.acceptedClass || st.className,
      st.address || '',
      st.rtRw || '',
      st.village || '',
      st.district || '',
      st.city || '',
      st.fatherName || st.parentName || '',
      st.fatherJob || '',
      st.motherName || '',
      st.motherJob || '',
      st.guardianName || '',
      st.guardianJob || '',
      sameAddr ? 'Ya' : 'Tidak',
      parentAddr,
      st.phone || '',
    ];
    return row.map(escapeCsvCell).join(',');
  });

  return '\uFEFF' + [headerLine, ...lines].join('\r\n');
}

export function buildStudentTemplateCsv(defaultClassName = '1A'): string {
  const headerLine = STUDENT_CSV_HEADERS.map((h) => escapeCsvCell(h)).join(',');
  const sampleRow = [
    '262701001',
    '3195070476',
    'AGUNG GUMELAR',
    'Agung',
    defaultClassName,
    'CIANJUR',
    '2019-08-30',
    'L',
    'Islam',
    'Anak Kandung',
    '1',
    'KB DELIMA',
    '15 Juli 2026',
    defaultClassName,
    'Kp. Pamoyanan',
    '002/004',
    'Padamaju',
    'Kec. Pagelaran',
    'Kab. Cianjur',
    'ASIKIN',
    'Buruh',
    'NURJAMILAH',
    'Tidak bekerja',
    '',
    '',
    'Ya',
    'Kp. Pamoyanan, RT/RW 002/004, Padamaju, Kec. Pagelaran, Kab. Cianjur',
    '081234567890',
  ];
  return '\uFEFF' + [headerLine, sampleRow.map(escapeCsvCell).join(',')].join('\r\n');
}

export function downloadCsvFile(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const firstLine = clean.split(/\r?\n/)[0] || '';
  const delimiter = firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }
  return rows;
}

export interface ParsedImportStudent {
  nis: string;
  nisn: string;
  name: string;
  nickname: string;
  classId: string;
  className: string;
  fase: 'A' | 'B' | 'C';
  birthPlace: string;
  birthDate: string;
  gender: 'L' | 'P';
  religion: string;
  familyStatus: string;
  childOrder: number;
  previousSchool: string;
  acceptedDate: string;
  acceptedClass: string;
  address: string;
  rtRw: string;
  village: string;
  district: string;
  city: string;
  fatherName: string;
  fatherJob: string;
  motherName: string;
  motherJob: string;
  guardianName: string;
  guardianJob: string;
  parentName: string;
  parentAddressSameAsStudent: boolean;
  parentAddress: string;
  phone: string;
}

export function parseStudentsCsv(
  csvText: string,
  classes: SchoolClass[],
  fallbackClassId: string
): { valid: ParsedImportStudent[]; errors: string[] } {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return { valid: [], errors: ['Berkas CSV kosong atau tidak memiliki baris data siswa.'] };
  }

  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const findCol = (keywords: string[]) =>
    headers.findIndex((h) => keywords.some((kw) => h === kw || h.includes(kw)));

  const idxNis = findCol(['nis']);
  const idxNisn = findCol(['nisn']);
  const idxName = findCol(['nama siswa', 'nama lengkap', 'nama peserta']);
  const idxNick = findCol(['nama panggilan', 'panggilan']);
  const idxClass = headers.findIndex((h) => h === 'kelas');
  const idxBirthPlace = findCol(['tempat lahir']);
  const idxBirthDate = findCol(['tanggal lahir', 'tgl lahir']);
  const idxGender = findCol(['jenis kelamin', 'l/p', 'kelamin']);
  const idxReligion = findCol(['agama']);
  const idxFamilyStatus = findCol(['status dalam keluarga', 'status keluarga']);
  const idxChildOrder = findCol(['anak ke']);
  const idxPrevSchool = findCol(['sekolah asal', 'tk asal']);
  const idxAcceptedDate = findCol(['tanggal diterima', 'tgl diterima']);
  const idxAcceptedClass = findCol(['diterima di kelas']);
  const idxAddr = findCol(['alamat (jl', 'alamat siswa', 'jl./kp']);
  const idxRtRw = findCol(['rt/rw', 'rt rw']);
  const idxVillage = findCol(['desa', 'kelurahan']);
  const idxDistrict = findCol(['kecamatan']);
  const idxCity = findCol(['kab/kota', 'kabupaten', 'kota']);
  const idxFather = findCol(['nama ayah', 'ayah']);
  const idxFatherJob = findCol(['pekerjaan ayah']);
  const idxMother = findCol(['nama ibu', 'ibu']);
  const idxMotherJob = findCol(['pekerjaan ibu']);
  const idxGuardian = findCol(['nama wali']);
  const idxGuardianJob = findCol(['pekerjaan wali']);
  const idxSameAddr = findCol(['alamat orang tua sama', 'sama dengan siswa']);
  const idxParentAddr = findCol(['alamat orang tua']);
  const idxPhone = findCol(['no. telepon', 'telepon', 'hp']);

  const valid: ParsedImportStudent[] = [];
  const errors: string[] = [];

  for (let r = 1; r < rows.length; r += 1) {
    const cols = rows[r];
    const get = (idx: number) => (idx >= 0 && idx < cols.length ? cols[idx].trim() : '');

    const nis = get(idxNis >= 0 ? idxNis : 0);
    const name = get(idxName >= 0 ? idxName : 2);

    if (!nis || !name) {
      errors.push(`Baris ${r + 1}: NIS atau Nama Siswa wajib diisi.`);
      continue;
    }

    const rawClass = get(idxClass >= 0 ? idxClass : findCol(['kelas']));
    const matchedClass =
      classes.find((c) => c.name.toLowerCase() === rawClass.toLowerCase()) ||
      classes.find((c) => c.id === fallbackClassId) ||
      classes[0];

    if (!matchedClass) {
      errors.push(`Baris ${r + 1}: Kelas tidak ditemukan. Buat master data kelas terlebih dahulu.`);
      continue;
    }

    const rawGender = get(idxGender).toUpperCase();
    const gender: 'L' | 'P' = rawGender.startsWith('P') || rawGender === 'PEREMPUAN' ? 'P' : 'L';

    const address = get(idxAddr);
    const rtRw = get(idxRtRw);
    const village = get(idxVillage);
    const district = get(idxDistrict);
    const city = get(idxCity);
    const composedAddr = [address, rtRw ? `RT/RW ${rtRw}` : '', village, district, city]
      .filter(Boolean)
      .join(', ');

    const rawSame = get(idxSameAddr).toLowerCase();
    const sameAsStudent = rawSame === '' || rawSame === 'ya' || rawSame === 'true' || rawSame === '1';
    const parentAddress = sameAsStudent ? composedAddr : (get(idxParentAddr) || composedAddr);

    const fatherName = get(idxFather);
    const motherName = get(idxMother);
    const guardianName = get(idxGuardian);
    const parentName = fatherName || motherName || guardianName || '';

    const parsedOrder = Number.parseInt(get(idxChildOrder), 10);

    valid.push({
      nis: nis.slice(0, 20),
      nisn: get(idxNisn).slice(0, 20),
      name: name.slice(0, 100),
      nickname: get(idxNick).slice(0, 60),
      classId: matchedClass.id,
      className: matchedClass.name,
      fase: matchedClass.fase,
      birthPlace: get(idxBirthPlace).slice(0, 80),
      birthDate: get(idxBirthDate).slice(0, 20),
      gender,
      religion: get(idxReligion).slice(0, 30),
      familyStatus: get(idxFamilyStatus).slice(0, 40),
      childOrder: Number.isNaN(parsedOrder) ? 1 : Math.max(1, Math.min(30, parsedOrder)),
      previousSchool: get(idxPrevSchool).slice(0, 100),
      acceptedDate: get(idxAcceptedDate).slice(0, 30),
      acceptedClass: (get(idxAcceptedClass) || matchedClass.name).slice(0, 30),
      address: address.slice(0, 200),
      rtRw: rtRw.slice(0, 20),
      village: village.slice(0, 80),
      district: district.slice(0, 80),
      city: city.slice(0, 80),
      fatherName: fatherName.slice(0, 100),
      fatherJob: get(idxFatherJob).slice(0, 80),
      motherName: motherName.slice(0, 100),
      motherJob: get(idxMotherJob).slice(0, 80),
      guardianName: guardianName.slice(0, 100),
      guardianJob: get(idxGuardianJob).slice(0, 80),
      parentName: parentName.slice(0, 100),
      parentAddressSameAsStudent: sameAsStudent,
      parentAddress: parentAddress.slice(0, 250),
      phone: get(idxPhone).slice(0, 30),
    });
  }

  return { valid, errors };
}
