import ExcelJS from 'exceljs';
import {
  KokurikulerAssessment,
  SchoolClass,
  SchoolSettings,
  Student,
  StudentGrade,
  StudentReport,
  Subject,
} from '../types/erapor';

export interface LegerRowData {
  no: number;
  student: Student;
  scoresBySubject: Record<string, number | null>;
  totalScore: number;
  averageScore: number;
  rank: number;
  sickDays: number;
  permissionDays: number;
  absentDays: number;
  ekskulLabel: string;
  kokurikulerPredicate: string;
}

export function buildLegerRows(
  students: Student[],
  subjects: Subject[],
  grades: StudentGrade[],
  reports: StudentReport[],
  kokurikulerAssessments: KokurikulerAssessment[]
): LegerRowData[] {
  const rawRows = students.map((student) => {
    const scoresBySubject: Record<string, number | null> = {};
    let totalScore = 0;
    let gradedCount = 0;

    subjects.forEach((subj) => {
      const g = grades.find((item) => item.studentId === student.id && item.subjectId === subj.id);
      if (g) {
        scoresBySubject[subj.id] = g.finalScore;
        totalScore += g.finalScore;
        gradedCount += 1;
      } else {
        scoresBySubject[subj.id] = null;
      }
    });

    const averageScore = gradedCount > 0 ? Number((totalScore / gradedCount).toFixed(1)) : 0;
    const report = reports.find((r) => r.studentId === student.id);
    const kokurikuler = kokurikulerAssessments.find((k) => k.studentId === student.id);
    const ekskulLabel =
      report?.extracurriculars && report.extracurriculars.length > 0
        ? report.extracurriculars.map((e) => `${e.name} (${e.predicate})`).join(', ')
        : '-';

    return {
      student,
      scoresBySubject,
      totalScore,
      averageScore,
      sickDays: report?.sickDays ?? 0,
      permissionDays: report?.permissionDays ?? 0,
      absentDays: report?.absentDays ?? 0,
      ekskulLabel,
      kokurikulerPredicate: kokurikuler?.overallPredicate || '-',
    };
  });

  // Compute rank based on totalScore descending
  const sortedTotals = [...rawRows]
    .map((r) => r.totalScore)
    .sort((a, b) => b - a);

  return rawRows.map((row, idx) => ({
    no: idx + 1,
    ...row,
    rank: row.totalScore > 0 ? sortedTotals.indexOf(row.totalScore) + 1 : 0,
  }));
}

export async function exportLegerXlsx(params: {
  schoolSettings: SchoolSettings | null;
  schoolClass: SchoolClass;
  academicYear: string;
  semester: string;
  subjects: Subject[];
  rows: LegerRowData[];
}) {
  const { schoolSettings, schoolClass, academicYear, semester, subjects, rows } = params;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'E-Rapor SD Kurikulum Merdeka';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(`Leger Kelas ${schoolClass.name}`, {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: {
        left: 0.35,
        right: 0.35,
        top: 0.45,
        bottom: 0.45,
        header: 0.25,
        footer: 0.25,
      },
    },
    views: [{ state: 'frozen', xSplit: 4, ySplit: 6 }],
  });

  // Columns: No, NIS, NISN, Nama Peserta Didik, L/P, [Subjects...], Jumlah, Rata-Rata, Peringkat, S, I, A, Kokurikuler, Ekstrakurikuler
  const totalCols = 5 + subjects.length + 8;

  // Title block (Rows 1-4)
  sheet.mergeCells(1, 1, 1, totalCols);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = `LEGER NILAI HASIL BELAJAR PESERTA DIDIK — ${(schoolSettings?.schoolName || 'SEKOLAH DASAR').toUpperCase()}`;
  titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F172A' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 24;

  sheet.mergeCells(2, 1, 2, totalCols);
  const subCell = sheet.getCell(2, 1);
  subCell.value = `NPSN: ${schoolSettings?.npsn || '-'}  |  Kelas: ${schoolClass.name} (Fase ${schoolClass.fase})  |  Semester: ${semester === '1' ? '1 (Ganjil)' : '2 (Genap)'}  |  Tahun Ajaran: ${academicYear}`;
  subCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF334155' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 18;

  sheet.mergeCells(3, 1, 3, totalCols);
  const waliCell = sheet.getCell(3, 1);
  waliCell.value = `Wali Kelas: ${schoolClass.waliKelasName || '-'} (NIP. ${schoolClass.waliKelasNip || '-'})`;
  waliCell.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FF475569' } };
  waliCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(3).height = 16;

  sheet.getRow(4).height = 8;

  // Group Header Row (Row 5) & Column Header Row (Row 6)
  const headerFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E293B' },
  };
  const subHeaderFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF334155' },
  };
  const headerFont: Partial<ExcelJS.Font> = {
    name: 'Calibri',
    size: 9.5,
    bold: true,
    color: { argb: 'FFFFFFFF' },
  };
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF334155' } },
    left: { style: 'thin', color: { argb: 'FF334155' } },
    bottom: { style: 'thin', color: { argb: 'FF334155' } },
    right: { style: 'thin', color: { argb: 'FF334155' } },
  };

  // Merge vertical headers for fixed student columns (Cols 1-5)
  const fixedHeaders = ['No', 'NIS', 'NISN', 'Nama Peserta Didik', 'L/P'];
  fixedHeaders.forEach((label, idx) => {
    const col = idx + 1;
    sheet.mergeCells(5, col, 6, col);
    const c = sheet.getCell(5, col);
    c.value = label;
    c.fill = headerFill;
    c.font = headerFont;
    c.alignment = { horizontal: idx === 3 ? 'left' : 'center', vertical: 'middle', wrapText: true };
    c.border = thinBorder;
    sheet.getCell(6, col).border = thinBorder;
  });

  // Group: Nilai Mata Pelajaran
  const mapelStartCol = 6;
  const mapelEndCol = 5 + subjects.length;
  if (subjects.length > 0) {
    sheet.mergeCells(5, mapelStartCol, 5, mapelEndCol);
    const mapelGroup = sheet.getCell(5, mapelStartCol);
    mapelGroup.value = 'Nilai Akhir Mata Pelajaran';
    mapelGroup.fill = headerFill;
    mapelGroup.font = headerFont;
    mapelGroup.alignment = { horizontal: 'center', vertical: 'middle' };

    subjects.forEach((subj, idx) => {
      const col = mapelStartCol + idx;
      sheet.getCell(5, col).border = thinBorder;
      const c = sheet.getCell(6, col);
      c.value = subj.code;
      c.note = subj.name;
      c.fill = subHeaderFill;
      c.font = headerFont;
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c.border = thinBorder;
    });
  }

  // Group: Rekapitulasi (Jumlah, Rata-Rata, Peringkat)
  const rekapStart = mapelEndCol + 1;
  sheet.mergeCells(5, rekapStart, 5, rekapStart + 2);
  const rekapGroup = sheet.getCell(5, rekapStart);
  rekapGroup.value = 'Rekap Nilai';
  rekapGroup.fill = headerFill;
  rekapGroup.font = headerFont;
  rekapGroup.alignment = { horizontal: 'center', vertical: 'middle' };
  ['Jumlah', 'Rata2', 'Rank'].forEach((label, idx) => {
    const col = rekapStart + idx;
    sheet.getCell(5, col).border = thinBorder;
    const c = sheet.getCell(6, col);
    c.value = label;
    c.fill = subHeaderFill;
    c.font = headerFont;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = thinBorder;
  });

  // Group: Ketidakhadiran (S, I, A)
  const absStart = rekapStart + 3;
  sheet.mergeCells(5, absStart, 5, absStart + 2);
  const absGroup = sheet.getCell(5, absStart);
  absGroup.value = 'Absensi';
  absGroup.fill = headerFill;
  absGroup.font = headerFont;
  absGroup.alignment = { horizontal: 'center', vertical: 'middle' };
  ['S', 'I', 'A'].forEach((label, idx) => {
    const col = absStart + idx;
    sheet.getCell(5, col).border = thinBorder;
    const c = sheet.getCell(6, col);
    c.value = label;
    c.fill = subHeaderFill;
    c.font = headerFont;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = thinBorder;
  });

  // Kokurikuler & Ekstrakurikuler
  const kokCol = absStart + 3;
  const eksCol = absStart + 4;
  [
    { col: kokCol, label: 'Kokurikuler' },
    { col: eksCol, label: 'Ekstrakurikuler' },
  ].forEach(({ col, label }) => {
    sheet.mergeCells(5, col, 6, col);
    const c = sheet.getCell(5, col);
    c.value = label;
    c.fill = headerFill;
    c.font = headerFont;
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.border = thinBorder;
    sheet.getCell(6, col).border = thinBorder;
  });

  sheet.getRow(5).height = 20;
  sheet.getRow(6).height = 22;

  // Data Rows
  rows.forEach((row, rIdx) => {
    const excelRowIdx = 7 + rIdx;
    const excelRow = sheet.getRow(excelRowIdx);
    excelRow.height = 19;

    const isEven = rIdx % 2 === 1;
    const rowBg: ExcelJS.Fill | undefined = isEven
      ? { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
      : undefined;

    const values: Array<string | number> = [
      row.no,
      row.student.nis,
      row.student.nisn || '-',
      row.student.name,
      row.student.gender,
      ...subjects.map((s) => {
        const val = row.scoresBySubject[s.id];
        return val === null || val === undefined ? '-' : val;
      }),
      row.totalScore > 0 ? row.totalScore : '-',
      row.averageScore > 0 ? row.averageScore : '-',
      row.rank > 0 ? row.rank : '-',
      row.sickDays,
      row.permissionDays,
      row.absentDays,
      row.kokurikulerPredicate,
      row.ekskulLabel,
    ];

    values.forEach((val, cIdx) => {
      const cell = excelRow.getCell(cIdx + 1);
      cell.value = val;
      cell.font = {
        name: 'Calibri',
        size: 9.5,
        bold: cIdx === 3 || cIdx === mapelEndCol + 2,
        color: { argb: 'FF0F172A' },
      };
      if (rowBg) cell.fill = rowBg;
      cell.border = thinBorder;
      cell.alignment = {
        horizontal: cIdx === 3 || cIdx === totalCols - 1 ? 'left' : 'center',
        vertical: 'middle',
        wrapText: cIdx === totalCols - 1,
      };
      if (cIdx === mapelEndCol + 2 && typeof val === 'number') {
        cell.numFmt = '0.0';
      }
    });
  });

  // Summary Footer Row (Rata-Rata Kelas)
  const summaryRowIdx = 7 + rows.length;
  const summaryRow = sheet.getRow(summaryRowIdx);
  summaryRow.height = 20;
  sheet.mergeCells(summaryRowIdx, 1, summaryRowIdx, 5);
  const sumLabel = summaryRow.getCell(1);
  sumLabel.value = 'Rata-Rata Nilai Kelas';
  sumLabel.font = { name: 'Calibri', size: 9.5, bold: true };
  sumLabel.alignment = { horizontal: 'right', vertical: 'middle' };

  for (let c = 1; c <= totalCols; c += 1) {
    const cell = summaryRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.border = thinBorder;
  }

  subjects.forEach((s, idx) => {
    const col = mapelStartCol + idx;
    const validScores = rows
      .map((r) => r.scoresBySubject[s.id])
      .filter((v): v is number => typeof v === 'number');
    const avg =
      validScores.length > 0
        ? Number((validScores.reduce((acc, v) => acc + v, 0) / validScores.length).toFixed(1))
        : '-';
    const cell = summaryRow.getCell(col);
    cell.value = avg;
    cell.font = { name: 'Calibri', size: 9.5, bold: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    if (typeof avg === 'number') cell.numFmt = '0.0';
  });

  const validAvgs = rows.filter((r) => r.averageScore > 0).map((r) => r.averageScore);
  const classAvg =
    validAvgs.length > 0
      ? Number((validAvgs.reduce((acc, v) => acc + v, 0) / validAvgs.length).toFixed(1))
      : '-';
  const avgCell = summaryRow.getCell(rekapStart + 1);
  avgCell.value = classAvg;
  avgCell.font = { name: 'Calibri', size: 9.5, bold: true };
  avgCell.alignment = { horizontal: 'center', vertical: 'middle' };
  if (typeof classAvg === 'number') avgCell.numFmt = '0.0';

  // Signature block below table
  const signStartRow = summaryRowIdx + 2;
  const principalTitle = schoolSettings?.isPrincipalPlt ? 'Plt. Kepala Sekolah' : 'Kepala Sekolah';
  const cityDate = `${schoolSettings?.reportCity || 'Jakarta'}, ${schoolSettings?.reportDate || ''}`;

  sheet.getCell(signStartRow, 2).value = 'Mengetahui,';
  sheet.getCell(signStartRow + 1, 2).value = principalTitle;
  sheet.getCell(signStartRow + 5, 2).value = schoolSettings?.principalName || '-';
  sheet.getCell(signStartRow + 5, 2).font = { name: 'Calibri', size: 9.5, bold: true, underline: true };
  sheet.getCell(signStartRow + 6, 2).value = `NIP. ${schoolSettings?.principalNip || '-'}`;

  const rightSignCol = Math.max(6, totalCols - 2);
  sheet.getCell(signStartRow, rightSignCol).value = cityDate;
  sheet.getCell(signStartRow + 1, rightSignCol).value = `Wali Kelas ${schoolClass.name}`;
  sheet.getCell(signStartRow + 5, rightSignCol).value = schoolClass.waliKelasName || '-';
  sheet.getCell(signStartRow + 5, rightSignCol).font = { name: 'Calibri', size: 9.5, bold: true, underline: true };
  sheet.getCell(signStartRow + 6, rightSignCol).value = `NIP. ${schoolClass.waliKelasNip || '-'}`;

  // Precision Column Widths
  sheet.getColumn(1).width = 4.5;
  sheet.getColumn(2).width = 11;
  sheet.getColumn(3).width = 12.5;
  sheet.getColumn(4).width = 25;
  sheet.getColumn(5).width = 5;
  subjects.forEach((_, idx) => {
    sheet.getColumn(mapelStartCol + idx).width = 7.2;
  });
  sheet.getColumn(rekapStart).width = 7.5;
  sheet.getColumn(rekapStart + 1).width = 7.5;
  sheet.getColumn(rekapStart + 2).width = 6;
  sheet.getColumn(absStart).width = 4.5;
  sheet.getColumn(absStart + 1).width = 4.5;
  sheet.getColumn(absStart + 2).width = 4.5;
  sheet.getColumn(kokCol).width = 13;
  sheet.getColumn(eksCol).width = 22;

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const safeYear = academicYear.replace(/[^a-zA-Z0-9]/g, '_');
  link.setAttribute('download', `Leger_Nilai_Kelas_${schoolClass.name}_Sem${semester}_${safeYear}.xlsx`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
