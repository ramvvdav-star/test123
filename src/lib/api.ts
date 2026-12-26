import type {
  AdmissionApplication,
  AnnouncementItem,
  AttendanceRecord,
  AuditLogEntry,
  BackupSnapshotMeta,
  ClassSection,
  ComplaintItem,
  EmployeeRecord,
  EmployeeTask,
  ExamMark,
  ExamRecord,
  ExpenseRecord,
  FeeComponent,
  FeeReceipt,
  FeeStructure,
  FinancialAdjustment,
  HomeworkItem,
  InventoryAsset,
  LeaveRequest,
  LibraryBook,
  LibraryLoan,
  NotificationRecord,
  ParentRecord,
  PaymentTransaction,
  PayrollRun,
  RfidCard,
  RfidDevice,
  RfidEvent,
  SchoolClass,
  SchoolProfile,
  SecurityIncident,
  SessionUser,
  StudentFeeAssignment,
  StudentRecord,
  TeacherAssignment,
  TeacherRecord,
  TimetableSlot,
  TransportRoute,
  UserAccount,
  VisitorEntry,
} from '../shared/types';

// Strictly in-memory session token (never stored in localStorage/sessionStorage)
let memoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export interface ProviderStatus {
  label: string;
  status: 'active_local' | 'configured' | 'awaiting_config';
  detail: string;
}

export interface StudentBalance {
  student_id: string;
  total_base: number;
  total_concession: number;
  total_late_fee: number;
  total_carry_forward: number;
  gross_payable: number;
  total_confirmed_paid: number;
  total_pending_verification: number;
  total_refunded_or_reversed: number;
  total_approved_waivers: number;
  net_paid: number;
  outstanding: number;
  status: 'Paid' | 'Partial' | 'Pending';
}

export interface EarlyWarningAlert {
  student_id: string;
  student_name: string;
  class_section: string;
  severity: 'High' | 'Moderate';
  flags: string[];
  latest_math_or_avg: number | null;
  absences_recent: number;
  missing_homework: number;
  recommended_action: string;
}

export interface PortalBootstrapPayload {
  session: SessionUser;
  school: SchoolProfile;
  last_backup_meta: BackupSnapshotMeta | null;
  providers: Record<string, ProviderStatus>;
  classes: SchoolClass[];
  sections: ClassSection[];
  accounts: Omit<UserAccount, 'password_hash' | 'password_salt'>[];
  students: StudentRecord[];
  teachers: TeacherRecord[];
  teacher_assignments: TeacherAssignment[];
  parents: ParentRecord[];
  employees: EmployeeRecord[];
  attendance: AttendanceRecord[];
  rfid_devices: RfidDevice[];
  rfid_cards: RfidCard[];
  rfid_events: RfidEvent[];
  fee_components: FeeComponent[];
  fee_structures: FeeStructure[];
  student_fee_assignments: StudentFeeAssignment[];
  student_balances: StudentBalance[];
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
  early_warnings: EarlyWarningAlert[];
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  const response = await fetch(path, { ...options, headers });
  const text = await response.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text || 'Unexpected server response.' };
  }
  if (!response.ok) {
    throw new Error(data?.error || `Request failed with status ${response.status}`);
  }
  return data as T;
}
