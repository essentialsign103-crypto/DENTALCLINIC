import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface CreateEmployeeRequest {
  email?: string;
  password?: string;
  fullName?: string;
  employeeCode?: string;
  phone?: string;
  jobTitle?: string;
  primaryBranchId?: string | null;
  branchIds?: string[];
  roleAssignments?: Array<{
    roleId: string;
    branchId: string | null;
  }>;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

function validatePassword(password: string): string | null {
  if (password.length < 10 || password.length > 128) {
    return 'Password must be 10-128 characters.';
  }
  if (
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/[0-9]/.test(password) ||
    !/[^a-zA-Z0-9]/.test(password)
  ) {
    return 'Password must include lowercase, uppercase, digit, and special character.';
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(
      { error: 'Edge Function environment variables are incomplete.' },
      500,
    );
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Authentication token required.' }, 401);
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const {
    data: { user: caller },
    error: callerError,
  } = await callerClient.auth.getUser();

  if (callerError || !caller) {
    return jsonResponse({ error: 'Invalid or expired caller session.' }, 401);
  }

  const { data: hasCreatePerm, error: permError } = await callerClient.rpc(
    'has_permission',
    {
      p_permission_code: 'employees.create',
      p_branch_id: null,
    },
  );

  if (permError || !hasCreatePerm) {
    return jsonResponse(
      {
        error:
          'Insufficient privileges: employees.create permission is required.',
      },
      403,
    );
  }

  const { data: isCentralAdmin } = await callerClient.rpc('is_central_admin');

  let payload: CreateEmployeeRequest;
  try {
    payload = (await req.json()) as CreateEmployeeRequest;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const email = (payload.email ?? '').trim().toLowerCase();
  const password = payload.password ?? '';
  const fullName = (payload.fullName ?? '').trim();
  const employeeCode = (payload.employeeCode ?? '').trim().toUpperCase();
  const phone = (payload.phone ?? '').trim();
  const jobTitle = (payload.jobTitle ?? '').trim();
  const primaryBranchId = payload.primaryBranchId || null;
  const branchIds = Array.isArray(payload.branchIds) ? payload.branchIds : [];
  const roleAssignments = Array.isArray(payload.roleAssignments)
    ? payload.roleAssignments
    : [];

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ error: 'A valid work email is required.' }, 400);
  }

  const passwordIssue = validatePassword(password);
  if (passwordIssue) {
    return jsonResponse({ error: passwordIssue }, 400);
  }

  if (fullName.length < 2) {
    return jsonResponse(
      { error: 'Full name must be at least 2 characters.' },
      400,
    );
  }

  if (!/^[A-Z0-9_-]{3,32}$/.test(employeeCode)) {
    return jsonResponse(
      {
        error:
          'Employee code must be 3-32 uppercase alphanumeric, hyphen, or underscore characters.',
      },
      400,
    );
  }

  // Enforce global/cross-branch limits before calling Admin Auth API
  if (!isCentralAdmin) {
    for (const roleItem of roleAssignments) {
      if (!roleItem.branchId) {
        return jsonResponse(
          { error: 'Only Central Super Administrator can assign global roles.' },
          403,
        );
      }
      const { data: canAssign } = await callerClient.rpc('has_permission', {
        p_permission_code: 'roles.assign',
        p_branch_id: roleItem.branchId,
      });
      if (!canAssign) {
        return jsonResponse(
          { error: 'Insufficient privileges to assign roles for that branch.' },
          403,
        );
      }
    }
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: createdAuth, error: createAuthError } =
    await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

  if (createAuthError || !createdAuth.user) {
    const message = createAuthError?.message ?? 'Failed to create auth user.';
    const status = message.toLowerCase().includes('already') ? 409 : 400;
    return jsonResponse({ error: message }, status);
  }

  const newUserId = createdAuth.user.id;
  const normalizedAssignments = roleAssignments.map((item) => ({
    role_id: item.roleId,
    branch_id: item.branchId ?? null,
  }));

  const { data: employee, error: provisionError } = await adminClient.rpc(
    'provision_employee_profile',
    {
      p_user_id: newUserId,
      p_employee_code: employeeCode,
      p_full_name: fullName,
      p_email: email,
      p_phone: phone || null,
      p_job_title: jobTitle || null,
      p_primary_branch_id: primaryBranchId,
      p_branch_ids: branchIds,
      p_role_assignments: normalizedAssignments,
      p_actor_override: caller.id,
    },
  );

  if (provisionError || !employee) {
    // Roll back orphan auth user if PostgreSQL provisioning fails
    await adminClient.auth.admin.deleteUser(newUserId);
    return jsonResponse(
      {
        error:
          provisionError?.message ??
          'Failed to provision employee profile in PostgreSQL.',
      },
      400,
    );
  }

  return jsonResponse({ employee }, 201);
});
