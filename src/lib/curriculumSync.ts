import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  CURRICULUM_VERSION,
  DEFAULT_SUBJECTS,
  LEGACY_DEFAULT_SUBJECT_NAMES,
} from './kompetensi';
import { SchoolSettings, Subject } from '../types/erapor';

export async function syncCurriculumStructureToFirestore(params: {
  uid: string;
  defaultSchoolSettings: Omit<SchoolSettings, 'id' | 'updatedBy' | 'updatedAt'>;
  forceResetDefaultNames?: boolean;
}): Promise<{ updatedCount: number }> {
  const { uid, defaultSchoolSettings, forceResetDefaultNames = false } = params;

  try {
    const [subjectsSnap, settingsSnap] = await Promise.all([
      getDocs(query(collection(db, 'subjects'), limit(100))),
      getDoc(doc(db, 'schoolSettings', 'main')),
    ]);

    const existingMap = new Map<string, Subject>();
    subjectsSnap.docs.forEach((d) => {
      existingMap.set(d.id, { id: d.id, ...(d.data() as Omit<Subject, 'id'>) });
    });

    const batch = writeBatch(db);
    let updatedCount = 0;

    DEFAULT_SUBJECTS.forEach((def) => {
      const existing = existingMap.get(def.id);
      if (!existing) {
        batch.set(doc(db, 'subjects', def.id), {
          code: def.code,
          name: def.name,
          category: def.category,
          isMapelTeacher: def.isMapelTeacher,
          order: def.order,
          gradeLevels: def.gradeLevels || [1, 2, 3, 4, 5, 6],
          raporGroup: def.raporGroup || 'wajib',
          showInRapor: def.showInRapor !== false,
          updatedAt: serverTimestamp(),
        });
        updatedCount += 1;
        return;
      }

      const legacyNames = LEGACY_DEFAULT_SUBJECT_NAMES[def.id] || [];
      const isLegacyName = legacyNames.includes(existing.name);
      const needsMetadata =
        !Array.isArray(existing.gradeLevels) ||
        existing.gradeLevels.length === 0 ||
        !existing.raporGroup ||
        typeof existing.showInRapor !== 'boolean';

      if (forceResetDefaultNames || isLegacyName) {
        batch.set(
          doc(db, 'subjects', def.id),
          {
            code: def.code,
            name: def.name,
            category: def.category,
            isMapelTeacher: def.isMapelTeacher,
            order: def.order,
            gradeLevels: def.gradeLevels || [1, 2, 3, 4, 5, 6],
            raporGroup: def.raporGroup || 'wajib',
            showInRapor: existing.showInRapor !== false,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        updatedCount += 1;
      } else if (needsMetadata) {
        batch.set(
          doc(db, 'subjects', def.id),
          {
            gradeLevels:
              Array.isArray(existing.gradeLevels) && existing.gradeLevels.length > 0
                ? existing.gradeLevels
                : def.gradeLevels || [1, 2, 3, 4, 5, 6],
            raporGroup: existing.raporGroup || def.raporGroup || 'wajib',
            showInRapor: typeof existing.showInRapor === 'boolean' ? existing.showInRapor : true,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        updatedCount += 1;
      }
    });

    if (settingsSnap.exists()) {
      batch.set(
        doc(db, 'schoolSettings', 'main'),
        {
          curriculumVersion: CURRICULUM_VERSION,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else {
      batch.set(doc(db, 'schoolSettings', 'main'), {
        schoolName: defaultSchoolSettings.schoolName,
        npsn: defaultSchoolSettings.npsn,
        nss: defaultSchoolSettings.nss || '',
        address: defaultSchoolSettings.address,
        postalCode: defaultSchoolSettings.postalCode || '',
        village: defaultSchoolSettings.village || '',
        district: defaultSchoolSettings.district || '',
        city: defaultSchoolSettings.city || '',
        province: defaultSchoolSettings.province || '',
        website: defaultSchoolSettings.website || '',
        email: defaultSchoolSettings.email || '',
        coverLogoUrl: defaultSchoolSettings.coverLogoUrl || '',
        coverLogoSizeMm: defaultSchoolSettings.coverLogoSizeMm || 44,
        coverLogoFrame: defaultSchoolSettings.coverLogoFrame || 'none',
        coverLogoPlacement: defaultSchoolSettings.coverLogoPlacement || 'center',
        coverTopLogoUrl: defaultSchoolSettings.coverTopLogoUrl || '',
        coverTopLogoSizeMm: defaultSchoolSettings.coverTopLogoSizeMm || 38,
        coverTopLogoFrame: defaultSchoolSettings.coverTopLogoFrame || 'none',
        hideMiddleLogo: Boolean(defaultSchoolSettings.hideMiddleLogo),
        principalName: defaultSchoolSettings.principalName,
        principalNip: defaultSchoolSettings.principalNip || '',
        isPrincipalPlt: Boolean(defaultSchoolSettings.isPrincipalPlt),
        academicYear: defaultSchoolSettings.academicYear,
        semester: defaultSchoolSettings.semester,
        reportDate: defaultSchoolSettings.reportDate || '',
        reportCity: defaultSchoolSettings.reportCity || '',
        isGradesLocked: false,
        curriculumVersion: CURRICULUM_VERSION,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return { updatedCount };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'subjects');
  }
}
