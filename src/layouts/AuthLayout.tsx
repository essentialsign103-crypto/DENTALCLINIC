import { LockKeyhole } from 'lucide-react';
import { Outlet } from 'react-router-dom';
import { useRuntimeConfig } from '@/app/providers/RuntimeConfigProvider';
import { ConnectionStatusBadge } from '@/components/shared/ConnectionStatusBadge';
import { Badge } from '@/components/ui/badge';
import { formatEnvironmentLabel } from '@/utils/format';

export function AuthLayout() {
  const runtimeConfig = useRuntimeConfig();

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground shadow-xs">
              DSD
            </div>
            <div>
              <p className="text-sm font-semibold leading-tight text-foreground">
                {runtimeConfig.appName}
              </p>
              <p className="text-xs text-muted-foreground">
                Staff Authentication Portal
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">
              {formatEnvironmentLabel(runtimeConfig.appEnv)}
            </Badge>
            <ConnectionStatusBadge />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6">
        <div className="w-full max-w-md space-y-4">
          <Outlet />

          <div className="flex items-center justify-center gap-2 text-center text-xs text-muted-foreground">
            <LockKeyhole className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              Authorized clinic employees only. Sign-in events are audited.
            </span>
          </div>
        </div>
      </main>

      <footer className="border-t border-border bg-card/60">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 text-xs text-muted-foreground sm:px-6">
          <span>{runtimeConfig.appName}</span>
          <span>Fictional test accounts only in non-production</span>
        </div>
      </footer>
    </div>
  );
}
