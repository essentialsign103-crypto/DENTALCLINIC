import { useSyncExternalStore } from 'react';
import type { NetworkStatus } from '@/types/common';

function subscribe(callback: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => undefined;
  }

  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);

  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

function getSnapshot(): NetworkStatus {
  if (typeof navigator === 'undefined') {
    return 'online';
  }
  return navigator.onLine ? 'online' : 'offline';
}

function getServerSnapshot(): NetworkStatus {
  return 'online';
}

/**
 * Tracks browser network connectivity reliably without polling.
 */
export function useOnlineStatus(): {
  status: NetworkStatus;
  isOnline: boolean;
} {
  const status = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return {
    status,
    isOnline: status === 'online',
  };
}
