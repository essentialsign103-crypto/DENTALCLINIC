import { createContext, useContext, type ReactNode } from 'react';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import type { NetworkStatus } from '@/types/common';

interface NetworkStatusContextValue {
  status: NetworkStatus;
  isOnline: boolean;
}

const NetworkStatusContext = createContext<NetworkStatusContextValue>({
  status: 'online',
  isOnline: true,
});

export function NetworkStatusProvider({ children }: { children: ReactNode }) {
  const value = useOnlineStatus();

  return (
    <NetworkStatusContext.Provider value={value}>
      {children}
    </NetworkStatusContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useNetworkStatus(): NetworkStatusContextValue {
  return useContext(NetworkStatusContext);
}
