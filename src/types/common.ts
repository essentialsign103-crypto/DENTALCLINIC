export type AppEnvironment = 'development' | 'staging' | 'production';

export type NetworkStatus = 'online' | 'offline';

export type AsyncLoadStatus = 'idle' | 'loading' | 'success' | 'error';

export interface AppError {
  code: string;
  message: string;
  retryable: boolean;
  correlationId?: string;
}

export interface IdempotencyMetadata {
  idempotencyKey: string;
  createdAt: string;
}
