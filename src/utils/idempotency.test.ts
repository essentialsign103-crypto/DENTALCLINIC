import { describe, expect, it } from 'vitest';
import { generateIdempotencyKey } from './idempotency';

describe('generateIdempotencyKey', () => {
  it('generates distinct keys with sanitized prefix', () => {
    const first = generateIdempotencyKey('Check-In Form!');
    const second = generateIdempotencyKey('Check-In Form!');

    expect(first).toMatch(/^check-inform_/);
    expect(first).not.toBe(second);
  });

  it('falls back to dsd prefix when scope sanitizes to empty', () => {
    const key = generateIdempotencyKey('***');
    expect(key).toMatch(/^dsd_/);
  });
});
