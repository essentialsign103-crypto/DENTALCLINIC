import { Wifi, WifiOff } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useNetworkStatus } from '@/app/providers/NetworkStatusProvider';

export function ConnectionStatusBadge() {
  const { isOnline } = useNetworkStatus();

  return (
    <Badge
      variant={isOnline ? 'secondary' : 'destructive'}
      aria-live="polite"
      className="gap-1.5 px-2.5 py-1"
    >
      {isOnline ? (
        <>
          <Wifi className="size-3.5 text-emerald-700" aria-hidden="true" />
          <span>Network Online</span>
        </>
      ) : (
        <>
          <WifiOff className="size-3.5" aria-hidden="true" />
          <span>Offline Mode</span>
        </>
      )}
    </Badge>
  );
}
