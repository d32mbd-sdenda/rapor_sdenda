export type UserRole = 'admin' | 'wali_kelas' | 'guru_mapel';
export type FaseType = 'A' | 'B' | 'C';
export type SemesterType = '1' | '2';
export type SubjectCategory = 'Wajib' | 'Mapel Khusus' | 'Mulok';
export type SubjectRaporGroup = 'wajib' | 'pilihan';
export type KokurikulerDimensionPredicate = 'Berkembang' | 'Cakap' | 'Mahir' | 'Sangat Baik';
export type KokurikulerOverallPredicate = 'Sangat Baik' | 'Baik' | 'Cukup' | 'Perlu Bimbingan';
export type ProgressStatus = 'Belum Mulai' | 'Proses' | 'Selesai';
export type PromotionStatus = 'Naik Kelas' | 'Tinggal Kelas' | 'Lulus' | 'Belum Ditentukan';

export const VALID_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

export const FIELD_LIMITS = {
  schoolName: 120,
  npsn: 20,
  nss: 30,
  address: 250,
  principalName: 100,
  principalNip: 30,
  academicYear: 20,
  reportDate: 40,
  reportCity: 80,
  displayName: 100,
  username: 60,
  email: 150,
  nip: 30,
  className: 30,
  subjectCode: 20,
  subjectName: 80,
  studentNis: 20,
  studentName: 100,
  tpCode: 20,
  tpScope: 120,
  tpDesc: 300,
  competencyDesc: 800,
  homeroomNote: 600,
  kokurikulerTitle: 180,
  kokurikulerTheme: 120,
  kokurikulerNarrative: 1000,
  maxTpScores: 15,
  maxExtracurriculars: 5,
  maxKokurikulerDimensions: 8,
  maxAssignedClasses: 24,
  maxAssignedSubjects: 20,
} as const;

export type CoverLogoFrame = 'none' | 'square' | 'circle';
export type CoverLogoPlacement = 'center' | 'top' | 'top_only';

export interface SchoolSettings {
  id: string;
  schoolName: string;
  npsn: string;
  nss?: string;
  address: string;
  postalCode?: string;
  village?: string;
  district?: string;
  city?: string;
  province?: string;
  website?: string;
  email?: string;
  coverLogoUrl?: string;
  coverLogoSizeMm?: number;
  coverLogoFrame?: CoverLogoFrame;
  coverLogoPlacement?: CoverLogoPlacement;
  coverTopLogoUrl?: string;
  coverTopLogoSizeMm?: number;
  coverTopLogoFrame?: CoverLogoFrame;
  hideMiddleLogo?: boolean;
  principalName: string;
  principalNip?: string;
  isPrincipalPlt?: boolean;
  academicYear: string;
  semester: SemesterType;
  reportDate?: string;
  reportCity?: string;
  isGradesLocked: boolean;
  curriculumVersion?: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  username?: string;
  email: string;
  displayName: string;
  nip?: string;
  role: UserRole;
  assignedClassId?: string;
  assignedClassIds?: string[];
  assignedSubjects?: string[];
  inviteId?: string;
  provisionedByAdmin?: boolean;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffInvite {
  id: string;
  username?: string;
  email: string;
  displayName: string;
  nip?: string;
  role: UserRole;
  assignedClassId?: string;
  assignedClassIds?: string[];
  assignedSubjects?: string[];
  isActive: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SchoolClass {
  id: string;
  name: string;
  gradeLevel: number;
  fase: FaseType;
  waliKelasUid?: string;
  waliKelasName?: string;
  waliKelasNip?: string;
  academicYear: string;
  raporSubjectIds?: string[];
  updatedAt?: unknown;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  category: SubjectCategory;
  isMapelTeacher: boolean;
  order: number;
  gradeLevels?: number[];
  raporGroup?: SubjectRaporGroup;
  showInRapor?: boolean;
  updatedAt?: unknown;
}

export interface Student {
  id: string;
  nis: string;
  nisn?: string;
  name: string;
  nickname?: string;
  birthPlace?: string;
  birthDate?: string;
  gender: 'L' | 'P';
  religion?: string;
  familyStatus?: string;
  childOrder?: number;
  classId: string;
  className: string;
  fase: FaseType;
  previousSchool?: string;
  acceptedDate?: string;
  acceptedClass?: string;
  address?: string;
  rtRw?: string;
  village?: string;
  district?: string;
  city?: string;
  fatherName?: string;
  motherName?: string;
  fatherJob?: string;
  motherJob?: string;
  guardianName?: string;
  guardianAddress?: string;
  guardianPhone?: string;
  guardianJob?: string;
  parentName?: string;
  parentAddressSameAsStudent?: boolean;
  parentAddress?: string;
  phone?: string;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface LearningObjective {
  id: string;
  classId: string;
  subjectId: string;
  semester: SemesterType;
  academicYear: string;
  code: string;
  scope: string;
  description: string;
  order: number;
  createdBy: string;
  updatedAt?: unknown;
}

export interface TpScoreItem {
  tpId: string;
  code: string;
  score: number;
}

export interface StudentGrade {
  id: string;
  academicYear: string;
  semester: SemesterType;
  classId: string;
  subjectId: string;
  studentId: string;
  tpScores: TpScoreItem[];
  formativeAvg: number;
  summativeScore: number;
  finalScore: number;
  highestTpDesc?: string;
  lowestTpDesc?: string;
  competencyDescription: string;
  teacherUid: string;
  teacherName: string;
  updatedAt?: unknown;
}

export interface ExtracurricularItem {
  name: string;
  predicate: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Kurang';
  description: string;
}

export interface StudentReport {
  id: string;
  academicYear: string;
  semester: SemesterType;
  classId: string;
  studentId: string;
  extracurriculars: ExtracurricularItem[];
  sickDays: number;
  permissionDays: number;
  absentDays: number;
  homeroomNote: string;
  promotionStatus: PromotionStatus;
  nextGradeLabel?: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface KokurikulerDimensionItem {
  dimension: string;
  subDimension: string;
}

export interface KokurikulerActivity {
  id: string;
  academicYear: string;
  semester: SemesterType;
  classId: string;
  title: string;
  theme?: string;
  description?: string;
  dimensions: KokurikulerDimensionItem[];
  createdBy: string;
  updatedAt?: unknown;
}

export interface KokurikulerScoreItem {
  dimension: string;
  subDimension: string;
  predicate: KokurikulerDimensionPredicate;
}

export interface KokurikulerAssessment {
  id: string;
  activityId: string;
  classId: string;
  studentId: string;
  academicYear: string;
  semester: SemesterType;
  overallPredicate: KokurikulerOverallPredicate;
  scores: KokurikulerScoreItem[];
  narrative: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface GradeProgress {
  id: string;
  academicYear: string;
  semester: SemesterType;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  totalStudents: number;
  gradedStudents: number;
  percentage: number;
  status: ProgressStatus;
  lastTeacherName: string;
  updatedBy: string;
  updatedAt?: unknown;
}
