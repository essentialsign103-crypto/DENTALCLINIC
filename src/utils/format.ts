import type { AppEnvironment } from '@/types/common';

export function formatEnvironmentLabel(env: AppEnvironment): string {
  switch (env) {
    case 'development':
      return 'Development (Fictional Data Only)';
    case 'staging':
      return 'Staging (Acceptance Testing)';
    case 'production':
      return 'Production';
  }
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString();
}

export function formatElapsedSince(
  fromIso: string | null | undefined,
  nowMs: number,
): string {
  if (!fromIso) return '—';
  const parsed = Date.parse(fromIso);
  if (Number.isNaN(parsed)) return '—';
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 60) return '<1m';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

/**
 * Returns the current calendar date (`YYYY-MM-DD`) evaluated in the supplied
 * IANA timezone (e.g. `Africa/Addis_Ababa`), avoiding UTC midnight drift.
 */
export function getTodayInTimezone(
  timeZone = 'Africa/Addis_Ababa',
  referenceDate: Date = new Date(),
): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'Africa/Addis_Ababa',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(referenceDate);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(referenceDate);
  }
}
