import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import {
  canViewEmployeeProfile,
  canViewStudentProfile,
  getProfileRoute,
} from '../../services/rbacEngine';
import type { UserRole } from '../../types/school';

export interface ProfileReturnState {
  returnTo: string;
  returnLabel?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const ProfileAvatar: React.FC<{
  name: string;
  photoUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  tone?: 'navy' | 'gold' | 'slate';
}> = ({ name, photoUrl, size = 'sm', tone = 'navy' }) => {
  const sizeClass =
    size === 'xs'
      ? 'w-6 h-6 text-[10px]'
      : size === 'sm'
      ? 'w-8 h-8 text-xs'
      : size === 'md'
      ? 'w-10 h-10 text-sm'
      : 'w-20 h-20 text-2xl';
  const toneClass =
    tone === 'gold'
      ? 'bg-[#D4AD60]/20 text-[#0F294A] border-[#D4AD60]/40'
      : tone === 'slate'
      ? 'bg-slate-200 text-slate-700 border-slate-300'
      : 'bg-[#0F294A] text-[#D4AD60] border-[#0F294A]/20';

  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={name}
        className={`${sizeClass} rounded-full object-cover border border-[#0F294A]/15 shrink-0`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} ${toneClass} rounded-full border inline-flex items-center justify-center font-serif font-bold shrink-0 select-none`}
    >
      {getInitials(name)}
    </span>
  );
};

interface StudentProfileLinkProps {
  studentId: string;
  label?: string;
  showAvatar?: boolean;
  className?: string;
  title?: string;
  children?: React.ReactNode;
}

/**
 * Permission-aware clickable link to `/students/:studentId`.
 * Falls back to non-interactive text when the active user lacks access to that student.
 */
export const StudentProfileLink: React.FC<StudentProfileLinkProps> = ({
  studentId,
  label,
  showAvatar = false,
  className = '',
  title,
  children,
}) => {
  const { user } = useAuth();
  const { data } = useSchoolData();
  const location = useLocation();

  const student = data.students.find((s) => s.id === studentId);
  const displayLabel = label || student?.full_name || studentId;

  if (!user || !student) {
    return <span className={className}>{children || displayLabel}</span>;
  }

  const matchedTeacher =
    user.role === 'teacher'
      ? data.teachers.find((t) => t.id === user.linkedEntityId || t.user_id === user.id)
      : undefined;

  const allowed = canViewStudentProfile({
    actorRole: user.role,
    actorLinkedEntityId: user.linkedEntityId,
    actorTeacherId: matchedTeacher?.id,
    student,
    assignments: data.teacherAssignments,
    studentParentLinks: data.studentParents,
  });

  if (!allowed) {
    return (
      <span className={`inline-flex items-center gap-2 text-[#525B66] ${className}`}>
        {showAvatar && <ProfileAvatar name={student.full_name} photoUrl={student.photo_url} size="xs" tone="slate" />}
        <span>{children || displayLabel}</span>
      </span>
    );
  }

  const returnState: ProfileReturnState = {
    returnTo: `${location.pathname}${location.search}`,
    returnLabel: 'Back to Portal',
  };

  return (
    <Link
      to={getProfileRoute('student', student.id)}
      state={returnState}
      title={title || `View Student 360° Profile — ${student.full_name}`}
      className={`group inline-flex items-center gap-2 text-[#0F294A] font-semibold hover:text-[#B68F43] transition-colors focus:outline-none focus:ring-2 focus:ring-[#D4AD60] rounded ${className}`}
    >
      {showAvatar && (
        <ProfileAvatar name={student.full_name} photoUrl={student.photo_url} size="xs" />
      )}
      <span className="group-hover:underline underline-offset-2 decoration-[#D4AD60]">
        {children || displayLabel}
      </span>
    </Link>
  );
};

interface StaffProfileLinkProps {
  kind: 'teacher' | 'staff';
  id: string;
  label?: string;
  targetRole?: UserRole;
  showAvatar?: boolean;
  className?: string;
  title?: string;
  children?: React.ReactNode;
}

/**
 * Permission-aware clickable link to `/teachers/:teacherId` or `/staff/:staffId`.
 */
export const StaffProfileLink: React.FC<StaffProfileLinkProps> = ({
  kind,
  id,
  label,
  targetRole,
  showAvatar = false,
  className = '',
  title,
  children,
}) => {
  const { user } = useAuth();
  const { data } = useSchoolData();
  const location = useLocation();

  const teacher = kind === 'teacher' ? data.teachers.find((t) => t.id === id) : undefined;
  const employee = kind === 'staff' ? data.employees.find((e) => e.id === id) : undefined;
  const record = teacher || employee;
  const displayLabel = label || record?.full_name || id;
  const resolvedRole: UserRole =
    targetRole || (kind === 'teacher' ? 'teacher' : employee?.role_override || 'employee');

  if (!user || !record) {
    return <span className={className}>{children || displayLabel}</span>;
  }

  const allowed = canViewEmployeeProfile({
    actorRole: user.role,
    actorLinkedEntityId: user.linkedEntityId,
    targetKind: kind,
    targetId: id,
    targetRole: resolvedRole,
  });

  if (!allowed) {
    return (
      <span className={`inline-flex items-center gap-2 text-[#525B66] ${className}`}>
        {showAvatar && (
          <ProfileAvatar name={record.full_name} photoUrl={record.photo_url} size="xs" tone="slate" />
        )}
        <span>{children || displayLabel}</span>
      </span>
    );
  }

  const returnState: ProfileReturnState = {
    returnTo: `${location.pathname}${location.search}`,
    returnLabel: 'Back to Portal',
  };

  return (
    <Link
      to={getProfileRoute(kind, id)}
      state={returnState}
      title={title || `View Employee 360° Profile — ${record.full_name}`}
      className={`group inline-flex items-center gap-2 text-[#0F294A] font-semibold hover:text-[#B68F43] transition-colors focus:outline-none focus:ring-2 focus:ring-[#D4AD60] rounded ${className}`}
    >
      {showAvatar && (
        <ProfileAvatar
          name={record.full_name}
          photoUrl={record.photo_url}
          size="xs"
          tone={kind === 'teacher' ? 'navy' : 'gold'}
        />
      )}
      <span className="group-hover:underline underline-offset-2 decoration-[#D4AD60]">
        {children || displayLabel}
      </span>
    </Link>
  );
};

export const TeacherProfileLink: React.FC<Omit<StaffProfileLinkProps, 'kind'>> = (props) => (
  <StaffProfileLink {...props} kind="teacher" />
);
