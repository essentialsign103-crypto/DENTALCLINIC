import { ServiceError } from '@/services/api/client';
import {
  requireSupabaseClient,
  type Database,
} from '@/services/supabase/client';
import type {
  Branch,
  CreateBranchInput,
  CreateDepartmentInput,
  CreateRoomInput,
  Department,
  Organization,
  Room,
  UpdateBranchInput,
  UpdateDepartmentInput,
  UpdateOrganizationInput,
  UpdateRoomInput,
} from '@/types/organization';

type OrgRow = Database['public']['Tables']['organizations']['Row'];
type BranchRow = Database['public']['Tables']['branches']['Row'];
type DepartmentRow = Database['public']['Tables']['departments']['Row'];
type RoomRow = Database['public']['Tables']['rooms']['Row'];

export interface OrganizationService {
  fetchOrganizations(): Promise<Organization[]>;
  updateOrganization?(input: UpdateOrganizationInput): Promise<Organization>;
  fetchBranches(): Promise<Branch[]>;
  fetchBranchById(branchId: string): Promise<Branch | null>;
  fetchDepartmentsByBranch(branchId: string): Promise<Department[]>;
  fetchRoomsByBranch(branchId: string): Promise<Room[]>;
  createBranch(input: CreateBranchInput): Promise<Branch>;
  updateBranch(input: UpdateBranchInput): Promise<Branch>;
  createDepartment(input: CreateDepartmentInput): Promise<Department>;
  updateDepartment(input: UpdateDepartmentInput): Promise<Department>;
  createRoom(input: CreateRoomInput): Promise<Room>;
  updateRoom(input: UpdateRoomInput): Promise<Room>;
}

function mapOrganization(row: OrgRow): Organization {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    legalName: row.legal_name,
    phone: row.phone,
    email: row.email,
    addressLine: row.address_line,
    timezone: row.timezone,
    isActive: row.is_active,
    metadata: row.metadata,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapBranch(row: BranchRow): Branch {
  return {
    id: row.id,
    organizationId: row.organization_id,
    code: row.code,
    name: row.name,
    city: row.city,
    region: row.region,
    addressLine: row.address_line,
    phone: row.phone,
    email: row.email,
    timezone: row.timezone,
    requireExplicitSchedule: row.require_explicit_schedule,
    defaultSlotIntervalMinutes: row.default_slot_interval_minutes,
    isActive: row.is_active,
    isPlaceholderContact: row.is_placeholder_contact,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDepartment(row: DepartmentRow): Department {
  return {
    id: row.id,
    branchId: row.branch_id,
    code: row.code,
    name: row.name,
    departmentType: row.department_type,
    queuePrefix: row.queue_prefix,
    requireExplicitSchedule: row.require_explicit_schedule,
    roomReservationMode: row.room_reservation_mode,
    defaultSlotIntervalMinutes: row.default_slot_interval_minutes,
    defaultAppointmentDurationMinutes: row.default_appointment_duration_minutes,
    bufferMinutes: row.buffer_minutes,
    description: row.description,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRoom(row: RoomRow): Room {
  return {
    id: row.id,
    branchId: row.branch_id,
    departmentId: row.department_id,
    roomCode: row.room_code,
    name: row.name,
    roomType: row.room_type,
    floorLabel: row.floor_label,
    isActive: row.is_active,
    isAvailable: row.is_available,
    isReservable: row.is_reservable,
    requireExplicitSchedule: row.require_explicit_schedule,
    availabilityNotes: row.availability_notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPostgrestError(
  error: { code?: string; message?: string },
  fallbackMessage: string,
): ServiceError {
  if (error.code === '23505') {
    return new ServiceError({
      code: 'DUPLICATE_RECORD',
      message:
        'A record with that code or name already exists in the selected scope.',
      retryable: false,
    });
  }

  if (error.code === '23503') {
    return new ServiceError({
      code: 'INVALID_REFERENCE',
      message: 'The referenced organization, branch, or department is invalid.',
      retryable: false,
    });
  }

  if (error.code === '42501') {
    return new ServiceError({
      code: 'FORBIDDEN',
      message:
        error.message ||
        'Central Administrator authorization is required for this action.',
      retryable: false,
    });
  }

  return new ServiceError({
    code: error.code || 'ORGANIZATION_SERVICE_ERROR',
    message: error.message || fallbackMessage,
    retryable: true,
  });
}

export const supabaseOrganizationService: OrganizationService = {
  async fetchOrganizations() {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('organizations')
      .select('*')
      .order('name', { ascending: true });

    if (error) {
      throw mapPostgrestError(error, 'Unable to load organizations.');
    }
    return (data ?? []).map(mapOrganization);
  },

  async updateOrganization(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('update_organization', {
      p_organization_id: input.organizationId,
      p_name: input.name ?? null,
      p_legal_name: input.legalName ?? null,
      p_phone: input.phone ?? null,
      p_email: input.email ?? null,
      p_address_line: input.addressLine ?? null,
      p_timezone: input.timezone ?? null,
    });

    if (error || !data) {
      throw mapPostgrestError(error ?? {}, 'Failed to update organization.');
    }
    return mapOrganization(data);
  },

  async fetchBranches() {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('branches')
      .select('*')
      .order('code', { ascending: true });

    if (error) {
      throw mapPostgrestError(error, 'Unable to load branches.');
    }
    return (data ?? []).map(mapBranch);
  },

  async fetchBranchById(branchId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('branches')
      .select('*')
      .eq('id', branchId)
      .maybeSingle();

    if (error) {
      throw mapPostgrestError(error, 'Unable to load branch details.');
    }
    return data ? mapBranch(data) : null;
  },

  async fetchDepartmentsByBranch(branchId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('departments')
      .select('*')
      .eq('branch_id', branchId)
      .order('name', { ascending: true });

    if (error) {
      throw mapPostgrestError(error, 'Unable to load departments.');
    }
    return (data ?? []).map(mapDepartment);
  },

  async fetchRoomsByBranch(branchId) {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('rooms')
      .select('*')
      .eq('branch_id', branchId)
      .order('room_code', { ascending: true });

    if (error) {
      throw mapPostgrestError(error, 'Unable to load rooms.');
    }
    return (data ?? []).map(mapRoom);
  },

  async createBranch(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('create_branch', {
      p_organization_id: input.organizationId,
      p_code: input.code,
      p_name: input.name,
      p_city: input.city ?? null,
      p_region: input.region ?? null,
      p_address_line: input.addressLine ?? null,
      p_phone: input.phone ?? null,
      p_email: input.email ?? null,
      p_timezone: input.timezone ?? 'Africa/Addis_Ababa',
    });

    if (error || !data) {
      throw mapPostgrestError(error ?? {}, 'Failed to create branch.');
    }
    return mapBranch(data);
  },

  async updateBranch(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('update_branch', {
      p_branch_id: input.branchId,
      p_name: input.name ?? null,
      p_city: input.city ?? null,
      p_region: input.region ?? null,
      p_address_line: input.addressLine ?? null,
      p_phone: input.phone ?? null,
      p_email: input.email ?? null,
      p_timezone: input.timezone ?? null,
      p_is_active: input.isActive ?? null,
    });

    if (error || !data) {
      throw mapPostgrestError(error ?? {}, 'Failed to update branch.');
    }
    return mapBranch(data);
  },

  async createDepartment(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('create_department', {
      p_branch_id: input.branchId,
      p_code: input.code,
      p_name: input.name,
      p_department_type: input.departmentType,
      p_description: input.description ?? null,
    });

    if (error || !data) {
      throw mapPostgrestError(error ?? {}, 'Failed to create department.');
    }
    return mapDepartment(data);
  },

  async updateDepartment(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('update_department', {
      p_department_id: input.departmentId,
      p_name: input.name ?? null,
      p_department_type: input.departmentType ?? null,
      p_description: input.description ?? null,
      p_is_active: input.isActive ?? null,
    });

    if (error || !data) {
      throw mapPostgrestError(error ?? {}, 'Failed to update department.');
    }
    return mapDepartment(data);
  },

  async createRoom(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('create_room', {
      p_branch_id: input.branchId,
      p_department_id: input.departmentId,
      p_room_code: input.roomCode,
      p_name: input.name,
      p_room_type: input.roomType,
      p_floor_label: input.floorLabel ?? null,
    });

    if (error || !data) {
      throw mapPostgrestError(error ?? {}, 'Failed to create room.');
    }
    return mapRoom(data);
  },

  async updateRoom(input) {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('update_room', {
      p_room_id: input.roomId,
      p_name: input.name ?? null,
      p_room_type: input.roomType ?? null,
      p_floor_label: input.floorLabel ?? null,
      p_is_active: input.isActive ?? null,
      p_is_available: input.isAvailable ?? null,
    });

    if (error || !data) {
      throw mapPostgrestError(error ?? {}, 'Failed to update room.');
    }
    return mapRoom(data);
  },
};
