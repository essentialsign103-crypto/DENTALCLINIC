import type { MinimalVisitStatus, MinimalVisitType } from './patient';
import type { QueuePriority, QueueStatus } from './queue';

export type AppointmentStatus =
  | 'scheduled'
  | 'confirmed'
  | 'rescheduled'
  | 'cancelled'
  | 'no_show'
  | 'checked_in'
  | 'completed';

export type BookingSource =
  | 'reception'
  | 'phone'
  | 'online_followup'
  | 'walk_in_converted'
  | 'referral';

export type ReceptionVisitStatus = MinimalVisitStatus;

export interface AppointmentProviderOption {
  employeeId: string;
  fullName: string;
  jobTitle: string | null;
  roleCodes: string[];
}

export interface Appointment {
  id: string;
  appointmentNumber: string;
  patientId: string;
  branchId: string;
  branchRegistrationId: string;
  departmentId: string;
  providerEmployeeId: string | null;
  roomId?: string | null;
  scheduledDate: string;
  scheduledStartTime: string;
  durationMinutes: number;
  branchTimezone: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
  effectiveEndAt?: string | null;
  appointmentStatus: AppointmentStatus;
  bookingSource: BookingSource;
  reason: string;
  notes: string | null;
  rescheduleCount: number;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  noShowAt: string | null;
  checkedInAt: string | null;
  completedAt: string | null;
  visitId: string | null;
  createdByEmployeeId: string | null;
  createdAt: string;
  updatedAt: string;
  // Optional enriched fields resolved from authorized branch relations
  patientName?: string;
  patientNumber?: string;
  patientPhone?: string;
  registrationNumber?: string;
  departmentName?: string;
}

export interface AppointmentStatusHistoryEntry {
  id: string;
  appointmentId: string;
  branchId: string;
  previousStatus: AppointmentStatus | null;
  newStatus: AppointmentStatus;
  previousStartAt: string | null;
  newStartAt: string | null;
  reason: string | null;
  notes: string | null;
  changedByEmployeeId: string | null;
  changedAt: string;
}

export interface ReceptionVisit {
  id: string;
  visitNumber: string;
  patientId: string;
  branchId: string;
  branchRegistrationId: string;
  registrationRequestId: string | null;
  appointmentId: string | null;
  departmentId: string | null;
  visitType: MinimalVisitType;
  visitSource: 'appointment' | 'walk_in';
  visitStatus: ReceptionVisitStatus;
  visitDate: string | null;
  registeredAt: string;
  checkedInAt: string | null;
  checkedInByEmployeeId: string | null;
  chiefReason: string | null;
  notes: string | null;
  cancellationReason: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  // Optional enriched labels from RLS-protected joins
  patientName?: string;
  patientNumber?: string;
  patientPhone?: string;
  registrationNumber?: string;
  departmentName?: string;
}

export interface ReceptionBranchSummary {
  branchId: string;
  branchCode: string;
  branchName: string;
  branchTimezone: string;
  targetDate: string;
  expectedAppointmentsCount: number;
  confirmedAppointmentsCount: number;
  cancelledAppointmentsCount: number;
  noShowAppointmentsCount: number;
  checkedInVisitsCount: number;
  awaitingNextStepCount: number;
  walkInVisitsCount: number;
  pendingOnlineRequestsCount: number;
}

export interface CheckInPatientResult {
  visitId: string;
  visitNumber: string;
  patientId: string;
  branchId: string;
  branchRegistrationId: string;
  appointmentId: string | null;
  departmentId: string | null;
  visitSource: 'appointment' | 'walk_in';
  visitStatus: ReceptionVisitStatus;
  visitDate: string;
  checkedInAt: string;
  queueEntryId?: string | null;
  queueNumber?: string | null;
  queuePriority?: QueuePriority | null;
  queueStatus?: QueueStatus | null;
  idempotentReplay: boolean;
}

export interface CreateAppointmentInput {
  branchId: string;
  patientId: string;
  departmentId: string;
  scheduledDate: string;
  scheduledStartTime: string;
  durationMinutes: number;
  providerEmployeeId?: string | null;
  roomId?: string | null;
  reason: string;
  notes?: string;
  bookingSource?: BookingSource;
  overrideUnconfiguredSchedule?: boolean;
  overrideReason?: string;
}

export interface RescheduleAppointmentInput {
  appointmentId: string;
  newDate: string;
  newStartTime: string;
  durationMinutes?: number;
  newDepartmentId?: string | null;
  newProviderEmployeeId?: string | null;
  newRoomId?: string | null;
  clearRoom?: boolean;
  reason: string;
  notes?: string;
  overrideUnconfiguredSchedule?: boolean;
  overrideReason?: string;
}

export interface UpdateAppointmentStatusInput {
  appointmentId: string;
  newStatus: 'confirmed' | 'no_show' | 'cancelled' | 'completed';
  reason?: string;
  notes?: string;
}

export interface CheckInPatientInput {
  branchId: string;
  patientId: string;
  branchRegistrationId?: string | null;
  appointmentId?: string | null;
  departmentId?: string | null;
  chiefReason?: string;
  notes?: string;
  initialVisitStatus?: 'checked_in' | 'awaiting_next_step';
  visitType?: MinimalVisitType;
  allowRepeatSameDayVisit?: boolean;
  repeatVisitReason?: string;
  idempotencyKey?: string;
  createQueueEntry?: boolean;
  queuePriority?: QueuePriority;
}

export interface UpdateVisitReceptionStatusInput {
  visitId: string;
  newStatus: 'checked_in' | 'awaiting_next_step' | 'closed' | 'cancelled';
  reason?: string;
  notes?: string;
}
