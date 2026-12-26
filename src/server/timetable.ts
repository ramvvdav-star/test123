import crypto from 'node:crypto';
import type { ErpDatabase, TimetableSlot } from '../shared/types.ts';

const DAYS: TimetableSlot['day'][] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const PERIOD_TIMES = [
  '08:15–09:00',
  '09:00–09:45',
  '09:45–10:30',
  '10:45–11:30',
  '11:30–12:15',
  '12:15–13:00',
];

export interface ScheduleConstraintInput {
  section_id: string;
  max_periods_per_teacher_per_day?: number;
  subject_requirements: Array<{
    subject: string;
    teacher_id: string;
    periods_per_week: number;
    requires_lab?: boolean;
    lab_room?: string;
  }>;
}

export function generateConstraintTimetable(
  db: ErpDatabase,
  input: ScheduleConstraintInput
): {
  ok: boolean;
  slots: TimetableSlot[];
  conflicts: string[];
  summary: string;
} {
  const section = db.sections.find((s) => s.id === input.section_id);
  if (!section) {
    return { ok: false, slots: [], conflicts: ['Section not found.'], summary: 'Invalid section.' };
  }

  const maxPerDay = input.max_periods_per_teacher_per_day ?? 4;
  const totalRequested = input.subject_requirements.reduce((s, r) => s + r.periods_per_week, 0);
  const maxWeeklySlots = DAYS.length * PERIOD_TIMES.length;
  const conflicts: string[] = [];

  if (totalRequested > maxWeeklySlots) {
    return {
      ok: false,
      slots: [],
      conflicts: [
        `Requested ${totalRequested} periods/week exceeds the ${maxWeeklySlots} available slots (${DAYS.length} days × ${PERIOD_TIMES.length} periods).`,
      ],
      summary: 'Weekly period demand exceeds available classroom capacity.',
    };
  }

  // Existing slots from OTHER sections must be respected to avoid teacher & lab double-booking
  const otherSlots = db.timetable_slots.filter((s) => s.section_id !== section.id);
  const generated: TimetableSlot[] = [];

  // Build flat requirement queue sorted with lab sessions first (harder constraint)
  const queue = input.subject_requirements
    .flatMap((req) =>
      Array.from({ length: Math.max(0, req.periods_per_week) }, () => ({ ...req }))
    )
    .sort((a, b) => Number(Boolean(b.requires_lab)) - Number(Boolean(a.requires_lab)));

  const occupiedSlot = (day: TimetableSlot['day'], period: number) =>
    generated.some((s) => s.day === day && s.period === period);

  const teacherBusy = (teacherId: string, day: TimetableSlot['day'], period: number) =>
    otherSlots.some((s) => s.teacher_id === teacherId && s.day === day && s.period === period) ||
    generated.some((s) => s.teacher_id === teacherId && s.day === day && s.period === period);

  const roomBusy = (room: string, day: TimetableSlot['day'], period: number) =>
    otherSlots.some((s) => s.room === room && s.day === day && s.period === period) ||
    generated.some((s) => s.room === room && s.day === day && s.period === period);

  const teacherDayLoad = (teacherId: string, day: TimetableSlot['day']) =>
    otherSlots.filter((s) => s.teacher_id === teacherId && s.day === day).length +
    generated.filter((s) => s.teacher_id === teacherId && s.day === day).length;

  for (const req of queue) {
    const teacher = db.teachers.find((t) => t.id === req.teacher_id);
    if (!teacher) {
      conflicts.push(`Subject "${req.subject}" references unknown teacher ID "${req.teacher_id}".`);
      continue;
    }
    const targetRoom = req.requires_lab ? req.lab_room || `${req.subject} Lab` : section.room_number;
    let placed = false;

    for (const day of DAYS) {
      // Avoid placing same subject > 2 times per day if alternatives exist
      const sameSubjectToday = generated.filter((s) => s.day === day && s.subject === req.subject).length;
      if (sameSubjectToday >= 2) continue;

      for (let p = 1; p <= PERIOD_TIMES.length; p++) {
        if (occupiedSlot(day, p)) continue;
        if (teacherBusy(teacher.id, day, p)) continue;
        if (req.requires_lab && roomBusy(targetRoom, day, p)) continue;
        if (teacherDayLoad(teacher.id, day) >= maxPerDay) continue;

        generated.push({
          id: `tt-${crypto.randomUUID().slice(0, 8)}`,
          class_id: section.class_id,
          section_id: section.id,
          day,
          period: p,
          time_range: PERIOD_TIMES[p - 1],
          subject: req.subject,
          teacher_id: teacher.id,
          teacher_name: teacher.full_name,
          room: targetRoom,
          is_lab: Boolean(req.requires_lab),
        });
        placed = true;
        break;
      }
      if (placed) break;
    }

    if (!placed) {
      conflicts.push(
        `Could not place "${req.subject}" (${teacher.full_name}${req.requires_lab ? `, ${targetRoom}` : ''}) — no conflict-free slot respecting max ${maxPerDay} periods/day and lab availability.`
      );
    }
  }

  return {
    ok: conflicts.length === 0,
    slots: generated,
    conflicts,
    summary:
      conflicts.length === 0
        ? `Generated ${generated.length} conflict-free periods for ${section.name}.`
        : `Placed ${generated.length}/${queue.length} periods with ${conflicts.length} scheduling conflict(s).`,
  };
}
