import type { DepartmentTypeValue } from '@/services/supabase/client';
import type { QueuePriorityValue } from '@/types/queue';

export type JourneyStatusValue =
  | 'active'
  | 'awaiting_department'
  | 'in_department'
  | 'returning'
  | 'completed'
  | 'cancelled';

export type OrderTypeValue =
  | 'triage'
  | 'consultation'
  | 'investigation'
  | 'treatment'
  | 'pharmacy'
  | 'cashier'
  | 'return_referral'
  | 'other';

export type DepartmentOrderStatusValue =
  | 'created'
  | 'sent'
  | 'received'
  | 'acknowledged'
  | 'patient_waiting'
  | 'patient_arrived'
  | 'in_service'
  | 'completed'
  | 'returned_to_requesting_department'
  | 'rejected'
  | 'cancelled'
  | 'on_hold';

export interface WorkflowTransitionItem {
  transitionId: string;
  workflowDefinitionId: string;
  workflowName: string;
  fromDepartmentType: DepartmentTypeValue;
  toDepartmentType: DepartmentTypeValue;
  transitionLabel: string;
  defaultOrderType: OrderTypeValue;
  requiresClinicalReason: boolean;
  isReturnTransition: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface PatientJourneySummary {
  journeyId: string;
  visitId: string;
  visitNumber: string;
  visitStatus: string;
  patientId: string;
  patientNumber: string;
  patientName: string;
  journeyStatus: JourneyStatusValue;
  priority: QueuePriorityValue;
  priorityReason: string | null;
  currentDepartmentId: string | null;
  currentDepartmentName: string | null;
  currentDepartmentType: DepartmentTypeValue | null;
  currentRoomId: string | null;
  currentRoomName: string | null;
  currentQueueNumber: string | null;
  currentQueueStatus: string | null;
  openOrdersCount: number;
  completedOrdersCount: number;
  startedAt: string;
  completedAt: string | null;
}

export interface PatientJourneyDetail {
  id: string;
  branchId: string;
  patientId: string;
  visitId: string;
  workflowDefinitionId: string | null;
  journeyStatus: JourneyStatusValue;
  priority: QueuePriorityValue;
  priorityReason: string | null;
  priorityChangedAt: string | null;
  currentDepartmentId: string | null;
  currentRoomId: string | null;
  currentQueueEntryId: string | null;
  currentOrderId: string | null;
  startedAt: string;
  completedAt: string | null;
  completionNotes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
}

export interface JourneyEventItem {
  id: string;
  journeyId: string;
  branchId: string;
  visitId: string;
  departmentId: string | null;
  roomId: string | null;
  orderId: string | null;
  queueEntryId: string | null;
  eventType: string;
  summary: string;
  metadata: Record<string, unknown>;
  occurredAt: string;
}

export interface DepartmentOrderItem {
  orderId: string;
  orderNumber: string;
  visitId: string;
  visitNumber: string;
  journeyId: string;
  patientId: string;
  patientNumber: string;
  patientName: string;
  originDepartmentId: string;
  originDepartmentName: string;
  originRoomId: string | null;
  originRoomName: string | null;
  destinationDepartmentId: string;
  destinationDepartmentName: string;
  destinationDepartmentType: DepartmentTypeValue;
  destinationRoomId: string | null;
  destinationRoomName: string | null;
  orderingEmployeeId: string;
  orderingEmployeeName: string;
  queueEntryId: string | null;
  queueNumber: string | null;
  queueStatus: string | null;
  parentOrderId: string | null;
  isReturnReferral: boolean;
  orderType: OrderTypeValue;
  requestedService: string;
  clinicalReason: string;
  instructions: string | null;
  priority: QueuePriorityValue;
  priorityReason: string | null;
  orderStatus: DepartmentOrderStatusValue;
  completionNotes: string | null;
  clinicalResponseSummary: string | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  createdAt: string;
  sentAt: string | null;
  acknowledgedAt: string | null;
  patientArrivedAt: string | null;
  serviceStartedAt: string | null;
  completedAt: string | null;
}

export interface OrderEventItem {
  id: string;
  orderId: string;
  previousStatus: string | null;
  newStatus: string;
  eventType: string;
  reason: string | null;
  notes: string | null;
  occurredAt: string;
}

export interface TriageAssessmentItem {
  id: string;
  branchId: string;
  patientId: string;
  visitId: string;
  journeyId: string;
  orderId: string | null;
  triageDepartmentId: string;
  chiefComplaint: string;
  painScore: number | null;
  temperatureC: number | null;
  systolicBp: number | null;
  diastolicBp: number | null;
  pulseBpm: number | null;
  allergyAlert: boolean;
  allergySummary: string | null;
  triageUrgency: QueuePriorityValue;
  assessmentNotes: string | null;
  recordedAt: string;
}

export interface CreateDepartmentOrderInput {
  branchId: string;
  visitId: string;
  originDepartmentId: string;
  destinationDepartmentId: string;
  orderType: OrderTypeValue;
  requestedService: string;
  clinicalReason: string;
  originRoomId?: string | null;
  destinationRoomId?: string | null;
  assignedEmployeeId?: string | null;
  instructions?: string;
  priority?: QueuePriorityValue;
  priorityReason?: string;
  sendImmediately?: boolean;
  enqueueDestination?: boolean;
  parentOrderId?: string | null;
  isReturnReferral?: boolean;
  returnToDepartmentId?: string | null;
  returnToRoomId?: string | null;
  allowDuplicate?: boolean;
  idempotencyKey?: string;
}

export interface TransitionDepartmentOrderInput {
  orderId: string;
  targetStatus: Exclude<DepartmentOrderStatusValue, 'created'>;
  roomId?: string | null;
  reason?: string;
  completionNotes?: string;
  clinicalResponseSummary?: string;
  createReturnReferral?: boolean;
  returnService?: string;
  returnClinicalReason?: string;
}

export interface RecordTriageAssessmentInput {
  branchId: string;
  visitId: string;
  triageDepartmentId: string;
  chiefComplaint: string;
  painScore?: number | null;
  temperatureC?: number | null;
  systolicBp?: number | null;
  diastolicBp?: number | null;
  pulseBpm?: number | null;
  allergyAlert?: boolean;
  allergySummary?: string;
  triageUrgency?: QueuePriorityValue;
  assessmentNotes?: string;
  orderId?: string | null;
}

export interface UpsertWorkflowTransitionInput {
  branchId: string;
  fromDepartmentType: DepartmentTypeValue;
  toDepartmentType: DepartmentTypeValue;
  transitionLabel: string;
  defaultOrderType: OrderTypeValue;
  requiresClinicalReason?: boolean;
  isReturnTransition?: boolean;
  isActive?: boolean;
  sortOrder?: number;
}
