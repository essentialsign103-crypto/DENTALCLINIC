import type {
  DayOfWeek,
  ExceptionApprovalStatus,
  ExceptionScopeType,
  ExceptionType,
  RoomReservationMode,
  WorkingPeriodInput,
} from '@/types/scheduling';

export const DAY_OF_WEEK_OPTIONS: Array<{ value: DayOfWeek; label: string; short: string }> = [
  { value: 1, label: 'Monday', short: 'Mon' },
  { value: 2, label: 'Tuesday', short: 'Tue' },
  { value: 3, label: 'Wednesday', short: 'Wed' },
  { value: 4, label: 'Thursday', short: 'Thu' },
  { value: 5, label: 'Friday', short: 'Fri' },
  { value: 6, label: 'Saturday', short: 'Sat' },
  { value: 0, label: 'Sunday', short: 'Sun' },
];

export const ROOM_RESERVATION_MODE_LABELS: Record<RoomReservationMode, string> = {
  optional: 'Optional (Clinician-only or manual room selection)',
  auto_assign: 'Auto-Assign Available Room (when free)',
  required: 'Room Reservation Required (Fail if none free)',
};

export const EXCEPTION_SCOPE_LABELS: Record<ExceptionScopeType, string> = {
  branch: 'Branch-Wide',
  department: 'Department',
  employee: 'Employee Shift',
  clinician: 'Clinician Availability',
  room: 'Room / Equipment',
};

export const EXCEPTION_TYPE_LABELS: Record<ExceptionType, string> = {
  holiday: 'Public Holiday',
  branch_closure: 'Branch Closure',
  department_closure: 'Department Closure',
  special_hours: 'Special Operating Hours',
  employee_leave: 'Employee Leave',
  clinician_unavailable: 'Clinician Unavailable',
  room_maintenance: 'Room Maintenance',
  room_cleaning: 'Room Cleaning Block',
  equipment_unavailable: 'Equipment Unavailable',
  room_closure: 'Room Temporary Closure',
};

export const EXCEPTION_APPROVAL_LABELS: Record<ExceptionApprovalStatus, string> = {
  pending: 'Pending Approval',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export const COMMON_CLINIC_TIMEZONES = [
  'Africa/Addis_Ababa',
  'Africa/Nairobi',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'UTC',
  'Europe/London',
  'America/New_York',
  'Asia/Dubai',
];

export function formatShortTime(timeStr: string | null): string {
  if (!timeStr) return 'Closed';
  return timeStr.slice(0, 5);
}

export function normalizePeriodRowsToInputs(
  rows: Array<{
    dayOfWeek: DayOfWeek;
    periodType: 'working' | 'break';
    isClosedDay: boolean;
    startTime: string | null;
    endTime: string | null;
    effectiveFrom: string;
    effectiveTo: string | null;
    shiftLabel?: string | null;
    notes: string | null;
  }>,
): WorkingPeriodInput[] {
  return rows.map((row) => ({
    dayOfWeek: row.dayOfWeek,
    periodType: row.periodType,
    isClosedDay: row.isClosedDay,
    startTime: row.startTime ? row.startTime.slice(0, 5) : null,
    endTime: row.endTime ? row.endTime.slice(0, 5) : null,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    shiftLabel: row.shiftLabel ?? null,
    notes: row.notes ?? null,
  }));
}
