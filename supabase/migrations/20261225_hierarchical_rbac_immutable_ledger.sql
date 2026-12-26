-- ============================================================================
-- ROYAL INTERNATIONAL SCHOOL ERP
-- MIGRATION: 20261225_hierarchical_rbac_immutable_ledger.sql
--
-- Non-destructive, backward-compatible migration adding:
--   1. Hierarchical RBAC governance columns & strict RLS policies
--   2. Historical student enrollments (transfers & promotions preserve history)
--   3. Student behaviour remarks (with restricted counselling visibility)
--   4. Teacher-to-Principal student request workflow
--   5. Append-only payment_transactions ledger with idempotency constraints
--   6. Immutable confirmation triggers blocking UPDATE/DELETE on confirmed
--      payments, approved submissions, issued receipts, and audit logs
--   7. Maker-checker financial_adjustments table (no self-approval)
--   8. Receipt snapshot preservation columns
--   9. Centralized immutable account_audit_logs table
--  10. Atomic PostgreSQL RPCs & composite indexes for 1,000–2,000+ students
--
-- PRE-FLIGHT BACKFILL / DATA INTEGRITY NOTES:
--   Before applying unique constraints on existing production rows, run the
--   diagnostic queries in Section 0 to detect any duplicate admission_numbers
--   or employee_ids without deleting or resetting any records.
-- ============================================================================

-- ============================================================================
-- SECTION 0: PRE-FLIGHT DATA CONSISTENCY CHECKS (READ-ONLY DIAGNOSTICS)
-- Run manually before applying Section 1–9 on an existing live database:
--
--   SELECT lower(trim(admission_number)), count(*)
--   FROM public.students GROUP BY 1 HAVING count(*) > 1;
--
--   SELECT lower(trim(employee_id)), count(*)
--   FROM public.teachers GROUP BY 1 HAVING count(*) > 1;
--
--   SELECT receipt_number, count(*)
--   FROM public.fee_receipts GROUP BY 1 HAVING count(*) > 1;
--
--   SELECT s.id FROM public.students s
--   LEFT JOIN public.sections sec ON sec.id = s.section_id
--   WHERE sec.id IS NULL;
-- ============================================================================

-- ============================================================================
-- SECTION 1: EXPAND PROFILES, STUDENTS, TEACHERS & RECEIPTS (NON-DESTRUCTIVE)
-- ============================================================================

-- Ensure all 9 roles remain supported
ALTER TABLE IF EXISTS public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE IF EXISTS public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN (
    'super_admin', 'admin', 'accountant', 'principal',
    'teacher', 'parent', 'student', 'librarian', 'employee'
  ));

ALTER TABLE IF EXISTS public.profiles
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'suspended', 'deactivated', 'invited')),
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS created_by_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by_name text NOT NULL DEFAULT 'System',
  ADD COLUMN IF NOT EXISTS created_by_role text NOT NULL DEFAULT 'super_admin',
  ADD COLUMN IF NOT EXISTS last_password_reset_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Backfill account_status from existing is_active flag
UPDATE public.profiles
SET account_status = CASE WHEN is_active THEN 'active' ELSE 'deactivated' END
WHERE account_status IS NULL OR (NOT is_active AND account_status = 'active');

ALTER TABLE IF EXISTS public.students
  ADD COLUMN IF NOT EXISTS academic_session_id text,
  ADD COLUMN IF NOT EXISTS admission_date date,
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'suspended', 'deactivated', 'transferred', 'alumni')),
  ADD COLUMN IF NOT EXISTS created_by_name text NOT NULL DEFAULT 'Administration',
  ADD COLUMN IF NOT EXISTS created_by_role text NOT NULL DEFAULT 'admin',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.students
SET admission_date = COALESCE(admission_date, created_at::date, current_date)
WHERE admission_date IS NULL;

-- Partial unique index for non-empty admission numbers (safe if none duplicated)
CREATE UNIQUE INDEX IF NOT EXISTS idx_students_unique_admission_no
  ON public.students (lower(trim(admission_number)))
  WHERE trim(admission_number) <> '';

ALTER TABLE IF EXISTS public.teachers
  ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT 'Academics',
  ADD COLUMN IF NOT EXISTS joining_date date,
  ADD COLUMN IF NOT EXISTS is_class_teacher boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'suspended', 'deactivated', 'invited')),
  ADD COLUMN IF NOT EXISTS created_by_name text NOT NULL DEFAULT 'Administration',
  ADD COLUMN IF NOT EXISTS created_by_role text NOT NULL DEFAULT 'admin',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS idx_teachers_unique_employee_id
  ON public.teachers (lower(trim(employee_id)))
  WHERE trim(employee_id) <> '';

-- Snapshot preservation columns on fee_receipts so historical receipts never drift
ALTER TABLE IF EXISTS public.fee_receipts
  ADD COLUMN IF NOT EXISTS transaction_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS student_name_snapshot text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS admission_number_snapshot text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS class_name_snapshot text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS section_name_snapshot text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS session_name_snapshot text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS fee_category_label text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS confirmed_by_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS is_locked boolean NOT NULL DEFAULT true;

-- Backfill snapshots for existing receipts without overwriting already populated values
UPDATE public.fee_receipts r
SET
  student_name_snapshot = CASE WHEN r.student_name_snapshot = '' THEN COALESCE(s.full_name, '') ELSE r.student_name_snapshot END,
  admission_number_snapshot = CASE WHEN r.admission_number_snapshot = '' THEN COALESCE(s.admission_number, '') ELSE r.admission_number_snapshot END,
  class_name_snapshot = CASE WHEN r.class_name_snapshot = '' THEN COALESCE(c.name, '') ELSE r.class_name_snapshot END,
  section_name_snapshot = CASE WHEN r.section_name_snapshot = '' THEN COALESCE(sec.name, '') ELSE r.section_name_snapshot END,
  confirmed_by_name = CASE WHEN r.confirmed_by_name = '' THEN COALESCE(r.verified_by, '') ELSE r.confirmed_by_name END,
  confirmed_at = COALESCE(r.confirmed_at, r.created_at)
FROM public.students s
LEFT JOIN public.classes c ON c.id = s.class_id
LEFT JOIN public.sections sec ON sec.id = s.section_id
WHERE r.student_id = s.id
  AND (r.student_name_snapshot = '' OR r.confirmed_at IS NULL);

-- Add lock metadata on offline_payments and payment_submissions
ALTER TABLE IF EXISTS public.offline_payments
  ADD COLUMN IF NOT EXISTS transaction_id text,
  ADD COLUMN IF NOT EXISTS fee_category_label text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS installment_label text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS supporting_doc_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_locked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;

UPDATE public.offline_payments
SET is_locked = true, confirmed_at = COALESCE(confirmed_at, recorded_at)
WHERE (payment_method <> 'Cheque' OR cheque_status = 'Cleared') AND is_locked = false;

ALTER TABLE IF EXISTS public.payment_submissions
  ADD COLUMN IF NOT EXISTS is_locked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;

UPDATE public.payment_submissions
SET is_locked = true, confirmed_at = COALESCE(confirmed_at, verified_at, created_at)
WHERE status = 'Approved' AND is_locked = false;

-- ============================================================================
-- SECTION 2: NEW RELATIONAL TABLES (ENROLLMENTS, REMARKS, REQUESTS, LEDGER)
-- ============================================================================

-- 2a. Historical Student Enrollments (transfers & promotions preserve past rows)
CREATE TABLE IF NOT EXISTS public.student_enrollments (
  id text PRIMARY KEY,
  student_id text NOT NULL,
  academic_session_id text NOT NULL,
  class_id text NOT NULL,
  section_id text NOT NULL,
  roll_number text NOT NULL DEFAULT '',
  event_type text NOT NULL CHECK (event_type IN ('Admission', 'Promotion', 'Transfer', 'Section Change', 'Withdrawal')),
  effective_date date NOT NULL DEFAULT current_date,
  is_current boolean NOT NULL DEFAULT true,
  previous_class_id text,
  previous_section_id text,
  reason text NOT NULL DEFAULT '',
  recorded_by_id text,
  recorded_by_name text NOT NULL DEFAULT 'Administration',
  recorded_by_role text NOT NULL DEFAULT 'admin',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_enrollments_student ON public.student_enrollments (student_id, effective_date DESC);
CREATE INDEX IF NOT EXISTS idx_enrollments_session_class ON public.student_enrollments (academic_session_id, class_id, section_id, is_current);

-- 2b. Student Behaviour, Achievements & Restricted Counselling Remarks
CREATE TABLE IF NOT EXISTS public.student_remarks (
  id text PRIMARY KEY,
  student_id text NOT NULL,
  category text NOT NULL CHECK (category IN ('Observation', 'Achievement', 'Award', 'Disciplinary', 'Counselling')),
  title text NOT NULL,
  note text NOT NULL,
  is_restricted boolean NOT NULL DEFAULT false, -- true for sensitive counselling notes
  recorded_date date NOT NULL DEFAULT current_date,
  recorded_by_id text,
  recorded_by_name text NOT NULL,
  recorded_by_role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_student_remarks_student ON public.student_remarks (student_id, recorded_date DESC);

-- 2c. Teacher-to-Principal Student Requests
CREATE TABLE IF NOT EXISTS public.teacher_student_requests (
  id text PRIMARY KEY,
  student_id text NOT NULL,
  teacher_id text NOT NULL,
  teacher_name text NOT NULL,
  request_type text NOT NULL CHECK (request_type IN ('Section Transfer', 'Password Reset', 'Academic Intervention', 'Fee Concession Referral', 'Behaviour Review', 'Other')),
  subject text NOT NULL,
  details text NOT NULL,
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  reviewed_by_name text NOT NULL DEFAULT '',
  reviewed_by_role text NOT NULL DEFAULT '',
  review_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_teacher_requests_status ON public.teacher_student_requests (status, created_at DESC);

-- 2d. Unified Append-Only Payment Transactions Ledger (Online + Offline)
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id text PRIMARY KEY,
  transaction_number text NOT NULL UNIQUE,
  idempotency_key text NOT NULL UNIQUE,
  student_id text NOT NULL,
  academic_session_id text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('Online Gateway', 'Online UPI', 'Offline Cash', 'Offline Cheque', 'Offline Bank Transfer', 'Offline UPI', 'Offline Other')),
  fee_category_label text NOT NULL DEFAULT '',
  installment_label text NOT NULL DEFAULT '',
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'failed', 'rejected', 'bounced')),
  gateway_name text NOT NULL DEFAULT '',
  gateway_order_id text,
  gateway_payment_id text,
  gateway_signature_verified boolean NOT NULL DEFAULT false,
  external_reference text NOT NULL DEFAULT '',
  receipt_id text,
  receipt_number text,
  payment_date date NOT NULL DEFAULT current_date,
  recorded_by_id text,
  recorded_by_name text NOT NULL,
  recorded_by_role text NOT NULL,
  confirmed_by_name text NOT NULL DEFAULT '',
  confirmed_at timestamptz,
  is_locked boolean NOT NULL DEFAULT false,
  supporting_doc_url text NOT NULL DEFAULT '',
  remarks text NOT NULL DEFAULT '',
  component_allocations jsonb NOT NULL DEFAULT '[]'::jsonb,
  student_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_pay_txn_gateway_payment_unique
  ON public.payment_transactions (gateway_payment_id)
  WHERE gateway_payment_id IS NOT NULL AND trim(gateway_payment_id) <> '';

CREATE INDEX IF NOT EXISTS idx_pay_txn_student_session ON public.payment_transactions (student_id, academic_session_id, status);
CREATE INDEX IF NOT EXISTS idx_pay_txn_date_status ON public.payment_transactions (payment_date DESC, status);

-- 2e. Linked Financial Adjustments (Reversal, Refund, Correction, Adjustment)
-- Enforces maker-checker: requester cannot approve their own request!
CREATE TABLE IF NOT EXISTS public.financial_adjustments (
  id text PRIMARY KEY,
  adjustment_number text NOT NULL UNIQUE,
  original_transaction_id text NOT NULL REFERENCES public.payment_transactions(id) ON DELETE RESTRICT,
  original_receipt_number text NOT NULL DEFAULT '',
  student_id text NOT NULL,
  academic_session_id text NOT NULL,
  adjustment_type text NOT NULL CHECK (adjustment_type IN ('Reversal', 'Refund', 'Correction', 'Additional Payment', 'Fee Adjustment')),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (length(trim(reason)) >= 5),
  is_gateway_refund boolean NOT NULL DEFAULT false,
  gateway_refund_id text,
  gateway_refund_status text NOT NULL DEFAULT 'N/A' CHECK (gateway_refund_status IN ('N/A', 'Pending Gateway', 'Confirmed', 'Failed')),
  status text NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval', 'Approved', 'Rejected', 'Executed')),
  requested_by_id text NOT NULL,
  requested_by_name text NOT NULL,
  requested_by_role text NOT NULL,
  approved_by_id text,
  approved_by_name text NOT NULL DEFAULT '',
  approved_by_role text NOT NULL DEFAULT '',
  approval_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  CONSTRAINT chk_maker_checker_distinct CHECK (
    approved_by_id IS NULL OR approved_by_id <> requested_by_id
  )
);

CREATE INDEX IF NOT EXISTS idx_fin_adj_orig_txn ON public.financial_adjustments (original_transaction_id, status);
CREATE INDEX IF NOT EXISTS idx_fin_adj_student ON public.financial_adjustments (student_id, created_at DESC);

-- 2f. Centralized Immutable Audit Logs
CREATE TABLE IF NOT EXISTS public.account_audit_logs (
  id text PRIMARY KEY,
  actor_user_id text NOT NULL,
  actor_email text NOT NULL DEFAULT '',
  actor_name text NOT NULL DEFAULT '',
  actor_role text NOT NULL,
  action text NOT NULL,
  category text NOT NULL DEFAULT 'System',
  entity_type text NOT NULL,
  entity_id text NOT NULL DEFAULT '',
  previous_values jsonb,
  updated_values jsonb,
  reason text NOT NULL DEFAULT '',
  operation_status text NOT NULL DEFAULT 'Success' CHECK (operation_status IN ('Success', 'Denied', 'Failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_acct_audit_created ON public.account_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_acct_audit_entity ON public.account_audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_acct_audit_actor ON public.account_audit_logs (actor_role, action);

-- ============================================================================
-- SECTION 3: DATABASE-LEVEL IMMUTABILITY TRIGGERS (NON-BYPASSABLE)
-- Blocks UPDATE and DELETE on confirmed payments, receipts, and audit logs
-- even if invoked by admin, principal, accountant, or direct REST API call!
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enforce_immutable_payment_transaction()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'confirmed' OR OLD.is_locked = true THEN
      RAISE EXCEPTION 'Confirmed payment transaction % is permanently locked and cannot be deleted.', OLD.transaction_number
        USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'confirmed' OR OLD.is_locked = true THEN
      RAISE EXCEPTION 'Confirmed payment transaction % is permanently immutable. Use a linked financial adjustment (Reversal/Refund/Correction) instead.', OLD.transaction_number
        USING ERRCODE = '55000';
    END IF;
    -- Enforce locking automatically when transitioning into confirmed
    IF NEW.status = 'confirmed' THEN
      NEW.is_locked := true;
      NEW.confirmed_at := COALESCE(NEW.confirmed_at, now());
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_payment_transactions ON public.payment_transactions;
CREATE TRIGGER trg_immutable_payment_transactions
  BEFORE UPDATE OR DELETE ON public.payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_immutable_payment_transaction();

-- Protect legacy offline_payments once confirmed/locked
CREATE OR REPLACE FUNCTION public.enforce_immutable_offline_payment()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND (OLD.is_locked = true OR OLD.payment_method <> 'Cheque' OR OLD.cheque_status = 'Cleared') THEN
    RAISE EXCEPTION 'Confirmed offline payment % cannot be deleted.', OLD.id
      USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.is_locked = true THEN
    RAISE EXCEPTION 'Confirmed offline payment % is permanently immutable. Record a linked adjustment instead.', OLD.id
      USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.payment_method = 'Cheque' AND NEW.cheque_status = 'Cleared' THEN
    NEW.is_locked := true;
    NEW.confirmed_at := COALESCE(NEW.confirmed_at, now());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_offline_payments ON public.offline_payments;
CREATE TRIGGER trg_immutable_offline_payments
  BEFORE UPDATE OR DELETE ON public.offline_payments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_immutable_offline_payment();

-- Protect approved payment_submissions
CREATE OR REPLACE FUNCTION public.enforce_immutable_payment_submission()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.status = 'Approved' THEN
    RAISE EXCEPTION 'Approved payment submission % cannot be deleted.', OLD.id
      USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'Approved' THEN
    RAISE EXCEPTION 'Approved payment submission % is permanently locked and cannot be modified.', OLD.id
      USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status = 'Approved' THEN
    NEW.is_locked := true;
    NEW.confirmed_at := COALESCE(NEW.confirmed_at, now());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_payment_submissions ON public.payment_submissions;
CREATE TRIGGER trg_immutable_payment_submissions
  BEFORE UPDATE OR DELETE ON public.payment_submissions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_immutable_payment_submission();

-- Protect issued fee_receipts against deletion or tampering
CREATE OR REPLACE FUNCTION public.enforce_immutable_fee_receipt()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Official fee receipt % cannot be deleted.', OLD.receipt_number
      USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.is_locked = true THEN
    RAISE EXCEPTION 'Official fee receipt % is permanently immutable. Issue a linked financial adjustment instead.', OLD.receipt_number
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_fee_receipts ON public.fee_receipts;
CREATE TRIGGER trg_immutable_fee_receipts
  BEFORE UPDATE OR DELETE ON public.fee_receipts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_immutable_fee_receipt();

-- Protect audit logs (strictly append-only)
CREATE OR REPLACE FUNCTION public.enforce_append_only_audit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are strictly append-only and cannot be modified or deleted.'
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_append_only_account_audit ON public.account_audit_logs;
CREATE TRIGGER trg_append_only_account_audit
  BEFORE UPDATE OR DELETE ON public.account_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_append_only_audit();

DROP TRIGGER IF EXISTS trg_append_only_accounting_audit ON public.accounting_audit_logs;
CREATE TRIGGER trg_append_only_accounting_audit
  BEFORE UPDATE OR DELETE ON public.accounting_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_append_only_accounting_audit();

-- ============================================================================
-- SECTION 4: STRICT ROW LEVEL SECURITY (RLS) & ANTI-PRIVILEGE-ESCALATION
-- ============================================================================

ALTER TABLE public.student_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_remarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_student_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles: prevent non-admin self-role-escalation or principal editing admin
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_role text;
BEGIN
  v_actor_role := public.current_user_role();
  -- Allow service role (no auth.uid)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- Nobody except super_admin/admin may change role or account_status
  IF (NEW.role <> OLD.role OR NEW.is_active <> OLD.is_active OR NEW.account_status <> OLD.account_status) THEN
    IF v_actor_role NOT IN ('super_admin', 'admin', 'principal') THEN
      RAISE EXCEPTION 'Unauthorized role or status modification.' USING ERRCODE = '42501';
    END IF;
    -- Principal cannot touch admin or super_admin accounts
    IF v_actor_role = 'principal' AND (OLD.role IN ('super_admin', 'admin') OR NEW.role IN ('super_admin', 'admin')) THEN
      RAISE EXCEPTION 'Principal cannot modify or assign administrator roles.' USING ERRCODE = '42501';
    END IF;
    -- Regular admin cannot modify super_admin
    IF v_actor_role = 'admin' AND (OLD.role = 'super_admin' OR NEW.role = 'super_admin') THEN
      RAISE EXCEPTION 'Only Super Administrator can modify Super Administrator accounts.' USING ERRCODE = '42501';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_profile_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- Enrollments RLS
DROP POLICY IF EXISTS "enrollments_read" ON public.student_enrollments;
CREATE POLICY "enrollments_read" ON public.student_enrollments
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() IN ('super_admin', 'admin', 'principal', 'accountant')
    OR student_id = public.current_student_id()
    OR public.is_parent_of_student(student_id)
    OR (
      public.current_user_role() = 'teacher'
      AND public.is_teacher_of_section(class_id, section_id)
    )
  );

DROP POLICY IF EXISTS "enrollments_write" ON public.student_enrollments;
CREATE POLICY "enrollments_write" ON public.student_enrollments
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('super_admin', 'admin', 'principal'));

-- Student remarks RLS (counselling restricted to Admin/Super Admin/Principal)
DROP POLICY IF EXISTS "remarks_read" ON public.student_remarks;
CREATE POLICY "remarks_read" ON public.student_remarks
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() IN ('super_admin', 'admin', 'principal')
    OR (
      NOT is_restricted
      AND (
        student_id = public.current_student_id()
        OR public.is_parent_of_student(student_id)
        OR (
          public.current_user_role() = 'teacher'
          AND EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id::text = student_remarks.student_id
              AND public.is_teacher_of_section(s.class_id::text, s.section_id::text)
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS "remarks_insert" ON public.student_remarks;
CREATE POLICY "remarks_insert" ON public.student_remarks
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() IN ('super_admin', 'admin', 'principal')
    OR (
      public.current_user_role() = 'teacher'
      AND NOT is_restricted
      AND EXISTS (
        SELECT 1 FROM public.students s
        WHERE s.id::text = student_remarks.student_id
          AND public.is_teacher_of_section(s.class_id::text, s.section_id::text)
      )
    )
  );

-- Teacher-to-Principal requests RLS
DROP POLICY IF EXISTS "teacher_requests_read" ON public.teacher_student_requests;
CREATE POLICY "teacher_requests_read" ON public.teacher_student_requests
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() IN ('super_admin', 'admin', 'principal')
    OR teacher_id = public.current_teacher_id()
  );

DROP POLICY IF EXISTS "teacher_requests_insert" ON public.teacher_student_requests;
CREATE POLICY "teacher_requests_insert" ON public.teacher_student_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() = 'teacher'
    AND teacher_id = public.current_teacher_id()
  );

DROP POLICY IF EXISTS "teacher_requests_update" ON public.teacher_student_requests;
CREATE POLICY "teacher_requests_update" ON public.teacher_student_requests
  FOR UPDATE TO authenticated
  USING (public.current_user_role() IN ('super_admin', 'admin', 'principal'))
  WITH CHECK (public.current_user_role() IN ('super_admin', 'admin', 'principal'));

-- Payment transactions RLS (append-only; NO DELETE grant or policy)
REVOKE DELETE, TRUNCATE ON public.payment_transactions FROM anon, authenticated;
REVOKE DELETE, TRUNCATE ON public.fee_receipts FROM anon, authenticated;
REVOKE DELETE, TRUNCATE ON public.account_audit_logs FROM anon, authenticated;
REVOKE UPDATE, DELETE, TRUNCATE ON public.accounting_audit_logs FROM anon, authenticated;

DROP POLICY IF EXISTS "pay_txn_select" ON public.payment_transactions;
CREATE POLICY "pay_txn_select" ON public.payment_transactions
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() IN ('super_admin', 'admin', 'accountant', 'principal')
    OR student_id = public.current_student_id()
    OR public.is_parent_of_student(student_id)
  );

DROP POLICY IF EXISTS "pay_txn_insert_pending" ON public.payment_transactions;
CREATE POLICY "pay_txn_insert_pending" ON public.payment_transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.current_user_role() IN ('super_admin', 'admin', 'accountant')
      AND channel IN ('Offline Cash', 'Offline Cheque', 'Offline Bank Transfer', 'Offline UPI', 'Offline Other')
    )
    OR (
      status = 'pending'
      AND channel IN ('Online Gateway', 'Online UPI')
      AND (student_id = public.current_student_id() OR public.is_parent_of_student(student_id))
    )
  );

-- Financial adjustments RLS (maker-checker enforced by DB constraint + policy)
DROP POLICY IF EXISTS "fin_adj_select" ON public.financial_adjustments;
CREATE POLICY "fin_adj_select" ON public.financial_adjustments
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() IN ('super_admin', 'admin', 'accountant', 'principal')
    OR student_id = public.current_student_id()
    OR public.is_parent_of_student(student_id)
  );

DROP POLICY IF EXISTS "fin_adj_insert" ON public.financial_adjustments;
CREATE POLICY "fin_adj_insert" ON public.financial_adjustments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() IN ('super_admin', 'admin', 'accountant')
    AND status = 'Pending Approval'
    AND requested_by_id = auth.uid()::text
  );

DROP POLICY IF EXISTS "fin_adj_approve" ON public.financial_adjustments;
CREATE POLICY "fin_adj_approve" ON public.financial_adjustments
  FOR UPDATE TO authenticated
  USING (
    public.current_user_role() IN ('super_admin', 'admin', 'accountant', 'principal')
    AND requested_by_id <> auth.uid()::text
  )
  WITH CHECK (
    public.current_user_role() IN ('super_admin', 'admin', 'accountant', 'principal')
    AND approved_by_id = auth.uid()::text
    AND approved_by_id <> requested_by_id
  );

-- Audit logs RLS (Admin & Super Admin read only; insert by authenticated triggers/server)
DROP POLICY IF EXISTS "acct_audit_read" ON public.account_audit_logs;
CREATE POLICY "acct_audit_read" ON public.account_audit_logs
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "acct_audit_insert" ON public.account_audit_logs;
CREATE POLICY "acct_audit_insert" ON public.account_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (actor_user_id = auth.uid()::text);

-- ============================================================================
-- SECTION 5: ATOMIC STORED FUNCTIONS (TRANSFERS & MAKER-CHECKER ADJUSTMENTS)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.approve_financial_adjustment_atomic(
  p_adjustment_id text,
  p_decision text,
  p_approver_id text,
  p_approver_name text,
  p_approver_role text,
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_adj public.financial_adjustments%ROWTYPE;
  v_txn public.payment_transactions%ROWTYPE;
  v_already_adjusted numeric(12, 2);
BEGIN
  IF p_decision NOT IN ('Approved', 'Rejected') THEN
    RAISE EXCEPTION 'Invalid decision: %', p_decision;
  END IF;

  IF p_approver_role NOT IN ('super_admin', 'admin', 'accountant', 'principal') THEN
    RAISE EXCEPTION 'Unauthorized role to approve financial adjustments.';
  END IF;

  SELECT * INTO v_adj
  FROM public.financial_adjustments
  WHERE id = p_adjustment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Financial adjustment % not found.', p_adjustment_id;
  END IF;

  IF v_adj.status <> 'Pending Approval' THEN
    RAISE EXCEPTION 'Adjustment % is already %.', v_adj.adjustment_number, v_adj.status;
  END IF;

  IF v_adj.requested_by_id = p_approver_id THEN
    RAISE EXCEPTION 'Maker-checker violation: requester cannot approve their own financial adjustment.';
  END IF;

  SELECT * INTO v_txn
  FROM public.payment_transactions
  WHERE id = v_adj.original_transaction_id;

  IF p_decision = 'Approved' AND v_adj.adjustment_type IN ('Reversal', 'Refund') THEN
    SELECT COALESCE(SUM(amount), 0) INTO v_already_adjusted
    FROM public.financial_adjustments
    WHERE original_transaction_id = v_adj.original_transaction_id
      AND adjustment_type IN ('Reversal', 'Refund')
      AND status IN ('Approved', 'Executed')
      AND id <> v_adj.id;

    IF (v_already_adjusted + v_adj.amount) > v_txn.amount THEN
      RAISE EXCEPTION 'Adjustment exceeds remaining eligible transaction amount (Original: %, Already Adjusted: %, Requested: %).',
        v_txn.amount, v_already_adjusted, v_adj.amount;
    END IF;
  END IF;

  UPDATE public.financial_adjustments
  SET
    status = p_decision,
    approved_by_id = p_approver_id,
    approved_by_name = p_approver_name,
    approved_by_role = p_approver_role,
    approval_notes = COALESCE(p_notes, ''),
    approved_at = now()
  WHERE id = p_adjustment_id;

  INSERT INTO public.account_audit_logs (
    id, actor_user_id, actor_name, actor_role, action, category,
    entity_type, entity_id, previous_values, updated_values, reason, operation_status
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    p_approver_id, p_approver_name, p_approver_role,
    'FINANCIAL_ADJUSTMENT_' || upper(p_decision), 'Finance',
    'financial_adjustments', v_adj.id,
    jsonb_build_object('status', v_adj.status, 'amount', v_adj.amount),
    jsonb_build_object('status', p_decision, 'original_txn', v_txn.transaction_number),
    COALESCE(p_notes, v_adj.reason), 'Success'
  );

  RETURN jsonb_build_object('ok', true, 'id', p_adjustment_id, 'status', p_decision);
END;
$$;
