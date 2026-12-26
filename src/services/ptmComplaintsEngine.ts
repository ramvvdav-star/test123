import type { UserRole } from '../types/school';

export type PtmStatus = 'Requested' | 'Confirmed' | 'Completed' | 'Cancelled' | 'Rescheduled';

export interface PtmBookingRecord {
  id: string;
  student_id: string;
  parent_id: string;
  parent_user_id: string | null;
  teacher_id: string;
  section_id: string;
  preferred_date: string;
  time_slot: string;
  mode: 'In-Person' | 'Phone Call' | 'Video Call';
  agenda: string;
  status: PtmStatus;
  teacher_notes: string;
  created_at: string;
  updated_at: string;
}

export type ComplaintCategory =
  | 'Academic'
  | 'Attendance / RFID'
  | 'Fee & Accounting'
  | 'Transport'
  | 'Discipline / Safety'
  | 'Facilities'
  | 'Other';

export type ComplaintStatus = 'Open' | 'In Review' | 'Resolved' | 'Closed';

export interface ParentComplaintRecord {
  id: string;
  ticket_number: string;
  student_id: string;
  parent_id: string;
  parent_user_id: string | null;
  category: ComplaintCategory;
  priority: 'Low' | 'Normal' | 'High' | 'Urgent';
  subject: string;
  description: string;
  status: ComplaintStatus;
  assigned_role: 'principal' | 'admin' | 'accountant' | 'super_admin';
  response_notes: string;
  resolved_by_name: string;
  resolved_by_role: UserRole | '';
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export function canParentAccessStudentRecord(
  parentLinkedStudentIds: string[],
  targetStudentId: string
): boolean {
  if (!targetStudentId) return false;
  return parentLinkedStudentIds.includes(targetStudentId);
}

export function filterVisiblePtmBookings(params: {
  bookings: PtmBookingRecord[];
  role: UserRole;
  parentLinkedStudentIds?: string[];
  parentId?: string;
  teacherId?: string;
  teacherSectionIds?: string[];
}): PtmBookingRecord[] {
  const {
    bookings,
    role,
    parentLinkedStudentIds = [],
    parentId,
    teacherId,
    teacherSectionIds = [],
  } = params;

  if (role === 'super_admin' || role === 'admin' || role === 'principal') {
    return bookings;
  }
  if (role === 'teacher') {
    return bookings.filter(
      (b) =>
        (teacherId && b.teacher_id === teacherId) ||
        teacherSectionIds.includes(b.section_id)
    );
  }
  if (role === 'parent') {
    return bookings.filter(
      (b) =>
        (parentId && b.parent_id === parentId) &&
        parentLinkedStudentIds.includes(b.student_id)
    );
  }
  return [];
}

export function filterVisibleComplaints(params: {
  complaints: ParentComplaintRecord[];
  role: UserRole;
  parentLinkedStudentIds?: string[];
  parentId?: string;
}): ParentComplaintRecord[] {
  const { complaints, role, parentLinkedStudentIds = [], parentId } = params;
  if (role === 'super_admin' || role === 'admin' || role === 'principal') {
    return complaints;
  }
  if (role === 'accountant') {
    return complaints.filter((c) => c.category === 'Fee & Accounting');
  }
  if (role === 'parent') {
    return complaints.filter(
      (c) =>
        Boolean(parentId && c.parent_id === parentId) &&
        parentLinkedStudentIds.includes(c.student_id)
    );
  }
  return [];
}

export function validatePtmBookingInput(input: {
  studentId: string;
  teacherId: string;
  preferredDate: string;
  timeSlot: string;
  agenda: string;
  allowedStudentIds: string[];
}): { valid: boolean; error: string } {
  if (!canParentAccessStudentRecord(input.allowedStudentIds, input.studentId)) {
    return {
      valid: false,
      error: 'You may only book PTM meetings for students linked to your parent account.',
    };
  }
  if (!input.teacherId) return { valid: false, error: 'Please select a teacher.' };
  if (!input.preferredDate) return { valid: false, error: 'Please select a preferred date.' };
  if (!input.timeSlot) return { valid: false, error: 'Please select a time slot.' };
  if (input.agenda.trim().length < 5) {
    return { valid: false, error: 'Please enter a brief meeting agenda (at least 5 characters).' };
  }
  return { valid: true, error: '' };
}

export function validateParentComplaintInput(input: {
  studentId: string;
  subject: string;
  description: string;
  allowedStudentIds: string[];
}): { valid: boolean; error: string } {
  if (!canParentAccessStudentRecord(input.allowedStudentIds, input.studentId)) {
    return {
      valid: false,
      error: 'You may only submit complaints for students linked to your parent account.',
    };
  }
  if (input.subject.trim().length < 4) {
    return { valid: false, error: 'Please provide a concise subject (at least 4 characters).' };
  }
  if (input.description.trim().length < 10) {
    return {
      valid: false,
      error: 'Please describe the concern in detail (at least 10 characters).',
    };
  }
  return { valid: true, error: '' };
}

export interface RfidCorrectionRequest {
  id: string;
  student_id: string;
  class_id: string;
  section_id: string;
  attendance_date: string;
  requested_status: 'Present' | 'Late' | 'Absent';
  current_status: string;
  reason: string;
  requested_by_id: string;
  requested_by_name: string;
  requested_by_role: UserRole;
  status: 'Pending' | 'Approved' | 'Rejected';
  reviewed_by_id: string | null;
  reviewed_by_name: string;
  reviewed_by_role: UserRole | '';
  reviewer_notes: string;
  reviewed_at: string | null;
  created_at: string;
}

export function evaluateRfidCorrectionDecision(params: {
  request: RfidCorrectionRequest;
  decision: 'Approved' | 'Rejected';
  reviewerId: string;
  reviewerRole: UserRole;
}): { allowed: boolean; error: string } {
  const { request, reviewerId, reviewerRole } = params;
  if (
    reviewerRole !== 'super_admin' &&
    reviewerRole !== 'admin' &&
    reviewerRole !== 'principal'
  ) {
    return {
      allowed: false,
      error: 'Only Principal, Admin, or Super Admin can approve or reject RFID attendance corrections.',
    };
  }
  if (request.status !== 'Pending') {
    return {
      allowed: false,
      error: `Correction request is already ${request.status}.`,
    };
  }
  if (request.requested_by_id && reviewerId && request.requested_by_id === reviewerId) {
    return {
      allowed: false,
      error: 'Maker-checker rule violated: you cannot approve or reject your own attendance correction request.',
    };
  }
  return { allowed: true, error: '' };
}
