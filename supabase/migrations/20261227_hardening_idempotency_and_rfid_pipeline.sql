-- ============================================================================
-- ROYAL INTERNATIONAL SCHOOL ERP
-- MIGRATION: 20261227_hardening_idempotency_and_rfid_pipeline.sql
--
-- Non-destructive, idempotent production-hardening migration:
--   1. Correct RFID & attendance indexes on real public.rfid_attendance_events
--      and public.attendance tables (replaces stale rfid_events reference).
--   2. Creates public.notification_deliveries with truthful status CHECK
--      constraints and active-admin RLS policy.
--   3. Widens public.notification_delivery_attempts.status CHECK constraint
--      to allow 'processing', 'successful', and 'awaiting_config'.
--   4. Widens public.fee_receipts.payment_source CHECK constraint to allow
--      'Online Gateway' receipts from verified payment-webhook events.
--   5. Tightens public.is_ris_admin_or_owner() to verify is_active and
--      account_status = 'active'.
--   6. Tightens public.approve_financial_adjustment_atomic to exclude
--      'principal' (matching rbacEngine.ts) and enforce active approver status.
-- ============================================================================

-- 1. Correct composite indexes for high-concurrency RFID & attendance lookups
create index if not exists idx_rfid_attendance_events_card_ts
  on public.rfid_attendance_events (upper(card_uid), event_timestamp desc);

create index if not exists idx_rfid_attendance_events_device_ts
  on public.rfid_attendance_events (device_id, event_timestamp desc);

create index if not exists idx_attendance_student_date_desc
  on public.attendance (student_id, date desc);

-- 2. Notification delivery ledger with truthful status states
create table if not exists public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('in_app', 'whatsapp', 'email', 'push', 'sms')),
  recipient_role text not null,
  student_id uuid references public.students(id) on delete set null,
  title text not null,
  message text not null,
  delivery_status text not null check (
    delivery_status in (
      'simulated',
      'queued',
      'processing',
      'sent',
      'delivered',
      'successful',
      'failed',
      'retrying',
      'awaiting_config'
    )
  ),
  provider_response text not null default '',
  attempts integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.notification_deliveries enable row level security;

drop policy if exists notification_deliveries_admin_read on public.notification_deliveries;
create policy notification_deliveries_admin_read
  on public.notification_deliveries
  for select
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role in ('super_admin', 'admin', 'principal')
        and p.is_active = true
        and lower(coalesce(p.account_status, 'active')) = 'active'
    )
  );

-- 3. Align notification_delivery_attempts.status CHECK constraint with Edge Function statuses
alter table if exists public.notification_delivery_attempts
  drop constraint if exists notification_delivery_attempts_status_check;

alter table if exists public.notification_delivery_attempts
  add constraint notification_delivery_attempts_status_check
  check (
    status in (
      'queued',
      'processing',
      'sent',
      'delivered',
      'successful',
      'failed',
      'retrying',
      'simulated',
      'awaiting_config'
    )
  );

-- 4. Allow verified 'Online Gateway' payment receipts from payment-webhook Edge Function
alter table if exists public.fee_receipts
  drop constraint if exists fee_receipts_payment_source_check;

alter table if exists public.fee_receipts
  add constraint fee_receipts_payment_source_check
  check (payment_source in ('UPI Submission', 'Offline Payment', 'Online Gateway'));

-- 5. Tighten admin helper to require active account status
create or replace function public.is_ris_admin_or_owner()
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
      and p.role in ('admin', 'super_admin')
      and p.is_active = true
      and lower(coalesce(p.account_status, 'active')) = 'active'
  );
$$;

-- 6. Tighten atomic maker-checker financial adjustment RPC to exclude principal
--    and verify approver account is active (matching rbacEngine.ts & Edge Function).
create or replace function public.approve_financial_adjustment_atomic(
  p_adjustment_id text,
  p_decision text,
  p_approver_id text,
  p_approver_name text,
  p_approver_role text,
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_adj public.financial_adjustments%rowtype;
  v_txn public.payment_transactions%rowtype;
  v_already_adjusted numeric(12, 2);
  v_approver_active boolean;
begin
  if p_decision not in ('Approved', 'Rejected') then
    raise exception 'Invalid decision: %', p_decision;
  end if;

  if p_approver_role not in ('super_admin', 'admin', 'accountant') then
    raise exception 'Unauthorized role (%) to approve financial adjustments.', p_approver_role;
  end if;

  select (p.is_active and lower(coalesce(p.account_status, 'active')) = 'active')
    into v_approver_active
  from public.profiles p
  where p.id::text = p_approver_id;

  if coalesce(v_approver_active, false) = false then
    raise exception 'Approver account is inactive or suspended.';
  end if;

  select * into v_adj
  from public.financial_adjustments
  where id = p_adjustment_id
  for update;

  if not found then
    raise exception 'Financial adjustment % not found.', p_adjustment_id;
  end if;

  if v_adj.status <> 'Pending Approval' then
    raise exception 'Adjustment % is already %.', v_adj.adjustment_number, v_adj.status;
  end if;

  if v_adj.requested_by_id = p_approver_id then
    raise exception 'Maker-checker violation: requester cannot approve their own financial adjustment.';
  end if;

  select * into v_txn
  from public.payment_transactions
  where id = v_adj.original_transaction_id;

  if p_decision = 'Approved' and v_adj.adjustment_type in ('Reversal', 'Refund') then
    select coalesce(sum(amount), 0) into v_already_adjusted
    from public.financial_adjustments
    where original_transaction_id = v_adj.original_transaction_id
      and adjustment_type in ('Reversal', 'Refund')
      and status in ('Approved', 'Executed')
      and id <> v_adj.id;

    if (v_already_adjusted + v_adj.amount) > v_txn.amount then
      raise exception 'Adjustment exceeds remaining eligible transaction amount (Original: %, Already Adjusted: %, Requested: %).',
        v_txn.amount, v_already_adjusted, v_adj.amount;
    end if;
  end if;

  update public.financial_adjustments
  set
    status = p_decision,
    approved_by_id = p_approver_id,
    approved_by_name = p_approver_name,
    approved_by_role = p_approver_role,
    approval_notes = coalesce(p_notes, ''),
    approved_at = now()
  where id = p_adjustment_id;

  insert into public.account_audit_logs (
    id, actor_user_id, actor_name, actor_role, action, category,
    entity_type, entity_id, previous_values, updated_values, reason, operation_status
  ) values (
    'aud-' || gen_random_uuid()::text,
    p_approver_id, p_approver_name, p_approver_role,
    'FINANCIAL_ADJUSTMENT_' || upper(p_decision), 'Finance',
    'financial_adjustments', v_adj.id,
    jsonb_build_object('status', v_adj.status, 'amount', v_adj.amount),
    jsonb_build_object('status', p_decision, 'original_txn', v_txn.transaction_number),
    coalesce(p_notes, v_adj.reason), 'Success'
  );

  return jsonb_build_object('ok', true, 'id', p_adjustment_id, 'status', p_decision);
end;
$$;
