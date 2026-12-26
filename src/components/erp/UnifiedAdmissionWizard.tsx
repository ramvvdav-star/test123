import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  IdCard,
  Printer,
  Radio,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { isSupabaseConfigured } from '../../lib/supabase';
import { formatINR } from '../../services/accountingEngine';
import {
  computeIncompleteOnboarding,
  generateNextAdmissionNumber,
  validateUnifiedAdmission,
  type UnifiedAdmissionDraft,
} from '../../services/erpWorkflowsEngine';
import type { ParentRecord, StudentRecord } from '../../types/school';

interface CompletedAdmissionSummary {
  student: StudentRecord;
  parent: ParentRecord;
  rfidAssigned: boolean;
  rfidUid: string;
  transportAssigned: boolean;
  feesAssignedCount: number;
  className: string;
  sectionName: string;
}

export const UnifiedAdmissionWizard: React.FC<{
  notify: (msg: string) => void;
}> = ({ notify }) => {
  const { user } = useAuth();
  const {
    data,
    upsertStudent,
    upsertParent,
    linkParentStudent,
    assignStudentRfidCard,
    assignStudentTransport,
    assignFeesToClassOrStudent,
  } = useSchoolData();

  const [mode, setMode] = useState<'wizard' | 'incomplete'>('wizard');
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [parentQuery, setParentQuery] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState<CompletedAdmissionSummary | null>(null);

  const currentSession = data.academicSessions.find((s) => s.is_current) || data.academicSessions[0];
  const initialClassId = data.classes[0]?.id || '';
  const initialSectionId =
    data.sections.find((s) => s.class_id === initialClassId)?.id || data.sections[0]?.id || '';

  const [draft, setDraft] = useState<UnifiedAdmissionDraft>(() => ({
    admissionNumber: generateNextAdmissionNumber(data.students),
    fullName: '',
    dateOfBirth: '2012-05-15',
    gender: 'Male',
    classId: initialClassId,
    sectionId: initialSectionId,
    rollNumber: '',
    phone: '',
    email: '',
    address: '',
    bloodGroup: '',
    photoUrl: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: '',
    guardianRelation: 'Father',
    existingParentId: null,
    createStudentLogin: true,
    createParentLogin: true,
    rfidCardUid: '',
    deferRfid: true,
    transportRouteId: null,
    transportStopId: null,
    assignClassFees: true,
  }));

  const classSections = data.sections.filter((s) => s.class_id === draft.classId);
  const matchingFeeStructure = data.feeStructures.find(
    (f) => f.class_id === draft.classId && (!currentSession || f.academic_session_id === currentSession.id)
  );
  const feePreviewTotal = (matchingFeeStructure?.items || []).reduce((s, it) => s + it.amount, 0);

  const matchingParents = useMemo(() => {
    const q = parentQuery.trim().toLowerCase();
    if (!q) return data.parents.slice(0, 6);
    return data.parents
      .filter(
        (p) =>
          p.full_name.toLowerCase().includes(q) ||
          (p.phone || '').toLowerCase().includes(q) ||
          (p.email || '').toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [parentQuery, data.parents]);

  const incompleteList = useMemo(
    () =>
      computeIncompleteOnboarding({
        students: data.students,
        rfidCards: data.rfidCards,
        studentParents: data.studentParents,
        feeAssignments: data.studentFeeAssignments,
      }),
    [data.students, data.rfidCards, data.studentParents, data.studentFeeAssignments]
  );

  const availableStops = draft.transportRouteId
    ? data.transportStops.filter((st) => st.route_id === draft.transportRouteId)
    : [];

  const handleCompleteAdmission = async () => {
    const validation = validateUnifiedAdmission(draft, data.students, data.rfidCards);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }
    setErrors([]);
    setSubmitting(true);
    try {
      const now = new Date().toISOString();
      const studentId = `stu-${Date.now()}`;
      const existingParent = draft.existingParentId
        ? data.parents.find((p) => p.id === draft.existingParentId)
        : undefined;

      const parentRecord: ParentRecord = existingParent || {
        id: `par-${Date.now()}`,
        user_id: null,
        full_name: draft.guardianName.trim(),
        email: draft.guardianEmail.trim(),
        phone: draft.guardianPhone.trim(),
        occupation: '',
        address: draft.address.trim(),
        can_message_teachers: true,
        is_active: true,
        is_sample: !isSupabaseConfigured,
      };

      if (!existingParent) {
        await upsertParent(parentRecord);
      }

      const studentRecord: StudentRecord = {
        id: studentId,
        user_id: null,
        admission_number: draft.admissionNumber.trim().toUpperCase(),
        full_name: draft.fullName.trim(),
        date_of_birth: draft.dateOfBirth,
        gender: draft.gender,
        class_id: draft.classId,
        section_id: draft.sectionId,
        roll_number: draft.rollNumber.trim() || String(data.students.length + 1),
        guardian_name: parentRecord.full_name,
        phone: draft.phone.trim() || parentRecord.phone,
        email: draft.email.trim(),
        address: draft.address.trim() || parentRecord.address,
        blood_group: draft.bloodGroup.trim(),
        photo_url: draft.photoUrl.trim(),
        documents: [],
        is_active: true,
        is_sample: !isSupabaseConfigured,
        created_at: now.slice(0, 10),
        academic_session_id: currentSession?.id ?? null,
        admission_date: now.slice(0, 10),
        account_status: 'Active',
      };

      await upsertStudent(studentRecord);
      await linkParentStudent({
        id: `sp-${studentId}-${parentRecord.id}`,
        student_id: studentId,
        parent_id: parentRecord.id,
        relationship: draft.guardianRelation || 'Guardian',
      });

      let rfidAssigned = false;
      const cleanUid = draft.rfidCardUid.trim().toUpperCase();
      if (!draft.deferRfid && cleanUid) {
        await assignStudentRfidCard({
          studentId,
          cardUid: cleanUid,
          notes: `Issued during admission (${studentRecord.admission_number})`,
          actorEmail: user?.email || 'admin@royalinternationalschooldelhi.in',
          actorRole: user?.role || 'admin',
        });
        rfidAssigned = true;
      }

      let transportAssigned = false;
      if (draft.transportRouteId && draft.transportStopId) {
        await assignStudentTransport({
          id: `st-tr-${Date.now()}`,
          student_id: studentId,
          route_id: draft.transportRouteId,
          stop_id: draft.transportStopId,
          active_from: now.slice(0, 10),
          is_active: true,
        });
        transportAssigned = true;
      }

      let feesAssignedCount = 0;
      if (draft.assignClassFees && matchingFeeStructure && currentSession) {
        try {
          feesAssignedCount = await assignFeesToClassOrStudent({
            feeStructureId: matchingFeeStructure.id,
            targetClassId: draft.classId,
            studentIds: [studentId],
            academicSessionId: currentSession.id,
            installmentLabel: 'Admission / Term 1',
            dueDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
            actorEmail: user?.email || 'admin@royalinternationalschooldelhi.in',
            actorRole: user?.role || 'admin',
          });
        } catch {
          feesAssignedCount = 0;
        }
      }

      setCompleted({
        student: studentRecord,
        parent: parentRecord,
        rfidAssigned,
        rfidUid: cleanUid,
        transportAssigned,
        feesAssignedCount,
        className: data.classes.find((c) => c.id === draft.classId)?.name || '',
        sectionName: data.sections.find((s) => s.id === draft.sectionId)?.name || '',
      });
      notify(`Admission completed for ${studentRecord.full_name} (${studentRecord.admission_number}).`);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Unable to complete student admission.']);
    } finally {
      setSubmitting(false);
    }
  };

  const resetWizard = () => {
    setCompleted(null);
    setStep(1);
    setErrors([]);
    setDraft((prev) => ({
      ...prev,
      admissionNumber: generateNextAdmissionNumber(data.students),
      fullName: '',
      rollNumber: '',
      phone: '',
      email: '',
      guardianName: '',
      guardianPhone: '',
      guardianEmail: '',
      existingParentId: null,
      rfidCardUid: '',
      deferRfid: true,
      transportRouteId: null,
      transportStopId: null,
    }));
  };

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-[#B68F43]">
            Unified Student Onboarding
          </p>
          <h2 className="font-serif text-2xl font-semibold text-[#0F294A]">
            Admission &amp; Account Creation Wizard
          </h2>
          <p className="text-[#525B66] mt-0.5">
            Register student, assign class/section, link guardian, configure RFID &amp; transport,
            and assign initial fees in one workflow.
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-[#0F294A]/15 overflow-hidden font-semibold">
          <button
            type="button"
            onClick={() => setMode('wizard')}
            className={`px-4 py-2 cursor-pointer inline-flex items-center gap-1.5 ${
              mode === 'wizard' ? 'bg-[#0F294A] text-white' : 'bg-white text-[#0F294A]'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>New Admission</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('incomplete')}
            className={`px-4 py-2 cursor-pointer inline-flex items-center gap-1.5 ${
              mode === 'incomplete' ? 'bg-[#0F294A] text-white' : 'bg-white text-[#0F294A]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Incomplete Onboarding ({incompleteList.length})</span>
          </button>
        </div>
      </div>

      {mode === 'incomplete' ? (
        <div className="bg-white border border-[#0F294A]/12 rounded-2xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-4">Class &amp; Section</th>
                <th className="py-3 px-4">Parent Linked</th>
                <th className="py-3 px-4">Login Account</th>
                <th className="py-3 px-4">RFID Card</th>
                <th className="py-3 px-4">Fees Assigned</th>
                <th className="py-3 px-4 text-right">Readiness</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0F294A]/10">
              {incompleteList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-emerald-700 font-semibold">
                    All active students have complete onboarding records.
                  </td>
                </tr>
              ) : (
                incompleteList.map((item) => {
                  const cls = data.classes.find((c) => c.id === item.classId)?.name;
                  const sec = data.sections.find((s) => s.id === item.sectionId)?.name;
                  return (
                    <tr key={item.studentId}>
                      <td className="py-2.5 px-4">
                        <p className="font-semibold text-[#0F294A]">{item.fullName}</p>
                        <p className="font-mono text-[11px] text-[#525B66]">
                          {item.admissionNumber}
                        </p>
                      </td>
                      <td className="py-2.5 px-4">
                        {cls} – {sec}
                      </td>
                      <td className="py-2.5 px-4">
                        {item.missingLinkedParent ? (
                          <span className="text-rose-700 font-semibold">Missing</span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">Linked</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {item.missingStudentAccount ? (
                          <span className="text-amber-700 font-semibold">Pending</span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">Active</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {item.missingRfidCard ? (
                          <span className="text-amber-700 font-semibold">Not Issued</span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">Active</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {item.missingFeeAssignment ? (
                          <span className="text-rose-700 font-semibold">Not Billed</span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">Assigned</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold text-[#0F294A]">
                        {item.completedSteps}/{item.totalSteps}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : completed ? (
        <div className="space-y-6">
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 space-y-3 text-emerald-950">
            <p className="font-serif text-xl font-semibold inline-flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-700" />
              <span>Admission Completed Successfully</span>
            </p>
            <p>
              <strong>{completed.student.full_name}</strong> ({completed.student.admission_number})
              enrolled in <strong>{completed.className} – Section {completed.sectionName}</strong>{' '}
              and linked to guardian <strong>{completed.parent.full_name}</strong>.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div className="bg-white rounded-xl p-3 border border-emerald-200">
                <p className="text-[11px] text-[#525B66]">RFID Card</p>
                <p className="font-mono font-semibold text-[#0F294A]">
                  {completed.rfidAssigned ? completed.rfidUid : 'Deferred (Track in Onboarding)'}
                </p>
              </div>
              <div className="bg-white rounded-xl p-3 border border-emerald-200">
                <p className="text-[11px] text-[#525B66]">Transport Route</p>
                <p className="font-semibold text-[#0F294A]">
                  {completed.transportAssigned ? 'Assigned' : 'Not Opted'}
                </p>
              </div>
              <div className="bg-white rounded-xl p-3 border border-emerald-200">
                <p className="text-[11px] text-[#525B66]">Fee Assignments</p>
                <p className="font-mono font-semibold text-[#0F294A]">
                  {completed.feesAssignedCount} installment line(s)
                </p>
              </div>
            </div>
            {(draft.createStudentLogin || draft.createParentLogin) && isSupabaseConfigured && (
              <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                Production note: To provision Supabase Auth login credentials for the student/parent,
                use the User Management &amp; Accounts tab (calls the server-side{' '}
                <code className="font-mono">manage-accounts</code> Edge Function).
              </p>
            )}
          </div>

          {/* Printable Student ID Card Preview */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-[#0F294A] text-white rounded-2xl p-6 space-y-4 border-2 border-[#D4AD60]">
              <div className="flex items-center justify-between border-b border-[#D4AD60]/40 pb-3">
                <div>
                  <p className="font-serif text-lg font-semibold text-[#D4AD60]">
                    {data.settings.school_name}
                  </p>
                  <p className="text-[11px] uppercase tracking-widest text-[#F7F6F1]/80">
                    Student Identity Card · {currentSession?.name}
                  </p>
                </div>
                <IdCard className="w-6 h-6 text-[#D4AD60]" />
              </div>
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-xl bg-[#D4AD60] text-[#091B33] font-serif text-2xl font-bold flex items-center justify-center shrink-0">
                  {completed.student.full_name.slice(0, 1)}
                </div>
                <div className="space-y-0.5">
                  <p className="font-serif text-xl font-semibold">{completed.student.full_name}</p>
                  <p className="font-mono text-[#D4AD60]">{completed.student.admission_number}</p>
                  <p className="text-[#F7F6F1]/80">
                    {completed.className} – Sec {completed.sectionName} · Roll #
                    {completed.student.roll_number}
                  </p>
                  <p className="text-[#F7F6F1]/70">Guardian: {completed.parent.full_name}</p>
                </div>
              </div>
            </div>

            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 flex flex-col justify-between gap-4">
              <div className="space-y-1">
                <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
                  Admission Acknowledgement Slip
                </h3>
                <p className="text-[#525B66]">
                  Print this admission acknowledgement and student ID card preview for the parent.
                </p>
              </div>
              <div className="flex flex-wrap gap-3 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F294A] text-white font-semibold cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  Print Acknowledgement &amp; ID
                </button>
                <button
                  type="button"
                  onClick={resetWizard}
                  className="px-4 py-2 rounded-lg border border-[#0F294A]/20 text-[#0F294A] font-semibold cursor-pointer"
                >
                  Admit Another Student
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-5">
          {/* Step Progress Bar */}
          <div className="flex flex-wrap gap-2">
            {[
              { id: 1, label: '1. Student Identity' },
              { id: 2, label: '2. Class & Roll' },
              { id: 3, label: '3. Guardian & Accounts' },
              { id: 4, label: '4. RFID & Transport' },
              { id: 5, label: '5. Fees & Confirm' },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStep(st.id as 1 | 2 | 3 | 4 | 5)}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  step === st.id
                    ? 'bg-[#0F294A] text-white'
                    : step > st.id
                    ? 'bg-emerald-100 text-emerald-900'
                    : 'bg-[#F7F6F1] text-[#525B66]'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {errors.length > 0 && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 space-y-1">
              {errors.map((err, i) => (
                <p key={i} className="inline-flex items-center gap-1.5 block">
                  <AlertCircle className="w-3.5 h-3.5 inline mr-1" />
                  {err}
                </p>
              ))}
            </div>
          )}

          {step === 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block font-semibold text-[#525B66] mb-1">
                  Admission Number (Auto-generated) *
                </label>
                <input
                  type="text"
                  value={draft.admissionNumber}
                  onChange={(e) => setDraft({ ...draft, admissionNumber: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#525B66] mb-1">
                  Student Full Name *
                </label>
                <input
                  type="text"
                  value={draft.fullName}
                  onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                  placeholder="e.g. Aarav Verma"
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#525B66] mb-1">Date of Birth *</label>
                <input
                  type="date"
                  value={draft.dateOfBirth}
                  onChange={(e) => setDraft({ ...draft, dateOfBirth: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#525B66] mb-1">Gender</label>
                <select
                  value={draft.gender}
                  onChange={(e) => setDraft({ ...draft, gender: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#525B66] mb-1">Blood Group</label>
                <input
                  type="text"
                  value={draft.bloodGroup}
                  onChange={(e) => setDraft({ ...draft, bloodGroup: e.target.value })}
                  placeholder="e.g. B+"
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#525B66] mb-1">Residential Address</label>
                <input
                  type="text"
                  value={draft.address}
                  onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block font-semibold text-[#525B66] mb-1">Class *</label>
                <select
                  value={draft.classId}
                  onChange={(e) => {
                    const clsId = e.target.value;
                    const firstSec = data.sections.find((s) => s.class_id === clsId)?.id || '';
                    setDraft({ ...draft, classId: clsId, sectionId: firstSec });
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                >
                  {data.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#525B66] mb-1">Section *</label>
                <select
                  value={draft.sectionId}
                  onChange={(e) => setDraft({ ...draft, sectionId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                >
                  {classSections.map((s) => (
                    <option key={s.id} value={s.id}>
                      Section {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#525B66] mb-1">
                  Roll Number (Auto if empty)
                </label>
                <input
                  type="text"
                  value={draft.rollNumber}
                  onChange={(e) => setDraft({ ...draft, rollNumber: e.target.value })}
                  placeholder="Optional"
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="bg-[#F7F6F1] rounded-xl p-4 space-y-2">
                <p className="font-semibold text-[#0F294A]">
                  Search Existing Guardian (for siblings — avoids duplicate parent accounts)
                </p>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#525B66] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={parentQuery}
                    onChange={(e) => setParentQuery(e.target.value)}
                    placeholder="Search parent by name, phone, or email..."
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                  />
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {matchingParents.map((p) => {
                    const active = draft.existingParentId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            existingParentId: active ? null : p.id,
                            guardianName: active ? '' : p.full_name,
                            guardianPhone: active ? '' : p.phone,
                            guardianEmail: active ? '' : p.email,
                          })
                        }
                        className={`px-3 py-1.5 rounded-lg border text-left cursor-pointer ${
                          active
                            ? 'border-[#0F294A] bg-[#0F294A] text-white'
                            : 'border-[#0F294A]/15 bg-white text-[#0F294A]'
                        }`}
                      >
                        {p.full_name} · {p.phone}
                      </button>
                    );
                  })}
                </div>
              </div>

              {!draft.existingParentId && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-semibold text-[#525B66] mb-1">
                      New Guardian Name *
                    </label>
                    <input
                      type="text"
                      value={draft.guardianName}
                      onChange={(e) => setDraft({ ...draft, guardianName: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#525B66] mb-1">
                      Guardian Phone (10 digits) *
                    </label>
                    <input
                      type="tel"
                      value={draft.guardianPhone}
                      onChange={(e) => setDraft({ ...draft, guardianPhone: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#525B66] mb-1">
                      Guardian Email
                    </label>
                    <input
                      type="email"
                      value={draft.guardianEmail}
                      onChange={(e) => setDraft({ ...draft, guardianEmail: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#525B66] mb-1">Relationship</label>
                    <select
                      value={draft.guardianRelation}
                      onChange={(e) => setDraft({ ...draft, guardianRelation: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                    >
                      <option value="Father">Father</option>
                      <option value="Mother">Mother</option>
                      <option value="Guardian">Guardian</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="p-4 rounded-xl bg-[#F7F6F1] space-y-3">
                <p className="font-semibold text-[#0F294A] inline-flex items-center gap-1.5">
                  <Radio className="w-4 h-4 text-[#B68F43]" />
                  <span>RFID Smart Card</span>
                </p>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.deferRfid}
                    onChange={(e) => setDraft({ ...draft, deferRfid: e.target.checked })}
                  />
                  <span>Defer RFID card assignment (track in Incomplete Onboarding)</span>
                </label>
                {!draft.deferRfid && (
                  <input
                    type="text"
                    placeholder="Enter RFID Card UID (e.g. A1B2C3D4)"
                    value={draft.rfidCardUid}
                    onChange={(e) => setDraft({ ...draft, rfidCardUid: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white font-mono"
                  />
                )}
              </div>

              <div className="p-4 rounded-xl bg-[#F7F6F1] space-y-3">
                <p className="font-semibold text-[#0F294A]">School Transport (Optional)</p>
                <select
                  value={draft.transportRouteId || ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      transportRouteId: e.target.value || null,
                      transportStopId: null,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                >
                  <option value="">No school bus opted</option>
                  {data.transportRoutes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.route_code} — {r.route_name}
                    </option>
                  ))}
                </select>
                {draft.transportRouteId && (
                  <select
                    value={draft.transportStopId || ''}
                    onChange={(e) =>
                      setDraft({ ...draft, transportStopId: e.target.value || null })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                  >
                    <option value="">Select pickup stop...</option>
                    {availableStops.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.stop_name} ({st.pickup_time})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#F7F6F1] space-y-2">
                <p className="font-semibold text-[#0F294A] inline-flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-[#B68F43]" />
                  <span>Class-Wise Fee Assignment Preview</span>
                </p>
                {matchingFeeStructure ? (
                  <>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.assignClassFees}
                        onChange={(e) =>
                          setDraft({ ...draft, assignClassFees: e.target.checked })
                        }
                      />
                      <span>
                        Assign <strong>{matchingFeeStructure.title}</strong> (
                        {matchingFeeStructure.items?.length || 0} components · Total{' '}
                        <strong className="font-mono">{formatINR(feePreviewTotal)}</strong>)
                      </span>
                    </label>
                  </>
                ) : (
                  <p className="text-[#525B66]">
                    No active fee structure found for this class yet — student will appear in
                    Incomplete Onboarding until fees are assigned.
                  </p>
                )}
              </div>
              <div className="p-4 rounded-xl border border-[#0F294A]/12 space-y-1">
                <p className="font-semibold text-[#0F294A]">Summary Before Saving</p>
                <p>
                  Admission No: <strong className="font-mono">{draft.admissionNumber}</strong> ·
                  Student: <strong>{draft.fullName || '—'}</strong> · Class:{' '}
                  <strong>
                    {data.classes.find((c) => c.id === draft.classId)?.name} –{' '}
                    {data.sections.find((s) => s.id === draft.sectionId)?.name}
                  </strong>
                </p>
                <p>
                  Guardian:{' '}
                  <strong>
                    {draft.existingParentId
                      ? data.parents.find((p) => p.id === draft.existingParentId)?.full_name
                      : draft.guardianName || '—'}
                  </strong>{' '}
                  · RFID: <strong>{draft.deferRfid ? 'Deferred' : draft.rfidCardUid || '—'}</strong>
                </p>
              </div>
            </div>
          )}

          {/* Wizard Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#0F294A]/10">
            <button
              type="button"
              disabled={step === 1}
              onClick={() => setStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4 | 5)}
              className="px-4 py-2 rounded-lg border border-[#0F294A]/20 font-semibold disabled:opacity-40 cursor-pointer"
            >
              ← Previous Step
            </button>
            {step < 5 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(5, s + 1) as 1 | 2 | 3 | 4 | 5)}
                className="px-5 py-2 rounded-lg bg-[#0F294A] text-white font-semibold cursor-pointer"
              >
                Next Step →
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCompleteAdmission()}
                className="px-6 py-2.5 rounded-lg bg-[#0F294A] text-white font-semibold hover:bg-[#1B4170] disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Completing Admission...' : 'Complete Student Admission'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
