# Security Specification — E-Rapor SD Kurikulum Merdeka

## 1. Data Invariants
1. **Role Integrity**: No user may self-assign `admin`, `wali_kelas`, or `guru_mapel` during registration unless they are the verified bootstrapped admin (`d32mbd@gmail.com`) or hold an active matching document in `staffInvites` created by an Admin.
2. **Email Verification**: Every authenticated read/write requires `request.auth.token.email_verified == true`.
3. **Class & Subject Scoping**:
   - `wali_kelas` may only read/write students, learning objectives, grades (for homeroom subjects), student reports, and P5 records belonging to their `assignedClassId`.
   - `guru_mapel` may only read students and read/write learning objectives, grades, and grade progress for classes in `assignedClassIds` AND subjects in `assignedSubjects`.
4. **Lock Enforcement**: When `schoolSettings/main.isGradesLocked == true`, non-admin teachers cannot create, update, or delete grades, learning objectives, student reports, or P5 records.
5. **PII Isolation**: `users` and `staffInvites` contain email/NIP PII and are strictly readable only by `isAdmin()` or the matching verified owner.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must match `request.time`; `createdAt` is immutable on update.
7. **ID & Boundary Validation**: All single-document path IDs match `^[a-zA-Z0-9_\-]+$` with length `<= 128`, and all strings/arrays have strict `.size()` bounds.

## 2. The "Dirty Dozen" Payloads (All Must Yield PERMISSION_DENIED)
1. **Self-Privilege Escalation**: Non-admin user creates `/users/{uid}` with `role: "admin"` without an invite.
2. **Shadow Field Injection**: Teacher creates `/grades/{id}` with extra ghost field `isApproved: true`.
3. **Spoofed Unverified Email**: User with `email: "d32mbd@gmail.com"` and `email_verified: false` attempts to write `/schoolSettings/main`.
4. **Cross-Class Grade Tampering**: `wali_kelas` of `kelas_1a` attempts to write a grade for `classId: "kelas_4a"`.
5. **Cross-Subject Grade Tampering**: `guru_mapel` assigned to `pjok` attempts to write a grade for `subjectId: "matematika"`.
6. **Locked Period Bypass**: Teacher attempts to update `/grades/{id}` while `schoolSettings/main.isGradesLocked == true`.
7. **PII Scraping (`list`)**: `guru_mapel` runs `list` on `/users` or `/staffInvites` without ownership/admin privilege.
8. **Score Range Poisoning**: Teacher submits `finalScore: 150` or `finalScore: -10` in `/grades/{id}`.
9. **ID Poisoning**: User attempts to write `/students/` with a 500-char ID or invalid characters (`../admin`).
10. **Client Timestamp Forgery**: User submits `updatedAt: Timestamp.fromDate(new Date('2099-01-01'))` instead of `serverTimestamp()`.
11. **Impersonated Author**: Teacher submits `/grades/{id}` with `teacherUid` set to another teacher's UID.
12. **Unbounded Array Exhaustion**: Teacher submits 50 items inside `tpScores` or `extracurriculars` exceeding the array cap.
