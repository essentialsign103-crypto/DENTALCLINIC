import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface SubmitActionBody {
  action: 'submit';
  branchId?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  dateOfBirth?: string | null;
  sex?: string;
  phone?: string;
  alternativePhone?: string;
  email?: string;
  city?: string;
  subcity?: string;
  addressLine?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelation?: string;
  preferredVisitNotes?: string;
  idempotencyKey?: string;
}

interface StatusActionBody {
  action: 'status';
  referenceNumber?: string;
  lookupCode?: string;
}

type PublicRegistrationBody = SubmitActionBody | StatusActionBody;

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

async function computeClientFingerprintHash(req: Request): Promise<string> {
  const ip =
    req.headers.get('cf-connecting-ip') ??
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'local-dev';
  const userAgent = req.headers.get('user-agent') ?? 'unknown';
  const raw = `${ip}|${userAgent.slice(0, 120)}`;
  const encoded = new TextEncoder().encode(raw);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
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

  if (!supabaseUrl || !anonKey) {
    return jsonResponse(
      { error: 'Public registration runtime environment is incomplete.' },
      500,
    );
  }

  let body: PublicRegistrationBody;
  try {
    body = (await req.json()) as PublicRegistrationBody;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
  }

  const clientFingerprintHash = await computeClientFingerprintHash(req);
  const publicClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  if (body.action === 'status') {
    const referenceNumber = (body.referenceNumber ?? '').trim().toUpperCase();
    const lookupCode = (body.lookupCode ?? '').trim().toUpperCase();

    if (!referenceNumber || lookupCode.length < 6) {
      return jsonResponse(
        {
          error:
            'Both registration reference number and verification code are required.',
        },
        400,
      );
    }

    const { data, error } = await publicClient.rpc(
      'get_public_registration_request_status',
      {
        p_reference_number: referenceNumber,
        p_lookup_code: lookupCode,
        p_client_fingerprint_hash: clientFingerprintHash,
      },
    );

    if (error) {
      const msg = error.message || 'Unable to verify registration status.';
      const status = msg.toLowerCase().includes('too many')
        ? 429
        : error.code === 'P0002'
          ? 404
          : 400;
      return jsonResponse({ error: msg }, status);
    }

    return jsonResponse({ statusResult: data }, 200);
  }

  if (body.action === 'submit') {
    const branchId = (body.branchId ?? '').trim();
    const firstName = (body.firstName ?? '').trim();
    const lastName = (body.lastName ?? '').trim();
    const phone = (body.phone ?? '').trim();

    if (!branchId || !firstName || !lastName || phone.replace(/\D/g, '').length < 6) {
      return jsonResponse(
        {
          error:
            'Selected branch, first name, last name, and a valid phone number are required.',
        },
        400,
      );
    }

    const { data, error } = await publicClient.rpc(
      'submit_online_registration_request',
      {
        p_branch_id: branchId,
        p_first_name: firstName,
        p_last_name: lastName,
        p_phone: phone,
        p_middle_name: body.middleName?.trim() || null,
        p_date_of_birth: body.dateOfBirth || null,
        p_sex: body.sex || 'unknown',
        p_alternative_phone: body.alternativePhone?.trim() || null,
        p_email: body.email?.trim() || null,
        p_city: body.city?.trim() || null,
        p_subcity: body.subcity?.trim() || null,
        p_address_line: body.addressLine?.trim() || null,
        p_emergency_contact_name: body.emergencyContactName?.trim() || null,
        p_emergency_contact_phone: body.emergencyContactPhone?.trim() || null,
        p_emergency_contact_relation:
          body.emergencyContactRelation?.trim() || null,
        p_preferred_visit_notes: body.preferredVisitNotes?.trim() || null,
        p_idempotency_key: body.idempotencyKey?.trim() || null,
        p_client_fingerprint_hash: clientFingerprintHash,
      },
    );

    if (error || !data) {
      const msg = error?.message || 'Unable to submit registration request.';
      const status = msg.toLowerCase().includes('too many')
        ? 429
        : error?.code === 'P0002'
          ? 404
          : 400;
      return jsonResponse({ error: msg }, status);
    }

    const payload = data as Record<string, unknown>;
    const statusCode = payload.idempotentReplay ? 200 : 201;
    return jsonResponse({ submission: payload }, statusCode);
  }

  return jsonResponse({ error: 'Unsupported public registration action.' }, 400);
});
