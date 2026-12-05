export type QueueStatus =
  | 'waiting'
  | 'called'
  | 'recalled'
  | 'arrived'
  | 'in_service'
  | 'completed'
  | 'skipped'
  | 'cancelled'
  | 'transferred';

export type QueuePriority = 'normal' | 'priority' | 'urgent' | 'emergency';

export type QueueHistoryEventType =
  | 'created'
  | 'called'
  | 'recalled'
  | 'arrived'
  | 'in_service'
  | 'completed'
  | 'skipped'
  | 'restored'
  | 'cancelled'
  | 'transferred'
  | 'room_assigned'
  | 'priority_changed';

export type QueueCallResponseStatus =
  | 'pending'
  | 'arrived'
  | 'no_response'
  | 'superseded';

export interface AuthorizedQueueDepartment {
  id: string;
  branchId: string;
  code: string;
  name: string;
  departmentType: string;
  queuePrefix: string;
  isActive: boolean;
}

export interface QueueEntry {
  id: string;
  queueNumber: string;
  queueSequence: number;
  branchId: string;
  visitId: string;
  visitNumber: string;
  visitStatus: string;
  visitSource: 'appointment' | 'walk_in';
  patientId: string;
  patientNumber: string;
  patientFullName: string;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  departmentType: string;
  roomId: string | null;
  roomCode: string | null;
  roomName: string | null;
  queueDate: string;
  priority: QueuePriority;
  priorityWeight: number;
  priorityReason: string | null;
  queueStatus: QueueStatus;
  callCount: number;
  queuedAt: string;
  calledAt: string | null;
  recalledAt: string | null;
  arrivedAt: string | null;
  serviceStartedAt: string | null;
  completedAt: string | null;
  skippedAt: string | null;
  cancelledAt: string | null;
  transferredAt: string | null;
  transferredFromQueueEntryId: string | null;
  transferredToDepartmentId: string | null;
  assignedEmployeeId: string | null;
  assignedEmployeeName: string | null;
  arrivalAcknowledgedByEmployeeId: string | null;
  arrivalAcknowledgedByName: string | null;
  createdByEmployeeId: string | null;
  createdByName: string | null;
  statusReason: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QueueEntryRaw {
  id: string;
  queueNumber: string;
  queueSequence: number;
  branchId: string;
  visitId: string;
  patientId: string;
  departmentId: string;
  roomId: string | null;
  queueDate: string;
  priority: QueuePriority;
  priorityWeight: number;
  priorityReason: string | null;
  queueStatus: QueueStatus;
  callCount: number;
  queuedAt: string;
  calledAt: string | null;
  recalledAt: string | null;
  arrivedAt: string | null;
  serviceStartedAt: string | null;
  completedAt: string | null;
  skippedAt: string | null;
  cancelledAt: string | null;
  transferredAt: string | null;
  transferredFromQueueEntryId: string | null;
  transferredToDepartmentId: string | null;
  assignedEmployeeId: string | null;
  arrivalAcknowledgedByEmployeeId: string | null;
  createdByEmployeeId: string | null;
  statusReason: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QueueStatusHistoryEntry {
  id: string;
  queueEntryId: string;
  branchId: string;
  departmentId: string;
  eventType: QueueHistoryEventType;
  previousStatus: QueueStatus | null;
  newStatus: QueueStatus;
  previousPriority: QueuePriority | null;
  newPriority: QueuePriority | null;
  previousRoomId: string | null;
  newRoomId: string | null;
  reason: string | null;
  notes: string | null;
  changedByEmployeeId: string | null;
  changedAt: string;
}

export interface QueueCallLogEntry {
  id: string;
  queueEntryId: string;
  branchId: string;
  departmentId: string;
  roomId: string | null;
  callNumber: number;
  callType: 'initial_call' | 'recall';
  calledByEmployeeId: string | null;
  calledAt: string;
  responseStatus: QueueCallResponseStatus;
  respondedAt: string | null;
  notes: string | null;
}

export interface QueueDisplayItem {
  queueNumber: string;
  queueStatus: QueueStatus;
  priority: QueuePriority;
  roomCode: string | null;
  roomName: string | null;
  calledAt: string | null;
  recalledAt: string | null;
  callCount: number;
  updatedAt: string;
}

export interface PublicQueueDisplayBoard {
  branchId: string;
  branchCode: string;
  branchName: string;
  branchTimezone: string;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  queueDate: string;
  items: QueueDisplayItem[];
  refreshedAt: string;
  realtimeTopic?: string;
}

export interface IssuedQueueDisplayToken {
  tokenId: string;
  branchId: string;
  branchCode: string;
  departmentId: string;
  departmentCode: string;
  label: string;
  channelKey: string;
  expiresAt: string;
  rawToken: string;
}

export interface QueueDisplayTokenMetadata {
  id: string;
  branchId: string;
  departmentId: string;
  label: string;
  isActive: boolean;
  expiresAt: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface CreateQueueEntryInput {
  branchId: string;
  visitId: string;
  departmentId: string;
  priority?: QueuePriority;
  roomId?: string | null;
  notes?: string;
  priorityReason?: string;
  idempotencyKey?: string;
}

export interface TransferQueueEntryInput {
  queueEntryId: string;
  targetDepartmentId: string;
  targetRoomId?: string | null;
  reason?: string;
  notes?: string;
  priority?: QueuePriority;
}

export interface TransferQueueEntryResult {
  previousEntry: QueueEntryRaw;
  newEntry: QueueEntryRaw;
}

export interface ChangeQueuePriorityInput {
  queueEntryId: string;
  newPriority: QueuePriority;
  reason: string;
  notes?: string;
}
