import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCollectFeesAllocation,
  computeIncompleteOnboarding,
  computeTeacherAllocationMatrix,
  filterStudentVisibleItems,
  generateNextAdmissionNumber,
  resolveParentTargetUserIds,
  validateUnifiedAdmission,
  type UnifiedAdmissionDraft,
} from '../src/services/erpWorkflowsEngine.ts';
import type {
  ParentRecord,
  RfidCard,
  SchoolClass,
  SchoolSection,
  StudentFeeAssignment,
  StudentParentLink,
  StudentRecord,
  SubjectItem,
  TeacherAssignment,
  TeacherRecord,
  TimetableSlot,
} from '../src/types/school.ts';

const baseStudent = (overrides: Partial<StudentRecord> = {}): StudentRecord => ({
  id: 'stu-1',
  user_id: null,
  admission_number: 'RIS-2026-0001',
  full_name: 'Aarav Sharma',
  date_of_birth: '2012-04-10',
  gender: 'Male',
  class_id: 'cls-6',
  section_id: 'sec-6a',
  roll_number: '1',
  guardian_name: 'Rajesh Sharma',
  phone: '9876543210',
  email: '',
  address: 'Delhi',
  blood_group: 'O+',
  photo_url: '',
  documents: [],
  is_active: true,
  is_sample: true,
  created_at: '2026-04-01',
  ...overrides,
});

const baseDraft = (overrides: Partial<UnifiedAdmissionDraft> = {}): UnifiedAdmissionDraft => ({
  admissionNumber: 'RIS-2026-0002',
  fullName: 'Ananya Verma',
  dateOfBirth: '2013-02-14',
  gender: 'Female',
  classId: 'cls-6',
  sectionId: 'sec-6a',
  rollNumber: '2',
  phone: '9811112222',
  email: '',
  address: 'New Delhi',
  bloodGroup: 'A+',
  photoUrl: '',
  guardianName: 'Sunita Verma',
  guardianPhone: '9811112222',
  guardianEmail: 'sunita@example.com',
  guardianRelation: 'Mother',
  existingParentId: null,
  createStudentLogin: true,
  createParentLogin: true,
  rfidCardUid: '',
  deferRfid: true,
  transportRouteId: null,
  transportStopId: null,
  assignClassFees: true,
  ...overrides,
});

test('generateNextAdmissionNumber increments numeric suffix safely', () => {
  const next = generateNextAdmissionNumber(
    [
      { admission_number: 'RIS-2026-0004' },
      { admission_number: 'RIS-2026-0019' },
      { admission_number: 'RIS-2025-0011' },
    ],
    2026
  );
  assert.equal(next, 'RIS-2026-0020');
});

test('validateUnifiedAdmission rejects duplicate admission number and duplicate active RFID UID', () => {
  const students = [baseStudent({ admission_number: 'RIS-2026-0001' })];
  const cards: RfidCard[] = [
    {
      id: 'c-1',
      card_uid: 'A1B2C3D4',
      student_id: 'stu-1',
      status: 'Active',
      issued_at: '2026-04-01',
      deactivated_at: '',
      replaced_by_card_id: null,
      notes: '',
    },
  ];

  const dupAdm = validateUnifiedAdmission(
    baseDraft({ admissionNumber: 'ris-2026-0001' }),
    students,
    cards
  );
  assert.equal(dupAdm.valid, false);
  assert.ok(dupAdm.errors.some((e) => e.includes('already exists')));

  const dupRfid = validateUnifiedAdmission(
    baseDraft({ deferRfid: false, rfidCardUid: 'a1b2c3d4' }),
    students,
    cards
  );
  assert.equal(dupRfid.valid, false);
  assert.ok(dupRfid.errors.some((e) => e.includes('RFID card UID')));

  const ok = validateUnifiedAdmission(baseDraft(), students, cards);
  assert.equal(ok.valid, true);
});

test('computeIncompleteOnboarding detects missing parent, account, RFID, and fee assignment', () => {
  const sComplete = baseStudent({ id: 'stu-ok', user_id: 'usr-ok' });
  const sMissing = baseStudent({ id: 'stu-gap', user_id: null });
  const cards: RfidCard[] = [
    {
      id: 'c-ok',
      card_uid: 'CARD0001',
      student_id: 'stu-ok',
      status: 'Active',
      issued_at: '2026-04-01',
      deactivated_at: '',
      replaced_by_card_id: null,
      notes: '',
    },
  ];
  const links: StudentParentLink[] = [
    { id: 'sp-1', student_id: 'stu-ok', parent_id: 'par-1', relationship: 'Father' },
  ];
  const fees: StudentFeeAssignment[] = [
    {
      id: 'fa-1',
      student_id: 'stu-ok',
      academic_session_id: 'sess-1',
      fee_structure_id: 'fs-1',
      fee_category_id: 'fc-1',
      component_name: 'Tuition',
      installment_label: 'Q1',
      base_amount: 5000,
      discount_amount: 0,
      late_fee_amount: 0,
      amount_paid: 0,
      due_date: '2026-05-01',
      status: 'Pending',
      is_carried_forward: false,
      carried_from_session_id: null,
      created_at: '2026-04-01',
    },
  ];

  const items = computeIncompleteOnboarding({
    students: [sComplete, sMissing],
    rfidCards: cards,
    studentParents: links,
    feeAssignments: fees,
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].studentId, 'stu-gap');
  assert.equal(items[0].missingRfidCard, true);
  assert.equal(items[0].missingLinkedParent, true);
  assert.equal(items[0].missingStudentAccount, true);
  assert.equal(items[0].missingFeeAssignment, true);
  assert.equal(items[0].completedSteps, 0);
});

test('computeTeacherAllocationMatrix supports multi-class teacher, flags vacancies, duplicate class teachers, and overload', () => {
  const classes: SchoolClass[] = [
    { id: 'cls-6', name: 'Class 6', academic_year: '2026-27', display_order: 6 },
    { id: 'cls-7', name: 'Class 7', academic_year: '2026-27', display_order: 7 },
    { id: 'cls-8', name: 'Class 8', academic_year: '2026-27', display_order: 8 },
  ];
  const sections: SchoolSection[] = [
    { id: 'sec-6a', class_id: 'cls-6', name: 'A', class_teacher_id: 'tch-1', room_number: '101' },
    { id: 'sec-7b', class_id: 'cls-7', name: 'B', class_teacher_id: null, room_number: '102' },
    { id: 'sec-8a', class_id: 'cls-8', name: 'A', class_teacher_id: 'tch-1', room_number: '103' },
  ];
  const subjects: SubjectItem[] = [
    { id: 'sub-m6', class_id: 'cls-6', name: 'Mathematics', code: 'M6' },
    { id: 'sub-m7', class_id: 'cls-7', name: 'Mathematics', code: 'M7' },
    { id: 'sub-s8', class_id: 'cls-8', name: 'Science', code: 'S8' },
    { id: 'sub-e8', class_id: 'cls-8', name: 'English', code: 'E8' },
  ];
  const teachers: TeacherRecord[] = [
    {
      id: 'tch-1',
      user_id: null,
      employee_id: 'EMP-1',
      full_name: 'Ms. Priya Nair',
      email: 'priya@school.in',
      phone: '9999999999',
      designation: 'TGT',
      qualification: 'M.Sc',
      subjects: ['Mathematics', 'Science'],
      joining_date: '2020-01-01',
      can_edit_attendance: true,
      can_message_parents: true,
      attendance_status_today: 'Present',
      is_active: true,
      is_sample: true,
    },
    {
      id: 'tch-2',
      user_id: null,
      employee_id: 'EMP-2',
      full_name: 'Mr. Vikram Rao',
      email: 'vikram@school.in',
      phone: '8888888888',
      designation: 'TGT',
      qualification: 'B.Ed',
      subjects: ['General'],
      joining_date: '2021-01-01',
      can_edit_attendance: true,
      can_message_parents: true,
      attendance_status_today: 'Present',
      is_active: true,
      is_sample: true,
    },
  ];
  const tas: TeacherAssignment[] = [
    { id: 'ta-1', teacher_id: 'tch-1', class_id: 'cls-6', section_id: 'sec-6a', subject_id: 'sub-m6', is_class_teacher: true },
    { id: 'ta-2', teacher_id: 'tch-1', class_id: 'cls-7', section_id: 'sec-7b', subject_id: 'sub-m7', is_class_teacher: false },
    { id: 'ta-3', teacher_id: 'tch-1', class_id: 'cls-8', section_id: 'sec-8a', subject_id: 'sub-s8', is_class_teacher: true },
    { id: 'ta-4', teacher_id: 'tch-2', class_id: 'cls-8', section_id: 'sec-8a', subject_id: 'sub-s8', is_class_teacher: true },
  ];
  const timetable: TimetableSlot[] = [
    { id: 'tt-1', class_id: 'cls-6', section_id: 'sec-6a', day_of_week: 'Monday', period_number: 1, time_range: '08:00', subject_id: 'sub-m6', teacher_id: 'tch-1', room: '101' },
    { id: 'tt-2', class_id: 'cls-7', section_id: 'sec-7b', day_of_week: 'Monday', period_number: 2, time_range: '08:45', subject_id: 'sub-m7', teacher_id: 'tch-1', room: '102' },
    { id: 'tt-3', class_id: 'cls-8', section_id: 'sec-8a', day_of_week: 'Monday', period_number: 3, time_range: '09:30', subject_id: 'sub-s8', teacher_id: 'tch-1', room: '103' },
  ];

  const matrix = computeTeacherAllocationMatrix({
    classes,
    sections,
    subjects,
    teachers,
    teacherAssignments: tas,
    timetable,
    defaultMaxWeeklyPeriods: 2,
  });

  // sub-e8 in sec-8a is vacant
  assert.equal(matrix.vacancies.length, 1);
  assert.equal(matrix.vacancies[0].subjectId, 'sub-e8');
  // sec-8a has duplicate class teachers (tch-1 & tch-2)
  assert.equal(matrix.duplicateClassTeacherSections.length, 1);
  assert.equal(matrix.duplicateClassTeacherSections[0].sectionId, 'sec-8a');
  // tch-1 has 3 periods > max 2
  assert.equal(matrix.overloadedTeachers.length, 1);
  assert.equal(matrix.overloadedTeachers[0].teacherId, 'tch-1');
  assert.equal(matrix.overloadedTeachers[0].assignedSectionsCount, 3);
});

test('filterStudentVisibleItems strictly isolates section-specific homework and timetable', () => {
  const student = { class_id: 'cls-10', section_id: 'sec-10a' };
  const homework = [
    { id: 'hw-a', class_id: 'cls-10', section_id: 'sec-10a' },
    { id: 'hw-b', class_id: 'cls-10', section_id: 'sec-10b' },
    { id: 'hw-all', class_id: 'cls-10', section_id: null },
    { id: 'hw-other', class_id: 'cls-9', section_id: 'sec-9a' },
  ];

  const strictTimetable = filterStudentVisibleItems(homework, student, false);
  assert.deepEqual(
    strictTimetable.map((x) => x.id),
    ['hw-a']
  );

  const materialsWithWholeClass = filterStudentVisibleItems(homework, student, true);
  assert.deepEqual(
    materialsWithWholeClass.map((x) => x.id),
    ['hw-a', 'hw-all']
  );
});

test('resolveParentTargetUserIds returns only linked guardian user IDs and avoids broadcast in production', () => {
  const parents: ParentRecord[] = [
    {
      id: 'par-1',
      user_id: 'auth-u1',
      full_name: 'Parent A',
      email: 'a@example.com',
      phone: '1111111111',
      occupation: '',
      address: '',
      can_message_teachers: true,
      is_active: true,
      is_sample: false,
    },
    {
      id: 'par-2',
      user_id: null,
      full_name: 'Unlinked Auth Parent',
      email: 'b@example.com',
      phone: '2222222222',
      occupation: '',
      address: '',
      can_message_teachers: true,
      is_active: true,
      is_sample: false,
    },
  ];
  const links: StudentParentLink[] = [
    { id: 'sp-1', student_id: 'stu-1', parent_id: 'par-1', relationship: 'Father' },
    { id: 'sp-2', student_id: 'stu-2', parent_id: 'par-2', relationship: 'Mother' },
  ];

  assert.deepEqual(
    resolveParentTargetUserIds({
      studentId: 'stu-1',
      studentParents: links,
      parents,
      isProductionMode: true,
    }),
    ['auth-u1']
  );
  // In production mode, parent without user_id yields [] instead of leaking a raw ID or broadcasting
  assert.deepEqual(
    resolveParentTargetUserIds({
      studentId: 'stu-2',
      studentParents: links,
      parents,
      isProductionMode: true,
    }),
    []
  );
});

test('computeCollectFeesAllocation enforces explicit selection and prevents over-payment', () => {
  const assignments: StudentFeeAssignment[] = [
    {
      id: 'fa-tuition',
      student_id: 'stu-1',
      academic_session_id: 'sess-1',
      fee_structure_id: 'fs-1',
      fee_category_id: 'fc-tui',
      component_name: 'Tuition Fee',
      installment_label: 'Q1',
      base_amount: 10000,
      discount_amount: 1000,
      late_fee_amount: 0,
      amount_paid: 2000,
      due_date: '2026-04-10',
      status: 'Partial',
      is_carried_forward: false,
      carried_from_session_id: null,
      created_at: '2026-04-01',
    },
    {
      id: 'fa-bus',
      student_id: 'stu-1',
      academic_session_id: 'sess-1',
      fee_structure_id: 'fs-1',
      fee_category_id: 'fc-bus',
      component_name: 'Transport Fee',
      installment_label: 'Q1',
      base_amount: 3000,
      discount_amount: 0,
      late_fee_amount: 0,
      amount_paid: 0,
      due_date: '2026-04-15',
      status: 'Pending',
      is_carried_forward: false,
      carried_from_session_id: null,
      created_at: '2026-04-01',
    },
  ];

  // Empty selection blocked
  const emptySel = computeCollectFeesAllocation({
    assignments,
    selectedAssignmentIds: [],
    enteredAmount: 5000,
  });
  assert.equal(emptySel.valid, false);

  // Overpayment blocked (remaining on tuition = 7000)
  const overPay = computeCollectFeesAllocation({
    assignments,
    selectedAssignmentIds: ['fa-tuition'],
    enteredAmount: 8000,
  });
  assert.equal(overPay.valid, false);

  // Exact partial allocation across selected heads only
  const partial = computeCollectFeesAllocation({
    assignments,
    selectedAssignmentIds: ['fa-tuition', 'fa-bus'],
    enteredAmount: 8500,
  });
  assert.equal(partial.valid, true);
  assert.equal(partial.allocations.length, 2);
  assert.equal(partial.allocations[0].allocated_amount, 7000);
  assert.equal(partial.allocations[0].remaining_after, 0);
  assert.equal(partial.allocations[1].allocated_amount, 1500);
  assert.equal(partial.allocations[1].remaining_after, 1500);
});
