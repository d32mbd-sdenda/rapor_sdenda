import {
  FaseType,
  KokurikulerDimensionPredicate,
  KokurikulerOverallPredicate,
  KokurikulerScoreItem,
  LearningObjective,
  ProgressStatus,
  SchoolClass,
  Subject,
  SubjectRaporGroup,
  TpScoreItem,
} from '../types/erapor';

export function getFaseFromGradeLevel(gradeLevel: number): FaseType {
  if (gradeLevel <= 2) return 'A';
  if (gradeLevel <= 4) return 'B';
  return 'C';
}

export function clampScore(val: number): number {
  if (Number.isNaN(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val)));
}

/**
 * Menghasilkan deskripsi capaian kompetensi otomatis Kurikulum Merdeka SD
 * sesuai format rapor: "Mencapai Kompetensi dengan sangat baik dalam hal ... Perlu peningkatan dalam hal ..."
 */
export function buildCompetencyDescription(
  studentName: string,
  tpList: LearningObjective[],
  tpScores: TpScoreItem[],
  finalScore: number
): {
  highestTpDesc: string;
  lowestTpDesc: string;
  competencyDescription: string;
} {
  const scoredEntries = tpScores
    .map((item) => {
      const tp = tpList.find((t) => t.id === item.tpId);
      return tp ? { tp, score: item.score } : null;
    })
    .filter((entry): entry is { tp: LearningObjective; score: number } => entry !== null);

  if (scoredEntries.length === 0) {
    if (finalScore >= 85) {
      return {
        highestTpDesc: 'Menunjukkan penguasaan sangat baik pada seluruh lingkup materi semester ini.',
        lowestTpDesc: '',
        competencyDescription: `Mencapai Kompetensi dengan sangat baik dalam hal memahami seluruh materi pembelajaran pada semester ini untuk ${studentName}.`,
      };
    }
    if (finalScore >= 70) {
      return {
        highestTpDesc: 'Menunjukkan penguasaan baik pada sebagian besar materi pembelajaran.',
        lowestTpDesc: '',
        competencyDescription: `Mencapai Kompetensi dengan baik dalam hal memahami materi pembelajaran secara konsisten.`,
      };
    }
    return {
      highestTpDesc: '',
      lowestTpDesc: 'Perlu peningkatan dan pendampingan lanjutan dalam memahami materi dasar.',
      competencyDescription: `Perlu peningkatan dalam hal memahami konsep-konsep dasar pembelajaran pada semester ini.`,
    };
  }

  const sorted = [...scoredEntries].sort((a, b) => b.score - a.score);
  const highest = sorted[0];
  const lowest = sorted[sorted.length - 1];

  const cleanSentence = (raw: string) => raw.trim().replace(/\.$/, '');
  const highText = cleanSentence(highest.tp.description);
  const lowText = cleanSentence(lowest.tp.description);

  const highestDesc = `Mencapai Kompetensi dengan sangat baik dalam hal ${highText}.`;

  if (sorted.length === 1 || highest.tp.id === lowest.tp.id) {
    if (highest.score >= 75) {
      return {
        highestTpDesc: highestDesc,
        lowestTpDesc: '',
        competencyDescription: highestDesc,
      };
    }
    const needHelp = `Perlu peningkatan dalam hal ${lowText}.`;
    return {
      highestTpDesc: '',
      lowestTpDesc: needHelp,
      competencyDescription: needHelp,
    };
  }

  const lowestDesc =
    lowest.score < 78
      ? `Perlu peningkatan dalam hal ${lowText}.`
      : `Perlu penguatan lanjutan dalam hal ${lowText}.`;

  const narrative = `${highestDesc}\n${lowestDesc}`;

  return {
    highestTpDesc: highestDesc,
    lowestTpDesc: lowestDesc,
    competencyDescription: narrative.slice(0, 780),
  };
}

export function computeProgressStatus(graded: number, total: number): {
  percentage: number;
  status: ProgressStatus;
} {
  if (total <= 0 || graded <= 0) {
    return { percentage: 0, status: 'Belum Mulai' };
  }
  const pct = Math.min(100, Math.round((graded / total) * 100));
  if (graded >= total) {
    return { percentage: 100, status: 'Selesai' };
  }
  return { percentage: pct, status: 'Proses' };
}

export const KOKURIKULER_8_DIMENSIONS = [
  'Keimanan dan Ketakwaan terhadap Tuhan YME',
  'Kewargaan',
  'Penalaran Kritis',
  'Kreativitas',
  'Kolaborasi',
  'Kemandirian',
  'Kesehatan',
  'Komunikasi',
];

export const KOKURIKULER_THEMES_SD = [
  'Penguatan 8 Dimensi Profil Lulusan',
  'Aku Cinta Bersih & Hidup Sehat',
  'Gaya Hidup Berkelanjutan & Peduli Lingkungan',
  'Kearifan Lokal & Budaya Nusantara',
  'Kemandirian, Disiplin & Gotong Royong',
  'Literasi, Numerasi & Kreativitas Anak',
];

export const KOKURIKULER_DIMENSION_PREDICATES: KokurikulerDimensionPredicate[] = [
  'Berkembang',
  'Cakap',
  'Mahir',
  'Sangat Baik',
];

export const KOKURIKULER_OVERALL_PREDICATES: KokurikulerOverallPredicate[] = [
  'Sangat Baik',
  'Baik',
  'Cukup',
  'Perlu Bimbingan',
];

export function buildKokurikulerNarrative(
  activityTitle: string,
  overallPredicate: KokurikulerOverallPredicate,
  scores: KokurikulerScoreItem[]
): string {
  const overallLower = overallPredicate.toLowerCase();
  const lines = [
    `Pada semester ini, ananda menunjukkan capaian yang ${overallLower} dalam penguatan profil lulusan, yang ditunjukkan melalui kegiatan kokurikuler ${activityTitle.trim()}.`,
  ];

  scores.forEach((item) => {
    const dimLower = item.dimension.trim().toLowerCase();
    const subLower = item.subDimension.trim().toLowerCase();
    const predLower = item.predicate.toLowerCase();
    if (dimLower && subLower) {
      lines.push(`Pada dimensi ${dimLower}, ananda ${predLower} dalam subdimensi ${subLower}.`);
    }
  });

  return lines.join('\n').slice(0, 980);
}

export const CURRICULUM_VERSION = '2026-merdeka-v2';

export const ALL_GRADE_LEVELS = [1, 2, 3, 4, 5, 6] as const;

export const DEFAULT_SUBJECTS: Array<Omit<Subject, 'updatedAt'>> = [
  {
    id: 'mapel_pai',
    code: 'PABP',
    name: 'Pendidikan Agama dan Budi Pekerti',
    category: 'Wajib',
    isMapelTeacher: true,
    order: 1,
    gradeLevels: [1, 2, 3, 4, 5, 6],
    raporGroup: 'wajib',
    showInRapor: true,
  },
  {
    id: 'mapel_pkn',
    code: 'PP',
    name: 'Pendidikan Pancasila',
    category: 'Wajib',
    isMapelTeacher: false,
    order: 2,
    gradeLevels: [1, 2, 3, 4, 5, 6],
    raporGroup: 'wajib',
    showInRapor: true,
  },
  {
    id: 'mapel_bin',
    code: 'BIN',
    name: 'Bahasa Indonesia',
    category: 'Wajib',
    isMapelTeacher: false,
    order: 3,
    gradeLevels: [1, 2, 3, 4, 5, 6],
    raporGroup: 'wajib',
    showInRapor: true,
  },
  {
    id: 'mapel_mtk',
    code: 'MTK',
    name: 'Matematika',
    category: 'Wajib',
    isMapelTeacher: false,
    order: 4,
    gradeLevels: [1, 2, 3, 4, 5, 6],
    raporGroup: 'wajib',
    showInRapor: true,
  },
  {
    id: 'mapel_pjok',
    code: 'PJOK',
    name: 'PJOK',
    category: 'Mapel Khusus',
    isMapelTeacher: true,
    order: 5,
    gradeLevels: [1, 2, 3, 4, 5, 6],
    raporGroup: 'wajib',
    showInRapor: true,
  },
  {
    id: 'mapel_sb',
    code: 'SBD',
    name: 'Seni dan Budaya',
    category: 'Wajib',
    isMapelTeacher: false,
    order: 6,
    gradeLevels: [1, 2, 3, 4, 5, 6],
    raporGroup: 'wajib',
    showInRapor: true,
  },
  {
    id: 'mapel_ipas',
    code: 'IPAS',
    name: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
    category: 'Wajib',
    isMapelTeacher: false,
    order: 7,
    gradeLevels: [3, 4, 5, 6],
    raporGroup: 'wajib',
    showInRapor: true,
  },
  {
    id: 'mapel_ing',
    code: 'BIG',
    name: 'Bahasa Inggris',
    category: 'Mapel Khusus',
    isMapelTeacher: true,
    order: 8,
    gradeLevels: [3, 4, 5, 6],
    raporGroup: 'wajib',
    showInRapor: true,
  },
  {
    id: 'mapel_kka',
    code: 'KKA',
    name: 'Koding dan Kecerdasan Artifisial',
    category: 'Mapel Khusus',
    isMapelTeacher: true,
    order: 9,
    gradeLevels: [5, 6],
    raporGroup: 'pilihan',
    showInRapor: true,
  },
  {
    id: 'mapel_mulok',
    code: 'BSU',
    name: 'Basa Sunda',
    category: 'Mulok',
    isMapelTeacher: true,
    order: 10,
    gradeLevels: [1, 2, 3, 4, 5, 6],
    raporGroup: 'pilihan',
    showInRapor: true,
  },
];

export const LEGACY_DEFAULT_SUBJECT_NAMES: Record<string, string[]> = {
  mapel_pai: ['Pendidikan Agama Islam dan Budi Pekerti'],
  mapel_pkn: ['Pendidikan Pancasila dan Kewarganegaraan'],
  mapel_mtk: ['Matematika (Umum)'],
  mapel_pjok: ['Pendidikan Jasmani, Olahraga, dan Kesehatan'],
  mapel_sb: ['Seni Budaya'],
  mapel_mulok: ['Muatan Lokal Bahasa Daerah'],
};

export function getEffectiveSubjectGradeLevels(subj: Pick<Subject, 'id' | 'gradeLevels'>): number[] {
  if (Array.isArray(subj.gradeLevels) && subj.gradeLevels.length > 0) {
    return subj.gradeLevels;
  }
  const preset = DEFAULT_SUBJECTS.find((d) => d.id === subj.id);
  if (preset?.gradeLevels && preset.gradeLevels.length > 0) {
    return preset.gradeLevels;
  }
  return [...ALL_GRADE_LEVELS];
}

export function getEffectiveRaporGroup(
  subj: Pick<Subject, 'id' | 'category' | 'raporGroup'>
): SubjectRaporGroup {
  if (subj.raporGroup === 'wajib' || subj.raporGroup === 'pilihan') {
    return subj.raporGroup;
  }
  if (subj.category === 'Mulok' || subj.id === 'mapel_kka') {
    return 'pilihan';
  }
  return 'wajib';
}

export function isSubjectApplicableForGrade(subj: Subject, gradeLevel?: number): boolean {
  if (!gradeLevel) return true;
  return getEffectiveSubjectGradeLevels(subj).includes(gradeLevel);
}

export function getDefaultRaporSubjectIdsForClass(
  subjects: Subject[],
  schoolClass?: SchoolClass
): string[] {
  if (schoolClass?.raporSubjectIds && schoolClass.raporSubjectIds.length > 0) {
    const validSet = new Set(subjects.map((s) => s.id));
    const filtered = schoolClass.raporSubjectIds.filter((id) => validSet.has(id));
    if (filtered.length > 0) {
      return filtered;
    }
  }
  return subjects
    .filter((s) => s.showInRapor !== false && isSubjectApplicableForGrade(s, schoolClass?.gradeLevel))
    .map((s) => s.id);
}

export function filterSubjectsForClass(subjects: Subject[], schoolClass?: SchoolClass): Subject[] {
  if (!schoolClass) return subjects;
  if (schoolClass.raporSubjectIds && schoolClass.raporSubjectIds.length > 0) {
    const allowed = new Set(schoolClass.raporSubjectIds);
    const matched = subjects.filter((s) => allowed.has(s.id));
    if (matched.length > 0) return matched;
  }
  return subjects.filter((s) => isSubjectApplicableForGrade(s, schoolClass.gradeLevel));
}

export function formatGradeRangeLabel(levels: number[]): string {
  const sorted = [...levels].sort((a, b) => a - b);
  if (sorted.length === 0) return '-';
  if (sorted.length === 6) return 'Kelas 1–6';
  if (sorted.join(',') === '1,2') return 'Kelas 1–2';
  if (sorted.join(',') === '3,4,5,6') return 'Kelas 3–6';
  if (sorted.join(',') === '5,6') return 'Kelas 5–6';
  return `Kelas ${sorted.join(', ')}`;
}

