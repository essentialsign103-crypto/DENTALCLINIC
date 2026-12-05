export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type SchedulePeriodType = 'working' | 'break';

export type RoomReservationMode = 'optional' | 'auto_assign' | 'required';

export type ExceptionScopeType =
  | 'branch'
  | 'department'
  | 'employee'
  | 'clinician'
  | 'room';

export type ExceptionType =
  | 'holiday'
  | 'branch_closure'
  | 'department_closure'
  | 'special_hours'
  | 'employee_leave'
  | 'clinician_unavailable'
  | 'room_maintenance'
  | 'room_cleaning'
  | 'equipment_unavailable'
  | 'room_closure';

export type ExceptionApprovalStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export interface WorkingPeriodInput {
  dayOfWeek: DayOfWeek;
  periodType: SchedulePeriodType;
  isClosedDay: boolean;
  startTime: string | null;
  endTime: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  shiftLabel?: string | null;
  notes?: string | null;
}

export interface BranchWorkingHour {
  id: string;
  branchId: string;
  dayOfWeek: DayOfWeek;
  periodType: SchedulePeriodType;
  isClosedDay: boolean;
  startTime: string | null;
  endTime: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentWorkingHour {
  id: string;
  branchId: string;
  departmentId: string;
  dayOfWeek: DayOfWeek;
  periodType: SchedulePeriodType;
  isClosedDay: boolean;
  startTime: string | null;
  endTime: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeWorkingHour {
  id: string;
  employeeId: string;
  branchId: string;
  departmentId: string | null;
  dayOfWeek: DayOfWeek;
  periodType: SchedulePeriodType;
  isClosedDay: boolean;
  startTime: string | null;
  endTime: string | null;
  shiftLabel: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  scheduleStatus: 'active' | 'suspended';
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ClinicianAvailabilityHour {
  id: string;
  clinicianProfileId: string;
  dayOfWeek: DayOfWeek;
  periodType: SchedulePeriodType;
  isClosedDay: boolean;
  startTime: string | null;
  endTime: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ClinicianAvailabilityProfile {
  id: string;
  employeeId: string;
  branchId: string;
  departmentId: string;
  acceptsAppointments: boolean;
  requireExplicitSchedule: boolean;
  slotIntervalMinutes: number;
  defaultDurationMinutes: number;
  bufferMinutes: number;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RoomWorkingHour {
  id: string;
  branchId: string;
  departmentId: string;
  roomId: string;
  dayOfWeek: DayOfWeek;
  periodType: SchedulePeriodType;
  isClosedDay: boolean;
  startTime: string | null;
  endTime: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleException {
  id: string;
  scopeType: ExceptionScopeType;
  exceptionType: ExceptionType;
  branchId: string;
  departmentId: string | null;
  employeeId: string | null;
  employeeName?: string | null;
  roomId: string | null;
  roomName?: string | null;
  isFullDay: boolean;
  startDate: string;
  endDate: string;
  startAt: string;
  endAt: string;
  specialOpenTime: string | null;
  specialCloseTime: string | null;
  isOpenOverride: boolean;
  title: string;
  publicLabel: string;
  privateReason: string | null;
  approvalStatus: ExceptionApprovalStatus;
  isActive: boolean;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SchedulableClinician {
  employeeId: string;
  fullName: string;
  jobTitle: string | null;
  roleCodes: string[];
  assignedDepartmentIds: string[];
  acceptsAppointments: boolean;
  requireExplicitSchedule: boolean;
  slotIntervalMinutes: number;
  defaultDurationMinutes: number;
  bufferMinutes: number;
}

export interface AppointmentSlotOption {
  slotStartTime: string;
  slotEndTime: string;
  startAt: string;
  endAt: string;
  isAvailable: boolean;
  blockerCode: string | null;
  blockerReason: string | null;
  suggestedRoomId: string | null;
  suggestedRoomName: string | null;
  slotIntervalMinutes: number;
  durationMinutes: number;
  bufferMinutes: number;
  branchTimezone: string;
}

export interface AppointmentResourceReservation {
  id: string;
  appointmentId: string;
  branchId: string;
  resourceType: 'patient' | 'clinician' | 'room';
  resourceId: string;
  reservedStartAt: string;
  reservedEndAt: string;
  reservationStatus: 'active' | 'released' | 'completed';
  releasedAt: string | null;
  releasedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SchedulingConfigurationStatus {
  globalStrictEnabled: boolean;
  branchConfigured: boolean;
  branchHoursCount: number;
  departmentConfigured: boolean | null;
  departmentHoursCount: number;
  roomReservationMode: RoomReservationMode | null;
  reservableConfiguredRoomsCount: number;
  clinicianConfigured: boolean | null;
  clinicianHoursCount: number;
  roomConfigured: boolean | null;
  roomHoursCount: number;
}

export interface UpsertBranchScheduleSettingsInput {
  branchId: string;
  timezone?: string;
  requireExplicitSchedule?: boolean;
  defaultSlotIntervalMinutes?: number;
}

export interface UpsertDepartmentScheduleSettingsInput {
  departmentId: string;
  roomReservationMode?: RoomReservationMode;
  requireExplicitSchedule?: boolean;
  slotIntervalMinutes?: number;
  defaultDurationMinutes?: number;
  bufferMinutes?: number;
}

export interface SetEmployeeWorkingHoursInput {
  employeeId: string;
  branchId: string;
  departmentId?: string | null;
  periods: WorkingPeriodInput[];
}

export interface UpsertClinicianAvailabilityProfileInput {
  employeeId: string;
  branchId: string;
  departmentId: string;
  acceptsAppointments: boolean;
  requireExplicitSchedule: boolean;
  slotIntervalMinutes: number;
  defaultDurationMinutes: number;
  bufferMinutes: number;
  periods: WorkingPeriodInput[];
  notes?: string;
}

export interface UpsertRoomScheduleSettingsInput {
  roomId: string;
  isAvailable?: boolean;
  isReservable?: boolean;
  requireExplicitSchedule?: boolean;
  availabilityNotes?: string | null;
  periods?: WorkingPeriodInput[];
}

export interface CreateScheduleExceptionInput {
  branchId: string;
  scopeType: ExceptionScopeType;
  exceptionType: ExceptionType;
  startDate: string;
  endDate?: string;
  isFullDay: boolean;
  startTime?: string | null;
  endTime?: string | null;
  departmentId?: string | null;
  employeeId?: string | null;
  roomId?: string | null;
  title: string;
  publicLabel?: string;
  privateReason?: string;
  autoApprove?: boolean;
}

export interface ReviewScheduleExceptionInput {
  exceptionId: string;
  decision: 'approved' | 'rejected' | 'cancelled';
  reviewNotes?: string;
}
