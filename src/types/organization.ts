import type { RoomReservationMode } from './scheduling';
import type {
  DepartmentTypeValue,
  RoomTypeValue,
} from '@/services/supabase/client';

export type DepartmentType = DepartmentTypeValue;
export type RoomType = RoomTypeValue;

export interface Organization {
  id: string;
  code: string;
  name: string;
  legalName: string | null;
  phone: string | null;
  email: string | null;
  addressLine: string | null;
  timezone: string;
  requireExplicitSchedule?: boolean;
  defaultSlotIntervalMinutes?: number;
  isActive: boolean;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface Branch {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  city: string | null;
  region: string | null;
  addressLine: string | null;
  phone: string | null;
  email: string | null;
  timezone: string;
  requireExplicitSchedule?: boolean;
  defaultSlotIntervalMinutes?: number;
  isActive: boolean;
  isPlaceholderContact: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Department {
  id: string;
  branchId: string;
  code: string;
  name: string;
  departmentType: DepartmentType;
  queuePrefix?: string | null;
  requireExplicitSchedule?: boolean;
  roomReservationMode?: RoomReservationMode;
  defaultSlotIntervalMinutes?: number;
  defaultAppointmentDurationMinutes?: number;
  bufferMinutes?: number;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Room {
  id: string;
  branchId: string;
  departmentId: string;
  roomCode: string;
  name: string;
  roomType: RoomType;
  floorLabel: string | null;
  isActive: boolean;
  isAvailable: boolean;
  isReservable?: boolean;
  requireExplicitSchedule?: boolean;
  availabilityNotes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateOrganizationInput {
  organizationId: string;
  name?: string;
  legalName?: string | null;
  phone?: string | null;
  email?: string | null;
  addressLine?: string | null;
  timezone?: string;
}

export interface CreateBranchInput {
  organizationId: string;
  code: string;
  name: string;
  city?: string;
  region?: string;
  addressLine?: string;
  phone?: string;
  email?: string;
  timezone?: string;
}

export interface UpdateBranchInput {
  branchId: string;
  name?: string;
  city?: string | null;
  region?: string | null;
  addressLine?: string | null;
  phone?: string | null;
  email?: string | null;
  timezone?: string;
  isActive?: boolean;
}

export interface CreateDepartmentInput {
  branchId: string;
  code: string;
  name: string;
  departmentType: DepartmentType;
  description?: string;
}

export interface UpdateDepartmentInput {
  departmentId: string;
  name?: string;
  departmentType?: DepartmentType;
  description?: string | null;
  isActive?: boolean;
}

export interface CreateRoomInput {
  branchId: string;
  departmentId: string;
  roomCode: string;
  name: string;
  roomType: RoomType;
  floorLabel?: string;
}

export interface UpdateRoomInput {
  roomId: string;
  name?: string;
  roomType?: RoomType;
  floorLabel?: string | null;
  isActive?: boolean;
  isAvailable?: boolean;
}
