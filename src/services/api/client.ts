import type { AppError } from '@/types/common';
import type { PublicRuntimeConfig } from '@/types/foundation';
import { publicRuntimeConfig } from '@/services/env';

export class ServiceError extends Error implements AppError {
  readonly code: string;
  readonly retryable: boolean;
  readonly correlationId?: string;

  constructor({ code, message, retryable, correlationId }: AppError) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
    this.retryable = retryable;
    this.correlationId = correlationId;
  }
}

export function assertBackendConfigured(
  config: PublicRuntimeConfig = publicRuntimeConfig,
): void {
  if (config.backendConfigStatus !== 'configured') {
    throw new ServiceError({
      code: 'BACKEND_NOT_CONFIGURED',
      message:
        'Backend connection is not configured yet. Complete Phase 1 Step 2 (Authentication & Database) and supply .env.local public variables.',
      retryable: false,
    });
  }
}

export function normalizeServiceError(error: unknown): AppError {
  if (error instanceof ServiceError) {
    return {
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      correlationId: error.correlationId,
    };
  }

  if (error instanceof Error) {
    return {
      code: 'UNEXPECTED_ERROR',
      message: error.message || 'An unexpected application error occurred.',
      retryable: false,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message: 'An unknown error occurred.',
    retryable: false,
  };
}
