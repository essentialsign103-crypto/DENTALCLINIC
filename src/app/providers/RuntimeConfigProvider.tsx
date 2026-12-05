import { createContext, useContext, type ReactNode } from 'react';
import { publicRuntimeConfig } from '@/services/env';
import type { PublicRuntimeConfig } from '@/types/foundation';

const RuntimeConfigContext =
  createContext<PublicRuntimeConfig>(publicRuntimeConfig);

interface RuntimeConfigProviderProps {
  children: ReactNode;
  config?: PublicRuntimeConfig;
}

export function RuntimeConfigProvider({
  children,
  config = publicRuntimeConfig,
}: RuntimeConfigProviderProps) {
  return (
    <RuntimeConfigContext.Provider value={config}>
      {children}
    </RuntimeConfigContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useRuntimeConfig(): PublicRuntimeConfig {
  return useContext(RuntimeConfigContext);
}
