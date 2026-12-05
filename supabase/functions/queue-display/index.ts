import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface DisplayRequestBody {
  branchCode?: string;
  departmentCode?: string;
  token?: string;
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
      { error: 'Queue display service configuration is incomplete.' },
      500,
    );
  }

  let body: DisplayRequestBody;
  try {
    body = (await req.json()) as DisplayRequestBody;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request payload.' }, 400);
  }

  const branchCode = (body.branchCode ?? '').trim().toUpperCase();
  const departmentCode = (body.departmentCode ?? '').trim().toUpperCase();
  const token = (body.token ?? '').trim();

  if (!branchCode || !departmentCode || token.length < 16) {
    return jsonResponse(
      {
        error:
          'Branch code, department code, and a valid waiting-room display token are required.',
      },
      401,
    );
  }

  const clientFingerprintHash = await computeClientFingerprintHash(req);
  const anonClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data, error } = await anonClient.rpc('get_public_queue_display', {
    p_branch_code: branchCode,
    p_department_code: departmentCode,
    p_raw_token: token,
    p_client_fingerprint_hash: clientFingerprintHash,
  });

  if (error || !data) {
    const msg = error?.message || 'Unable to authenticate waiting-room display.';
    const status = msg.toLowerCase().includes('too many')
      ? 429
      : error?.code === 'P0002'
        ? 404
        : 401;
    return jsonResponse({ error: msg }, status);
  }

  return jsonResponse({ display: data }, 200);
});
