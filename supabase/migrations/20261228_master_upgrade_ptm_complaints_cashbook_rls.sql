-- ============================================================================
-- Migration: 20261228_master_upgrade_ptm_complaints_cashbook_rls.sql
-- Purpose:
--   1. Create PTM bookings, Parent complaints/grievances, immutable Cashbook
--      day-end closings, and maker-checker RFID attendance correction tables.
--   2. Enforce strict Row Level Security (RLS) with active-account checks.
--   3. Add composite indexes tuned for 1,200+ students / 300-500 concurrent users.
--   4. Tighten active-account checks on payment_submissions & offline_payments.
--
-- Idempotent & non-destructive. Safe to run after 20261227 migration.
-- ============================================================================

-- Helper: returns true only when the authenticated user has an ACTIVE profile
create or replace function public.ris_has_active_role(p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active = true
      and lower(coalesce(p.account_status, 'active')) = 'active'
      and p.role = any(p_roles)
  );
$$;

-- Helper: checks whether authenticated parent is linked to the given student_id
create or replace function public.ris_is_parent_linked_to_student(p_student_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.student_parents sp
    join public.parents pr on pr.id = sp.parent_id
    join public.profiles p on p.id = auth.uid()
    where sp.student_id = p_student_id
      and pr.user_id = auth.uid()
      and p.is_active = true
      and lower(coalesce(p.account_status, 'active')) = 'active'
  );
$$;

-- ----------------------------------------------------------------------------
-- 1. PTM Bookings (Parent-Teacher Meetings)
-- ----------------------------------------------------------------------------
create table if not exists public.ptm_bookings (
  id text primary key,
  student_id text not null,
  parent_id text not null,
  parent_user_id uuid references auth.users(id) on delete set null,
  teacher_id text not null,
  section_id text not null default '',
  preferred_date date not null,
  time_slot text not null,
  mode text not null check (mode in ('In-Person', 'Phone Call', 'Video Call')),
  agenda text not null,
  status text not null default 'Requested'
    check (status in ('Requested', 'Confirmed', 'Completed', 'Cancelled', 'Rescheduled')),
  teacher_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ptm_bookings_student_date
  on public.ptm_bookings (student_id, preferred_date desc);
create index if not exists idx_ptm_bookings_teacher_status
  on public.ptm_bookings (teacher_id, status, preferred_date);
create index if not exists idx_ptm_bookings_section_status
  on public.ptm_bookings (section_id, status);

alter table public.ptm_bookings enable row level security;

drop policy if exists "ptm_select_scoped" on public.ptm_bookings;
create policy "ptm_select_scoped"
  on public.ptm_bookings
  for select
  to authenticated
  using (
    public.ris_has_active_role(array['super_admin', 'admin', 'principal'])
    or (
      public.ris_has_active_role(array['parent'])
      and public.ris_is_parent_linked_to_student(student_id)
    )
    or (
      public.ris_has_active_role(array['teacher'])
      and exists (
        select 1 from public.teachers t
        where t.user_id = auth.uid()
          and (
            t.id = ptm_bookings.teacher_id
            or exists (
              select 1 from public.teacher_assignments ta
              where ta.teacher_id = t.id
                and ta.section_id = ptm_bookings.section_id
            )
          )
      )
    )
  );

drop policy if exists "ptm_insert_parent" on public.ptm_bookings;
create policy "ptm_insert_parent"
  on public.ptm_bookings
  for insert
  to authenticated
  with check (
    public.ris_has_active_role(array['parent'])
    and parent_user_id = auth.uid()
    and public.ris_is_parent_linked_to_student(student_id)
    and status = 'Requested'
  );

drop policy if exists "ptm_update_staff" on public.ptm_bookings;
create policy "ptm_update_staff"
  on public.ptm_bookings
  for update
  to authenticated
  using (
    public.ris_has_active_role(array['super_admin', 'admin', 'principal'])
    or (
      public.ris_has_active_role(array['teacher'])
      and exists (
        select 1 from public.teachers t
        where t.user_id = auth.uid() and t.id = ptm_bookings.teacher_id
      )
    )
  )
  with check (
    public.ris_has_active_role(array['super_admin', 'admin', 'principal', 'teacher'])
  );

-- ----------------------------------------------------------------------------
-- 2. Parent Complaints & Grievances
-- ----------------------------------------------------------------------------
create table if not exists public.parent_complaints (
  id text primary key,
  ticket_number text not null unique,
  student_id text not null,
  parent_id text not null,
  parent_user_id uuid references auth.users(id) on delete set null,
  category text not null check (
    category in (
      'Academic',
      'Attendance / RFID',
      'Fee & Accounting',
      'Transport',
      'Discipline / Safety',
      'Facilities',
      'Other'
    )
  ),
  priority text not null default 'Normal'
    check (priority in ('Low', 'Normal', 'High', 'Urgent')),
  subject text not null,
  description text not null,
  status text not null default 'Open'
    check (status in ('Open', 'In Review', 'Resolved', 'Closed')),
  assigned_role text not null default 'admin'
    check (assigned_role in ('principal', 'admin', 'accountant', 'super_admin')),
  response_notes text not null default '',
  resolved_by_name text not null default '',
  resolved_by_role text not null default '',
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_parent_complaints_student_status
  on public.parent_complaints (student_id, status, created_at desc);
create index if not exists idx_parent_complaints_assigned_status
  on public.parent_complaints (assigned_role, status, priority);

alter table public.parent_complaints enable row level security;

drop policy if exists "complaints_select_scoped" on public.parent_complaints;
create policy "complaints_select_scoped"
  on public.parent_complaints
  for select
  to authenticated
  using (
    public.ris_has_active_role(array['super_admin', 'admin', 'principal'])
    or (
      public.ris_has_active_role(array['accountant'])
      and category = 'Fee & Accounting'
    )
    or (
      public.ris_has_active_role(array['parent'])
      and public.ris_is_parent_linked_to_student(student_id)
    )
  );

drop policy if exists "complaints_insert_parent" on public.parent_complaints;
create policy "complaints_insert_parent"
  on public.parent_complaints
  for insert
  to authenticated
  with check (
    public.ris_has_active_role(array['parent'])
    and parent_user_id = auth.uid()
    and public.ris_is_parent_linked_to_student(student_id)
    and status = 'Open'
  );

drop policy if exists "complaints_update_leadership" on public.parent_complaints;
create policy "complaints_update_leadership"
  on public.parent_complaints
  for update
  to authenticated
  using (
    public.ris_has_active_role(array['super_admin', 'admin', 'principal'])
    or (
      public.ris_has_active_role(array['accountant'])
      and category = 'Fee & Accounting'
    )
  )
  with check (
    public.ris_has_active_role(array['super_admin', 'admin', 'principal', 'accountant'])
  );

-- ----------------------------------------------------------------------------
-- 3. Cashbook Day-End Closings (Immutable Once Locked)
-- ----------------------------------------------------------------------------
create table if not exists public.cashbook_closings (
  id text primary key,
  closing_date date not null unique,
  opening_balance numeric(14, 2) not null default 0,
  total_inflow numeric(14, 2) not null default 0,
  total_outflow numeric(14, 2) not null default 0,
  closing_balance numeric(14, 2) not null default 0,
  physical_cash_counted numeric(14, 2) not null default 0,
  cash_variance numeric(14, 2) not null default 0,
  closed_by_id text not null,
  closed_by_name text not null,
  closed_by_role text not null check (closed_by_role in ('super_admin', 'admin', 'accountant')),
  notes text not null default '',
  status text not null default 'Locked' check (status in ('Closed', 'Locked')),
  closed_at timestamptz not null default now()
);

create index if not exists idx_cashbook_closings_date
  on public.cashbook_closings (closing_date desc);

create or replace function public.prevent_locked_cashbook_mutation()
returns trigger
language plpgsql
as $$
begin
  if old.status = 'Locked' then
    raise exception 'Cashbook closing for % is locked and immutable.', old.closing_date;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_cashbook_closings_immutable on public.cashbook_closings;
create trigger trg_cashbook_closings_immutable
  before update or delete on public.cashbook_closings
  for each row
  execute function public.prevent_locked_cashbook_mutation();

alter table public.cashbook_closings enable row level security;

drop policy if exists "cashbook_select_finance" on public.cashbook_closings;
create policy "cashbook_select_finance"
  on public.cashbook_closings
  for select
  to authenticated
  using (
    public.ris_has_active_role(array['super_admin', 'admin', 'accountant', 'principal'])
  );

drop policy if exists "cashbook_insert_finance" on public.cashbook_closings;
create policy "cashbook_insert_finance"
  on public.cashbook_closings
  for insert
  to authenticated
  with check (
    public.ris_has_active_role(array['super_admin', 'admin', 'accountant'])
  );

-- ----------------------------------------------------------------------------
-- 4. Manual RFID Attendance Correction Requests (Maker-Checker)
-- ----------------------------------------------------------------------------
create table if not exists public.rfid_correction_requests (
  id text primary key,
  student_id text not null,
  class_id text not null default '',
  section_id text not null default '',
  attendance_date date not null,
  requested_status text not null check (requested_status in ('Present', 'Late', 'Absent')),
  current_status text not null default 'Unmarked',
  reason text not null,
  requested_by_id text not null,
  requested_by_name text not null,
  requested_by_role text not null,
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected')),
  reviewed_by_id text,
  reviewed_by_name text not null default '',
  reviewed_by_role text not null default '',
  reviewer_notes text not null default '',
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint chk_rfid_correction_maker_checker
    check (reviewed_by_id is null or reviewed_by_id <> requested_by_id)
);

create index if not exists idx_rfid_corrections_status_date
  on public.rfid_correction_requests (status, attendance_date desc);
create index if not exists idx_rfid_corrections_student
  on public.rfid_correction_requests (student_id, attendance_date desc);

alter table public.rfid_correction_requests enable row level security;

drop policy if exists "rfid_corr_select_staff" on public.rfid_correction_requests;
create policy "rfid_corr_select_staff"
  on public.rfid_correction_requests
  for select
  to authenticated
  using (
    public.ris_has_active_role(array['super_admin', 'admin', 'principal', 'teacher'])
  );

drop policy if exists "rfid_corr_insert_staff" on public.rfid_correction_requests;
create policy "rfid_corr_insert_staff"
  on public.rfid_correction_requests
  for insert
  to authenticated
  with check (
    public.ris_has_active_role(array['super_admin', 'admin', 'principal', 'teacher'])
    and status = 'Pending'
    and reviewed_by_id is null
  );

drop policy if exists "rfid_corr_review_checker" on public.rfid_correction_requests;
create policy "rfid_corr_review_checker"
  on public.rfid_correction_requests
  for update
  to authenticated
  using (
    public.ris_has_active_role(array['super_admin', 'admin', 'principal'])
    and status = 'Pending'
    and requested_by_id <> auth.uid()::text
  )
  with check (
    public.ris_has_active_role(array['super_admin', 'admin', 'principal'])
    and reviewed_by_id = auth.uid()::text
    and reviewed_by_id <> requested_by_id
  );

-- ----------------------------------------------------------------------------
-- 5. Tighten active-account RLS on payment_submissions & offline_payments
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'payment_submissions'
  ) then
    drop policy if exists "payment_submissions_active_finance_update" on public.payment_submissions;
    create policy "payment_submissions_active_finance_update"
      on public.payment_submissions
      for update
      to authenticated
      using (
        public.ris_has_active_role(array['super_admin', 'admin', 'accountant'])
      )
      with check (
        public.ris_has_active_role(array['super_admin', 'admin', 'accountant'])
      );
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'offline_payments'
  ) then
    drop policy if exists "offline_payments_active_finance_insert" on public.offline_payments;
    create policy "offline_payments_active_finance_insert"
      on public.offline_payments
      for insert
      to authenticated
      with check (
        public.ris_has_active_role(array['super_admin', 'admin', 'accountant'])
      );
  end if;
end $$;
