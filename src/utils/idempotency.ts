/**
 * Generates a unique idempotency key for mutation safety against retries and
 * duplicate submissions under unreliable network conditions.
 */
export function generateIdempotencyKey(scope = 'dsd'): string {
  const sanitizedScope = scope
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 24);
  const prefix = sanitizedScope || 'dsd';

  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }

  const timestamp = Date.now().toString(36);
  const randomSuffix = Math.random().toString(36).slice(2, 12);
  return `${prefix}_${timestamp}_${randomSuffix}`;
}
