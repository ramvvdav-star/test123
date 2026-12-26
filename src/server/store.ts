import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ErpDatabase, AuditLogEntry, SecurityIncident } from '../shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'erp-store.json');

export function createSeedDatabase(): ErpDatabase {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  return {
    meta: {
      version: 2,
      school: {
        name: 'Royal International School',
        tagline: 'Excellence, Integrity, Global Citizenship',
        board: 'CBSE Affiliated',
        affiliation_code: '2730491',
        established_year: 2012,
        academic_year: '2026-27',
        address: 'Sector 24, Institutional Area, New Delhi - 110075',
        phone: '+91 11 4500 2200',
        email: 'admissions@royalinternational.edu.in',
        late_cutoff_time: '08:15',
        rfid_cooldown_seconds: 180,
        upi_id: 'royalschool@icici',
      },
      receipt_seq: 1003,
      setup_completed: false,
      admin_passcode_hash: null,
      admin_passcode_salt: null,
      last_backup_meta: null,
    },
    classes: [
      { id: 'cls-9', name: 'Class IX', stage: 'Secondary', numeric_order: 9 },
      { id: 'cls-10', name: 'Class X', stage: 'Secondary', numeric_order: 10 },
      { id: 'cls-11', name: 'Class XI', stage: 'Senior Secondary', numeric_order: 11 },
    ],
    sections: [
      { id: 'sec-9a', class_id: 'cls-9', name: 'A', room_number: 'B-101', class_teacher_id: 'tch-2', capacity: 36 },
      { id: 'sec-9b', class_id: 'cls-9', name: 'B', room_number: 'B-102', class_teacher_id: 'tch-3', capacity: 36 },
      { id: 'sec-10a', class_id: 'cls-10', name: 'A', room_number: 'A-201', class_teacher_id: 'tch-1', capacity: 36 },
      { id: 'sec-10b', class_id: 'cls-10', name: 'B', room_number: 'A-202', class_teacher_id: 'tch-4', capacity: 36 },
      { id: 'sec-11s', class_id: 'cls-11', name: 'Science', room_number: 'C-301', class_teacher_id: 'tch-1', capacity: 32 },
    ],
    accounts: [
      {
        id: 'acc-super',
        email: 'superadmin@ris.sandbox',
        full_name: 'Arvind Deshmukh',
        role: 'super_admin',
        status: 'Active',
        linked_entity_type: 'admin',
        linked_entity_id: 'adm-super',
        must_change_password: false,
        mfa_enabled: true,
        token_version: 1,
        failed_login_attempts: 0,
        locked_until: null,
        created_by_id: null,
        created_by_name: 'System Bootstrap',
        created_by_role: 'system',
        created_at: '2026-04-01T08:00:00.000Z',
        updated_at: nowIso,
        last_login_at: nowIso,
        is_sample: true,
      },
      {
        id: 'acc-admin',
        email: 'admin@ris.sandbox',
        full_name: 'Nandini Kulkarni',
        role: 'admin',
        status: 'Active',
        linked_entity_type: 'admin',
        linked_entity_id: 'adm-main',
        must_change_password: false,
        mfa_enabled: false,
        token_version: 1,
        failed_login_attempts: 0,
        locked_until: null,
        created_by_id: 'acc-super',
        created_by_name: 'Arvind Deshmukh',
        created_by_role: 'super_admin',
        created_at: '2026-04-01T08:15:00.000Z',
        updated_at: nowIso,
        last_login_at: yesterday + 'T09:10:00.000Z',
        is_sample: true,
      },
      {
        id: 'acc-principal',
        email: 'principal@ris.sandbox',
        full_name: 'Dr. Kavita Menon',
        role: 'principal',
        status: 'Active',
        linked_entity_type: 'employee',
        linked_entity_id: 'emp-principal',
        must_change_password: false,
        mfa_enabled: true,
        token_version: 1,
        failed_login_attempts: 0,
        locked_until: null,
        created_by_id: 'acc-super',
        created_by_name: 'Arvind Deshmukh',
        created_by_role: 'super_admin',
        created_at: '2026-04-01T08:20:00.000Z',
        updated_at: nowIso,
        last_login_at: today + 'T08:02:00.000Z',
        is_sample: true,
      },
      {
        id: 'acc-accountant',
        email: 'accountant@ris.sandbox',
        full_name: 'Rohan Malhotra',
        role: 'accountant',
        status: 'Active',
        linked_entity_type: 'employee',
        linked_entity_id: 'emp-2',
        must_change_password: false,
        mfa_enabled: false,
        token_version: 1,
        failed_login_attempts: 0,
        locked_until: null,
        created_by_id: 'acc-admin',
        created_by_name: 'Nandini Kulkarni',
        created_by_role: 'admin',
        created_at: '2026-04-01T08:30:00.000Z',
        updated_at: nowIso,
        last_login_at: today + 'T08:45:00.000Z',
        is_sample: true,
      },
      {
        id: 'acc-tch-1',
        email: 'meera.iyer@ris.sandbox',
        full_name: 'Dr. Meera Iyer',
        role: 'teacher',
        status: 'Active',
        linked_entity_type: 'teacher',
        linked_entity_id: 'tch-1',
        must_change_password: false,
        mfa_enabled: false,
        token_version: 1,
        failed_login_attempts: 0,
        locked_until: null,
        created_by_id: 'acc-principal',
        created_by_name: 'Dr. Kavita Menon',
        created_by_role: 'principal',
        created_at: '2026-04-02T09:00:00.000Z',
        updated_at: nowIso,
        last_login_at: today + 'T07:55:00.000Z',
        is_sample: true,
      },
      {
        id: 'acc-parent-1',
        email: 'rajesh.verma@ris.sandbox',
        full_name: 'Rajesh Verma',
        role: 'parent',
        status: 'Active',
        linked_entity_type: 'parent',
        linked_entity_id: 'par-1',
        must_change_password: false,
        mfa_enabled: false,
        token_version: 1,
        failed_login_attempts: 0,
        locked_until: null,
        created_by_id: 'acc-admin',
        created_by_name: 'Nandini Kulkarni',
        created_by_role: 'admin',
        created_at: '2026-04-03T10:00:00.000Z',
        updated_at: nowIso,
        last_login_at: yesterday + 'T18:20:00.000Z',
        is_sample: true,
      },
      {
        id: 'acc-stu-1',
        email: 'riya.verma@ris.sandbox',
        full_name: 'Riya Verma',
        role: 'student',
        status: 'Active',
        linked_entity_type: 'student',
        linked_entity_id: 'stu-1',
        must_change_password: false,
        mfa_enabled: false,
        token_version: 1,
        failed_login_attempts: 0,
        locked_until: null,
        created_by_id: 'acc-tch-1',
        created_by_name: 'Dr. Meera Iyer',
        created_by_role: 'teacher',
        created_at: '2026-04-03T10:15:00.000Z',
        updated_at: nowIso,
        last_login_at: yesterday + 'T16:40:00.000Z',
        is_sample: true,
      },
      {
        id: 'acc-lib-1',
        email: 'sanjay.nair@ris.sandbox',
        full_name: 'Sanjay Nair',
        role: 'librarian',
        status: 'Active',
        linked_entity_type: 'employee',
        linked_entity_id: 'emp-3',
        must_change_password: false,
        mfa_enabled: false,
        token_version: 1,
        failed_login_attempts: 0,
        locked_until: null,
        created_by_id: 'acc-admin',
        created_by_name: 'Nandini Kulkarni',
        created_by_role: 'admin',
        created_at: '2026-04-02T09:10:00.000Z',
        updated_at: nowIso,
        last_login_at: today + 'T08:12:00.000Z',
        is_sample: true,
      },
      {
        id: 'acc-emp-1',
        email: 'deepak.sharma@ris.sandbox',
        full_name: 'Deepak Sharma',
        role: 'employee',
        status: 'Active',
        linked_entity_type: 'employee',
        linked_entity_id: 'emp-1',
        must_change_password: false,
        mfa_enabled: false,
        token_version: 1,
        failed_login_attempts: 0,
        locked_until: null,
        created_by_id: 'acc-admin',
        created_by_name: 'Nandini Kulkarni',
        created_by_role: 'admin',
        created_at: '2026-04-02T09:30:00.000Z',
        updated_at: nowIso,
        last_login_at: today + 'T08:30:00.000Z',
        is_sample: true,
      },
    ],
    teachers: [
      {
        id: 'tch-1',
        user_id: 'acc-tch-1',
        employee_id: 'TCH-2026-01',
        full_name: 'Dr. Meera Iyer',
        designation: 'PGT Mathematics',
        department: 'Mathematics',
        qualification: 'PhD Mathematics, M.Ed',
        subjects: ['Mathematics', 'Physics'],
        phone: '9811000101',
        email: 'meera.iyer@ris.sandbox',
        is_active: true,
        joining_date: '2018-04-15',
        is_sample: true,
      },
      {
        id: 'tch-2',
        user_id: null,
        employee_id: 'TCH-2026-02',
        full_name: 'Vikramaditya Rao',
        designation: 'TGT Science',
        department: 'Science',
        qualification: 'M.Sc Physics, B.Ed',
        subjects: ['Science', 'Physics'],
        phone: '9811000102',
        email: 'vikram.rao@ris.sandbox',
        is_active: true,
        joining_date: '2020-07-01',
        is_sample: true,
      },
      {
        id: 'tch-3',
        user_id: null,
        employee_id: 'TCH-2026-03',
        full_name: 'Anjali Chatterjee',
        designation: 'PGT English',
        department: 'Languages',
        qualification: 'M.A English, B.Ed',
        subjects: ['English'],
        phone: '9811000103',
        email: 'anjali.c@ris.sandbox',
        is_active: true,
        joining_date: '2019-06-10',
        is_sample: true,
      },
      {
        id: 'tch-4',
        user_id: null,
        employee_id: 'TCH-2026-04',
        full_name: 'Siddharth Joshi',
        designation: 'TGT Computer Science',
        department: 'Computer Science',
        qualification: 'MCA, B.Ed',
        subjects: ['Computer Science', 'Mathematics'],
        phone: '9811000104',
        email: 'siddharth.j@ris.sandbox',
        is_active: true,
        joining_date: '2021-04-01',
        is_sample: true,
      },
    ],
    teacher_assignments: [
      { id: 'ta-1', teacher_id: 'tch-1', class_id: 'cls-10', section_id: 'sec-10a', subject: 'Mathematics', is_class_teacher: true },
      { id: 'ta-2', teacher_id: 'tch-1', class_id: 'cls-11', section_id: 'sec-11s', subject: 'Mathematics', is_class_teacher: false },
      { id: 'ta-3', teacher_id: 'tch-2', class_id: 'cls-9', section_id: 'sec-9a', subject: 'Science', is_class_teacher: true },
      { id: 'ta-4', teacher_id: 'tch-2', class_id: 'cls-10', section_id: 'sec-10a', subject: 'Science', is_class_teacher: false },
      { id: 'ta-5', teacher_id: 'tch-3', class_id: 'cls-9', section_id: 'sec-9b', subject: 'English', is_class_teacher: true },
      { id: 'ta-6', teacher_id: 'tch-3', class_id: 'cls-10', section_id: 'sec-10a', subject: 'English', is_class_teacher: false },
      { id: 'ta-7', teacher_id: 'tch-4', class_id: 'cls-10', section_id: 'sec-10b', subject: 'Computer Science', is_class_teacher: true },
      { id: 'ta-8', teacher_id: 'tch-4', class_id: 'cls-10', section_id: 'sec-10a', subject: 'Computer Science', is_class_teacher: false },
    ],
    students: [
      { id: 'stu-1', user_id: 'acc-stu-1', admission_number: 'RIS-2026-101', roll_number: '01', full_name: 'Riya Verma', class_id: 'cls-10', section_id: 'sec-10a', date_of_birth: '2011-04-12', gender: 'Female', guardian_name: 'Rajesh Verma', guardian_phone: '9811200001', emergency_contact: '9811200002', blood_group: 'B+', medical_notes: 'No known allergies', address: 'Sector 22, Dwarka, New Delhi', status: 'Active', admission_date: '2020-04-01', counselling_notes: 'Strong analytical aptitude; recommended for Olympiad track.', is_sample: true },
      { id: 'stu-2', user_id: null, admission_number: 'RIS-2026-102', roll_number: '02', full_name: 'Aarav Verma', class_id: 'cls-9', section_id: 'sec-9a', date_of_birth: '2012-09-18', gender: 'Male', guardian_name: 'Rajesh Verma', guardian_phone: '9811200001', emergency_contact: '9811200002', blood_group: 'B+', medical_notes: 'Mild dust allergy', address: 'Sector 22, Dwarka, New Delhi', status: 'Active', admission_date: '2021-04-01', counselling_notes: 'Needs periodic homework check-ins in Science.', is_sample: true },
      { id: 'stu-3', user_id: null, admission_number: 'RIS-2026-103', roll_number: '03', full_name: 'Kabir Mehta', class_id: 'cls-10', section_id: 'sec-10a', date_of_birth: '2011-02-09', gender: 'Male', guardian_name: 'Anita Mehta', guardian_phone: '9811200003', emergency_contact: '9811200004', blood_group: 'O+', medical_notes: 'None', address: 'Sector 18, Rohini, New Delhi', status: 'Active', admission_date: '2019-04-01', counselling_notes: 'Flagged for declining Mathematics score trend; parent PTM scheduled.', is_sample: true },
      { id: 'stu-4', user_id: null, admission_number: 'RIS-2026-104', roll_number: '04', full_name: 'Diya Kapoor', class_id: 'cls-10', section_id: 'sec-10a', date_of_birth: '2011-07-24', gender: 'Female', guardian_name: 'Sanjeev Kapoor', guardian_phone: '9811200005', emergency_contact: '9811200006', blood_group: 'A+', medical_notes: 'None', address: 'Vasant Kunj, New Delhi', status: 'Active', admission_date: '2018-04-01', counselling_notes: 'Consistent top performer across subjects.', is_sample: true },
      { id: 'stu-5', user_id: null, admission_number: 'RIS-2026-105', roll_number: '05', full_name: 'Vihaan Saxena', class_id: 'cls-10', section_id: 'sec-10a', date_of_birth: '2011-11-30', gender: 'Male', guardian_name: 'Manish Saxena', guardian_phone: '9811200007', emergency_contact: '9811200008', blood_group: 'AB+', medical_notes: 'Asthma inhaler kept with infirmary', address: 'Janakpuri, New Delhi', status: 'Active', admission_date: '2020-04-01', counselling_notes: 'Repeated absences over past 3 days; attendance review open.', is_sample: true },
      { id: 'stu-6', user_id: null, admission_number: 'RIS-2026-106', roll_number: '01', full_name: 'Ananya Nair', class_id: 'cls-9', section_id: 'sec-9b', date_of_birth: '2012-03-14', gender: 'Female', guardian_name: 'Prakash Nair', guardian_phone: '9811200009', emergency_contact: '9811200010', blood_group: 'O-', medical_notes: 'None', address: 'Palam Vihar, Gurugram', status: 'Active', admission_date: '2022-04-01', counselling_notes: 'Active in debate and literary club.', is_sample: true },
      { id: 'stu-7', user_id: null, admission_number: 'RIS-2026-107', roll_number: '01', full_name: 'Reyansh Gupta', class_id: 'cls-10', section_id: 'sec-10b', date_of_birth: '2011-05-02', gender: 'Male', guardian_name: 'Neha Gupta', guardian_phone: '9811200011', emergency_contact: '9811200012', blood_group: 'A-', medical_notes: 'None', address: 'Sector 14, Dwarka, New Delhi', status: 'Active', admission_date: '2019-04-01', counselling_notes: 'Strong aptitude in Computer Science.', is_sample: true },
      { id: 'stu-8', user_id: null, admission_number: 'RIS-2026-108', roll_number: '01', full_name: 'Saanvi Bose', class_id: 'cls-11', section_id: 'sec-11s', date_of_birth: '2010-08-19', gender: 'Female', guardian_name: 'Subrata Bose', guardian_phone: '9811200013', emergency_contact: '9811200014', blood_group: 'B-', medical_notes: 'None', address: 'Mayur Vihar, New Delhi', status: 'Active', admission_date: '2017-04-01', counselling_notes: 'Preparing for national science entrance exams.', is_sample: true },
    ],
    parents: [
      { id: 'par-1', user_id: 'acc-parent-1', full_name: 'Rajesh Verma', relation: 'Father', phone: '9811200001', email: 'rajesh.verma@ris.sandbox', occupation: 'Civil Engineer', child_student_ids: ['stu-1', 'stu-2'], is_sample: true },
      { id: 'par-2', user_id: null, full_name: 'Anita Mehta', relation: 'Mother', phone: '9811200003', email: 'anita.mehta@ris.sandbox', occupation: 'Architect', child_student_ids: ['stu-3'], is_sample: true },
      { id: 'par-3', user_id: null, full_name: 'Sanjeev Kapoor', relation: 'Father', phone: '9811200005', email: 'sanjeev.kapoor@ris.sandbox', occupation: 'Chartered Accountant', child_student_ids: ['stu-4'], is_sample: true },
    ],
    employees: [
      { id: 'emp-principal', user_id: 'acc-principal', employee_id: 'EMP-2026-00', full_name: 'Dr. Kavita Menon', department: 'Leadership', designation: 'Principal', phone: '9811000010', email: 'principal@ris.sandbox', joining_date: '2015-03-01', base_salary: 145000, allowances: 22000, deductions: 18500, confidential_hr_note: 'Board-appointed executive leadership contract through 2029.', status: 'Active', is_sample: true },
      { id: 'emp-1', user_id: 'acc-emp-1', employee_id: 'EMP-2026-01', full_name: 'Deepak Sharma', department: 'Administration & Estates', designation: 'Operations Coordinator', phone: '9811000201', email: 'deepak.sharma@ris.sandbox', joining_date: '2021-02-14', base_salary: 48000, allowances: 8500, deductions: 4800, confidential_hr_note: 'Eligible for annual performance increment in April 2027.', status: 'Active', is_sample: true },
      { id: 'emp-2', user_id: 'acc-accountant', employee_id: 'EMP-2026-02', full_name: 'Rohan Malhotra', department: 'Finance & Accounts', designation: 'Senior Accountant', phone: '9811000202', email: 'accountant@ris.sandbox', joining_date: '2019-09-01', base_salary: 68000, allowances: 11000, deductions: 7900, confidential_hr_note: 'Maker-checker approver for fee adjustments.', status: 'Active', is_sample: true },
      { id: 'emp-3', user_id: 'acc-lib-1', employee_id: 'EMP-2026-03', full_name: 'Sanjay Nair', department: 'Library', designation: 'Chief Librarian', phone: '9811000203', email: 'sanjay.nair@ris.sandbox', joining_date: '2020-01-10', base_salary: 52000, allowances: 7500, deductions: 5100, confidential_hr_note: 'Catalogued digital ISBN transition complete.', status: 'Active', is_sample: true },
    ],
    attendance: [
      { id: 'att-1', student_id: 'stu-1', class_id: 'cls-10', section_id: 'sec-10a', date: today, status: 'Present', first_in_time: '07:54', last_out_time: null, source: 'rfid_simulated', marked_by_id: null, remarks: 'Main Gate Reader tap', updated_at: nowIso },
      { id: 'att-2', student_id: 'stu-2', class_id: 'cls-9', section_id: 'sec-9a', date: today, status: 'Present', first_in_time: '07:58', last_out_time: null, source: 'manual', marked_by_id: 'acc-tch-1', remarks: '', updated_at: nowIso },
      { id: 'att-3', student_id: 'stu-3', class_id: 'cls-10', section_id: 'sec-10a', date: today, status: 'Late', first_in_time: '08:26', last_out_time: null, source: 'rfid_simulated', marked_by_id: null, remarks: 'Arrived 11 mins after 08:15 cutoff', updated_at: nowIso },
      { id: 'att-4', student_id: 'stu-4', class_id: 'cls-10', section_id: 'sec-10a', date: today, status: 'Present', first_in_time: '07:49', last_out_time: null, source: 'manual', marked_by_id: 'acc-tch-1', remarks: '', updated_at: nowIso },
      { id: 'att-5', student_id: 'stu-5', class_id: 'cls-10', section_id: 'sec-10a', date: today, status: 'Absent', first_in_time: null, last_out_time: null, source: 'manual', marked_by_id: 'acc-tch-1', remarks: 'No prior leave note', updated_at: nowIso },
      { id: 'att-6', student_id: 'stu-5', class_id: 'cls-10', section_id: 'sec-10a', date: yesterday, status: 'Absent', first_in_time: null, last_out_time: null, source: 'manual', marked_by_id: 'acc-tch-1', remarks: 'Parent unreachable', updated_at: yesterday + 'T10:00:00.000Z' },
      { id: 'att-7', student_id: 'stu-5', class_id: 'cls-10', section_id: 'sec-10a', date: twoDaysAgo, status: 'Absent', first_in_time: null, last_out_time: null, source: 'manual', marked_by_id: 'acc-tch-1', remarks: 'Sick', updated_at: twoDaysAgo + 'T10:00:00.000Z' },
      { id: 'att-8', student_id: 'stu-6', class_id: 'cls-9', section_id: 'sec-9b', date: today, status: 'Present', first_in_time: '07:51', last_out_time: null, source: 'manual', marked_by_id: null, remarks: '', updated_at: nowIso },
      { id: 'att-9', student_id: 'stu-7', class_id: 'cls-10', section_id: 'sec-10b', date: today, status: 'Present', first_in_time: '08:02', last_out_time: null, source: 'manual', marked_by_id: null, remarks: '', updated_at: nowIso },
      { id: 'att-10', student_id: 'stu-8', class_id: 'cls-11', section_id: 'sec-11s', date: today, status: 'Present', first_in_time: '07:45', last_out_time: null, source: 'manual', marked_by_id: null, remarks: '', updated_at: nowIso },
      { id: 'att-11', student_id: 'stu-3', class_id: 'cls-10', section_id: 'sec-10a', date: yesterday, status: 'Absent', first_in_time: null, last_out_time: null, source: 'manual', marked_by_id: 'acc-tch-1', remarks: '', updated_at: yesterday + 'T10:00:00.000Z' },
      { id: 'att-12', student_id: 'stu-1', class_id: 'cls-10', section_id: 'sec-10a', date: threeDaysAgo, status: 'Present', first_in_time: '07:52', last_out_time: '14:15', source: 'rfid_simulated', marked_by_id: null, remarks: '', updated_at: threeDaysAgo + 'T14:15:00.000Z' },
    ],
    rfid_devices: [
      { id: 'dev-1', device_id: 'RIS-GATE-MAIN-01', label: 'Main Campus Entrance (PN532/ESP32)', gate_location: 'North Gate A', direction_mode: 'AUTO', secret_env_key: 'RFID_SECRET_GATE_MAIN', firmware_version: 'v2.4.1-rc', is_active: true, connection_status: 'Awaiting Hardware', last_heartbeat_at: null, queue_depth: 0, late_cutoff_time: '08:15', duplicate_cooldown_seconds: 180 },
      { id: 'dev-2', device_id: 'RIS-BUS-BAY-02', label: 'Transport Bay Reader', gate_location: 'East Bus Bay', direction_mode: 'AUTO', secret_env_key: 'RFID_SECRET_GATE_BUS', firmware_version: 'v2.4.1-rc', is_active: true, connection_status: 'Awaiting Hardware', last_heartbeat_at: null, queue_depth: 0, late_cutoff_time: '08:15', duplicate_cooldown_seconds: 180 },
    ],
    rfid_cards: [
      { id: 'card-1', card_uid: '04:A2:7C:91', student_id: 'stu-1', status: 'Active', issued_at: '2026-04-05T09:00:00.000Z', deactivated_at: null, notes: 'Issued at admission desk' },
      { id: 'card-2', card_uid: '04:B8:11:44', student_id: 'stu-2', status: 'Active', issued_at: '2026-04-05T09:10:00.000Z', deactivated_at: null, notes: 'Issued at admission desk' },
      { id: 'card-3', card_uid: '04:C9:52:E0', student_id: 'stu-3', status: 'Active', issued_at: '2026-04-05T09:20:00.000Z', deactivated_at: null, notes: 'Issued at admission desk' },
      { id: 'card-4', card_uid: '04:D1:08:7F', student_id: 'stu-4', status: 'Active', issued_at: '2026-04-05T09:30:00.000Z', deactivated_at: null, notes: 'Replacement issued' },
      { id: 'card-5', card_uid: '04:FF:00:12', student_id: 'stu-1', status: 'Lost', issued_at: '2025-04-01T09:00:00.000Z', deactivated_at: '2026-04-04T15:00:00.000Z', notes: 'Deactivated when reported lost' },
    ],
    rfid_events: [
      { id: 'rev-1', event_id: 'EVT-SEED-001', device_id: 'RIS-GATE-MAIN-01', card_uid: '04:A2:7C:91', student_id: 'stu-1', direction: 'IN', event_timestamp: `${today}T07:54:12.000Z`, processed_at: `${today}T07:54:12.500Z`, source: 'simulated_sandbox', outcome: 'accepted', attendance_status: 'Present', notification_status: 'simulated', reason: 'Resolved active card -> attendance marked Present (sandbox test)' },
      { id: 'rev-2', event_id: 'EVT-SEED-002', device_id: 'RIS-GATE-MAIN-01', card_uid: '04:C9:52:E0', student_id: 'stu-3', direction: 'IN', event_timestamp: `${today}T08:26:05.000Z`, processed_at: `${today}T08:26:05.400Z`, source: 'simulated_sandbox', outcome: 'accepted', attendance_status: 'Late', notification_status: 'simulated', reason: 'After 08:15 cutoff -> marked Late (sandbox test)' },
    ],
    rfid_nonces: [],
    fee_components: [
      { id: 'fc-tuition', code: 'TUI', name: 'Tuition Fee', frequency: 'Quarterly', is_refundable: false, active: true },
      { id: 'fc-lab', code: 'LAB', name: 'Science & Computer Lab Fee', frequency: 'Quarterly', is_refundable: false, active: true },
      { id: 'fc-trans', code: 'TRN', name: 'Transport Fee', frequency: 'Quarterly', is_refundable: true, active: true },
      { id: 'fc-lib', code: 'LIB', name: 'Library & Digital Resources', frequency: 'Annual', is_refundable: false, active: true },
      { id: 'fc-caution', code: 'CAU', name: 'Refundable Caution Deposit', frequency: 'One-Time', is_refundable: true, active: true },
    ],
    fee_structures: [
      { id: 'fs-10', academic_year: '2026-27', class_id: 'cls-10', due_date: '2027-01-10', late_fee_per_day: 50, items: [{ component_id: 'fc-tuition', amount: 18500 }, { component_id: 'fc-lab', amount: 2500 }, { component_id: 'fc-trans', amount: 4500 }] },
      { id: 'fs-9', academic_year: '2026-27', class_id: 'cls-9', due_date: '2027-01-10', late_fee_per_day: 50, items: [{ component_id: 'fc-tuition', amount: 17000 }, { component_id: 'fc-lab', amount: 2000 }, { component_id: 'fc-trans', amount: 4500 }] },
      { id: 'fs-11', academic_year: '2026-27', class_id: 'cls-11', due_date: '2027-01-10', late_fee_per_day: 75, items: [{ component_id: 'fc-tuition', amount: 22500 }, { component_id: 'fc-lab', amount: 4200 }, { component_id: 'fc-trans', amount: 4500 }] },
    ],
    student_fee_assignments: [
      { id: 'sfa-1', student_id: 'stu-1', academic_year: '2026-27', term_label: 'Quarter 3', component_id: 'fc-tuition', base_amount: 18500, concession_amount: 1500, late_fee_amount: 0, carry_forward_amount: 0, due_date: '2027-01-10' },
      { id: 'sfa-2', student_id: 'stu-1', academic_year: '2026-27', term_label: 'Quarter 3', component_id: 'fc-lab', base_amount: 2500, concession_amount: 0, late_fee_amount: 0, carry_forward_amount: 0, due_date: '2027-01-10' },
      { id: 'sfa-3', student_id: 'stu-1', academic_year: '2026-27', term_label: 'Quarter 3', component_id: 'fc-trans', base_amount: 4500, concession_amount: 0, late_fee_amount: 0, carry_forward_amount: 0, due_date: '2027-01-10' },
      { id: 'sfa-4', student_id: 'stu-2', academic_year: '2026-27', term_label: 'Quarter 3', component_id: 'fc-tuition', base_amount: 17000, concession_amount: 0, late_fee_amount: 0, carry_forward_amount: 0, due_date: '2027-01-10' },
      { id: 'sfa-5', student_id: 'stu-2', academic_year: '2026-27', term_label: 'Quarter 3', component_id: 'fc-lab', base_amount: 2000, concession_amount: 0, late_fee_amount: 0, carry_forward_amount: 0, due_date: '2027-01-10' },
      { id: 'sfa-6', student_id: 'stu-3', academic_year: '2026-27', term_label: 'Quarter 3', component_id: 'fc-tuition', base_amount: 18500, concession_amount: 0, late_fee_amount: 450, carry_forward_amount: 2000, due_date: '2026-12-15' },
      { id: 'sfa-7', student_id: 'stu-4', academic_year: '2026-27', term_label: 'Quarter 3', component_id: 'fc-tuition', base_amount: 18500, concession_amount: 0, late_fee_amount: 0, carry_forward_amount: 0, due_date: '2027-01-10' },
      { id: 'sfa-8', student_id: 'stu-5', academic_year: '2026-27', term_label: 'Quarter 3', component_id: 'fc-tuition', base_amount: 18500, concession_amount: 0, late_fee_amount: 250, carry_forward_amount: 0, due_date: '2026-12-18' },
      { id: 'sfa-9', student_id: 'stu-8', academic_year: '2026-27', term_label: 'Quarter 3', component_id: 'fc-tuition', base_amount: 22500, concession_amount: 0, late_fee_amount: 0, carry_forward_amount: 0, due_date: '2027-01-10' },
    ],
    payment_transactions: [
      {
        id: 'pay-1001',
        student_id: 'stu-1',
        amount: 17000,
        method: 'Bank Transfer',
        reference_number: 'NEFT202612108891',
        idempotency_key: 'idem-pay-1001',
        screenshot_note: 'Bank advice matched with HDFC statement',
        status: 'Confirmed',
        is_locked: true,
        receipt_id: 'rcp-1001',
        submitted_by_id: 'acc-accountant',
        submitted_by_name: 'Rohan Malhotra',
        submitted_at: '2026-12-10T11:00:00.000Z',
        verified_by_id: 'acc-accountant',
        verified_by_name: 'Rohan Malhotra',
        verified_at: '2026-12-10T11:15:00.000Z',
        rejection_reason: '',
        reconciled_with_bank: true,
        component_allocations: [{ component_id: 'fc-tuition', amount: 17000 }],
      },
      {
        id: 'pay-1002',
        student_id: 'stu-4',
        amount: 18500,
        method: 'UPI',
        reference_number: 'UPI634901228411',
        idempotency_key: 'idem-pay-1002',
        screenshot_note: 'UPI screenshot submitted — reconciled in bank feed',
        status: 'Confirmed',
        is_locked: true,
        receipt_id: 'rcp-1002',
        submitted_by_id: 'par-3',
        submitted_by_name: 'Sanjeev Kapoor',
        submitted_at: '2026-12-14T15:30:00.000Z',
        verified_by_id: 'acc-accountant',
        verified_by_name: 'Rohan Malhotra',
        verified_at: '2026-12-14T16:10:00.000Z',
        rejection_reason: '',
        reconciled_with_bank: true,
        component_allocations: [{ component_id: 'fc-tuition', amount: 18500 }],
      },
      {
        id: 'pay-1003',
        student_id: 'stu-2',
        amount: 12000,
        method: 'UPI',
        reference_number: 'UPI635199004221',
        idempotency_key: 'idem-pay-1003',
        screenshot_note: 'Screenshot uploaded by parent — awaiting bank verification',
        status: 'Pending Verification',
        is_locked: false,
        receipt_id: null,
        submitted_by_id: 'acc-parent-1',
        submitted_by_name: 'Rajesh Verma',
        submitted_at: `${yesterday}T18:24:00.000Z`,
        verified_by_id: null,
        verified_by_name: null,
        verified_at: null,
        rejection_reason: '',
        reconciled_with_bank: false,
        component_allocations: [{ component_id: 'fc-tuition', amount: 12000 }],
      },
    ],
    fee_receipts: [
      { id: 'rcp-1001', receipt_number: 'RIS-RCP-2026-1001', payment_id: 'pay-1001', student_id: 'stu-1', amount: 17000, method: 'Bank Transfer', reference_number: 'NEFT202612108891', issued_at: '2026-12-10T11:15:00.000Z', issued_by_name: 'Rohan Malhotra', status: 'Issued', is_locked: true },
      { id: 'rcp-1002', receipt_number: 'RIS-RCP-2026-1002', payment_id: 'pay-1002', student_id: 'stu-4', amount: 18500, method: 'UPI', reference_number: 'UPI634901228411', issued_at: '2026-12-14T16:10:00.000Z', issued_by_name: 'Rohan Malhotra', status: 'Issued', is_locked: true },
    ],
    financial_adjustments: [
      {
        id: 'adj-1',
        original_payment_id: 'pay-1001',
        student_id: 'stu-1',
        type: 'Concession',
        amount: 1000,
        reason: 'Sibling merit adjustment review — requires separate checker approval',
        status: 'Pending Approval',
        requested_by_id: 'acc-accountant',
        requested_by_name: 'Rohan Malhotra',
        requested_at: `${yesterday}T12:00:00.000Z`,
        decided_by_id: null,
        decided_by_name: null,
        decided_at: null,
        decision_note: '',
      },
    ],
    exams: [
      { id: 'ex-1', name: 'Mid-Term Assessment', term: 'Term 1', academic_year: '2026-27', class_id: 'cls-10', subject: 'Mathematics', exam_date: '2026-10-12', max_marks: 100, pass_marks: 35, published: true, marks_locked: true },
      { id: 'ex-2', name: 'Unit Test 2', term: 'Term 2', academic_year: '2026-27', class_id: 'cls-10', subject: 'Mathematics', exam_date: '2026-12-08', max_marks: 100, pass_marks: 35, published: true, marks_locked: false },
      { id: 'ex-3', name: 'Unit Test 2', term: 'Term 2', academic_year: '2026-27', class_id: 'cls-10', subject: 'Science', exam_date: '2026-12-10', max_marks: 100, pass_marks: 35, published: true, marks_locked: false },
    ],
    exam_marks: [
      { id: 'mk-1', exam_id: 'ex-1', student_id: 'stu-1', marks_obtained: 91, remarks: 'Consistent accuracy', entered_by_name: 'Dr. Meera Iyer', updated_at: '2026-10-18T12:00:00.000Z' },
      { id: 'mk-2', exam_id: 'ex-2', student_id: 'stu-1', marks_obtained: 94, remarks: 'Improved algebra proofs', entered_by_name: 'Dr. Meera Iyer', updated_at: '2026-12-12T12:00:00.000Z' },
      { id: 'mk-3', exam_id: 'ex-1', student_id: 'stu-3', marks_obtained: 62, remarks: 'Satisfactory', entered_by_name: 'Dr. Meera Iyer', updated_at: '2026-10-18T12:00:00.000Z' },
      { id: 'mk-4', exam_id: 'ex-2', student_id: 'stu-3', marks_obtained: 38, remarks: 'Sharp decline in trigonometry', entered_by_name: 'Dr. Meera Iyer', updated_at: '2026-12-12T12:00:00.000Z' },
      { id: 'mk-5', exam_id: 'ex-1', student_id: 'stu-4', marks_obtained: 88, remarks: 'Strong fundamentals', entered_by_name: 'Dr. Meera Iyer', updated_at: '2026-10-18T12:00:00.000Z' },
      { id: 'mk-6', exam_id: 'ex-2', student_id: 'stu-4', marks_obtained: 89, remarks: 'Consistent', entered_by_name: 'Dr. Meera Iyer', updated_at: '2026-12-12T12:00:00.000Z' },
      { id: 'mk-7', exam_id: 'ex-1', student_id: 'stu-5', marks_obtained: 46, remarks: 'Needs extra practice', entered_by_name: 'Dr. Meera Iyer', updated_at: '2026-10-18T12:00:00.000Z' },
      { id: 'mk-8', exam_id: 'ex-2', student_id: 'stu-5', marks_obtained: 31, remarks: 'Below pass threshold', entered_by_name: 'Dr. Meera Iyer', updated_at: '2026-12-12T12:00:00.000Z' },
      { id: 'mk-9', exam_id: 'ex-3', student_id: 'stu-1', marks_obtained: 92, remarks: 'Excellent lab analysis', entered_by_name: 'Vikramaditya Rao', updated_at: '2026-12-13T12:00:00.000Z' },
      { id: 'mk-10', exam_id: 'ex-3', student_id: 'stu-3', marks_obtained: 49, remarks: 'Review optics formulas', entered_by_name: 'Vikramaditya Rao', updated_at: '2026-12-13T12:00:00.000Z' },
      { id: 'mk-11', exam_id: 'ex-3', student_id: 'stu-5', marks_obtained: 34, remarks: 'At risk — remedial advised', entered_by_name: 'Vikramaditya Rao', updated_at: '2026-12-13T12:00:00.000Z' },
    ],
    homework: [
      {
        id: 'hw-1',
        title: 'Quadratic Equations Problem Set 4.2',
        description: 'Complete questions 1–12 showing step-by-step factorization and discriminant checks.',
        class_id: 'cls-10',
        section_id: 'sec-10a',
        subject: 'Mathematics',
        teacher_id: 'tch-1',
        teacher_name: 'Dr. Meera Iyer',
        due_date: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
        created_at: `${yesterday}T09:00:00.000Z`,
        submissions: [
          { student_id: 'stu-1', submitted_at: `${today}T07:20:00.000Z`, note: 'Completed all 12 proofs neatly.', grade: 'A+', feedback: 'Well structured solutions.' },
          { student_id: 'stu-4', submitted_at: `${today}T07:45:00.000Z`, note: 'Submitted workbook pages 42-46.', grade: null, feedback: '' },
        ],
      },
      {
        id: 'hw-2',
        title: 'Refraction Ray Diagrams Worksheet',
        description: 'Draw labelled concave and convex lens ray diagrams for all six object positions.',
        class_id: 'cls-10',
        section_id: 'sec-10a',
        subject: 'Science',
        teacher_id: 'tch-2',
        teacher_name: 'Vikramaditya Rao',
        due_date: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
        created_at: `${twoDaysAgo}T11:30:00.000Z`,
        submissions: [
          { student_id: 'stu-1', submitted_at: `${yesterday}T19:00:00.000Z`, note: 'Attached neatly labelled diagrams.', grade: 'A', feedback: 'Good precision.' },
        ],
      },
    ],
    timetable_slots: [
      { id: 'tt-1', class_id: 'cls-10', section_id: 'sec-10a', day: 'Monday', period: 1, time_range: '08:15–09:00', subject: 'Mathematics', teacher_id: 'tch-1', teacher_name: 'Dr. Meera Iyer', room: 'A-201', is_lab: false },
      { id: 'tt-2', class_id: 'cls-10', section_id: 'sec-10a', day: 'Monday', period: 2, time_range: '09:00–09:45', subject: 'Science', teacher_id: 'tch-2', teacher_name: 'Vikramaditya Rao', room: 'Physics Lab', is_lab: true },
      { id: 'tt-3', class_id: 'cls-10', section_id: 'sec-10a', day: 'Monday', period: 3, time_range: '09:45–10:30', subject: 'English', teacher_id: 'tch-3', teacher_name: 'Anjali Chatterjee', room: 'A-201', is_lab: false },
      { id: 'tt-4', class_id: 'cls-10', section_id: 'sec-10a', day: 'Monday', period: 4, time_range: '10:45–11:30', subject: 'Computer Science', teacher_id: 'tch-4', teacher_name: 'Siddharth Joshi', room: 'CS Lab 1', is_lab: true },
      { id: 'tt-5', class_id: 'cls-10', section_id: 'sec-10a', day: 'Tuesday', period: 1, time_range: '08:15–09:00', subject: 'English', teacher_id: 'tch-3', teacher_name: 'Anjali Chatterjee', room: 'A-201', is_lab: false },
      { id: 'tt-6', class_id: 'cls-10', section_id: 'sec-10a', day: 'Tuesday', period: 2, time_range: '09:00–09:45', subject: 'Mathematics', teacher_id: 'tch-1', teacher_name: 'Dr. Meera Iyer', room: 'A-201', is_lab: false },
    ],
    library_books: [
      { id: 'bk-1', isbn: '978-0-14-044913-6', title: 'Concepts of Physics Vol. 1', author: 'H. C. Verma', category: 'Physics', total_copies: 14, available_copies: 11, shelf_code: 'SCI-04' },
      { id: 'bk-2', isbn: '978-0-20-163361-0', title: 'Introduction to Algorithms', author: 'Thomas H. Cormen', category: 'Computer Science', total_copies: 6, available_copies: 5, shelf_code: 'CS-02' },
      { id: 'bk-3', isbn: '978-0-06-112008-4', title: 'To Kill a Mockingbird', author: 'Harper Lee', category: 'Literature', total_copies: 12, available_copies: 10, shelf_code: 'LIT-11' },
      { id: 'bk-4', isbn: '978-0-52-141038-1', title: 'Mathematics for Secondary Olympiad', author: 'R. D. Sharma', category: 'Mathematics', total_copies: 18, available_copies: 15, shelf_code: 'MAT-01' },
    ],
    library_loans: [
      { id: 'ln-1', book_id: 'bk-1', borrower_id: 'stu-1', borrower_type: 'student', borrower_name: 'Riya Verma', issued_date: twoDaysAgo, due_date: new Date(Date.now() + 12 * 86_400_000).toISOString().slice(0, 10), returned_date: null, fine_amount: 0, status: 'Issued' },
      { id: 'ln-2', book_id: 'bk-3', borrower_id: 'stu-3', borrower_type: 'student', borrower_name: 'Kabir Mehta', issued_date: '2026-12-01', due_date: '2026-12-15', returned_date: null, fine_amount: 100, status: 'Overdue' },
    ],
    transport_routes: [
      {
        id: 'rt-1',
        route_code: 'BUS-01',
        name: 'Dwarka Sector 10–24 Loop',
        vehicle_number: 'DL-1P-B-4412',
        driver_name: 'Mahesh Yadav',
        driver_phone: '9811300101',
        insurance_expiry: '2027-02-15',
        stops: [
          { name: 'Sector 22 Market', pickup_time: '07:10', monthly_fee: 1500 },
          { name: 'Sector 14 Metro', pickup_time: '07:25', monthly_fee: 1400 },
          { name: 'School North Gate', pickup_time: '07:45', monthly_fee: 0 },
        ],
        assigned_student_ids: ['stu-1', 'stu-2', 'stu-7'],
      },
      {
        id: 'rt-2',
        route_code: 'BUS-02',
        name: 'Janakpuri – Vikaspuri Express',
        vehicle_number: 'DL-1P-B-4429',
        driver_name: 'Harpreet Singh',
        driver_phone: '9811300102',
        insurance_expiry: '2027-01-14',
        stops: [
          { name: 'District Centre', pickup_time: '07:05', monthly_fee: 1600 },
          { name: 'Uttam Nagar East', pickup_time: '07:22', monthly_fee: 1500 },
          { name: 'School East Bay', pickup_time: '07:48', monthly_fee: 0 },
        ],
        assigned_student_ids: ['stu-5'],
      },
    ],
    leave_requests: [
      { id: 'lv-1', applicant_id: 'acc-tch-1', applicant_name: 'Dr. Meera Iyer', applicant_role: 'teacher', leave_type: 'Academic', from_date: '2027-01-08', to_date: '2027-01-09', reason: 'National Mathematics Pedagogy Workshop', status: 'Pending', decided_by_name: null, created_at: `${yesterday}T14:00:00.000Z` },
      { id: 'lv-2', applicant_id: 'acc-emp-1', applicant_name: 'Deepak Sharma', applicant_role: 'employee', leave_type: 'Casual', from_date: '2027-01-04', to_date: '2027-01-04', reason: 'Family commitment', status: 'Approved', decided_by_name: 'Dr. Kavita Menon', created_at: `${twoDaysAgo}T09:00:00.000Z` },
    ],
    payroll_runs: [
      { id: 'pr-1', month_label: 'December 2026', employee_id: 'emp-principal', employee_name: 'Dr. Kavita Menon', department: 'Leadership', basic_pay: 145000, allowances: 22000, deductions: 18500, net_pay: 148500, status: 'Paid & Locked', paid_at: '2026-12-01T10:00:00.000Z' },
      { id: 'pr-2', month_label: 'December 2026', employee_id: 'emp-1', employee_name: 'Deepak Sharma', department: 'Administration & Estates', basic_pay: 48000, allowances: 8500, deductions: 4800, net_pay: 51700, status: 'Paid & Locked', paid_at: '2026-12-01T10:00:00.000Z' },
      { id: 'pr-3', month_label: 'December 2026', employee_id: 'emp-2', employee_name: 'Rohan Malhotra', department: 'Finance & Accounts', basic_pay: 68000, allowances: 11000, deductions: 7900, net_pay: 71100, status: 'Approved', paid_at: null },
      { id: 'pr-4', month_label: 'December 2026', employee_id: 'emp-3', employee_name: 'Sanjay Nair', department: 'Library', basic_pay: 52000, allowances: 7500, deductions: 5100, net_pay: 54400, status: 'Paid & Locked', paid_at: '2026-12-01T10:00:00.000Z' },
    ],
    inventory_assets: [
      { id: 'inv-1', asset_code: 'RIS-AST-014', name: 'PN532 / ESP32 RFID Terminal Kit', category: 'IT & Security', department: 'Administration', quantity: 4, unit_cost: 3800, condition: 'Good', location: 'North Gate & East Bay' },
      { id: 'inv-2', asset_code: 'RIS-AST-039', name: 'Compound Optical Microscope', category: 'Lab Equipment', department: 'Science', quantity: 24, unit_cost: 6400, condition: 'Good', location: 'Biology Lab 1' },
      { id: 'inv-3', asset_code: 'RIS-AST-082', name: 'Interactive Flat Panel 75"', category: 'Classroom AV', department: 'Academics', quantity: 10, unit_cost: 118000, condition: 'Maintenance Due', location: 'Senior Wing Block A' },
    ],
    expenses: [
      { id: 'exp-1', voucher_no: 'VCH-2026-088', title: 'Physics Lab Consumables & Lenses', category: 'Academic Supplies', department: 'Science', amount: 18400, requested_by_name: 'Vikramaditya Rao', status: 'Pending Approval', date: yesterday },
      { id: 'exp-2', voucher_no: 'VCH-2026-087', title: 'Annual Fire Safety Inspection', category: 'Compliance & Safety', department: 'Administration', amount: 14000, requested_by_name: 'Deepak Sharma', status: 'Approved', date: threeDaysAgo },
    ],
    employee_tasks: [
      { id: 'tsk-1', employee_id: 'emp-1', title: 'Complete BUS-02 insurance renewal paperwork before Jan 14', due_date: '2027-01-05', priority: 'High', status: 'In Progress' },
      { id: 'tsk-2', employee_id: 'emp-1', title: 'Verify North Gate RFID reader mounting bracket', due_date: '2026-12-30', priority: 'Standard', status: 'Open' },
    ],
    notifications: [
      { id: 'ntf-1', title: 'UPI Payment Submitted (Awaiting Verification)', message: 'Parent Rajesh Verma uploaded reference UPI635199004221 for ₹12,000. Screenshot is NOT auto-verified.', channel: 'in_app', recipient_role: 'accountant', recipient_user_id: null, delivery_status: 'successful', provider_response: 'Persisted in in-app portal inbox', attempts: 1, created_at: `${yesterday}T18:24:00.000Z` },
      { id: 'ntf-2', title: 'WhatsApp Parent Absence Alert — Vihaan Saxena', message: 'Automated alert queued for 3rd consecutive absence.', channel: 'whatsapp', recipient_role: 'parent', recipient_user_id: null, delivery_status: 'awaiting_config', provider_response: 'WHATSAPP_CLOUD_ACCESS_TOKEN not configured on server', attempts: 0, created_at: `${today}T09:10:00.000Z` },
      { id: 'ntf-3', title: 'RFID Late Arrival Notice — Kabir Mehta', message: 'Gate tap recorded at 08:26 (11 min after cutoff) in sandbox mode.', channel: 'sms', recipient_role: 'parent', recipient_user_id: null, delivery_status: 'simulated', provider_response: 'Simulated sandbox dispatch — no SMS carrier invoked', attempts: 1, created_at: `${today}T08:26:05.000Z` },
    ],
    announcements: [
      { id: 'ann-1', title: 'Winter Break Schedule & Term 3 Reopening', body: 'School closes for winter break after December 31 and reopens for all classes on January 11, 2027 at regular 08:15 AM assembly timing.', category: 'Administrative', audience: 'all', author_name: 'Dr. Kavita Menon', created_at: `${twoDaysAgo}T10:00:00.000Z` },
      { id: 'ann-2', title: 'Class X Pre-Board Examination Timetable Published', body: 'Practical assessments begin January 18, 2027. Students must maintain 75% minimum attendance eligibility.', category: 'Examination', audience: 'student', author_name: 'Dr. Kavita Menon', created_at: `${yesterday}T11:15:00.000Z` },
    ],
    complaints: [
      { id: 'cmp-1', parent_id: 'par-1', parent_name: 'Rajesh Verma', student_id: 'stu-2', subject: 'Bus stop arrival timing delay', details: 'BUS-01 arrived 8 minutes late at Sector 22 Market twice this week.', status: 'In Review', response: 'Transport coordinator notified driver and reviewing route traffic window.', created_at: `${twoDaysAgo}T08:40:00.000Z` },
    ],
    visitors: [
      { id: 'vis-1', visitor_name: 'Mr. Prakash Nair', purpose: 'Parent-Teacher Meeting (Class IX-B)', host_name: 'Anjali Chatterjee', phone: '9811200009', check_in: `${today}T09:15:00.000Z`, check_out: `${today}T09:42:00.000Z` },
      { id: 'vis-2', visitor_name: 'Ms. Rekha Agarwal', purpose: 'Science Lab Equipment Audit', host_name: 'Deepak Sharma', phone: '9811442290', check_in: `${today}T10:30:00.000Z`, check_out: null },
    ],
    admissions: [
      { id: 'adm-1', applicant_name: 'Ishaan Verma', target_class_id: 'cls-9', guardian_name: 'Suresh Verma', guardian_phone: '9811500001', guardian_email: 'suresh.v@example.invalid', status: 'Shortlisted', submitted_at: `${twoDaysAgo}T12:00:00.000Z` },
      { id: 'adm-2', applicant_name: 'Mehek Arora', target_class_id: 'cls-11', guardian_name: 'Pooja Arora', guardian_phone: '9811500002', guardian_email: 'pooja.a@example.invalid', status: 'Under Review', submitted_at: `${yesterday}T15:30:00.000Z` },
    ],
    audit_logs: [
      { id: 'aud-1', timestamp: `${today}T08:26:05.000Z`, actor_id: null, actor_name: 'RIS-GATE-MAIN-01', actor_role: 'rfid_device', action: 'RFID_ATTENDANCE_PROCESSED', entity_type: 'attendance', entity_id: 'stu-3', status: 'Success', reason: 'Card 04:C9:52:E0 resolved -> marked Late (sandbox)', mode: 'simulated' },
      { id: 'aud-2', timestamp: `${yesterday}T18:24:00.000Z`, actor_id: 'acc-parent-1', actor_name: 'Rajesh Verma', actor_role: 'parent', action: 'PAYMENT_SCREENSHOT_SUBMITTED', entity_type: 'payment', entity_id: 'pay-1003', status: 'Success', reason: 'Queued as Pending Verification; receipt NOT issued automatically', mode: 'simulated' },
      { id: 'aud-3', timestamp: '2026-12-14T16:10:00.000Z', actor_id: 'acc-accountant', actor_name: 'Rohan Malhotra', actor_role: 'accountant', action: 'PAYMENT_VERIFIED_AND_LOCKED', entity_type: 'payment', entity_id: 'pay-1002', status: 'Success', reason: 'Bank reference UPI634901228411 verified -> issued RIS-RCP-2026-1002', mode: 'authenticated' },
    ],
    security_incidents: [
      { id: 'sec-1', timestamp: `${yesterday}T21:14:00.000Z`, severity: 'medium', category: 'rfid_device_unconfigured', summary: 'RFID_SECRET_GATE_MAIN env secret not set; physical reader endpoint awaiting configuration.', status: 'open' },
    ],
  };
}

let cachedDb: ErpDatabase | null = null;

export function loadDb(): ErpDatabase {
  if (cachedDb) return cachedDb;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      cachedDb = JSON.parse(raw) as ErpDatabase;
      return cachedDb;
    }
  } catch (err) {
    console.error('Failed to read existing ERP store, reinitializing seed:', err);
  }
  cachedDb = createSeedDatabase();
  saveDb(cachedDb);
  return cachedDb;
}

export function saveDb(db: ErpDatabase): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${STORE_PATH}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
  cachedDb = db;
}

export function resetDbForTests(db?: ErpDatabase): ErpDatabase {
  const next = db ?? createSeedDatabase();
  cachedDb = next;
  return next;
}

export function appendAuditLog(
  db: ErpDatabase,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'>
): AuditLogEntry {
  const log: AuditLogEntry = {
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  db.audit_logs.unshift(log);
  if (db.audit_logs.length > 500) {
    db.audit_logs = db.audit_logs.slice(0, 500);
  }
  return log;
}

export function appendSecurityIncident(
  db: ErpDatabase,
  incident: Omit<SecurityIncident, 'id' | 'timestamp' | 'status'>
): SecurityIncident {
  const item: SecurityIncident = {
    id: `sec-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    status: 'open',
    ...incident,
  };
  db.security_incidents.unshift(item);
  return item;
}

export function computeBackupChecksum(payload: unknown): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex')
    .slice(0, 16);
}
