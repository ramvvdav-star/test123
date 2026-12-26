# Royal International School ERP — Supabase Upgrade Patches

These copy-ready patches fix the exact critical defects discovered during the audit of
`https://github.com/nakshit4-coder/school-erp-`.

## 1. Fix `supabase/functions/manage-accounts/index.ts`

1. Add `'super_admin'` to `ROLE_CAN_CREATE.super_admin` and `ROLE_CAN_RESET.super_admin` so backend Edge Functions match `src/services/rbacEngine.ts`.
2. Make account creation transactional: create the linked `students`, `teachers`, `parents`, or `employees` row (plus `teacher_assignments` or `parent_students` links), verify the row exists, and call `adminClient.auth.admin.deleteUser(newUserId)` + delete profile on ANY failure so no orphan auth accounts can ever be left behind.

```sql
-- Recommended PostgreSQL helper function (SECURITY DEFINER) for atomic RFID + attendance processing
create or replace function public.process_rfid_tap_atomic(
  p_event_id text,
  p_device_id text,
  p_card_uid text,
  p_event_ts timestamptz,
  p_direction text default 'IN',
  p_late_cutoff time default '08:15',
  p_cooldown_seconds integer default 180
) returns jsonb language plpgsql security definer as $$
declare
  v_card record;
  v_student record;
  v_att_status text;
  v_recent_exists boolean;
begin
  -- Idempotency check on unique event_id
  if exists (select 1 from public.rfid_events where id = p_event_id) then
    return jsonb_build_object('status', 'duplicate_suppressed', 'reason', 'event_id already processed');
  end if;

  select * into v_card from public.rfid_cards
   where upper(card_uid) = upper(p_card_uid) and status = 'Active' limit 1;
  if not found then
    insert into public.rfid_events(id, device_id, card_uid, event_timestamp, direction, verified, status)
    values (p_event_id, p_device_id, upper(p_card_uid), p_event_ts, p_direction, false, 'unknown_card');
    return jsonb_build_object('status', 'unknown_card');
  end if;

  select exists(
    select 1 from public.rfid_events
     where upper(card_uid) = upper(p_card_uid)
       and status = 'accepted'
       and abs(extract(epoch from (event_timestamp - p_event_ts))) < p_cooldown_seconds
  ) into v_recent_exists;

  if v_recent_exists then
    return jsonb_build_object('status', 'duplicate_suppressed', 'reason', 'within cooldown window');
  end if;

  select * into v_student from public.students where id = v_card.student_id and is_active = true;
  v_att_status := case when (p_event_ts::time) > p_late_cutoff then 'Late' else 'Present' end;

  insert into public.attendance(student_id, class_id, section_id, date, status, source)
  values (v_student.id, v_student.class_id, v_student.section_id, p_event_ts::date, v_att_status, 'rfid')
  on conflict (student_id, date) do update
    set status = excluded.status, source = 'rfid';

  insert into public.rfid_events(id, device_id, card_uid, event_timestamp, direction, verified, status)
  values (p_event_id, p_device_id, upper(p_card_uid), p_event_ts, p_direction, true, 'accepted');

  insert into public.notification_queue(channel, student_id, event_type, status)
  values ('whatsapp', v_student.id, case when v_att_status = 'Late' then 'late_arrival' else 'entry' end, 'queued');

  return jsonb_build_object('status', 'accepted', 'student_id', v_student.id, 'attendance_status', v_att_status);
end;
$$;
```
