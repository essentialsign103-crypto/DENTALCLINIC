import { CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import { useRuntimeConfig } from '@/app/providers/RuntimeConfigProvider';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

export function BackendReadinessAlert() {
  const { backendConfigStatus, configWarnings } = useRuntimeConfig();

  if (backendConfigStatus === 'configured') {
    return (
      <Alert>
        <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
        <AlertTitle>
          Phase 3 Step 8 Active — Department Configuration, Schedules &amp; Availability
        </AlertTitle>
        <AlertDescription>
          Branch &amp; department working schedules, employee shifts, clinician
          appointment windows, room availability, exceptions calendar, and
          cross-branch appointment resource reservations are active with
          PostgreSQL RLS. Step 9 (Digital Patient Journey) awaits approval.
        </AlertDescription>
      </Alert>
    );
  }

  if (backendConfigStatus === 'invalid') {
    return (
      <Alert variant="destructive">
        <TriangleAlert className="size-4" aria-hidden="true" />
        <AlertTitle>Environment Configuration Warning</AlertTitle>
        <AlertDescription>
          {configWarnings.join(' ')} Check <code>.env.local</code> against{' '}
          <code>.env.example</code>.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <Alert>
      <Info className="size-4 text-primary" aria-hidden="true" />
      <AlertTitle>Backend Environment Variables Not Set</AlertTitle>
      <AlertDescription>
        Configure <code>VITE_SUPABASE_URL</code> and{' '}
        <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env.local</code> to
        connect to your local or hosted Supabase instance.
      </AlertDescription>
    </Alert>
  );
}
