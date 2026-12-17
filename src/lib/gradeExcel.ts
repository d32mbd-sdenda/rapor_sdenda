import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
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
  hasImportedValues: boolean;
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

function rawCellToString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return extractCellString(value as ExcelJS.CellValue);
}

function extractRawScore(value: string): number | null {
  if (!value) return null;
  const cleaned = value.trim().replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (Number.isNaN(num)) return null;
  return clampScore(num);
}

function normalizeToken(raw: string): string {
  return raw.toLowerCase().replace(/\s+/g, ' ').trim();
}

function compactToken(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeTpHeaderCompact(raw: string): string {
  const comp = compactToken(raw)
    .replace(/^(nilai|skor|formatif|capaiantp|hasil)/, '')
    .replace(/^tp0+(\d+)/, 'tp$1');
  return comp;
}

function cleanSingleLine(raw: string): string {
  return raw.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
}

function hasByteSignature(bytes: Uint8Array, sig: number[]): boolean {
  if (bytes.length < sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[i] !== sig[i]) return false;
  }
  return true;
}

function containsAsciiOrUtf16Marker(bytes: Uint8Array, marker: string): boolean {
  try {
    const sample = bytes.subarray(0, Math.min(bytes.length, 65536));
    const latin = new TextDecoder('latin1').decode(sample);
    if (latin.includes(marker)) return true;
    const strippedNulls = latin.replace(/\u0000/g, '');
    return strippedNulls.includes(marker);
  } catch {
    return false;
  }
}

function decodeSpreadsheetText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function parseDelimitedText(text: string): string[][] {
  let clean = text.replace(/^\uFEFF/, '');
  let forcedDelimiter: string | null = null;

  const sepMatch = clean.match(/^sep=(.)\r?\n/i);
  if (sepMatch) {
    forcedDelimiter = sepMatch[1];
    clean = clean.slice(sepMatch[0].length);
  }

  const linesSample = clean.split(/\r?\n/).slice(0, 5).join('\n');
  const countChar = (ch: string) => (linesSample.match(new RegExp(ch === '\t' ? '\t' : `\\${ch}`, 'g')) || []).length;

  let delimiter = forcedDelimiter || ',';
  if (!forcedDelimiter) {
    const semiCount = countChar(';');
    const commaCount = countChar(',');
    const tabCount = countChar('\t');
    if (tabCount > semiCount && tabCount > commaCount) delimiter = '\t';
    else if (semiCount > commaCount) delimiter = ';';
    else delimiter = ',';
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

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

/**
 * Membaca file spreadsheet secara tangguh (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv/.tsv, HTML-xls)
 * menggunakan SheetJS sebagai mesin utama dan ExcelJS serta parser CSV/TSV sebagai cadangan.
 */
async function extractWorkbookMatrices(
  buffer: ArrayBuffer,
  fileName?: string
): Promise<{ sheets: string[][][]; fatalError?: string }> {
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength === 0) {
    return {
      sheets: [],
      fatalError: 'Berkas yang dipilih kosong (0 byte). Pilih file Excel (.xlsx/.xls/.csv) yang valid.',
    };
  }

  const isZip = hasByteSignature(bytes, [0x50, 0x4b]); // PK (.xlsx, .xlsm, .xlsb, .ods)
  const isOle2 = hasByteSignature(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]); // .xls / encrypted
  const isPdf = hasByteSignature(bytes, [0x25, 0x50, 0x44, 0x46]); // %PDF

  if (isPdf) {
    return {
      sheets: [],
      fatalError: 'File berformat PDF, bukan Excel. Gunakan file template .xlsx, .xls, .ods, atau .csv.',
    };
  }

  if (isOle2 && containsAsciiOrUtf16Marker(bytes, 'EncryptedPackage')) {
    return {
      sheets: [],
      fatalError:
        'File Excel diproteksi password/enkripsi. Buka file di Microsoft Excel, hapus password atau Save As sebagai .xlsx tanpa password, lalu unggah kembali.',
    };
  }

  const lowerName = (fileName || '').toLowerCase();
  const looksLikeTextFile =
    !isZip &&
    !isOle2 &&
    (lowerName.endsWith('.csv') ||
      lowerName.endsWith('.tsv') ||
      lowerName.endsWith('.txt') ||
      !bytes.subarray(0, 512).some((b) => b === 0));

  if (looksLikeTextFile) {
    const decoded = decodeSpreadsheetText(bytes);
    const trimmed = decoded.trim();
    if (trimmed && !/^<(?:!doctype|html|table|xml|\?xml)/i.test(trimmed)) {
      const csvRows = parseDelimitedText(decoded);
      if (csvRows.length > 0 && csvRows.some((r) => r.length >= 2)) {
        return { sheets: [csvRows] };
      }
    }
  }

  let primaryError: unknown = null;

  // Mesin 1: SheetJS (mendukung .xlsx, .xlsm, .xlsb, .xls BIFF & HTML, .ods, .csv)
  try {
    const wb = XLSX.read(bytes, { type: 'array', cellDates: true });
    const sheets: string[][][] = [];

    wb.SheetNames.forEach((name) => {
      const sheet = wb.Sheets[name];
      if (!sheet) return;
      const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        blankrows: false,
        raw: true,
      });

      const matrix = rawRows
        .map((r) => (Array.isArray(r) ? r.map((cell) => rawCellToString(cell)) : []))
        .filter((r) => r.some((cell) => cell !== ''));

      if (matrix.length > 0) {
        // Jika SheetJS mengurai CSV bertitik koma sebagai 1 kolom, pecah ulang dengan parser CSV lokal
        const singleColSemi =
          matrix.every((r) => r.length <= 1) &&
          matrix.some((r) => (r[0] || '').includes(';') || (r[0] || '').includes('\t'));
        if (singleColSemi) {
          const reParsed = parseDelimitedText(decodeSpreadsheetText(bytes));
          if (reParsed.length > 0) {
            sheets.push(reParsed);
            return;
          }
        }
        sheets.push(matrix);
      }
    });

    if (sheets.length > 0) {
      return { sheets };
    }
  } catch (err) {
    primaryError = err;
  }

  // Mesin 2 (Cadangan): ExcelJS
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const sheets: string[][][] = [];

    workbook.worksheets.forEach((sheet) => {
      const matrix: string[][] = [];
      for (let r = 1; r <= sheet.rowCount; r += 1) {
        const row = sheet.getRow(r);
        const colLimit = Math.max(sheet.columnCount || 0, row.cellCount || 0, 12);
        const cells: string[] = [];
        let hasValue = false;
        for (let c = 1; c <= colLimit; c += 1) {
          const val = extractCellString(row.getCell(c).value);
          if (val) hasValue = true;
          cells.push(val);
        }
        if (hasValue) matrix.push(cells);
      }
      if (matrix.length > 0) sheets.push(matrix);
    });

    if (sheets.length > 0) {
      return { sheets };
    }
  } catch (fallbackErr) {
    console.error('Gagal memuat spreadsheet (SheetJS & ExcelJS):', primaryError, fallbackErr);
    const rawMsg =
      (primaryError instanceof Error ? primaryError.message : '') ||
      (fallbackErr instanceof Error ? fallbackErr.message : '');

    if (/password|encrypt/i.test(rawMsg)) {
      return {
        sheets: [],
        fatalError:
          'File Excel terproteksi password. Buka file di Excel lalu simpan ulang (Save As .xlsx) tanpa password.',
      };
    }

    return {
      sheets: [],
      fatalError:
        'Gagal membaca file Excel. Pastikan file berformat .xlsx, .xls, .ods, atau .csv yang tidak rusak dan tidak diproteksi password.',
    };
  }

  return {
    sheets: [],
    fatalError: 'File spreadsheet tidak memiliki lembar kerja berisi data.',
  };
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

function detectTpColumns(matrix: string[][]): {
  headerRowIdx: number;
  colCode: number;
  colScope: number;
  colDesc: number;
} {
  const maxScan = Math.min(matrix.length, 30);
  for (let r = 0; r < maxScan; r += 1) {
    const row = matrix[r] || [];
    const tokens = row.slice(0, 25).map((cell) => normalizeToken(cell));

    const colCode = tokens.findIndex(
      (v) =>
        v === 'kode' ||
        v === 'kd' ||
        v === 'kode tp' ||
        v === 'kd tp' ||
        v === 'id tp' ||
        v === 'no tp' ||
        v.includes('kode tp') ||
        v.includes('kode tujuan')
    );

    const colScope = tokens.findIndex(
      (v, idx) =>
        idx !== colCode &&
        (v.includes('lingkup') ||
          v.includes('materi') ||
          v.includes('topik') ||
          v.includes('tema') ||
          v.includes('elemen') ||
          v === 'bab')
    );

    const colDesc = tokens.findIndex(
      (v, idx) =>
        idx !== colCode &&
        idx !== colScope &&
        (v.includes('rumusan') ||
          v.includes('tujuan pembelajaran') ||
          v.includes('deskripsi') ||
          v.includes('capaian') ||
          v.includes('uraian') ||
          v.includes('indikator') ||
          v === 'tujuan' ||
          v === 'tp')
    );

    if (colDesc >= 0 && (colCode >= 0 || colScope >= 0)) {
      return { headerRowIdx: r, colCode, colScope, colDesc };
    }
  }

  return { headerRowIdx: -1, colCode: -1, colScope: -1, colDesc: -1 };
}

export async function parseTpExcelFile(
  buffer: ArrayBuffer,
  fileName?: string
): Promise<{ valid: ParsedTpImportRow[]; errors: string[] }> {
  const { sheets, fatalError } = await extractWorkbookMatrices(buffer, fileName);
  if (fatalError) {
    return { valid: [], errors: [fatalError] };
  }
  if (sheets.length === 0) {
    return { valid: [], errors: ['File Excel tidak memiliki lembar kerja (worksheet) berisi data.'] };
  }

  let targetMatrix = sheets[0];
  let detected = detectTpColumns(targetMatrix);

  if (detected.headerRowIdx === -1) {
    for (let s = 1; s < sheets.length; s += 1) {
      const candidate = detectTpColumns(sheets[s]);
      if (candidate.headerRowIdx !== -1) {
        targetMatrix = sheets[s];
        detected = candidate;
        break;
      }
    }
  }

  let { headerRowIdx, colCode, colScope, colDesc } = detected;
  let startRow = headerRowIdx + 1;

  if (headerRowIdx === -1) {
    // Fallback cerdas bila file tidak memakai header standar
    const firstNonTitleIdx = targetMatrix.findIndex((row) => {
      const nonEmpty = row.filter((c) => c.trim() !== '');
      if (nonEmpty.length < 2) return false;
      const joined = normalizeToken(nonEmpty.join(' '));
      return !(
        joined.includes('daftar tujuan pembelajaran') ||
        joined.includes('kode tp') ||
        joined.includes('rumusan tujuan')
      );
    });
    startRow = firstNonTitleIdx >= 0 ? firstNonTitleIdx : 0;

    // Deteksi apakah format 2 kolom (Kode, Rumusan) atau 3 kolom (Kode, Lingkup Materi, Rumusan)
    const sampleRow = targetMatrix[startRow] || [];
    const nonEmptyCount = sampleRow.filter((c) => c.trim() !== '').length;
    if (nonEmptyCount === 2) {
      colCode = 0;
      colScope = -1;
      colDesc = 1;
    } else {
      colCode = 0;
      colScope = 1;
      colDesc = 2;
    }
  }

  const valid: ParsedTpImportRow[] = [];
  const errors: string[] = [];

  for (let r = startRow; r < targetMatrix.length; r += 1) {
    const row = targetMatrix[r] || [];
    const codeRaw = colCode >= 0 ? cleanSingleLine(row[colCode] || '') : '';
    const scopeRaw = colScope >= 0 ? cleanSingleLine(row[colScope] || '') : '';
    const descRaw = colDesc >= 0 ? cleanSingleLine(row[colDesc] || '') : '';

    if (!codeRaw && !scopeRaw && !descRaw) continue;

    // Lewati baris header jika ternyata duplikat di bawah judul
    const rowNorm = normalizeToken(`${codeRaw} ${scopeRaw} ${descRaw}`);
    if (
      (rowNorm.includes('kode tp') && rowNorm.includes('rumusan')) ||
      (normalizeToken(codeRaw) === 'kode tp' && normalizeToken(descRaw).includes('tujuan'))
    ) {
      continue;
    }

    const effectiveCode = colCode >= 0 ? codeRaw : codeRaw || `TP ${valid.length + 1}`;
    if (!effectiveCode) {
      errors.push(`Baris ${r + 1}: Kode TP wajib diisi.`);
      continue;
    }
    if (!descRaw || descRaw.length < 5) {
      errors.push(`Baris ${r + 1} (${effectiveCode.slice(0, 20)}): Rumusan TP minimal 5 karakter.`);
      continue;
    }

    const scope = (scopeRaw.length >= 2 ? scopeRaw : 'Lingkup Materi Umum').slice(0, 120);
    valid.push({
      code: effectiveCode.slice(0, 20),
      scope,
      description: descRaw.slice(0, 300),
    });

    if (valid.length >= 50) {
      errors.push('Maksimal 50 Tujuan Pembelajaran per mata pelajaran yang dapat diimpor sekaligus.');
      break;
    }
  }

  if (valid.length === 0 && errors.length === 0) {
    errors.push(
      'Tidak ditemukan baris Tujuan Pembelajaran yang valid. Pastikan terdapat kolom "Kode TP", "Lingkup Materi", dan "Rumusan Tujuan Pembelajaran".'
    );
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

function detectGradeColumns(matrix: string[][], tps: LearningObjective[]): {
  headerRowIdx: number;
  colNis: number;
  colNisn: number;
  colName: number;
  colSummative: number;
  colDesc: number;
  colTpMap: Record<string, number>;
  unmappedTpHeaders: string[];
} {
  const maxScan = Math.min(matrix.length, 30);
  for (let r = 0; r < maxScan; r += 1) {
    const row = (matrix[r] || []).slice(0, 60);
    const foundNis = row.findIndex((h) => compactToken(h) === 'nis' || compactToken(h) === 'noinduk');
    const foundNisn = row.findIndex((h) => compactToken(h) === 'nisn');
    const foundName = row.findIndex((h) => {
      const n = normalizeToken(h);
      return n.includes('nama peserta') || n.includes('nama siswa') || n.includes('nama murid') || n === 'nama';
    });

    if (foundNis >= 0 || foundNisn >= 0 || foundName >= 0) {
      let colSummative = -1;
      let colFallbackSummative = -1;
      let colDesc = -1;
      const colTpMap: Record<string, number> = {};
      const matchedTpCols = new Set<number>();

      row.forEach((h, c) => {
        if (!h) return;
        const norm = normalizeToken(h);
        const comp = compactToken(h);

        if (
          norm.includes('sumatif') ||
          comp === 'sts' ||
          comp === 'sas' ||
          comp === 'uas' ||
          comp === 'asts' ||
          comp === 'asas' ||
          comp === 'pas' ||
          comp === 'pts'
        ) {
          colSummative = c;
          return;
        }
        if (
          colFallbackSummative === -1 &&
          (norm === 'nilai akhir' ||
            norm === 'nilai rapor' ||
            norm === 'nilai mapel' ||
            norm === 'nilai' ||
            norm === 'angka')
        ) {
          colFallbackSummative = c;
          return;
        }
        if (norm.includes('deskripsi') || norm.includes('capaian kompetensi')) {
          colDesc = c;
          return;
        }

        const headerTpComp = normalizeTpHeaderCompact(h);
        tps.forEach((tp) => {
          const tpComp = normalizeTpHeaderCompact(tp.code);
          const tpNorm = normalizeToken(tp.code);
          if (!tpComp) return;
          const escapedComp = tpComp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const prefixRegex = new RegExp(`^${escapedComp}(?![0-9])`);
          if (
            headerTpComp === tpComp ||
            comp === compactToken(tp.code) ||
            norm === tpNorm ||
            norm.startsWith(`${tpNorm} `) ||
            norm.startsWith(`${tpNorm}:`) ||
            norm.startsWith(`${tpNorm}-`) ||
            prefixRegex.test(headerTpComp)
          ) {
            colTpMap[tp.id] = c;
            matchedTpCols.add(c);
          }
        });
      });

      if (colSummative === -1 && colFallbackSummative !== -1) {
        colSummative = colFallbackSummative;
      }

      const unmappedTpHeaders: string[] = [];
      row.forEach((h, c) => {
        if (!h || c === foundNis || c === foundNisn || c === foundName || c === colSummative || c === colDesc) {
          return;
        }
        if (matchedTpCols.has(c)) return;
        const headerTpComp = normalizeTpHeaderCompact(h);
        if (/^tp\d+/.test(headerTpComp) || /^tp\b/i.test(normalizeToken(h))) {
          unmappedTpHeaders.push(h.trim());
        }
      });

      return {
        headerRowIdx: r,
        colNis: foundNis,
        colNisn: foundNisn,
        colName: foundName,
        colSummative,
        colDesc,
        colTpMap,
        unmappedTpHeaders,
      };
    }
  }

  return {
    headerRowIdx: -1,
    colNis: -1,
    colNisn: -1,
    colName: -1,
    colSummative: -1,
    colDesc: -1,
    colTpMap: {},
    unmappedTpHeaders: [],
  };
}

export async function parseGradeExcelFile(
  buffer: ArrayBuffer,
  students: Student[],
  tps: LearningObjective[],
  fileName?: string
): Promise<{
  matched: ParsedGradeImportRow[];
  unmatchedNames: string[];
  warnings: string[];
  errors: string[];
}> {
  const { sheets, fatalError } = await extractWorkbookMatrices(buffer, fileName);
  if (fatalError) {
    return { matched: [], unmatchedNames: [], warnings: [], errors: [fatalError] };
  }
  if (sheets.length === 0) {
    return {
      matched: [],
      unmatchedNames: [],
      warnings: [],
      errors: ['File Excel tidak memiliki lembar kerja (worksheet) berisi data.'],
    };
  }

  let targetMatrix = sheets[0];
  let detected = detectGradeColumns(targetMatrix, tps);

  if (detected.headerRowIdx === -1) {
    for (let s = 1; s < sheets.length; s += 1) {
      const candidate = detectGradeColumns(sheets[s], tps);
      if (candidate.headerRowIdx !== -1) {
        targetMatrix = sheets[s];
        detected = candidate;
        break;
      }
    }
  }

  const { headerRowIdx, colNis, colNisn, colName, colSummative, colDesc, colTpMap, unmappedTpHeaders } =
    detected;

  if (headerRowIdx === -1) {
    return {
      matched: [],
      unmatchedNames: [],
      warnings: [],
      errors: [
        'Header kolom tidak dikenali. Pastikan menggunakan file dari "Template Nilai (.xlsx)" atau menyertakan kolom NIS / NISN / Nama Peserta Didik.',
      ],
    };
  }

  const warnings: string[] = [];
  if (tps.length === 0 && unmappedTpHeaders.length > 0) {
    warnings.push(
      `File Excel memiliki kolom TP (${unmappedTpHeaders.slice(0, 6).join(', ')}), tetapi belum ada Tujuan Pembelajaran (TP) aktif untuk kelas & mata pelajaran ini. Buka tab "Tujuan Pembelajaran" untuk menambahkan/mengimpor TP terlebih dahulu agar nilai formatif ikut tersimpan.`
    );
  } else if (unmappedTpHeaders.length > 0 && tps.length > 0) {
    warnings.push(
      `Kolom TP berikut pada Excel tidak cocok dengan Kode TP aktif (${tps.map((t) => t.code).slice(0, 6).join(', ')}): ${unmappedTpHeaders.slice(0, 6).join(', ')}.`
    );
  }

  const matched: ParsedGradeImportRow[] = [];
  const unmatchedNames: string[] = [];
  const errors: string[] = [];
  const seenStudentIds = new Set<string>();

  for (let r = headerRowIdx + 1; r < targetMatrix.length; r += 1) {
    const row = targetMatrix[r] || [];
    const rawNis = colNis >= 0 ? cleanSingleLine(row[colNis] || '') : '';
    const rawNisn = colNisn >= 0 ? cleanSingleLine(row[colNisn] || '') : '';
    const nisVal = rawNis.replace(/\.0+$/, '');
    const nisnVal = rawNisn.replace(/\.0+$/, '');
    const nisTrimZero = nisVal.replace(/^0+/, '');
    const nameVal = colName >= 0 ? cleanSingleLine(row[colName] || '') : '';

    if (!nisVal && !nisnVal && !nameVal) continue;

    const student =
      students.find((s) => nisVal && s.nis.trim().toLowerCase() === nisVal.toLowerCase()) ||
      students.find((s) => nisnVal && s.nisn && s.nisn.trim().toLowerCase() === nisnVal.toLowerCase()) ||
      students.find((s) => nameVal && normalizeToken(s.name) === normalizeToken(nameVal)) ||
      students.find(
        (s) =>
          nisTrimZero &&
          /^\d+$/.test(nisTrimZero) &&
          s.nis.trim().replace(/^0+/, '') === nisTrimZero
      );

    if (!student) {
      unmatchedNames.push(nameVal || nisVal || nisnVal || `Baris ${r + 1}`);
      continue;
    }

    if (seenStudentIds.has(student.id)) continue;
    seenStudentIds.add(student.id);

    const tpMap: Record<string, number> = {};
    const tpScores: TpScoreItem[] = [];

    tps.forEach((tp) => {
      const col = colTpMap[tp.id];
      if (col === undefined || col < 0) return;
      const score = extractRawScore(row[col] || '');
      if (score !== null) {
        tpMap[tp.id] = score;
        tpScores.push({ tpId: tp.id, code: tp.code, score });
      }
    });

    const summativeParsed = colSummative >= 0 ? extractRawScore(row[colSummative] || '') : null;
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

    const customDesc = colDesc >= 0 ? cleanSingleLine(row[colDesc] || '').slice(0, 800) : '';
    const generated = buildCompetencyDescription(student.name, tps, tpScores, finalScore);
    const hasImportedValues = tpScores.length > 0 || summativeParsed !== null || customDesc.length > 0;

    matched.push({
      student,
      tpMap,
      summativeScore,
      highestTpDesc: generated.highestTpDesc,
      lowestTpDesc: generated.lowestTpDesc,
      competencyDescription: customDesc || (hasImportedValues ? generated.competencyDescription : ''),
      hasImportedValues,
    });
  }

  if (matched.length === 0 && unmatchedNames.length === 0) {
    errors.push('Tidak ada baris data nilai siswa yang ditemukan dalam file Excel.');
  }

  return { matched, unmatchedNames, warnings, errors };
}
