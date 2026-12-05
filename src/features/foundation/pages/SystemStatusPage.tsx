import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useNetworkStatus } from '@/app/providers/NetworkStatusProvider';
import { useRuntimeConfig } from '@/app/providers/RuntimeConfigProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { getSupabaseClient } from '@/services/supabase/client';
import { formatEnvironmentLabel } from '@/utils/format';
import { BackendReadinessAlert } from '../components/BackendReadinessAlert';

interface BackendHealthResult {
  status: 'healthy' | 'error' | 'unconfigured';
  latencyMs: number | null;
  publicSettingsCount: number | null;
  authSessionActive: boolean;
  errorMessage: string | null;
  checkedAt: string;
}

async function checkLocalSupabaseHealth(): Promise<BackendHealthResult> {
  const client = getSupabaseClient();
  const checkedAt = new Date().toISOString();
  if (!client) {
    return {
      status: 'unconfigured',
      latencyMs: null,
      publicSettingsCount: null,
      authSessionActive: false,
      errorMessage: 'Supabase client is not configured.',
      checkedAt,
    };
  }

  const start = performance.now();
  try {
    const [settingsRes, sessionRes] = await Promise.all([
      client
        .from('system_settings')
        .select('key', { count: 'exact', head: true })
        .eq('is_public', true),
      client.auth.getSession(),
    ]);
    const latencyMs = Math.round(performance.now() - start);

    if (settingsRes.error) {
      return {
        status: 'error',
        latencyMs,
        publicSettingsCount: null,
        authSessionActive: Boolean(sessionRes.data.session),
        errorMessage: settingsRes.error.message,
        checkedAt,
      };
    }

    return {
      status: 'healthy',
      latencyMs,
      publicSettingsCount: settingsRes.count ?? 0,
      authSessionActive: Boolean(sessionRes.data.session),
      errorMessage: null,
      checkedAt,
    };
  } catch (err) {
    return {
      status: 'error',
      latencyMs: Math.round(performance.now() - start),
      publicSettingsCount: null,
      authSessionActive: false,
      errorMessage:
        err instanceof Error ? err.message : 'Unable to reach Supabase backend.',
      checkedAt,
    };
  }
}

export function SystemStatusPage() {
  const runtimeConfig = useRuntimeConfig();
  const { status: networkStatus } = useNetworkStatus();
  const queryClient = useQueryClient();

  const healthQuery = useQuery({
    queryKey: ['system', 'backend-health'],
    queryFn: checkLocalSupabaseHealth,
    retry: false,
  });

  const cachedQueryCount = queryClient.getQueryCache().getAll().length;
  const health = healthQuery.data;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Runtime Diagnostics
        </h1>
        <p className="text-sm text-muted-foreground">
          Live verification of local/hosted Supabase PostgreSQL connectivity,
          authentication session state, and validated public environment
          configuration.
        </p>
      </div>

      <BackendReadinessAlert />

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Public Environment Configuration</CardTitle>
            <CardDescription>
              Validated via Zod without exposing keys or secrets
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Application Name</span>
              <span className="font-medium text-foreground">
                {runtimeConfig.appName}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Runtime Mode</span>
              <Badge variant="secondary">
                {formatEnvironmentLabel(runtimeConfig.appEnv)}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Backend Config</span>
              <Badge
                variant={
                  runtimeConfig.backendConfigStatus === 'invalid'
                    ? 'destructive'
                    : 'outline'
                }
              >
                {runtimeConfig.backendConfigStatus}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Supabase URL Set</span>
              <span className="font-mono text-xs">
                {runtimeConfig.supabaseUrl ? 'Configured' : 'Not set'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Public Key Present</span>
              <span className="font-mono text-xs">
                {runtimeConfig.hasSupabaseAnonKey ? 'Yes (hidden)' : 'No'}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle>Live Supabase &amp; PostgreSQL Health</CardTitle>
              <CardDescription>
                Real query against PostgreSQL <code>system_settings</code> and
                Auth session verification
              </CardDescription>
            </div>
            <Button
              size="xs"
              variant="outline"
              disabled={healthQuery.isFetching}
              onClick={() => void healthQuery.refetch()}
            >
              <RefreshCw
                className={`mr-1 size-3 ${healthQuery.isFetching ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Re-check
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Database Probe</span>
              <Badge
                variant={
                  health?.status === 'healthy'
                    ? 'default'
                    : health?.status === 'error'
                      ? 'destructive'
                      : 'outline'
                }
              >
                {healthQuery.isLoading
                  ? 'Checking...'
                  : health?.status === 'healthy'
                    ? `Connected (${health.latencyMs} ms)`
                    : health?.status === 'error'
                      ? 'Connection Failed'
                      : 'Not Configured'}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Supabase Auth</span>
              <span className="font-mono text-xs">
                {health?.authSessionActive ? 'Active Session' : 'No Session'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Browser Network</span>
              <Badge
                variant={
                  networkStatus === 'online' ? 'secondary' : 'destructive'
                }
              >
                {networkStatus}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">
                Active Query Cache Entries
              </span>
              <span className="font-mono text-xs">{cachedQueryCount}</span>
            </div>
            {health?.errorMessage ? (
              <p className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">
                {health.errorMessage}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
