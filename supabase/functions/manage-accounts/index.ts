import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowList = (Deno.env.get('ALLOWED_ORIGINS') ?? Deno.env.get('SITE_URL') ?? Deno.env.get('APP_URL') ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const allowedOrigin = allowList.includes(origin) ? origin : allowList[0] ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
  }
  return headers;
}

const ROLE_CAN_CREATE: Record<string, string[]> = {
  super_admin: ['super_admin', 'admin', 'principal', 'accountant', 'teacher', 'student', 'parent', 'librarian', 'employee'],
  admin: ['principal', 'accountant', 'teacher', 'student', 'parent', 'librarian', 'employee'],
  principal: ['teacher', 'student', 'parent', 'librarian', 'employee'],
  teacher: ['student'],
};

const ROLE_CAN_RESET: Record<string, string[]> = {
  super_admin: ['super_admin', 'admin', 'principal', 'accountant', 'teacher', 'student', 'parent', 'librarian', 'employee'],
  admin: ['principal', 'accountant', 'teacher', 'student', 'parent', 'librarian', 'employee'],
  principal: ['teacher', 'student', 'parent', 'librarian', 'employee'],
};

function makeJson(req: Request) {
  const cors = getCorsHeaders(req);
  return (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
}

function auditRow(params: {
  actorId: string;
  actorEmail: string;
  actorName: string;
  actorRole: string;
  action: string;
  category?: string;
  entityType: string;
  entityId: string;
  updatedValues?: Record<string, unknown>;
  reason: string;
  operationStatus: 'Success' | 'Denied' | 'Failed';
}) {
  return {
    id: `aud-${crypto.randomUUID()}`,
    actor_user_id: params.actorId,
    actor_email: params.actorEmail,
    actor_name: params.actorName,
    actor_role: params.actorRole,
    action: params.action,
    category: params.category ?? 'Account Management',
    entity_type: params.entityType,
    entity_id: params.entityId,
    updated_values: params.updatedValues ?? null,
    reason: params.reason,
    operation_status: params.operationStatus,
  };
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  const json = makeJson(req);

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!supabaseUrl || !serviceKey || !anonKey) {
    return json(500, { error: 'Server environment variables are not fully configured.' });
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return json(401, { error: 'Missing bearer authentication token.' });
  }

  // Verify caller JWT with anon client
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: callerAuth, error: authErr } = await userClient.auth.getUser();
  if (authErr || !callerAuth.user) {
    return json(401, { error: 'Invalid or expired authentication token.' });
  }

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });
  const { data: callerProfile, error: profErr } = await adminClient
    .from('profiles')
    .select('id, role, full_name, email, is_active, account_status')
    .eq('id', callerAuth.user.id)
    .single();

  if (profErr || !callerProfile) {
    return json(403, { error: 'Caller profile not found.' });
  }
  const callerStatus = String(callerProfile.account_status ?? 'active').toLowerCase();
  if (!callerProfile.is_active || callerStatus !== 'active') {
    return json(403, { error: 'Caller account is not active.' });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'Invalid JSON request payload.' });
  }

  const action = String(body.action ?? '');

  if (action === 'initiate_password_reset') {
    const targetEmail = String(body.target_email ?? '').trim().toLowerCase();
    const targetRole = String(body.target_role ?? '').trim();
    const allowed = ROLE_CAN_RESET[callerProfile.role] ?? [];
    if (!allowed.includes(targetRole)) {
      await adminClient.from('account_audit_logs').insert(
        auditRow({
          actorId: callerProfile.id,
          actorEmail: callerProfile.email,
          actorName: callerProfile.full_name,
          actorRole: callerProfile.role,
          action: 'PASSWORD_RESET_DENIED',
          entityType: 'auth_user',
          entityId: targetEmail,
          reason: `Role ${callerProfile.role} cannot reset ${targetRole}`,
          operationStatus: 'Denied',
        })
      );
      return json(403, { error: `Role "${callerProfile.role}" is not permitted to reset "${targetRole}" accounts.` });
    }
    if (!targetEmail || !targetEmail.includes('@')) {
      return json(400, { error: 'A valid target email is required.' });
    }

    const { error: resetErr } = await adminClient.auth.resetPasswordForEmail(targetEmail);
    if (resetErr) {
      return json(400, { error: resetErr.message });
    }

    await adminClient.from('account_audit_logs').insert(
      auditRow({
        actorId: callerProfile.id,
        actorEmail: callerProfile.email,
        actorName: callerProfile.full_name,
        actorRole: callerProfile.role,
        action: 'INITIATE_PASSWORD_RESET',
        entityType: 'auth_user',
        entityId: targetEmail,
        updatedValues: { target_role: targetRole },
        reason: 'Password reset link dispatched via Supabase Auth.',
        operationStatus: 'Success',
      })
    );

    return json(200, { ok: true, message: 'Secure password reset link dispatched.' });
  }

  if (action === 'create_account') {
    const targetRole = String(body.role ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const fullName = String(body.full_name ?? '').trim();
    const sectionId = body.section_id ? String(body.section_id).trim() : null;
    const subjectId = body.subject_id ? String(body.subject_id).trim() : null;
    const phone = String(body.phone ?? '').trim();
    const identifier = String(body.identifier ?? '').trim();
    const dateOfBirth = String(body.date_of_birth ?? '').trim();

    const allowedRoles = ROLE_CAN_CREATE[callerProfile.role] ?? [];
    if (!allowedRoles.includes(targetRole)) {
      await adminClient.from('account_audit_logs').insert(
        auditRow({
          actorId: callerProfile.id,
          actorEmail: callerProfile.email,
          actorName: callerProfile.full_name,
          actorRole: callerProfile.role,
          action: 'CREATE_ACCOUNT_DENIED',
          entityType: 'profile',
          entityId: email,
          reason: `Role ${callerProfile.role} attempted to create ${targetRole}`,
          operationStatus: 'Denied',
        })
      );
      return json(403, { error: `Role "${callerProfile.role}" cannot create "${targetRole}" accounts.` });
    }

    if (!email || !email.includes('@') || !fullName) {
      return json(400, { error: 'Valid email and full_name are required.' });
    }

    // Pre-validate role-specific required fields BEFORE inviting Auth user
    let sectionRow: { id: string; class_id: string } | null = null;
    if (targetRole === 'student') {
      if (!sectionId) {
        return json(400, { error: 'section_id is required when creating a student account.' });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
        return json(400, { error: 'date_of_birth (YYYY-MM-DD) is required when creating a student account.' });
      }
      const { data: sec } = await adminClient
        .from('sections')
        .select('id, class_id')
        .eq('id', sectionId)
        .maybeSingle();
      if (!sec) {
        return json(400, { error: `Section "${sectionId}" not found.` });
      }
      sectionRow = sec;
    }

    if (targetRole === 'parent' && !phone) {
      return json(400, { error: 'phone is required when creating a parent account.' });
    }

    // Teacher scoping check: must be assigned to the target section
    if (callerProfile.role === 'teacher') {
      if (!sectionId) {
        return json(400, { error: 'section_id is required when a teacher creates a student account.' });
      }
      const { data: tch } = await adminClient
        .from('teachers')
        .select('id')
        .eq('user_id', callerProfile.id)
        .maybeSingle();
      if (!tch) {
        return json(403, { error: 'Teacher profile not linked to caller.' });
      }
      const { data: asg } = await adminClient
        .from('teacher_assignments')
        .select('id')
        .eq('teacher_id', tch.id)
        .eq('section_id', sectionId)
        .limit(1);
      if (!asg || asg.length === 0) {
        return json(403, { error: 'Teachers can only create students in their assigned sections.' });
      }
    }

    // Invite user via Supabase Auth (never stores or logs plaintext passwords)
    const { data: invited, error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName, role: targetRole, must_change_password: true },
    });
    if (inviteErr || !invited.user) {
      return json(400, { error: inviteErr?.message ?? 'Unable to invite user account.' });
    }

    const newUserId = invited.user.id;
    const { error: profileUpsertErr } = await adminClient.from('profiles').upsert({
      id: newUserId,
      email,
      full_name: fullName,
      role: targetRole,
      is_active: true,
      account_status: 'invited',
      must_change_password: true,
      created_by_id: callerProfile.id,
      created_by_name: callerProfile.full_name,
      created_by_role: callerProfile.role,
    });

    if (profileUpsertErr) {
      await adminClient.auth.admin.deleteUser(newUserId);
      return json(500, { error: `Profile creation failed and auth invite rolled back: ${profileUpsertErr.message}` });
    }

    // Create and verify linked role record so resolveAuthenticatedPortalUser() always succeeds
    const rollbackProvisioning = async (reason: string) => {
      await adminClient.from('profiles').delete().eq('id', newUserId);
      await adminClient.auth.admin.deleteUser(newUserId);
      await adminClient.from('account_audit_logs').insert(
        auditRow({
          actorId: callerProfile.id,
          actorEmail: callerProfile.email,
          actorName: callerProfile.full_name,
          actorRole: callerProfile.role,
          action: 'CREATE_ACCOUNT_ROLLED_BACK',
          entityType: targetRole,
          entityId: newUserId,
          reason,
          operationStatus: 'Failed',
        })
      );
    };

    let linkedEntityId: string | null = null;
    if (targetRole === 'student' && sectionRow) {
      const { data: stuRow, error: stuErr } = await adminClient
        .from('students')
        .insert({
          user_id: newUserId,
          admission_number: identifier || `RIS-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`,
          full_name: fullName,
          date_of_birth: dateOfBirth,
          class_id: sectionRow.class_id,
          section_id: sectionRow.id,
          email,
          phone,
          is_active: true,
          account_status: 'active',
          created_by_name: callerProfile.full_name,
          created_by_role: callerProfile.role,
        })
        .select('id')
        .single();
      if (stuErr || !stuRow) {
        await rollbackProvisioning(`Student row failed: ${stuErr?.message ?? 'unknown'}`);
        return json(500, { error: `Student provisioning failed and account rolled back: ${stuErr?.message}` });
      }
      linkedEntityId = stuRow.id;
    } else if (targetRole === 'teacher') {
      const { data: tchRow, error: tchErr } = await adminClient
        .from('teachers')
        .insert({
          user_id: newUserId,
          employee_id: identifier || `TCH-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`,
          full_name: fullName,
          email,
          phone,
          designation: String(body.designation ?? 'Teacher'),
          department: String(body.department ?? 'Academics'),
          is_active: true,
          account_status: 'invited',
          created_by_name: callerProfile.full_name,
          created_by_role: callerProfile.role,
        })
        .select('id')
        .single();
      if (tchErr || !tchRow) {
        await rollbackProvisioning(`Teacher row failed: ${tchErr?.message ?? 'unknown'}`);
        return json(500, { error: `Teacher provisioning failed and account rolled back: ${tchErr?.message}` });
      }
      linkedEntityId = tchRow.id;
      if (sectionId && subjectId) {
        const { data: sec } = await adminClient
          .from('sections')
          .select('id, class_id')
          .eq('id', sectionId)
          .maybeSingle();
        if (!sec) {
          await adminClient.from('teachers').delete().eq('id', tchRow.id);
          await rollbackProvisioning(`Section ${sectionId} not found for teacher assignment.`);
          return json(400, { error: `Section "${sectionId}" not found.` });
        }
        const { error: asgErr } = await adminClient.from('teacher_assignments').insert({
          teacher_id: tchRow.id,
          class_id: sec.class_id,
          section_id: sec.id,
          subject_id: subjectId,
        });
        if (asgErr) {
          await adminClient.from('teachers').delete().eq('id', tchRow.id);
          await rollbackProvisioning(`Teacher assignment failed: ${asgErr.message}`);
          return json(500, { error: `Teacher section assignment failed and rolled back: ${asgErr.message}` });
        }
      }
    } else if (targetRole === 'parent') {
      const childIds = Array.isArray(body.child_student_ids) ? body.child_student_ids.map(String) : [];
      const { data: parRow, error: parErr } = await adminClient
        .from('parents')
        .insert({
          user_id: newUserId,
          full_name: fullName,
          email,
          phone,
          is_active: true,
        })
        .select('id')
        .single();
      if (parErr || !parRow) {
        await rollbackProvisioning(`Parent row failed: ${parErr?.message ?? 'unknown'}`);
        return json(500, { error: `Parent provisioning failed and account rolled back: ${parErr?.message}` });
      }
      linkedEntityId = parRow.id;
      if (childIds.length > 0) {
        const links = childIds.map((student_id) => ({
          parent_id: parRow.id,
          student_id,
          relationship: String(body.relationship ?? 'Parent'),
        }));
        const { error: linkErr } = await adminClient.from('student_parents').insert(links);
        if (linkErr) {
          await adminClient.from('parents').delete().eq('id', parRow.id);
          await rollbackProvisioning(`Parent-child linking failed: ${linkErr.message}`);
          return json(500, { error: `Parent-child link failed and rolled back: ${linkErr.message}` });
        }
      }
    } else if (['employee', 'librarian', 'accountant', 'principal'].includes(targetRole)) {
      const deptId = String(body.department_id ?? '').trim();
      let resolvedDeptId = deptId;
      if (!resolvedDeptId) {
        const { data: firstDept } = await adminClient
          .from('departments')
          .select('id')
          .limit(1)
          .maybeSingle();
        if (!firstDept?.id) {
          await rollbackProvisioning('No department record exists for employee provisioning.');
          return json(400, { error: 'department_id is required when creating staff accounts.' });
        }
        resolvedDeptId = firstDept.id;
      }

      const empPk = `emp-${crypto.randomUUID()}`;
      const { data: empRow, error: empErr } = await adminClient
        .from('employees')
        .insert({
          id: empPk,
          user_id: newUserId,
          employee_code: identifier || `EMP-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`,
          full_name: fullName,
          email,
          phone,
          department_id: resolvedDeptId,
          designation: String(body.designation ?? (targetRole === 'librarian' ? 'Librarian' : targetRole === 'accountant' ? 'Accountant' : targetRole === 'principal' ? 'Principal' : 'Staff')),
          is_active: true,
          account_status: 'Pending Activation',
          created_by_id: callerProfile.id,
          created_by_name: callerProfile.full_name,
          created_by_role: callerProfile.role,
        })
        .select('id')
        .single();
      if (empErr || !empRow) {
        await rollbackProvisioning(`Employee row failed: ${empErr?.message ?? 'unknown'}`);
        return json(500, { error: `Employee provisioning failed and account rolled back: ${empErr?.message}` });
      }
      linkedEntityId = empRow.id;
    }

    await adminClient.from('account_audit_logs').insert(
      auditRow({
        actorId: callerProfile.id,
        actorEmail: callerProfile.email,
        actorName: callerProfile.full_name,
        actorRole: callerProfile.role,
        action: 'CREATE_ACCOUNT_INVITE',
        entityType: targetRole,
        entityId: newUserId,
        updatedValues: { email, full_name: fullName, role: targetRole, identifier, linked_entity_id: linkedEntityId },
        reason: 'Invited account with verified linked school record and mandatory password change on first sign-in.',
        operationStatus: 'Success',
      })
    );

    return json(201, {
      ok: true,
      user_id: newUserId,
      linked_entity_id: linkedEntityId,
      email,
      role: targetRole,
      account_status: 'invited',
    });
  }

  return json(400, { error: `Unsupported action: ${action}` });
});
