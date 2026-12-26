import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Briefcase, GraduationCap, Search, Users, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import {
  canUseUniversalDirectorySearch,
  canViewEmployeeProfile,
  canViewStudentProfile,
  getProfileRoute,
} from '../../services/rbacEngine';
import { ProfileAvatar } from './ProfileLink';

interface DirectorySearchResult {
  key: string;
  kind: 'student' | 'teacher' | 'staff';
  id: string;
  name: string;
  identifier: string;
  meta: string;
  photoUrl?: string;
}

export const UniversalDirectorySearch: React.FC = () => {
  const { user } = useAuth();
  const { data } = useSchoolData();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'all' | 'student' | 'teacher' | 'staff'>('all');
  const inputRef = useRef<HTMLInputElement>(null);

  const allowed = user ? canUseUniversalDirectorySearch(user.role) : false;

  useEffect(() => {
    if (!allowed) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [allowed]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  const results = useMemo<DirectorySearchResult[]>(() => {
    if (!user || !allowed) return [];
    const q = query.trim().toLowerCase();
    const matchedTeacher =
      user.role === 'teacher'
        ? data.teachers.find((t) => t.id === user.linkedEntityId || t.user_id === user.id)
        : undefined;

    const items: DirectorySearchResult[] = [];

    if (scope === 'all' || scope === 'student') {
      for (const s of data.students) {
        if (
          !canViewStudentProfile({
            actorRole: user.role,
            actorLinkedEntityId: user.linkedEntityId,
            actorTeacherId: matchedTeacher?.id,
            student: s,
            assignments: data.teacherAssignments,
            studentParentLinks: data.studentParents,
          })
        ) {
          continue;
        }
        const cls = data.classes.find((c) => c.id === s.class_id)?.name || '';
        const sec = data.sections.find((x) => x.id === s.section_id)?.name || '';
        const meta = `${cls} – Sec ${sec} · Roll ${s.roll_number}`;
        if (
          !q ||
          s.full_name.toLowerCase().includes(q) ||
          s.admission_number.toLowerCase().includes(q) ||
          cls.toLowerCase().includes(q) ||
          sec.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q)
        ) {
          items.push({
            key: `student:${s.id}`,
            kind: 'student',
            id: s.id,
            name: s.full_name,
            identifier: s.admission_number,
            meta,
            photoUrl: s.photo_url,
          });
        }
      }
    }

    if (scope === 'all' || scope === 'teacher') {
      for (const t of data.teachers) {
        if (
          !canViewEmployeeProfile({
            actorRole: user.role,
            actorLinkedEntityId: user.linkedEntityId,
            targetKind: 'teacher',
            targetId: t.id,
            targetRole: 'teacher',
          })
        ) {
          continue;
        }
        const meta = `${t.designation} · ${t.department || 'Faculty'}`;
        if (
          !q ||
          t.full_name.toLowerCase().includes(q) ||
          t.employee_id.toLowerCase().includes(q) ||
          t.designation.toLowerCase().includes(q) ||
          (t.department || '').toLowerCase().includes(q) ||
          t.email.toLowerCase().includes(q)
        ) {
          items.push({
            key: `teacher:${t.id}`,
            kind: 'teacher',
            id: t.id,
            name: t.full_name,
            identifier: t.employee_id,
            meta,
            photoUrl: t.photo_url,
          });
        }
      }
    }

    if (scope === 'all' || scope === 'staff') {
      for (const e of data.employees) {
        if (
          !canViewEmployeeProfile({
            actorRole: user.role,
            actorLinkedEntityId: user.linkedEntityId,
            targetKind: 'staff',
            targetId: e.id,
            targetRole: e.role_override || 'employee',
          })
        ) {
          continue;
        }
        const dept = data.departments.find((d) => d.id === e.department_id)?.name || 'Staff';
        const meta = `${e.designation} · ${dept}`;
        if (
          !q ||
          e.full_name.toLowerCase().includes(q) ||
          e.employee_code.toLowerCase().includes(q) ||
          e.designation.toLowerCase().includes(q) ||
          dept.toLowerCase().includes(q) ||
          e.email.toLowerCase().includes(q)
        ) {
          items.push({
            key: `staff:${e.id}`,
            kind: 'staff',
            id: e.id,
            name: e.full_name,
            identifier: e.employee_code,
            meta,
            photoUrl: e.photo_url,
          });
        }
      }
    }

    return items.slice(0, 24);
  }, [user, allowed, query, scope, data]);

  if (!allowed) return null;

  const goToProfile = (item: DirectorySearchResult) => {
    setOpen(false);
    setQuery('');
    navigate(getProfileRoute(item.kind, item.id), {
      state: { returnTo: `${location.pathname}${location.search}`, returnLabel: 'Back to Portal' },
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#0F294A]/15 bg-[#F7F6F1] hover:bg-white text-xs text-[#525B66] hover:text-[#0F294A] transition-colors cursor-pointer"
        aria-label="Search students, teachers and staff profiles"
      >
        <Search className="w-3.5 h-3.5 text-[#0F294A]" aria-hidden="true" />
        <span className="hidden md:inline whitespace-nowrap">Find profile…</span>
        <kbd className="hidden xl:inline px-1.5 py-0.5 rounded bg-white border border-[#0F294A]/15 font-mono text-[10px] text-[#525B66]">
          Ctrl+K
        </kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-[#091B33]/65 backdrop-blur-sm flex items-start justify-center pt-16 px-4"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Unified Profile Search"
        >
          <div
            className="w-full max-w-2xl bg-white rounded-2xl border border-[#D4AD60]/30 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-[#0F294A]/10 flex items-center gap-3">
              <Search className="w-4 h-4 text-[#B68F43] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search students, teachers, or staff by name, ID, class, section, or department…"
                className="flex-1 text-sm text-[#0F294A] placeholder:text-[#525B66]/70 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close search"
                className="p-1 rounded-lg hover:bg-[#F7F6F1] text-[#525B66] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 py-2 bg-[#F7F6F1] border-b border-[#0F294A]/10 flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'all', label: 'All Authorized' },
                  { id: 'student', label: 'Students' },
                  { id: 'teacher', label: 'Teachers' },
                  { id: 'staff', label: 'Non-Teaching Staff' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScope(tab.id)}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                    scope === tab.id
                      ? 'bg-[#0F294A] text-white'
                      : 'text-[#525B66] hover:bg-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="max-h-96 overflow-y-auto divide-y divide-[#0F294A]/8">
              {results.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#525B66]">
                  No authorized profiles match &ldquo;{query}&rdquo;.
                </div>
              ) : (
                results.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => goToProfile(item)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F7F6F1] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ProfileAvatar
                        name={item.name}
                        photoUrl={item.photoUrl}
                        size="sm"
                        tone={
                          item.kind === 'student'
                            ? 'navy'
                            : item.kind === 'teacher'
                            ? 'gold'
                            : 'slate'
                        }
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F294A] truncate">{item.name}</p>
                        <p className="text-xs text-[#525B66] truncate">
                          <span className="font-mono text-[#1B4170]">{item.identifier}</span> ·{' '}
                          {item.meta}
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#525B66] shrink-0">
                      {item.kind === 'student' ? (
                        <Users className="w-3.5 h-3.5 text-[#0F294A]" />
                      ) : item.kind === 'teacher' ? (
                        <GraduationCap className="w-3.5 h-3.5 text-[#B68F43]" />
                      ) : (
                        <Briefcase className="w-3.5 h-3.5 text-slate-600" />
                      )}
                      {item.kind}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
