import ExcelJS from 'exceljs';
import { buildCompetencyDescription, clampScore } from './kompetensi';
import { LearningObjective, Student, TpScoreItem } from '../types/erapor';

export interface ParsedTpImportRow {
  code: string;
  scope: string;
  description: string;
}

export interface ParsedGradeImportRow {
  student: Student;
  tpMap: Record<string, number>;
  summativeScore: number;
  competencyDescription: string;
  highestTpDesc: string;
  lowestTpDesc: string;
}

function triggerXlsxDownload(buffer: ArrayBuffer | Uint8Array, filename: string) {
  const blob = new Blob([buffer as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function sanitizeFileSegment(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Data';
}

function extractCellString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text || '').join('').trim();
    }
    if ('result' in value && value.result !== undefined) {
      return extractCellString(value.result as ExcelJS.CellValue);
    }
    if ('text' in value && typeof value.text === 'string') {
      return value.text.trim();
    }
  }
  return String(value).trim();
}

function extractCellScore(value: ExcelJS.CellValue): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return null;
    return clampScore(value);
  }
  if (typeof value === 'object' && 'result' in value && value.result !== undefined) {
    return extractCellScore(value.result as ExcelJS.CellValue);
  }
  const str = extractCellString(value).replace(',', '.');
  if (!str) return null;
  const num = Number(str);
  if (Number.isNaN(num)) return null;
  return clampScore(num);
}

function normalizeToken(raw: string): string {
  return raw.toLowerCase().replace(/\s+/g, ' ').trim();
}

function compactToken(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const BORDER_THIN: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

export async function downloadTpTemplateXlsx(
  className: string,
  subjectName: string,
  existingTps: LearningObjective[]
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Tujuan Pembelajaran', {
    views: [{ state: 'frozen', ySplit: 2 }],
  });

  sheet.mergeCells(1, 1, 1, 3);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = `DAFTAR TUJUAN PEMBELAJARAN (TP) · KELAS ${className} · ${subjectName.toUpperCase()}`;
  titleCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(1).height = 24;

  const headers = ['Kode TP', 'Lingkup Materi', 'Rumusan Tujuan Pembelajaran'];
  const headerRow = sheet.getRow(2);
  headerRow.height = 24;
  headers.forEach((h, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: idx === 0 ? 'center' : 'left' };
    cell.border = BORDER_THIN;
  });

  const rowsToWrite =
    existingTps.length > 0
      ? existingTps.map((tp) => [tp.code, tp.scope, tp.description])
      : [
          [
            'TP 1',
            'Bilangan Cacah',
            'Peserta didik mampu membilang, membaca, dan menulis bilangan cacah sampai 20 dengan benar.',
          ],
          [
            'TP 2',
            'Pengukuran',
            'Peserta didik mampu mengenal dan membandingkan panjang benda secara langsung.',
          ],
        ];

  rowsToWrite.forEach((vals, idx) => {
    const row = sheet.getRow(3 + idx);
    row.height = 28;
    vals.forEach((val, colIdx) => {
      const cell = row.getCell(colIdx + 1);
      cell.value = val;
      cell.font = { name: 'Calibri', size: 10 };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colIdx === 0 ? 'center' : 'left',
        wrapText: true,
      };
      cell.border = BORDER_THIN;
    });
  });

  sheet.getColumn(1).width = 14;
  sheet.getColumn(2).width = 30;
  sheet.getColumn(3).width = 70;

  const buffer = await workbook.xlsx.writeBuffer();
  triggerXlsxDownload(
    buffer,
    `Template_TP_${sanitizeFileSegment(className)}_${sanitizeFileSegment(subjectName)}.xlsx`
  );
}

export async function parseTpExcelFile(
  buffer: ArrayBuffer
): Promise<{ valid: ParsedTpImportRow[]; errors: string[] }> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    return { valid: [], errors: ['File Excel tidak memiliki lembar kerja (worksheet).'] };
  }

  let headerRowIdx = -1;
  let colCode = -1;
  let colScope = -1;
  let colDesc = -1;

  const maxScan = Math.min(sheet.rowCount, 10);
  for (let r = 1; r <= maxScan; r += 1) {
    const row = sheet.getRow(r);
    const values: string[] = [];
    for (let c = 1; c <= Math.min(sheet.columnCount, 12); c += 1) {
      values[c] = normalizeToken(extractCellString(row.getCell(c).value));
    }

    const foundCode = values.findIndex((v) => v === 'kode' || v === 'kode tp' || v.includes('kode tp'));
    const foundDesc = values.findIndex(
      (v) => v.includes('rumusan') || v.includes('tujuan pembelajaran') || v === 'deskripsi' || v === 'tp'
    );
    const foundScope = values.findIndex((v) => v.includes('lingkup') || v.includes('materi'));

    if (foundCode > 0 && foundDesc > 0) {
      headerRowIdx = r;
      colCode = foundCode;
      colScope = foundScope > 0 ? foundScope : -1;
      colDesc = foundDesc;
      break;
    }
  }

  if (headerRowIdx === -1) {
    // Fallback ke struktur 3 kolom standar mulai baris 2 atau baris 1
    headerRowIdx = 1;
    colCode = 1;
    colScope = 2;
    colDesc = 3;
  }

  const valid: ParsedTpImportRow[] = [];
  const errors: string[] = [];

  for (let r = headerRowIdx + 1; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const code = extractCellString(row.getCell(colCode).value);
    const scopeRaw = colScope > 0 ? extractCellString(row.getCell(colScope).value) : '';
    const desc = extractCellString(row.getCell(colDesc).value);

    if (!code && !scopeRaw && !desc) continue;

    if (!code || code.length > 20) {
      errors.push(`Baris ${r}: Kode TP wajib diisi (maks 20 karakter).`);
      continue;
    }
    if (!desc || desc.length < 5) {
      errors.push(`Baris ${r} (${code}): Rumusan TP minimal 5 karakter.`);
      continue;
    }

    const scope = (scopeRaw.length >= 2 ? scopeRaw : 'Lingkup Materi Umum').slice(0, 120);
    valid.push({
      code: code.slice(0, 20),
      scope,
      description: desc.slice(0, 300),
    });

    if (valid.length >= 50) {
      errors.push('Maksimal 50 Tujuan Pembelajaran per mata pelajaran yang dapat diimpor sekaligus.');
      break;
    }
  }

  if (valid.length === 0 && errors.length === 0) {
    errors.push('Tidak ditemukan baris Tujuan Pembelajaran yang valid di dalam file Excel.');
  }

  return { valid, errors };
}

export async function downloadGradeTemplateXlsx(params: {
  className: string;
  subjectName: string;
  academicYear: string;
  semester: string;
  students: Student[];
  tps: LearningObjective[];
  existingGrades: Record<
    string,
    { tpMap: Record<string, number>; summativeScore: number; competencyDescription: string }
  >;
}): Promise<void> {
  const { className, subjectName, academicYear, semester, students, tps, existingGrades } = params;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Input Nilai', {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 3 }],
  });

  const totalCols = 4 + tps.length + 1;

  sheet.mergeCells(1, 1, 1, totalCols);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = `TEMPLATE INPUT NILAI · ${subjectName.toUpperCase()} · KELAS ${className} · TA ${academicYear} (SEM ${semester})`;
  titleCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(1).height = 22;

  sheet.mergeCells(2, 1, 2, totalCols);
  const hintCell = sheet.getCell(2, 1);
  hintCell.value =
    'Petunjuk: Isi nilai angka 0-100 pada kolom TP & Sumatif. Jangan ubah header kolom. Kosongkan Deskripsi Capaian agar disusun otomatis saat diimpor.';
  hintCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF475569' } };
  hintCell.alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(2).height = 18;

  const headers = [
    'No',
    'NIS',
    'Nama Peserta Didik',
    ...tps.map((tp) => tp.code),
    'Sumatif',
    'Deskripsi Capaian (Opsional)',
  ];

  const headerRow = sheet.getRow(3);
  headerRow.height = 26;
  headers.forEach((h, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: idx === 2 || idx === headers.length - 1 ? 'left' : 'center',
      wrapText: true,
    };
    cell.border = BORDER_THIN;
  });

  students.forEach((student, idx) => {
    const row = sheet.getRow(4 + idx);
    row.height = 22;
    const saved = existingGrades[student.id];

    const values: (string | number)[] = [
      idx + 1,
      student.nis,
      student.name,
      ...tps.map((tp) => {
        const val = saved?.tpMap?.[tp.id];
        return typeof val === 'number' && !Number.isNaN(val) ? val : '';
      }),
      saved?.summativeScore ? saved.summativeScore : '',
      saved?.competencyDescription || '',
    ];

    values.forEach((val, colIdx) => {
      const cell = row.getCell(colIdx + 1);
      cell.value = val === '' ? null : val;
      cell.font = { name: 'Calibri', size: 10 };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colIdx === 2 || colIdx === values.length - 1 ? 'left' : 'center',
        wrapText: colIdx === values.length - 1,
      };
      cell.border = BORDER_THIN;
    });
  });

  sheet.getColumn(1).width = 6;
  sheet.getColumn(2).width = 16;
  sheet.getColumn(3).width = 30;
  for (let i = 0; i < tps.length; i += 1) {
    sheet.getColumn(4 + i).width = 12;
  }
  sheet.getColumn(4 + tps.length).width = 12;
  sheet.getColumn(5 + tps.length).width = 48;

  const buffer = await workbook.xlsx.writeBuffer();
  triggerXlsxDownload(
    buffer,
    `Template_Nilai_${sanitizeFileSegment(className)}_${sanitizeFileSegment(subjectName)}.xlsx`
  );
}

export async function parseGradeExcelFile(
  buffer: ArrayBuffer,
  students: Student[],
  tps: LearningObjective[]
): Promise<{
  matched: ParsedGradeImportRow[];
  unmatchedNames: string[];
  errors: string[];
}> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    return {
      matched: [],
      unmatchedNames: [],
      errors: ['File Excel tidak memiliki lembar kerja (worksheet).'],
    };
  }

  let headerRowIdx = -1;
  let colNis = -1;
  let colName = -1;
  let colSummative = -1;
  let colDesc = -1;
  const colTpMap: Record<string, number> = {};

  const maxScan = Math.min(sheet.rowCount, 10);
  for (let r = 1; r <= maxScan; r += 1) {
    const row = sheet.getRow(r);
    const rawHeaders: string[] = [];
    for (let c = 1; c <= Math.min(sheet.columnCount, 30); c += 1) {
      rawHeaders[c] = extractCellString(row.getCell(c).value);
    }

    const foundNis = rawHeaders.findIndex((h) => compactToken(h) === 'nis' || compactToken(h) === 'noinduk');
    const foundName = rawHeaders.findIndex((h) => {
      const n = normalizeToken(h);
      return n.includes('nama peserta') || n.includes('nama siswa') || n === 'nama';
    });

    if (foundNis > 0 || foundName > 0) {
      headerRowIdx = r;
      colNis = foundNis;
      colName = foundName;

      rawHeaders.forEach((h, c) => {
        if (!h) return;
        const norm = normalizeToken(h);
        const comp = compactToken(h);

        if (norm.includes('sumatif') || comp === 'sts' || comp === 'sas' || comp === 'uas') {
          colSummative = c;
          return;
        }
        if (norm.includes('deskripsi') || norm.includes('capaian kompetensi')) {
          colDesc = c;
          return;
        }
        tps.forEach((tp) => {
          const tpComp = compactToken(tp.code);
          if (comp === tpComp || norm === normalizeToken(tp.code) || norm.startsWith(`${normalizeToken(tp.code)} `)) {
            colTpMap[tp.id] = c;
          }
        });
      });
      break;
    }
  }

  if (headerRowIdx === -1) {
    return {
      matched: [],
      unmatchedNames: [],
      errors: [
        'Header kolom tidak dikenali. Pastikan menggunakan file dari "Unduh Template Nilai (.xlsx)" atau menyertakan kolom NIS / Nama Peserta Didik.',
      ],
    };
  }

  const matched: ParsedGradeImportRow[] = [];
  const unmatchedNames: string[] = [];
  const errors: string[] = [];
  const seenStudentIds = new Set<string>();

  for (let r = headerRowIdx + 1; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const nisVal = colNis > 0 ? extractCellString(row.getCell(colNis).value) : '';
    const nameVal = colName > 0 ? extractCellString(row.getCell(colName).value) : '';

    if (!nisVal && !nameVal) continue;

    const student =
      students.find((s) => nisVal && s.nis.trim().toLowerCase() === nisVal.toLowerCase()) ||
      students.find((s) => nameVal && normalizeToken(s.name) === normalizeToken(nameVal));

    if (!student) {
      unmatchedNames.push(nameVal || nisVal || `Baris ${r}`);
      continue;
    }

    if (seenStudentIds.has(student.id)) continue;
    seenStudentIds.add(student.id);

    const tpMap: Record<string, number> = {};
    const tpScores: TpScoreItem[] = [];

    tps.forEach((tp) => {
      const col = colTpMap[tp.id];
      if (!col) return;
      const score = extractCellScore(row.getCell(col).value);
      if (score !== null) {
        tpMap[tp.id] = score;
        tpScores.push({ tpId: tp.id, code: tp.code, score });
      }
    });

    const summativeParsed = colSummative > 0 ? extractCellScore(row.getCell(colSummative).value) : null;
    const summativeScore = summativeParsed ?? 0;

    const formativeAvg =
      tpScores.length > 0
        ? Math.round(tpScores.reduce((acc, item) => acc + item.score, 0) / tpScores.length)
        : 0;
    const finalScore =
      tpScores.length > 0 && summativeScore > 0
        ? Math.round((formativeAvg + summativeScore) / 2)
        : tpScores.length > 0
        ? formativeAvg
        : summativeScore;

    const customDesc = colDesc > 0 ? extractCellString(row.getCell(colDesc).value).slice(0, 800) : '';
    const generated = buildCompetencyDescription(student.name, tps, tpScores, finalScore);

    matched.push({
      student,
      tpMap,
      summativeScore,
      highestTpDesc: generated.highestTpDesc,
      lowestTpDesc: generated.lowestTpDesc,
      competencyDescription: customDesc || generated.competencyDescription,
    });
  }

  if (matched.length === 0 && unmatchedNames.length === 0) {
    errors.push('Tidak ada baris data nilai siswa yang ditemukan dalam file Excel.');
  }

  return { matched, unmatchedNames, errors };
}
