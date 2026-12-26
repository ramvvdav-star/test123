-- ============================================================================
-- Royal International School ERP — Centralized Student & Employee 360° Profiles
-- Migration: 20261226_centralized_profiles_rls_and_history.sql
-- Non-destructive, idempotent migration preserving all existing data & schemas.
-- ============================================================================

-- 1. Extend existing employees & teachers tables with non-breaking metadata
ALTER TABLE IF EXISTS public.employees
  ADD COLUMN IF NOT EXISTS qualification text DEFAULT '',
  ADD COLUMN IF NOT EXISTS experience_years numeric(4,1) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS photo_url text DEFAULT '',
  ADD COLUMN IF NOT EXISTS account_status text DEFAULT 'Active'
    CHECK (account_status IN ('Active', 'Inactive', 'Suspended', 'Deactivated', 'Pending Activation')),
  ADD COLUMN IF NOT EXISTS created_by_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by_name text DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_by_role text DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

ALTER TABLE IF EXISTS public.teachers
  ADD COLUMN IF NOT EXISTS experience_years numeric(4,1) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS photo_url text DEFAULT '';

-- 2. Employment History (immutable career/responsibility timeline)
CREATE TABLE IF NOT EXISTS public.employment_history (
  id text PRIMARY KEY,
  staff_type text NOT NULL CHECK (staff_type IN ('teacher', 'employee', 'principal', 'admin')),
  staff_id text NOT NULL,
  change_type text NOT NULL CHECK (
    change_type IN (
      'Hired',
      'Designation Change',
      'Department Transfer',
      'Class Teacher Assignment',
      'Responsibility Change',
      'Account Status Change',
      'Promotion',
      'Document Verified'
    )
  ),
  previous_value text DEFAULT '',
  new_value text NOT NULL,
  notes text DEFAULT '',
  effective_date date DEFAULT CURRENT_DATE,
  recorded_by_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  recorded_by_name text NOT NULL,
  recorded_by_role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_employment_history_staff
  ON public.employment_history (staff_type, staff_id, created_at DESC);

-- 3. Employee Performance & Administrative Remarks
CREATE TABLE IF NOT EXISTS public.employee_remarks (
  id text PRIMARY KEY,
  staff_type text NOT NULL CHECK (staff_type IN ('teacher', 'employee', 'principal')),
  staff_id text NOT NULL,
  category text NOT NULL CHECK (
    category IN ('Performance Review', 'Achievement', 'Administrative Remark', 'Training', 'Warning')
  ),
  severity text NOT NULL DEFAULT 'Neutral' CHECK (severity IN ('Positive', 'Neutral', 'Attention')),
  title text NOT NULL,
  description text NOT NULL,
  is_confidential boolean NOT NULL DEFAULT false,
  recorded_by_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  recorded_by_name text NOT NULL,
  recorded_by_role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_employee_remarks_staff
  ON public.employee_remarks (staff_type, staff_id, created_at DESC);

-- 4. Safe directory view exposing non-confidential columns only
CREATE OR REPLACE VIEW public.v_employee_directory_safe AS
SELECT
  e.id,
  e.user_id,
  e.employee_code,
  e.full_name,
  e.department_id,
  e.designation,
  e.employment_type,
  e.join_date,
  e.qualification,
  e.experience_years,
  e.photo_url,
  e.account_status,
  e.is_active,
  e.created_at,
  e.updated_at
FROM public.employees e;

-- 5. Enable Row Level Security (RLS)
ALTER TABLE public.employment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_remarks ENABLE ROW LEVEL SECURITY;

-- Helper: current actor role (safe fallback)
CREATE OR REPLACE FUNCTION public.current_actor_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT role::text FROM public.profiles WHERE id = auth.uid()), '');
$$;

-- Employment History policies (append-only, hierarchical read)
DROP POLICY IF EXISTS emp_history_select ON public.employment_history;
CREATE POLICY emp_history_select ON public.employment_history
  FOR SELECT
  USING (
    public.current_actor_role() IN ('super_admin', 'admin', 'principal')
    OR EXISTS (
      SELECT 1 FROM public.teachers t
      WHERE t.id = employment_history.staff_id AND t.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = employment_history.staff_id AND e.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS emp_history_insert ON public.employment_history;
CREATE POLICY emp_history_insert ON public.employment_history
  FOR INSERT
  WITH CHECK (
    public.current_actor_role() IN ('super_admin', 'admin')
    OR (
      public.current_actor_role() = 'principal'
      AND staff_type IN ('teacher', 'employee')
    )
  );

-- Prevent modification or deletion of historical career records
REVOKE UPDATE, DELETE, TRUNCATE ON public.employment_history FROM authenticated, anon;

-- Employee Remarks policies (confidential remarks hidden from subordinate self)
DROP POLICY IF EXISTS emp_remarks_select ON public.employee_remarks;
CREATE POLICY emp_remarks_select ON public.employee_remarks
  FOR SELECT
  USING (
    public.current_actor_role() IN ('super_admin', 'admin', 'principal')
    OR (
      is_confidential = false
      AND (
        EXISTS (
          SELECT 1 FROM public.teachers t
          WHERE t.id = employee_remarks.staff_id AND t.user_id = auth.uid()
        )
        OR EXISTS (
          SELECT 1 FROM public.employees e
          WHERE e.id = employee_remarks.staff_id AND e.user_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS emp_remarks_insert ON public.employee_remarks;
CREATE POLICY emp_remarks_insert ON public.employee_remarks
  FOR INSERT
  WITH CHECK (
    public.current_actor_role() IN ('super_admin', 'admin')
    OR (
      public.current_actor_role() = 'principal'
      AND staff_type IN ('teacher', 'employee')
    )
  );

-- 6. Strict Payroll Isolation (viewing an employee general profile NEVER grants payroll access)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'employee_salary_structures') THEN
    EXECUTE 'ALTER TABLE public.employee_salary_structures ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS salary_strict_select ON public.employee_salary_structures';
    EXECUTE $pol$
      CREATE POLICY salary_strict_select ON public.employee_salary_structures
        FOR SELECT
        USING (
          public.current_actor_role() IN ('super_admin', 'accountant')
          OR EXISTS (
            SELECT 1 FROM public.teachers t
            WHERE t.id = employee_salary_structures.staff_id AND t.user_id = auth.uid()
          )
          OR EXISTS (
            SELECT 1 FROM public.employees e
            WHERE e.id = employee_salary_structures.staff_id AND e.user_id = auth.uid()
          )
        )
    $pol$;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'payroll_runs') THEN
    EXECUTE 'ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS payroll_strict_select ON public.payroll_runs';
    EXECUTE $pol$
      CREATE POLICY payroll_strict_select ON public.payroll_runs
        FOR SELECT
        USING (
          public.current_actor_role() IN ('super_admin', 'accountant')
          OR EXISTS (
            SELECT 1 FROM public.teachers t
            WHERE t.id = payroll_runs.staff_id AND t.user_id = auth.uid()
          )
          OR EXISTS (
            SELECT 1 FROM public.employees e
            WHERE e.id = payroll_runs.staff_id AND e.user_id = auth.uid()
          )
        )
    $pol$;
  END IF;
END $$;

-- 7. Trigger: Block subordinates from escalating or editing superior profiles
CREATE OR REPLACE FUNCTION public.prevent_subordinate_profile_tampering()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor_role text := public.current_actor_role();
BEGIN
  IF actor_role = '' OR auth.uid() IS NULL THEN
    -- Service role / backend Edge Function
    RETURN NEW;
  END IF;

  IF actor_role = 'principal' AND OLD.role IN ('super_admin', 'admin', 'principal') AND NEW.id <> auth.uid() THEN
    RAISE EXCEPTION 'Hierarchy violation: Principal cannot modify Administrator or Principal accounts.';
  END IF;

  IF actor_role IN ('teacher', 'employee', 'librarian', 'accountant', 'parent', 'student') THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Privilege escalation blocked: Cannot change account role.';
    END IF;
    IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      RAISE EXCEPTION 'Authorization error: Cannot modify account active status.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_subordinate_profile_tampering ON public.profiles;
CREATE TRIGGER trg_prevent_subordinate_profile_tampering
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_subordinate_profile_tampering();
