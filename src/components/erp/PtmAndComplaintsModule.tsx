import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  MessageSquareWarning,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import {
  filterVisibleComplaints,
  filterVisiblePtmBookings,
  validateParentComplaintInput,
  validatePtmBookingInput,
  type ComplaintCategory,
  type ComplaintStatus,
  type ParentComplaintRecord,
  type PtmBookingRecord,
  type PtmStatus,
} from '../../services/ptmComplaintsEngine';
import { StudentProfileLink } from './ProfileLink';

const PTM_STORAGE_KEY = 'ris_ptm_bookings_v1';
const COMPLAINTS_STORAGE_KEY = 'ris_parent_complaints_v1';

const PTM_TIME_SLOTS = [
  '09:00 AM - 09:20 AM',
  '09:30 AM - 09:50 AM',
  '10:00 AM - 10:20 AM',
  '10:30 AM - 10:50 AM',
  '11:00 AM - 11:20 AM',
  '11:30 AM - 11:50 AM',
  '12:00 PM - 12:20 PM',
];

const COMPLAINT_CATEGORIES: ComplaintCategory[] = [
  'Academic',
  'Attendance / RFID',
  'Fee & Accounting',
  'Transport',
  'Discipline / Safety',
  'Facilities',
  'Other',
];

function loadLocal<T>(key: string): T[] {
  if (isSupabaseConfigured) return [];
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

export const PtmAndComplaintsModule: React.FC<{
  mode: 'parent' | 'teacher' | 'admin';
  parentId?: string;
  linkedStudentIds?: string[];
  selectedChildId?: string;
  teacherId?: string;
  teacherSectionIds?: string[];
  defaultSubTab?: 'ptm' | 'complaints';
  notify?: (msg: string) => void;
}> = ({
  mode,
  parentId,
  linkedStudentIds = [],
  selectedChildId,
  teacherId,
  teacherSectionIds = [],
  defaultSubTab = 'ptm',
  notify,
}) => {
  const { user } = useAuth();
  const { data } = useSchoolData();

  const [subTab, setSubTab] = useState<'ptm' | 'complaints'>(
    mode === 'teacher' ? 'ptm' : defaultSubTab
  );
  const [bookings, setBookings] = useState<PtmBookingRecord[]>(() =>
    loadLocal<PtmBookingRecord>(PTM_STORAGE_KEY)
  );
  const [complaints, setComplaints] = useState<ParentComplaintRecord[]>(() =>
    loadLocal<ParentComplaintRecord>(COMPLAINTS_STORAGE_KEY)
  );
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // PTM booking form (Parent)
  const effectiveStudentId = selectedChildId || linkedStudentIds[0] || '';
  const [ptmTeacherId, setPtmTeacherId] = useState<string>(data.teachers[0]?.id || '');
  const [ptmDate, setPtmDate] = useState<string>(
    new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)
  );
  const [ptmSlot, setPtmSlot] = useState<string>(PTM_TIME_SLOTS[0]);
  const [ptmMode, setPtmMode] = useState<PtmBookingRecord['mode']>('In-Person');
  const [ptmAgenda, setPtmAgenda] = useState<string>('');
  const [teacherReplyNotes, setTeacherReplyNotes] = useState<Record<string, string>>({});

  // Complaint form (Parent)
  const [compCategory, setCompCategory] = useState<ComplaintCategory>('Academic');
  const [compPriority, setCompPriority] = useState<ParentComplaintRecord['priority']>('Normal');
  const [compSubject, setCompSubject] = useState<string>('');
  const [compDesc, setCompDesc] = useState<string>('');
  const [adminReplyNotes, setAdminReplyNotes] = useState<Record<string, string>>({});

  const flash = (ok: boolean, text: string) => {
    setBanner({ ok, text });
    notify?.(text);
  };

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let cancelled = false;
    supabase
      .from('ptm_bookings')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(150)
      .then(({ data: rows }) => {
        if (!cancelled && Array.isArray(rows)) setBookings(rows as PtmBookingRecord[]);
      });
    if (mode !== 'teacher') {
      supabase
        .from('parent_complaints')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(150)
        .then(({ data: rows }) => {
          if (!cancelled && Array.isArray(rows)) setComplaints(rows as ParentComplaintRecord[]);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [mode]);

  const studentMap = useMemo(
    () => new Map(data.students.map((s) => [s.id, s])),
    [data.students]
  );
  const teacherMap = useMemo(
    () => new Map(data.teachers.map((t) => [t.id, t])),
    [data.teachers]
  );

  const visibleBookings = useMemo(
    () =>
      filterVisiblePtmBookings({
        bookings,
        role: user?.role || (mode === 'parent' ? 'parent' : mode === 'teacher' ? 'teacher' : 'admin'),
        parentLinkedStudentIds: linkedStudentIds,
        parentId,
        teacherId,
        teacherSectionIds,
      }),
    [bookings, user?.role, mode, linkedStudentIds, parentId, teacherId, teacherSectionIds]
  );

  const visibleComplaints = useMemo(
    () =>
      filterVisibleComplaints({
        complaints,
        role: user?.role || (mode === 'parent' ? 'parent' : 'admin'),
        parentLinkedStudentIds: linkedStudentIds,
        parentId,
      }),
    [complaints, user?.role, mode, linkedStudentIds, parentId]
  );

  const persistBookings = (next: PtmBookingRecord[]) => {
    setBookings(next);
    if (!isSupabaseConfigured) {
      try {
        window.localStorage.setItem(PTM_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota
      }
    }
  };

  const persistComplaints = (next: ParentComplaintRecord[]) => {
    setComplaints(next);
    if (!isSupabaseConfigured) {
      try {
        window.localStorage.setItem(COMPLAINTS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota
      }
    }
  };

  const handleBookPtm = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validatePtmBookingInput({
      studentId: effectiveStudentId,
      teacherId: ptmTeacherId,
      preferredDate: ptmDate,
      timeSlot: ptmSlot,
      agenda: ptmAgenda,
      allowedStudentIds: linkedStudentIds,
    });
    if (!check.valid) {
      flash(false, check.error);
      return;
    }

    const stu = studentMap.get(effectiveStudentId);
    const now = new Date().toISOString();
    const record: PtmBookingRecord = {
      id: `ptm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      student_id: effectiveStudentId,
      parent_id: parentId || user?.linkedEntityId || '',
      parent_user_id: user?.id || null,
      teacher_id: ptmTeacherId,
      section_id: stu?.section_id || '',
      preferred_date: ptmDate,
      time_slot: ptmSlot,
      mode: ptmMode,
      agenda: ptmAgenda.trim(),
      status: 'Requested',
      teacher_notes: '',
      created_at: now,
      updated_at: now,
    };

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('ptm_bookings').insert(record);
      if (error) {
        flash(false, `Could not create PTM booking: ${error.message}`);
        return;
      }
    }
    persistBookings([record, ...bookings]);
    setPtmAgenda('');
    flash(true, `PTM slot requested for ${ptmDate} (${ptmSlot}).`);
  };

  const handleUpdatePtmStatus = async (booking: PtmBookingRecord, status: PtmStatus) => {
    const notes = (teacherReplyNotes[booking.id] || '').trim() || booking.teacher_notes;
    const now = new Date().toISOString();
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('ptm_bookings')
        .update({ status, teacher_notes: notes, updated_at: now })
        .eq('id', booking.id);
      if (error) {
        flash(false, `Could not update PTM status: ${error.message}`);
        return;
      }
    }
    const next = bookings.map((b) =>
      b.id === booking.id ? { ...b, status, teacher_notes: notes, updated_at: now } : b
    );
    persistBookings(next);
    flash(true, `PTM booking updated to ${status}.`);
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateParentComplaintInput({
      studentId: effectiveStudentId,
      subject: compSubject,
      description: compDesc,
      allowedStudentIds: linkedStudentIds,
    });
    if (!check.valid) {
      flash(false, check.error);
      return;
    }

    const now = new Date().toISOString();
    const assignedRole: ParentComplaintRecord['assigned_role'] =
      compCategory === 'Fee & Accounting'
        ? 'accountant'
        : compCategory === 'Academic' || compCategory === 'Discipline / Safety'
        ? 'principal'
        : 'admin';

    const record: ParentComplaintRecord = {
      id: `cmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ticket_number: `RIS-GRV-${String(Date.now()).slice(-6)}`,
      student_id: effectiveStudentId,
      parent_id: parentId || user?.linkedEntityId || '',
      parent_user_id: user?.id || null,
      category: compCategory,
      priority: compPriority,
      subject: compSubject.trim(),
      description: compDesc.trim(),
      status: 'Open',
      assigned_role: assignedRole,
      response_notes: '',
      resolved_by_name: '',
      resolved_by_role: '',
      resolved_at: null,
      created_at: now,
      updated_at: now,
    };

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('parent_complaints').insert(record);
      if (error) {
        flash(false, `Could not submit complaint: ${error.message}`);
        return;
      }
    }
    persistComplaints([record, ...complaints]);
    setCompSubject('');
    setCompDesc('');
    flash(true, `Grievance ticket ${record.ticket_number} submitted to school leadership.`);
  };

  const handleUpdateComplaint = async (
    complaint: ParentComplaintRecord,
    status: ComplaintStatus
  ) => {
    const notes = (adminReplyNotes[complaint.id] || '').trim() || complaint.response_notes;
    const now = new Date().toISOString();
    const isResolved = status === 'Resolved' || status === 'Closed';
    const patch = {
      status,
      response_notes: notes,
      resolved_by_name: isResolved ? user?.fullName || user?.email || 'Administrator' : complaint.resolved_by_name,
      resolved_by_role: isResolved ? (user?.role || '') : complaint.resolved_by_role,
      resolved_at: isResolved ? now : null,
      updated_at: now,
    };

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('parent_complaints')
        .update(patch)
        .eq('id', complaint.id);
      if (error) {
        flash(false, `Could not update complaint ticket: ${error.message}`);
        return;
      }
    }
    const next = complaints.map((c) => (c.id === complaint.id ? { ...c, ...patch } : c));
    persistComplaints(next);
    flash(true, `Ticket ${complaint.ticket_number} updated to ${status}.`);
  };

  const activeChild = studentMap.get(effectiveStudentId);

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-[#B68F43]">
            Parent-School Communication &amp; Grievance Resolution
          </p>
          <h2 className="font-serif text-xl font-semibold text-[#0F294A]">
            {mode === 'teacher'
              ? 'PTM Meeting Bookings (Assigned Classes)'
              : 'PTM Bookings & Parent Complaints'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isSupabaseConfigured && (
            <span className="font-mono text-[10px] px-2 py-1 rounded bg-amber-50 border border-amber-200 text-amber-800">
              DEMO LOCAL STORAGE
            </span>
          )}
          <button
            type="button"
            onClick={() => setSubTab('ptm')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold cursor-pointer ${
              subTab === 'ptm'
                ? 'bg-[#0F294A] text-white'
                : 'bg-[#F7F6F1] text-[#525B66] hover:text-[#0F294A]'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>PTM Bookings ({visibleBookings.length})</span>
          </button>
          {mode !== 'teacher' && (
            <button
              type="button"
              onClick={() => setSubTab('complaints')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold cursor-pointer ${
                subTab === 'complaints'
                  ? 'bg-[#0F294A] text-white'
                  : 'bg-[#F7F6F1] text-[#525B66] hover:text-[#0F294A]'
              }`}
            >
              <MessageSquareWarning className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Complaints &amp; Grievances ({visibleComplaints.length})</span>
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div
          role="status"
          className={`p-3 rounded-xl border flex items-center gap-2 ${
            banner.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {banner.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {subTab === 'ptm' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {mode === 'parent' && (
            <form
              onSubmit={handleBookPtm}
              className="lg:col-span-5 bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3"
            >
              <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
                Request Parent-Teacher Meeting
              </h3>
              <p className="text-[#525B66]">
                {activeChild
                  ? `Booking strictly for linked child: ${activeChild.full_name} (${activeChild.admission_number})`
                  : 'No linked student found for this parent account.'}
              </p>
              <select
                value={ptmTeacherId}
                onChange={(e) => setPtmTeacherId(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
              >
                {data.teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name} — {t.designation}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  required
                  value={ptmDate}
                  onChange={(e) => setPtmDate(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono bg-white"
                />
                <select
                  value={ptmMode}
                  onChange={(e) => setPtmMode(e.target.value as PtmBookingRecord['mode'])}
                  className="px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                >
                  <option value="In-Person">In-Person</option>
                  <option value="Phone Call">Phone Call</option>
                  <option value="Video Call">Video Call</option>
                </select>
              </div>
              <select
                value={ptmSlot}
                onChange={(e) => setPtmSlot(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white font-mono"
              >
                {PTM_TIME_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
              <textarea
                rows={3}
                required
                value={ptmAgenda}
                onChange={(e) => setPtmAgenda(e.target.value)}
                placeholder="Topics to discuss (attendance, exam progress, homework, student wellbeing)..."
                className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
              />
              <button
                type="submit"
                disabled={!activeChild}
                className="w-full px-4 py-2.5 rounded-lg bg-[#0F294A] text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                Request PTM Slot
              </button>
            </form>
          )}

          <div
            className={`${
              mode === 'parent' ? 'lg:col-span-7' : 'lg:col-span-12'
            } bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3`}
          >
            <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
              Scheduled &amp; Requested PTM Slots
            </h3>
            {visibleBookings.length === 0 ? (
              <p className="p-4 rounded-xl bg-[#F7F6F1] text-[#525B66]">
                No PTM meeting bookings recorded yet.
              </p>
            ) : (
              <div className="space-y-3">
                {visibleBookings.map((b) => {
                  const stu = studentMap.get(b.student_id);
                  const tch = teacherMap.get(b.teacher_id);
                  return (
                    <div
                      key={b.id}
                      className="p-4 rounded-xl bg-[#F7F6F1] border border-[#0F294A]/10 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#0F294A]">
                            {mode === 'parent' ? (
                              stu?.full_name || b.student_id
                            ) : (
                              <StudentProfileLink
                                studentId={b.student_id}
                                label={stu?.full_name || b.student_id}
                              />
                            )}{' '}
                            <span className="font-normal text-[#525B66]">
                              · Faculty: {tch?.full_name || b.teacher_id}
                            </span>
                          </p>
                          <p className="font-mono text-[11px] text-[#525B66]">
                            {b.preferred_date} · {b.time_slot} · {b.mode}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                            b.status === 'Confirmed' || b.status === 'Completed'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : b.status === 'Cancelled'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {b.status.toUpperCase()}
                        </span>
                      </div>
                      <p className="text-[#1E242B]">{b.agenda}</p>
                      {b.teacher_notes && (
                        <p className="text-[11px] text-[#525B66]">
                          <strong>Faculty / Office Note:</strong> {b.teacher_notes}
                        </p>
                      )}
                      {mode !== 'parent' && b.status !== 'Completed' && b.status !== 'Cancelled' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            placeholder="Confirmation / meeting note..."
                            value={teacherReplyNotes[b.id] || ''}
                            onChange={(e) =>
                              setTeacherReplyNotes((prev) => ({
                                ...prev,
                                [b.id]: e.target.value,
                              }))
                            }
                            className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-[#0F294A]/20 bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => void handleUpdatePtmStatus(b, 'Confirmed')}
                            className="px-3 py-1.5 rounded-md bg-emerald-700 text-white font-semibold cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdatePtmStatus(b, 'Completed')}
                            className="px-3 py-1.5 rounded-md bg-[#0F294A] text-white font-semibold cursor-pointer"
                          >
                            Mark Completed
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdatePtmStatus(b, 'Cancelled')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-rose-700 text-white font-semibold cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'complaints' && mode !== 'teacher' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {mode === 'parent' && (
            <form
              onSubmit={handleSubmitComplaint}
              className="lg:col-span-5 bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3"
            >
              <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
                File Formal Grievance / Complaint
              </h3>
              <p className="text-[#525B66]">
                {activeChild
                  ? `Scoped to linked child: ${activeChild.full_name} (${activeChild.admission_number})`
                  : 'No linked student found for this parent account.'}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={compCategory}
                  onChange={(e) => setCompCategory(e.target.value as ComplaintCategory)}
                  className="px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                >
                  {COMPLAINT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={compPriority}
                  onChange={(e) =>
                    setCompPriority(e.target.value as ParentComplaintRecord['priority'])
                  }
                  className="px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                >
                  <option value="Low">Low Priority</option>
                  <option value="Normal">Normal</option>
                  <option value="High">High</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>
              <input
                type="text"
                required
                value={compSubject}
                onChange={(e) => setCompSubject(e.target.value)}
                placeholder="Complaint / grievance headline *"
                className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
              />
              <textarea
                rows={4}
                required
                value={compDesc}
                onChange={(e) => setCompDesc(e.target.value)}
                placeholder="Describe dates, details, and expected resolution..."
                className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
              />
              <button
                type="submit"
                disabled={!activeChild}
                className="w-full px-4 py-2.5 rounded-lg bg-[#0F294A] text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                Submit Grievance Ticket
              </button>
            </form>
          )}

          <div
            className={`${
              mode === 'parent' ? 'lg:col-span-7' : 'lg:col-span-12'
            } bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3`}
          >
            <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
              Parent Complaint &amp; Resolution Log
            </h3>
            {visibleComplaints.length === 0 ? (
              <p className="p-4 rounded-xl bg-[#F7F6F1] text-[#525B66]">
                No parent complaints or grievance tickets logged.
              </p>
            ) : (
              <div className="space-y-3">
                {visibleComplaints.map((c) => {
                  const stu = studentMap.get(c.student_id);
                  return (
                    <div
                      key={c.id}
                      className="p-4 rounded-xl bg-[#F7F6F1] border border-[#0F294A]/10 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-mono text-[11px] font-bold text-[#B68F43]">
                            {c.ticket_number} · {c.category} · {c.priority.toUpperCase()}
                          </p>
                          <p className="font-semibold text-[#0F294A] text-sm">{c.subject}</p>
                          <p className="text-[#525B66]">
                            Student:{' '}
                            {mode === 'parent' ? (
                              stu?.full_name || c.student_id
                            ) : (
                              <StudentProfileLink
                                studentId={c.student_id}
                                label={stu?.full_name || c.student_id}
                              />
                            )}{' '}
                            · Assigned to {c.assigned_role.toUpperCase()} ·{' '}
                            {c.created_at.slice(0, 10)}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                            c.status === 'Resolved' || c.status === 'Closed'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : c.status === 'In Review'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {c.status.toUpperCase()}
                        </span>
                      </div>
                      <p className="text-[#1E242B]">{c.description}</p>
                      {c.response_notes && (
                        <p className="text-[11px] text-[#525B66] bg-white p-2.5 rounded-lg border border-[#0F294A]/10">
                          <strong>Official Response:</strong> {c.response_notes}
                          {c.resolved_by_name ? ` — ${c.resolved_by_name}` : ''}
                        </p>
                      )}
                      {mode === 'admin' && c.status !== 'Closed' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            placeholder="Write official school response / action taken..."
                            value={adminReplyNotes[c.id] || ''}
                            onChange={(e) =>
                              setAdminReplyNotes((prev) => ({
                                ...prev,
                                [c.id]: e.target.value,
                              }))
                            }
                            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[#0F294A]/20 bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => void handleUpdateComplaint(c, 'In Review')}
                            className="px-3 py-1.5 rounded-md bg-[#D4AD60] text-[#091B33] font-semibold cursor-pointer"
                          >
                            Mark In Review
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateComplaint(c, 'Resolved')}
                            className="px-3 py-1.5 rounded-md bg-emerald-700 text-white font-semibold cursor-pointer"
                          >
                            Resolve
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateComplaint(c, 'Closed')}
                            className="px-3 py-1.5 rounded-md bg-[#0F294A] text-white font-semibold cursor-pointer"
                          >
                            Close
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
