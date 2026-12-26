export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'principal'
  | 'accountant'
  | 'teacher'
  | 'parent'
  | 'student'
  | 'librarian'
  | 'employee';

export type AccountStatus = 'Active' | 'Invited' | 'Suspended' | 'Deactivated';

export type OperationDeliveryStatus =
  | 'simulated'
  | 'queued'
  | 'processing'
  | 'successful'
  | 'failed'
  | 'awaiting_config';

export type AttendanceStatus = 'Present' | 'Absent' | 'Late';

export type PaymentMethod = 'UPI' | 'Cash' | 'Cheque' | 'Bank Transfer';

export type PaymentStatus =
  | 'Pending Verification'
  | 'Confirmed'
  | 'Rejected'
  | 'Bounced'
  | 'Failed';

export type AdjustmentType = 'Refund' | 'Reversal' | 'Concession' | 'Late Fee Waiver';

export type AdjustmentStatus = 'Pending Approval' | 'Approved' | 'Rejected';

export type NotificationChannel = 'in_app' | 'whatsapp' | 'email' | 'push' | 'sms';

export interface SchoolClass {
  id: string;
  name: string;
  stage: string;
  numeric_order: number;
}

export interface ClassSection {
  id: string;
  class_id: string;
  name: string;
  room_number: string;
  class_teacher_id: string | null;
  capacity: number;
}

export interface UserAccount {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  status: AccountStatus;
  linked_entity_type: 'student' | 'teacher' | 'parent' | 'employee' | 'admin';
  linked_entity_id: string;
  must_change_password: boolean;
  mfa_enabled: boolean;
  password_hash?: string;
  password_salt?: string;
  token_version: number;
  failed_login_attempts: number;
  locked_until: string | null;
  created_by_id: string | null;
  created_by_name: string;
  created_by_role: UserRole | 'system';
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
  is_sample: boolean;
}

export interface StudentRecord {
  id: string;
  user_id: string | null;
  admission_number: string;
  roll_number: string;
  full_name: string;
  class_id: string;
  section_id: string;
  date_of_birth: string;
  gender: 'Male' | 'Female' | 'Other';
  guardian_name: string;
  guardian_phone: string;
  emergency_contact: string;
  blood_group: string;
  medical_notes: string;
  address: string;
  status: 'Active' | 'Transferred' | 'Withdrawn' | 'Alumni';
  admission_date: string;
  counselling_notes: string;
  is_sample: boolean;
}

export interface TeacherRecord {
  id: string;
  user_id: string | null;
  employee_id: string;
  full_name: string;
  designation: string;
  department: string;
  qualification: string;
  subjects: string[];
  phone: string;
  email: string;
  is_active: boolean;
  joining_date: string;
  is_sample: boolean;
}

export interface TeacherAssignment {
  id: string;
  teacher_id: string;
  class_id: string;
  section_id: string;
  subject: string;
  is_class_teacher: boolean;
}

export interface ParentRecord {
  id: string;
  user_id: string | null;
  full_name: string;
  relation: 'Father' | 'Mother' | 'Guardian';
  phone: string;
  email: string;
  occupation: string;
  child_student_ids: string[];
  is_sample: boolean;
}

export interface EmployeeRecord {
  id: string;
  user_id: string | null;
  employee_id: string;
  full_name: string;
  department: string;
  designation: string;
  phone: string;
  email: string;
  joining_date: string;
  base_salary: number;
  allowances: number;
  deductions: number;
  confidential_hr_note: string;
  status: 'Active' | 'On Leave' | 'Relieved';
  is_sample: boolean;
}

export interface AttendanceRecord {
  id: string;
  student_id: string;
  class_id: string;
  section_id: string;
  date: string;
  status: AttendanceStatus;
  first_in_time: string | null;
  last_out_time: string | null;
  source: 'manual' | 'rfid_live' | 'rfid_offline_sync' | 'rfid_simulated';
  marked_by_id: string | null;
  remarks: string;
  updated_at: string;
}

export interface RfidDevice {
  id: string;
  device_id: string;
  label: string;
  gate_location: string;
  direction_mode: 'AUTO' | 'IN' | 'OUT';
  secret_env_key: string;
  firmware_version: string;
  is_active: boolean;
  connection_status: 'Online' | 'Offline' | 'Awaiting Hardware' | 'Revoked';
  last_heartbeat_at: string | null;
  queue_depth: number;
  late_cutoff_time: string;
  duplicate_cooldown_seconds: number;
}

export interface RfidCard {
  id: string;
  card_uid: string;
  student_id: string;
  status: 'Active' | 'Lost' | 'Stolen' | 'Replaced' | 'Inactive';
  issued_at: string;
  deactivated_at: string | null;
  notes: string;
}

export interface RfidEvent {
  id: string;
  event_id: string;
  device_id: string;
  card_uid: string;
  student_id: string | null;
  direction: 'IN' | 'OUT';
  event_timestamp: string;
  processed_at: string;
  source: 'hardware_live' | 'offline_sync' | 'simulated_sandbox';
  outcome: 'accepted' | 'duplicate_suppressed' | 'unknown_card' | 'inactive_card' | 'rejected';
  attendance_status: AttendanceStatus | null;
  notification_status: OperationDeliveryStatus;
  reason: string;
}

export interface RfidNonce {
  nonce: string;
  device_id: string;
  expires_at: string;
}

export interface FeeComponent {
  id: string;
  code: string;
  name: string;
  frequency: 'Monthly' | 'Quarterly' | 'Annual' | 'One-Time';
  is_refundable: boolean;
  active: boolean;
}

export interface FeeStructure {
  id: string;
  academic_year: string;
  class_id: string;
  items: Array<{ component_id: string; amount: number }>;
  due_date: string;
  late_fee_per_day: number;
}

export interface StudentFeeAssignment {
  id: string;
  student_id: string;
  academic_year: string;
  term_label: string;
  component_id: string;
  base_amount: number;
  concession_amount: number;
  late_fee_amount: number;
  carry_forward_amount: number;
  due_date: string;
}

export interface PaymentTransaction {
  id: string;
  student_id: string;
  amount: number;
  method: PaymentMethod;
  reference_number: string;
  idempotency_key: string;
  screenshot_note: string;
  status: PaymentStatus;
  is_locked: boolean;
  receipt_id: string | null;
  submitted_by_id: string;
  submitted_by_name: string;
  submitted_at: string;
  verified_by_id: string | null;
  verified_by_name: string | null;
  verified_at: string | null;
  rejection_reason: string;
  reconciled_with_bank: boolean;
  component_allocations: Array<{ component_id: string; amount: number }>;
}

export interface FeeReceipt {
  id: string;
  receipt_number: string;
  payment_id: string;
  student_id: string;
  amount: number;
  method: PaymentMethod;
  reference_number: string;
  issued_at: string;
  issued_by_name: string;
  status: 'Issued' | 'Adjusted' | 'Refunded';
  is_locked: boolean;
}

export interface FinancialAdjustment {
  id: string;
  original_payment_id: string;
  student_id: string;
  type: AdjustmentType;
  amount: number;
  reason: string;
  status: AdjustmentStatus;
  requested_by_id: string;
  requested_by_name: string;
  requested_at: string;
  decided_by_id: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string;
}

export interface ExamRecord {
  id: string;
  name: string;
  term: string;
  academic_year: string;
  class_id: string;
  subject: string;
  exam_date: string;
  max_marks: number;
  pass_marks: number;
  published: boolean;
  marks_locked: boolean;
}

export interface ExamMark {
  id: string;
  exam_id: string;
  student_id: string;
  marks_obtained: number;
  remarks: string;
  entered_by_name: string;
  updated_at: string;
}

export interface HomeworkItem {
  id: string;
  title: string;
  description: string;
  class_id: string;
  section_id: string;
  subject: string;
  teacher_id: string;
  teacher_name: string;
  due_date: string;
  created_at: string;
  submissions: Array<{
    student_id: string;
    submitted_at: string;
    note: string;
    grade: string | null;
    feedback: string;
  }>;
}

export interface TimetableSlot {
  id: string;
  class_id: string;
  section_id: string;
  day: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday';
  period: number;
  time_range: string;
  subject: string;
  teacher_id: string;
  teacher_name: string;
  room: string;
  is_lab: boolean;
}

export interface LibraryBook {
  id: string;
  isbn: string;
  title: string;
  author: string;
  category: string;
  total_copies: number;
  available_copies: number;
  shelf_code: string;
}

export interface LibraryLoan {
  id: string;
  book_id: string;
  borrower_id: string;
  borrower_type: 'student' | 'teacher';
  borrower_name: string;
  issued_date: string;
  due_date: string;
  returned_date: string | null;
  fine_amount: number;
  status: 'Issued' | 'Returned' | 'Overdue' | 'Lost';
}

export interface TransportRoute {
  id: string;
  route_code: string;
  name: string;
  vehicle_number: string;
  driver_name: string;
  driver_phone: string;
  insurance_expiry: string;
  stops: Array<{ name: string; pickup_time: string; monthly_fee: number }>;
  assigned_student_ids: string[];
}

export interface LeaveRequest {
  id: string;
  applicant_id: string;
  applicant_name: string;
  applicant_role: UserRole;
  leave_type: 'Casual' | 'Sick' | 'Academic' | 'Emergency';
  from_date: string;
  to_date: string;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  decided_by_name: string | null;
  created_at: string;
}

export interface PayrollRun {
  id: string;
  month_label: string;
  employee_id: string;
  employee_name: string;
  department: string;
  basic_pay: number;
  allowances: number;
  deductions: number;
  net_pay: number;
  status: 'Draft' | 'Approved' | 'Paid & Locked';
  paid_at: string | null;
}

export interface InventoryAsset {
  id: string;
  asset_code: string;
  name: string;
  category: string;
  department: string;
  quantity: number;
  unit_cost: number;
  condition: 'Good' | 'Maintenance Due' | 'Damaged';
  location: string;
}

export interface ExpenseRecord {
  id: string;
  voucher_no: string;
  title: string;
  category: string;
  department: string;
  amount: number;
  requested_by_name: string;
  status: 'Pending Approval' | 'Approved' | 'Rejected';
  date: string;
}

export interface EmployeeTask {
  id: string;
  employee_id: string;
  title: string;
  due_date: string;
  priority: 'Standard' | 'High';
  status: 'Open' | 'In Progress' | 'Completed';
}

export interface NotificationRecord {
  id: string;
  title: string;
  message: string;
  channel: NotificationChannel;
  recipient_role: UserRole | 'all';
  recipient_user_id: string | null;
  delivery_status: OperationDeliveryStatus;
  provider_response: string;
  attempts: number;
  created_at: string;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  category: 'Academic' | 'Administrative' | 'Examination' | 'Event' | 'Urgent';
  audience: UserRole | 'all';
  author_name: string;
  created_at: string;
}

export interface ComplaintItem {
  id: string;
  parent_id: string;
  parent_name: string;
  student_id: string;
  subject: string;
  details: string;
  status: 'Open' | 'In Review' | 'Resolved';
  response: string;
  created_at: string;
}

export interface VisitorEntry {
  id: string;
  visitor_name: string;
  purpose: string;
  host_name: string;
  phone: string;
  check_in: string;
  check_out: string | null;
}

export interface AdmissionApplication {
  id: string;
  applicant_name: string;
  target_class_id: string;
  guardian_name: string;
  guardian_phone: string;
  guardian_email: string;
  status: 'New' | 'Under Review' | 'Shortlisted' | 'Approved' | 'Rejected';
  submitted_at: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor_id: string | null;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  status: 'Success' | 'Denied' | 'Rolled Back' | 'Failed';
  reason: string;
  mode: 'authenticated' | 'simulated' | 'hardware_gateway';
}

export interface SecurityIncident {
  id: string;
  timestamp: string;
  severity: 'low' | 'medium' | 'high';
  category: string;
  summary: string;
  status: 'open' | 'resolved';
}

export interface SchoolProfile {
  name: string;
  tagline: string;
  board: string;
  affiliation_code: string;
  established_year: number;
  academic_year: string;
  address: string;
  phone: string;
  email: string;
  late_cutoff_time: string;
  rfid_cooldown_seconds: number;
  upi_id: string;
}

export interface BackupSnapshotMeta {
  id: string;
  created_at: string;
  created_by_name: string;
  record_counts: Record<string, number>;
  checksum: string;
  restore_verified: boolean;
  last_restore_test_at: string | null;
}

export interface ErpDatabase {
  meta: {
    version: number;
    school: SchoolProfile;
    receipt_seq: number;
    setup_completed: boolean;
    admin_passcode_hash: string | null;
    admin_passcode_salt: string | null;
    last_backup_meta: BackupSnapshotMeta | null;
  };
  classes: SchoolClass[];
  sections: ClassSection[];
  accounts: UserAccount[];
  students: StudentRecord[];
  teachers: TeacherRecord[];
  teacher_assignments: TeacherAssignment[];
  parents: ParentRecord[];
  employees: EmployeeRecord[];
  attendance: AttendanceRecord[];
  rfid_devices: RfidDevice[];
  rfid_cards: RfidCard[];
  rfid_events: RfidEvent[];
  rfid_nonces: RfidNonce[];
  fee_components: FeeComponent[];
  fee_structures: FeeStructure[];
  student_fee_assignments: StudentFeeAssignment[];
  payment_transactions: PaymentTransaction[];
  fee_receipts: FeeReceipt[];
  financial_adjustments: FinancialAdjustment[];
  exams: ExamRecord[];
  exam_marks: ExamMark[];
  homework: HomeworkItem[];
  timetable_slots: TimetableSlot[];
  library_books: LibraryBook[];
  library_loans: LibraryLoan[];
  transport_routes: TransportRoute[];
  leave_requests: LeaveRequest[];
  payroll_runs: PayrollRun[];
  inventory_assets: InventoryAsset[];
  expenses: ExpenseRecord[];
  employee_tasks: EmployeeTask[];
  notifications: NotificationRecord[];
  announcements: AnnouncementItem[];
  complaints: ComplaintItem[];
  visitors: VisitorEntry[];
  admissions: AdmissionApplication[];
  audit_logs: AuditLogEntry[];
  security_incidents: SecurityIncident[];
}

export interface SessionUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  linked_entity_type: UserAccount['linked_entity_type'];
  linked_entity_id: string;
  mode: 'authenticated' | 'simulated';
  token_version: number;
  assigned_section_ids: string[];
  linked_child_ids: string[];
}
