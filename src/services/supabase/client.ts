import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { publicRuntimeConfig } from '@/services/env';
import { ServiceError } from '@/services/api/client';

export type DepartmentTypeValue =
  | 'reception'
  | 'triage'
  | 'dental'
  | 'investigation'
  | 'treatment'
  | 'pharmacy'
  | 'cashier'
  | 'other';

export type RoomTypeValue =
  | 'reception_desk'
  | 'triage'
  | 'dental_operatory'
  | 'xray_imaging'
  | 'laboratory'
  | 'treatment'
  | 'pharmacy_counter'
  | 'cashier_desk'
  | 'general';

export type RoleScopeValue = 'global' | 'branch';

export type PatientSexValue = 'male' | 'female' | 'other' | 'unknown';

export type RegistrationRequestStatusValue =
  | 'submitted'
  | 'under_review'
  | 'awaiting_patient_information'
  | 'duplicate_suspected'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export type MinimalVisitTypeValue =
  | 'walk_in'
  | 'scheduled'
  | 'follow_up'
  | 'emergency';

export type MinimalVisitStatusValue =
  | 'registered'
  | 'checked_in'
  | 'awaiting_next_step'
  | 'in_progress'
  | 'completed'
  | 'closed'
  | 'cancelled';

export type AppointmentStatusValue =
  | 'scheduled'
  | 'confirmed'
  | 'rescheduled'
  | 'cancelled'
  | 'no_show'
  | 'checked_in'
  | 'completed';

export type BookingSourceValue =
  | 'reception'
  | 'phone'
  | 'online_followup'
  | 'walk_in_converted'
  | 'referral';

export type QueueStatusValue =
  | 'waiting'
  | 'called'
  | 'recalled'
  | 'arrived'
  | 'in_service'
  | 'completed'
  | 'skipped'
  | 'cancelled'
  | 'transferred';

export type QueuePriorityValue =
  | 'normal'
  | 'priority'
  | 'urgent'
  | 'emergency';

export type RoomReservationModeValue = 'optional' | 'auto_assign' | 'required';

export type SchedulePeriodTypeValue = 'working' | 'break';

export type ExceptionScopeTypeValue =
  | 'branch'
  | 'department'
  | 'employee'
  | 'clinician'
  | 'room';

export type ExceptionTypeValue =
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

export type ExceptionApprovalStatusValue =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export interface Database {
  public: {
    Tables: {
      system_settings: {
        Row: {
          key: string;
          value: unknown;
          description: string | null;
          is_public: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          key: string;
          value: unknown;
          description?: string | null;
          is_public?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          key?: string;
          value?: unknown;
          description?: string | null;
          is_public?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      audit_events: {
        Row: {
          id: string;
          actor_user_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string | null;
          branch_id: string | null;
          previous_value: Record<string, unknown> | null;
          new_value: Record<string, unknown> | null;
          context: Record<string, unknown>;
          created_at: string;
        };
        Insert: {
          id?: string;
          actor_user_id?: string | null;
          action: string;
          entity_type: string;
          entity_id?: string | null;
          branch_id?: string | null;
          previous_value?: Record<string, unknown> | null;
          new_value?: Record<string, unknown> | null;
          context?: Record<string, unknown>;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      user_profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string;
          account_status: 'active' | 'disabled' | 'pending_password_reset';
          is_bootstrap_admin: boolean;
          last_login_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name: string;
          account_status?: 'active' | 'disabled' | 'pending_password_reset';
          is_bootstrap_admin?: boolean;
          last_login_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          full_name?: string;
          last_login_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      organizations: {
        Row: {
          id: string;
          code: string;
          name: string;
          legal_name: string | null;
          phone: string | null;
          email: string | null;
          address_line: string | null;
          timezone: string;
          is_active: boolean;
          metadata: Record<string, unknown>;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      branches: {
        Row: {
          id: string;
          organization_id: string;
          code: string;
          name: string;
          city: string | null;
          region: string | null;
          address_line: string | null;
          phone: string | null;
          email: string | null;
          timezone: string;
          require_explicit_schedule: boolean;
          default_slot_interval_minutes: number;
          is_active: boolean;
          is_placeholder_contact: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      departments: {
        Row: {
          id: string;
          branch_id: string;
          code: string;
          name: string;
          department_type: DepartmentTypeValue;
          queue_prefix: string | null;
          require_explicit_schedule: boolean;
          room_reservation_mode: RoomReservationModeValue;
          default_slot_interval_minutes: number;
          default_appointment_duration_minutes: number;
          buffer_minutes: number;
          description: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      rooms: {
        Row: {
          id: string;
          branch_id: string;
          department_id: string;
          room_code: string;
          name: string;
          room_type: RoomTypeValue;
          floor_label: string | null;
          is_active: boolean;
          is_available: boolean;
          is_reservable: boolean;
          require_explicit_schedule: boolean;
          availability_notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      employees: {
        Row: {
          id: string;
          user_id: string;
          employee_code: string;
          full_name: string;
          email: string;
          phone: string | null;
          job_title: string | null;
          primary_branch_id: string | null;
          is_active: boolean;
          hired_at: string | null;
          deactivated_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      roles: {
        Row: {
          id: string;
          code: string;
          name: string;
          description: string | null;
          role_scope: RoleScopeValue;
          default_department_type: DepartmentTypeValue | null;
          is_system: boolean;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      permissions: {
        Row: {
          id: string;
          code: string;
          module: string;
          name: string;
          description: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      role_permissions: {
        Row: {
          id: string;
          role_id: string;
          permission_id: string;
          granted_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      employee_branch_assignments: {
        Row: {
          id: string;
          employee_id: string;
          branch_id: string;
          is_primary: boolean;
          is_active: boolean;
          assigned_by: string | null;
          assigned_at: string;
          revoked_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      user_roles: {
        Row: {
          id: string;
          employee_id: string;
          user_id: string;
          role_id: string;
          branch_id: string | null;
          is_active: boolean;
          assigned_by: string | null;
          assigned_at: string;
          revoked_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      patients: {
        Row: {
          id: string;
          patient_seq_number: number;
          patient_number: string;
          first_name: string;
          middle_name: string | null;
          last_name: string;
          full_name: string;
          normalized_full_name: string;
          date_of_birth: string | null;
          sex: PatientSexValue;
          phone: string;
          normalized_phone: string;
          alternative_phone: string | null;
          normalized_alternative_phone: string | null;
          email: string | null;
          city: string | null;
          subcity: string | null;
          address_line: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          emergency_contact_relation: string | null;
          identity_verification_status: 'unverified' | 'verified' | 'needs_review';
          is_active: boolean;
          primary_branch_id: string | null;
          created_by_employee_id: string | null;
          created_by_user_id: string | null;
          metadata: Record<string, unknown>;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      patient_contacts: {
        Row: {
          id: string;
          patient_id: string;
          contact_type: 'primary' | 'secondary' | 'emergency' | 'guardian';
          contact_name: string | null;
          relationship: string | null;
          phone: string;
          normalized_phone: string;
          email: string | null;
          is_primary: boolean;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      patient_branch_registrations: {
        Row: {
          id: string;
          patient_id: string;
          branch_id: string;
          registration_number: string;
          registration_status: 'active' | 'inactive' | 'suspended';
          registration_source: 'online' | 'walk_in' | 'transfer' | 'referral';
          registered_at: string;
          verified_by_employee_id: string | null;
          verified_by_user_id: string | null;
          verified_at: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      registration_requests: {
        Row: {
          id: string;
          reference_number: string;
          status_lookup_code_hash: string;
          idempotency_key: string | null;
          branch_id: string;
          first_name: string;
          middle_name: string | null;
          last_name: string;
          full_name: string;
          normalized_full_name: string;
          date_of_birth: string | null;
          sex: PatientSexValue;
          phone: string;
          normalized_phone: string;
          alternative_phone: string | null;
          normalized_alternative_phone: string | null;
          email: string | null;
          city: string | null;
          subcity: string | null;
          address_line: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          emergency_contact_relation: string | null;
          preferred_visit_notes: string | null;
          request_status: RegistrationRequestStatusValue;
          verification_status: 'pending' | 'in_progress' | 'verified' | 'rejected' | 'cancelled';
          submission_channel: 'online_public' | 'staff_intake';
          submitted_at: string;
          reviewed_by_employee_id: string | null;
          reviewed_by_user_id: string | null;
          reviewed_at: string | null;
          rejection_reason: string | null;
          review_notes: string | null;
          duplicate_review_decision:
            | 'none_checked'
            | 'no_match_create_new'
            | 'matched_existing_patient'
            | 'distinct_person_confirmed'
            | 'rejected_as_duplicate';
          duplicate_review_notes: string | null;
          linked_patient_id: string | null;
          linked_branch_registration_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      visits: {
        Row: {
          id: string;
          visit_number: string;
          patient_id: string;
          branch_id: string;
          branch_registration_id: string;
          registration_request_id: string | null;
          appointment_id: string | null;
          department_id: string | null;
          visit_type: MinimalVisitTypeValue;
          visit_source: 'appointment' | 'walk_in';
          visit_status: MinimalVisitStatusValue;
          visit_date: string | null;
          registered_at: string;
          registered_by_employee_id: string | null;
          registered_by_user_id: string | null;
          checked_in_at: string | null;
          checked_in_by_employee_id: string | null;
          checked_in_by_user_id: string | null;
          chief_reason: string | null;
          notes: string | null;
          idempotency_key: string | null;
          cancellation_reason: string | null;
          closed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      appointments: {
        Row: {
          id: string;
          appointment_number: string;
          patient_id: string;
          branch_id: string;
          branch_registration_id: string;
          department_id: string;
          provider_employee_id: string | null;
          room_id: string | null;
          scheduled_date: string;
          scheduled_start_time: string;
          duration_minutes: number;
          branch_timezone: string;
          scheduled_start_at: string;
          scheduled_end_at: string;
          effective_end_at: string | null;
          appointment_status: AppointmentStatusValue;
          booking_source: BookingSourceValue;
          reason: string;
          notes: string | null;
          reschedule_count: number;
          confirmed_at: string | null;
          cancelled_at: string | null;
          cancellation_reason: string | null;
          no_show_at: string | null;
          checked_in_at: string | null;
          completed_at: string | null;
          visit_id: string | null;
          created_by_employee_id: string | null;
          created_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      appointment_status_history: {
        Row: {
          id: string;
          appointment_id: string;
          branch_id: string;
          previous_status: AppointmentStatusValue | null;
          new_status: AppointmentStatusValue;
          previous_start_at: string | null;
          new_start_at: string | null;
          reason: string | null;
          notes: string | null;
          changed_by_employee_id: string | null;
          changed_by_user_id: string | null;
          changed_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      employee_department_assignments: {
        Row: {
          id: string;
          employee_id: string;
          branch_id: string;
          department_id: string;
          is_primary: boolean;
          is_active: boolean;
          assigned_by: string | null;
          assigned_at: string;
          revoked_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      queue_entries: {
        Row: {
          id: string;
          queue_number: string;
          queue_sequence: number;
          branch_id: string;
          visit_id: string;
          patient_id: string;
          department_id: string;
          room_id: string | null;
          queue_date: string;
          priority: QueuePriorityValue;
          priority_weight: number;
          priority_reason: string | null;
          priority_changed_by_employee_id: string | null;
          priority_changed_at: string | null;
          queue_status: QueueStatusValue;
          call_count: number;
          queued_at: string;
          called_at: string | null;
          recalled_at: string | null;
          arrived_at: string | null;
          arrival_acknowledged_by_employee_id: string | null;
          service_started_at: string | null;
          completed_at: string | null;
          skipped_at: string | null;
          cancelled_at: string | null;
          transferred_at: string | null;
          transferred_from_queue_entry_id: string | null;
          transferred_to_department_id: string | null;
          assigned_employee_id: string | null;
          room_assigned_by_employee_id: string | null;
          room_assigned_at: string | null;
          created_by_employee_id: string | null;
          created_by_user_id: string | null;
          status_reason: string | null;
          notes: string | null;
          idempotency_key: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      queue_status_history: {
        Row: {
          id: string;
          queue_entry_id: string;
          branch_id: string;
          department_id: string;
          event_type:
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
          previous_status: QueueStatusValue | null;
          new_status: QueueStatusValue;
          previous_priority: QueuePriorityValue | null;
          new_priority: QueuePriorityValue | null;
          previous_room_id: string | null;
          new_room_id: string | null;
          reason: string | null;
          notes: string | null;
          changed_by_employee_id: string | null;
          changed_by_user_id: string | null;
          changed_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      queue_calls: {
        Row: {
          id: string;
          queue_entry_id: string;
          branch_id: string;
          department_id: string;
          room_id: string | null;
          call_number: number;
          call_type: 'initial_call' | 'recall';
          called_by_employee_id: string | null;
          called_by_user_id: string | null;
          called_at: string;
          response_status: 'pending' | 'arrived' | 'no_response' | 'superseded';
          responded_at: string | null;
          notes: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      branch_working_hours: {
        Row: {
          id: string;
          branch_id: string;
          day_of_week: number;
          period_type: SchedulePeriodTypeValue;
          is_closed_day: boolean;
          start_time: string | null;
          end_time: string | null;
          effective_from: string;
          effective_to: string | null;
          notes: string | null;
          is_active: boolean;
          created_by_employee_id: string | null;
          created_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      department_working_hours: {
        Row: {
          id: string;
          branch_id: string;
          department_id: string;
          day_of_week: number;
          period_type: SchedulePeriodTypeValue;
          is_closed_day: boolean;
          start_time: string | null;
          end_time: string | null;
          effective_from: string;
          effective_to: string | null;
          notes: string | null;
          is_active: boolean;
          created_by_employee_id: string | null;
          created_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      employee_working_hours: {
        Row: {
          id: string;
          employee_id: string;
          branch_id: string;
          department_id: string | null;
          day_of_week: number;
          period_type: SchedulePeriodTypeValue;
          is_closed_day: boolean;
          start_time: string | null;
          end_time: string | null;
          shift_label: string | null;
          effective_from: string;
          effective_to: string | null;
          schedule_status: 'active' | 'suspended';
          notes: string | null;
          is_active: boolean;
          created_by_employee_id: string | null;
          created_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      clinician_availability_profiles: {
        Row: {
          id: string;
          employee_id: string;
          branch_id: string;
          department_id: string;
          accepts_appointments: boolean;
          require_explicit_schedule: boolean;
          slot_interval_minutes: number;
          default_duration_minutes: number;
          buffer_minutes: number;
          notes: string | null;
          is_active: boolean;
          created_by_employee_id: string | null;
          created_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      clinician_availability_hours: {
        Row: {
          id: string;
          clinician_profile_id: string;
          day_of_week: number;
          period_type: SchedulePeriodTypeValue;
          is_closed_day: boolean;
          start_time: string | null;
          end_time: string | null;
          effective_from: string;
          effective_to: string | null;
          notes: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      room_working_hours: {
        Row: {
          id: string;
          branch_id: string;
          department_id: string;
          room_id: string;
          day_of_week: number;
          period_type: SchedulePeriodTypeValue;
          is_closed_day: boolean;
          start_time: string | null;
          end_time: string | null;
          effective_from: string;
          effective_to: string | null;
          notes: string | null;
          is_active: boolean;
          created_by_employee_id: string | null;
          created_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      schedule_exceptions: {
        Row: {
          id: string;
          scope_type: ExceptionScopeTypeValue;
          exception_type: ExceptionTypeValue;
          branch_id: string;
          department_id: string | null;
          employee_id: string | null;
          room_id: string | null;
          is_full_day: boolean;
          start_date: string;
          end_date: string;
          start_at: string;
          end_at: string;
          special_open_time: string | null;
          special_close_time: string | null;
          is_open_override: boolean;
          title: string;
          public_label: string;
          private_reason?: string | null;
          approval_status: ExceptionApprovalStatusValue;
          is_active: boolean;
          created_by_employee_id: string | null;
          reviewed_by_employee_id: string | null;
          reviewed_at: string | null;
          review_notes?: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      appointment_resource_reservations: {
        Row: {
          id: string;
          appointment_id: string;
          branch_id: string;
          resource_type: 'patient' | 'clinician' | 'room';
          resource_id: string;
          reserved_start_at: string;
          reserved_end_at: string;
          reservation_status: 'active' | 'released' | 'completed';
          released_at: string | null;
          released_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      workflow_definitions: {
        Row: {
          id: string;
          organization_id: string;
          branch_id: string | null;
          code: string;
          name: string;
          description: string | null;
          is_default: boolean;
          is_active: boolean;
          created_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      workflow_transitions: {
        Row: {
          id: string;
          workflow_definition_id: string;
          from_department_type: DepartmentTypeValue;
          to_department_type: DepartmentTypeValue;
          transition_label: string;
          default_order_type: string;
          requires_clinical_reason: boolean;
          is_return_transition: boolean;
          is_active: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      patient_journeys: {
        Row: {
          id: string;
          branch_id: string;
          patient_id: string;
          visit_id: string;
          workflow_definition_id: string | null;
          journey_status: string;
          priority: QueuePriorityValue;
          priority_reason: string | null;
          priority_changed_by_employee_id: string | null;
          priority_changed_at: string | null;
          current_department_id: string | null;
          current_room_id: string | null;
          current_queue_entry_id: string | null;
          current_order_id: string | null;
          started_at: string;
          completed_at: string | null;
          completed_by_employee_id: string | null;
          completion_notes: string | null;
          cancelled_at: string | null;
          cancellation_reason: string | null;
          created_by_employee_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      journey_events: {
        Row: {
          id: string;
          journey_id: string;
          branch_id: string;
          visit_id: string;
          department_id: string | null;
          room_id: string | null;
          order_id: string | null;
          queue_entry_id: string | null;
          event_type: string;
          summary: string;
          metadata: Record<string, unknown>;
          actor_employee_id: string | null;
          actor_user_id: string | null;
          occurred_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      department_orders: {
        Row: {
          id: string;
          order_number: string;
          branch_id: string;
          patient_id: string;
          visit_id: string;
          journey_id: string;
          origin_department_id: string;
          origin_room_id: string | null;
          destination_department_id: string;
          destination_room_id: string | null;
          ordering_employee_id: string;
          ordering_user_id: string | null;
          assigned_employee_id: string | null;
          queue_entry_id: string | null;
          parent_order_id: string | null;
          is_return_referral: boolean;
          return_to_department_id: string | null;
          return_to_room_id: string | null;
          return_to_employee_id: string | null;
          order_type: string;
          requested_service: string;
          clinical_reason: string;
          instructions: string | null;
          priority: QueuePriorityValue;
          priority_reason: string | null;
          order_status: string;
          sent_at: string | null;
          received_at: string | null;
          acknowledged_at: string | null;
          acknowledged_by_employee_id: string | null;
          patient_arrived_at: string | null;
          arrival_acknowledged_by_employee_id: string | null;
          service_started_at: string | null;
          service_started_by_employee_id: string | null;
          completed_at: string | null;
          completed_by_employee_id: string | null;
          completion_notes: string | null;
          clinical_response_summary: string | null;
          rejected_at: string | null;
          rejected_by_employee_id: string | null;
          rejection_reason: string | null;
          cancelled_at: string | null;
          cancelled_by_employee_id: string | null;
          cancellation_reason: string | null;
          idempotency_key: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      order_events: {
        Row: {
          id: string;
          order_id: string;
          branch_id: string;
          previous_status: string | null;
          new_status: string;
          event_type: string;
          reason: string | null;
          notes: string | null;
          actor_employee_id: string | null;
          actor_user_id: string | null;
          occurred_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      triage_assessments: {
        Row: {
          id: string;
          branch_id: string;
          patient_id: string;
          visit_id: string;
          journey_id: string;
          order_id: string | null;
          triage_department_id: string;
          chief_complaint: string;
          pain_score: number | null;
          temperature_c: number | null;
          systolic_bp: number | null;
          diastolic_bp: number | null;
          pulse_bpm: number | null;
          allergy_alert: boolean;
          allergy_summary: string | null;
          triage_urgency: QueuePriorityValue;
          assessment_notes: string | null;
          recorded_by_employee_id: string;
          recorded_by_user_id: string | null;
          recorded_at: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_active_user: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      is_central_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      has_branch_access: {
        Args: { p_branch_id: string };
        Returns: boolean;
      };
      has_permission: {
        Args: {
          p_permission_code: string;
          p_branch_id?: string | null;
        };
        Returns: boolean;
      };
      get_my_authorization_context: {
        Args: Record<PropertyKey, never>;
        Returns: unknown;
      };
      list_unlinked_user_profiles: {
        Args: Record<PropertyKey, never>;
        Returns: Array<{
          id: string;
          email: string;
          full_name: string;
          account_status: string;
        }>;
      };
      record_auth_event: {
        Args: {
          p_action: string;
          p_context?: Record<string, unknown>;
        };
        Returns: string;
      };
      create_branch: {
        Args: {
          p_organization_id: string;
          p_code: string;
          p_name: string;
          p_city?: string | null;
          p_region?: string | null;
          p_address_line?: string | null;
          p_phone?: string | null;
          p_email?: string | null;
          p_timezone?: string;
        };
        Returns: Database['public']['Tables']['branches']['Row'];
      };
      update_branch: {
        Args: {
          p_branch_id: string;
          p_name?: string | null;
          p_city?: string | null;
          p_region?: string | null;
          p_address_line?: string | null;
          p_phone?: string | null;
          p_email?: string | null;
          p_timezone?: string | null;
          p_is_active?: boolean | null;
        };
        Returns: Database['public']['Tables']['branches']['Row'];
      };
      create_department: {
        Args: {
          p_branch_id: string;
          p_code: string;
          p_name: string;
          p_department_type: DepartmentTypeValue;
          p_description?: string | null;
        };
        Returns: Database['public']['Tables']['departments']['Row'];
      };
      update_department: {
        Args: {
          p_department_id: string;
          p_name?: string | null;
          p_department_type?: DepartmentTypeValue | null;
          p_description?: string | null;
          p_is_active?: boolean | null;
        };
        Returns: Database['public']['Tables']['departments']['Row'];
      };
      create_room: {
        Args: {
          p_branch_id: string;
          p_department_id: string;
          p_room_code: string;
          p_name: string;
          p_room_type?: RoomTypeValue;
          p_floor_label?: string | null;
        };
        Returns: Database['public']['Tables']['rooms']['Row'];
      };
      update_room: {
        Args: {
          p_room_id: string;
          p_name?: string | null;
          p_room_type?: RoomTypeValue | null;
          p_floor_label?: string | null;
          p_is_active?: boolean | null;
          p_is_available?: boolean | null;
        };
        Returns: Database['public']['Tables']['rooms']['Row'];
      };
      provision_employee_profile: {
        Args: {
          p_user_id: string;
          p_employee_code: string;
          p_full_name: string;
          p_email?: string | null;
          p_phone?: string | null;
          p_job_title?: string | null;
          p_primary_branch_id?: string | null;
          p_branch_ids?: string[];
          p_role_assignments?: unknown;
          p_actor_override?: string | null;
        };
        Returns: Database['public']['Tables']['employees']['Row'];
      };
      update_employee: {
        Args: {
          p_employee_id: string;
          p_full_name?: string | null;
          p_phone?: string | null;
          p_job_title?: string | null;
        };
        Returns: Database['public']['Tables']['employees']['Row'];
      };
      set_employee_active_status: {
        Args: {
          p_employee_id: string;
          p_is_active: boolean;
          p_reason?: string | null;
        };
        Returns: Database['public']['Tables']['employees']['Row'];
      };
      set_employee_branch_assignments: {
        Args: {
          p_employee_id: string;
          p_branch_ids: string[];
          p_primary_branch_id?: string | null;
        };
        Returns: Database['public']['Tables']['employee_branch_assignments']['Row'][];
      };
      assign_employee_role: {
        Args: {
          p_employee_id: string;
          p_role_id: string;
          p_branch_id?: string | null;
        };
        Returns: Database['public']['Tables']['user_roles']['Row'];
      };
      revoke_employee_role: {
        Args: {
          p_user_role_id: string;
          p_reason?: string | null;
        };
        Returns: Database['public']['Tables']['user_roles']['Row'];
      };
      create_role: {
        Args: {
          p_code: string;
          p_name: string;
          p_role_scope?: RoleScopeValue;
          p_description?: string | null;
        };
        Returns: Database['public']['Tables']['roles']['Row'];
      };
      set_role_permissions: {
        Args: {
          p_role_id: string;
          p_permission_ids: string[];
        };
        Returns: Database['public']['Tables']['role_permissions']['Row'][];
      };
      list_public_active_branches: {
        Args: Record<PropertyKey, never>;
        Returns: Array<{
          id: string;
          code: string;
          name: string;
          city: string | null;
          region: string | null;
        }>;
      };
      submit_online_registration_request: {
        Args: {
          p_branch_id: string;
          p_first_name: string;
          p_last_name: string;
          p_phone: string;
          p_middle_name?: string | null;
          p_date_of_birth?: string | null;
          p_sex?: PatientSexValue;
          p_alternative_phone?: string | null;
          p_email?: string | null;
          p_city?: string | null;
          p_subcity?: string | null;
          p_address_line?: string | null;
          p_emergency_contact_name?: string | null;
          p_emergency_contact_phone?: string | null;
          p_emergency_contact_relation?: string | null;
          p_preferred_visit_notes?: string | null;
          p_idempotency_key?: string | null;
          p_client_fingerprint_hash?: string | null;
        };
        Returns: unknown;
      };
      get_public_registration_request_status: {
        Args: {
          p_reference_number: string;
          p_lookup_code: string;
          p_client_fingerprint_hash?: string | null;
        };
        Returns: unknown;
      };
      search_patient_candidates: {
        Args: {
          p_branch_id?: string | null;
          p_search_term?: string | null;
          p_first_name?: string | null;
          p_middle_name?: string | null;
          p_last_name?: string | null;
          p_phone?: string | null;
          p_alternative_phone?: string | null;
          p_date_of_birth?: string | null;
          p_limit?: number;
        };
        Returns: Array<{
          id: string;
          patient_number: string;
          full_name: string;
          date_of_birth: string | null;
          sex: PatientSexValue;
          phone: string;
          alternative_phone: string | null;
          identity_verification_status: 'unverified' | 'verified' | 'needs_review';
          is_active: boolean;
          has_selected_branch_registration: boolean;
          selected_branch_registration_number: string | null;
          registered_branch_codes: string[];
          match_reasons: string[];
          match_strength: 'exact' | 'strong' | 'possible';
        }>;
      };
      find_duplicate_candidates_for_request: {
        Args: {
          p_request_id: string;
        };
        Returns: Array<{
          id: string;
          patient_number: string;
          full_name: string;
          date_of_birth: string | null;
          sex: PatientSexValue;
          phone: string;
          alternative_phone: string | null;
          identity_verification_status: 'unverified' | 'verified' | 'needs_review';
          is_active: boolean;
          has_selected_branch_registration: boolean;
          selected_branch_registration_number: string | null;
          registered_branch_codes: string[];
          match_reasons: string[];
          match_strength: 'exact' | 'strong' | 'possible';
        }>;
      };
      update_registration_request_status: {
        Args: {
          p_request_id: string;
          p_new_status: RegistrationRequestStatusValue;
          p_rejection_reason?: string | null;
          p_review_notes?: string | null;
          p_duplicate_decision?: string | null;
        };
        Returns: Database['public']['Tables']['registration_requests']['Row'];
      };
      approve_registration_request: {
        Args: {
          p_request_id: string;
          p_resolution_mode?: 'create_new_patient' | 'link_existing_patient';
          p_existing_patient_id?: string | null;
          p_confirm_distinct_despite_matches?: boolean;
          p_duplicate_review_notes?: string | null;
          p_review_notes?: string | null;
        };
        Returns: unknown;
      };
      register_walkin_patient: {
        Args: {
          p_branch_id: string;
          p_mode?: 'create_new_patient' | 'link_existing_patient';
          p_existing_patient_id?: string | null;
          p_first_name?: string | null;
          p_middle_name?: string | null;
          p_last_name?: string | null;
          p_date_of_birth?: string | null;
          p_sex?: PatientSexValue;
          p_phone?: string | null;
          p_alternative_phone?: string | null;
          p_email?: string | null;
          p_city?: string | null;
          p_subcity?: string | null;
          p_address_line?: string | null;
          p_emergency_contact_name?: string | null;
          p_emergency_contact_phone?: string | null;
          p_emergency_contact_relation?: string | null;
          p_registration_notes?: string | null;
          p_confirm_distinct_despite_matches?: boolean;
          p_duplicate_review_notes?: string | null;
          p_create_initial_visit?: boolean;
          p_visit_type?: MinimalVisitTypeValue;
          p_visit_notes?: string | null;
        };
        Returns: unknown;
      };
      update_patient_details: {
        Args: {
          p_patient_id: string;
          p_first_name: string;
          p_middle_name?: string | null;
          p_last_name?: string | null;
          p_date_of_birth?: string | null;
          p_sex?: PatientSexValue;
          p_phone?: string | null;
          p_alternative_phone?: string | null;
          p_email?: string | null;
          p_city?: string | null;
          p_subcity?: string | null;
          p_address_line?: string | null;
          p_emergency_contact_name?: string | null;
          p_emergency_contact_phone?: string | null;
          p_emergency_contact_relation?: string | null;
        };
        Returns: Database['public']['Tables']['patients']['Row'];
      };
      list_branch_appointment_providers: {
        Args: {
          p_branch_id: string;
        };
        Returns: Array<{
          employee_id: string;
          full_name: string;
          job_title: string | null;
          role_codes: string[];
        }>;
      };
      create_appointment: {
        Args: {
          p_branch_id: string;
          p_patient_id: string;
          p_department_id: string;
          p_scheduled_date: string;
          p_scheduled_start_time: string;
          p_duration_minutes?: number;
          p_provider_employee_id?: string | null;
          p_reason?: string | null;
          p_notes?: string | null;
          p_booking_source?: BookingSourceValue;
          p_room_id?: string | null;
          p_override_unconfigured_schedule?: boolean;
          p_override_reason?: string | null;
        };
        Returns: Database['public']['Tables']['appointments']['Row'];
      };
      update_appointment_status: {
        Args: {
          p_appointment_id: string;
          p_new_status: AppointmentStatusValue;
          p_reason?: string | null;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['appointments']['Row'];
      };
      reschedule_appointment: {
        Args: {
          p_appointment_id: string;
          p_new_date: string;
          p_new_start_time: string;
          p_duration_minutes?: number | null;
          p_new_department_id?: string | null;
          p_new_provider_employee_id?: string | null;
          p_reason?: string | null;
          p_notes?: string | null;
          p_new_room_id?: string | null;
          p_clear_room?: boolean;
          p_override_unconfigured_schedule?: boolean;
          p_override_reason?: string | null;
        };
        Returns: Database['public']['Tables']['appointments']['Row'];
      };
      check_in_patient: {
        Args: {
          p_branch_id: string;
          p_patient_id: string;
          p_branch_registration_id?: string | null;
          p_appointment_id?: string | null;
          p_department_id?: string | null;
          p_chief_reason?: string | null;
          p_notes?: string | null;
          p_initial_visit_status?: 'checked_in' | 'awaiting_next_step';
          p_visit_type?: MinimalVisitTypeValue | null;
          p_allow_repeat_same_day_visit?: boolean;
          p_repeat_visit_reason?: string | null;
          p_idempotency_key?: string | null;
          p_create_queue_entry?: boolean;
          p_queue_priority?: QueuePriorityValue;
        };
        Returns: unknown;
      };
      update_visit_reception_status: {
        Args: {
          p_visit_id: string;
          p_new_status:
            | 'checked_in'
            | 'awaiting_next_step'
            | 'closed'
            | 'cancelled';
          p_reason?: string | null;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['visits']['Row'];
      };
      get_reception_branch_summary: {
        Args: {
          p_branch_id: string;
          p_date?: string | null;
        };
        Returns: unknown;
      };
      set_employee_department_assignments: {
        Args: {
          p_employee_id: string;
          p_branch_id: string;
          p_department_ids: string[];
          p_primary_department_id?: string | null;
        };
        Returns: Database['public']['Tables']['employee_department_assignments']['Row'][];
      };
      list_authorized_queue_departments: {
        Args: {
          p_branch_id: string;
        };
        Returns: Array<{
          id: string;
          branch_id: string;
          code: string;
          name: string;
          department_type: string;
          queue_prefix: string;
          is_active: boolean;
        }>;
      };
      create_queue_entry: {
        Args: {
          p_branch_id: string;
          p_visit_id: string;
          p_department_id: string;
          p_priority?: QueuePriorityValue;
          p_room_id?: string | null;
          p_notes?: string | null;
          p_priority_reason?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: Database['public']['Tables']['queue_entries']['Row'];
      };
      list_department_queue_entries: {
        Args: {
          p_branch_id: string;
          p_department_id?: string | null;
          p_queue_date?: string | null;
          p_include_terminal?: boolean;
        };
        Returns: Array<{
          id: string;
          queue_number: string;
          queue_sequence: number;
          branch_id: string;
          visit_id: string;
          visit_number: string;
          visit_status: string;
          visit_source: 'appointment' | 'walk_in';
          patient_id: string;
          patient_number: string;
          patient_full_name: string;
          department_id: string;
          department_code: string;
          department_name: string;
          department_type: string;
          room_id: string | null;
          room_code: string | null;
          room_name: string | null;
          queue_date: string;
          priority: QueuePriorityValue;
          priority_weight: number;
          priority_reason: string | null;
          queue_status: QueueStatusValue;
          call_count: number;
          queued_at: string;
          called_at: string | null;
          recalled_at: string | null;
          arrived_at: string | null;
          service_started_at: string | null;
          completed_at: string | null;
          skipped_at: string | null;
          cancelled_at: string | null;
          transferred_at: string | null;
          transferred_from_queue_entry_id: string | null;
          transferred_to_department_id: string | null;
          assigned_employee_id: string | null;
          assigned_employee_name: string | null;
          arrival_acknowledged_by_employee_id: string | null;
          arrival_acknowledged_by_name: string | null;
          created_by_employee_id: string | null;
          created_by_name: string | null;
          status_reason: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        }>;
      };
      call_queue_entry: {
        Args: {
          p_queue_entry_id: string;
          p_room_id?: string | null;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['queue_entries']['Row'];
      };
      recall_queue_entry: {
        Args: {
          p_queue_entry_id: string;
          p_room_id?: string | null;
          p_reason?: string | null;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['queue_entries']['Row'];
      };
      acknowledge_queue_arrival: {
        Args: {
          p_queue_entry_id: string;
          p_room_id?: string | null;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['queue_entries']['Row'];
      };
      start_queue_service: {
        Args: {
          p_queue_entry_id: string;
          p_room_id?: string | null;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['queue_entries']['Row'];
      };
      complete_queue_service: {
        Args: {
          p_queue_entry_id: string;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['queue_entries']['Row'];
      };
      skip_queue_entry: {
        Args: {
          p_queue_entry_id: string;
          p_reason: string;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['queue_entries']['Row'];
      };
      restore_queue_entry: {
        Args: {
          p_queue_entry_id: string;
          p_reason?: string | null;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['queue_entries']['Row'];
      };
      cancel_queue_entry: {
        Args: {
          p_queue_entry_id: string;
          p_reason: string;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['queue_entries']['Row'];
      };
      assign_queue_room: {
        Args: {
          p_queue_entry_id: string;
          p_room_id: string;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['queue_entries']['Row'];
      };
      change_queue_priority: {
        Args: {
          p_queue_entry_id: string;
          p_new_priority: QueuePriorityValue;
          p_reason: string;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['queue_entries']['Row'];
      };
      transfer_queue_entry: {
        Args: {
          p_queue_entry_id: string;
          p_target_department_id: string;
          p_target_room_id?: string | null;
          p_reason?: string | null;
          p_notes?: string | null;
          p_priority?: QueuePriorityValue | null;
        };
        Returns: unknown;
      };
      issue_queue_display_token: {
        Args: {
          p_branch_id: string;
          p_department_id: string;
          p_label?: string | null;
          p_expires_in_hours?: number;
        };
        Returns: unknown;
      };
      revoke_queue_display_tokens: {
        Args: {
          p_branch_id: string;
          p_department_id: string;
          p_token_id?: string | null;
        };
        Returns: number;
      };
      list_queue_display_tokens: {
        Args: {
          p_branch_id: string;
          p_department_id?: string | null;
        };
        Returns: Array<{
          id: string;
          branch_id: string;
          department_id: string;
          label: string;
          is_active: boolean;
          expires_at: string;
          last_used_at: string | null;
          created_at: string;
        }>;
      };
      get_authenticated_queue_display: {
        Args: {
          p_branch_code: string;
          p_department_code: string;
        };
        Returns: unknown;
      };
      get_public_queue_display: {
        Args: {
          p_branch_code: string;
          p_department_code: string;
          p_raw_token: string;
          p_client_fingerprint_hash?: string | null;
        };
        Returns: unknown;
      };
      upsert_branch_schedule_settings: {
        Args: {
          p_branch_id: string;
          p_timezone?: string | null;
          p_require_explicit_schedule?: boolean | null;
          p_default_slot_interval_minutes?: number | null;
        };
        Returns: Database['public']['Tables']['branches']['Row'];
      };
      set_branch_working_hours: {
        Args: {
          p_branch_id: string;
          p_periods: unknown;
        };
        Returns: Database['public']['Tables']['branch_working_hours']['Row'][];
      };
      upsert_department_schedule_settings: {
        Args: {
          p_department_id: string;
          p_room_reservation_mode?: RoomReservationModeValue | null;
          p_require_explicit_schedule?: boolean | null;
          p_slot_interval_minutes?: number | null;
          p_default_duration_minutes?: number | null;
          p_buffer_minutes?: number | null;
        };
        Returns: Database['public']['Tables']['departments']['Row'];
      };
      set_department_working_hours: {
        Args: {
          p_branch_id: string;
          p_department_id: string;
          p_periods: unknown;
        };
        Returns: Database['public']['Tables']['department_working_hours']['Row'][];
      };
      set_employee_working_hours: {
        Args: {
          p_employee_id: string;
          p_branch_id: string;
          p_department_id?: string | null;
          p_periods?: unknown;
        };
        Returns: Database['public']['Tables']['employee_working_hours']['Row'][];
      };
      upsert_clinician_availability_profile: {
        Args: {
          p_employee_id: string;
          p_branch_id: string;
          p_department_id: string;
          p_accepts_appointments?: boolean;
          p_require_explicit_schedule?: boolean;
          p_slot_interval_minutes?: number;
          p_default_duration_minutes?: number;
          p_buffer_minutes?: number;
          p_periods?: unknown;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['clinician_availability_profiles']['Row'];
      };
      upsert_room_schedule_settings: {
        Args: {
          p_room_id: string;
          p_is_available?: boolean | null;
          p_is_reservable?: boolean | null;
          p_require_explicit_schedule?: boolean | null;
          p_availability_notes?: string | null;
          p_periods?: unknown;
        };
        Returns: Database['public']['Tables']['rooms']['Row'];
      };
      create_schedule_exception: {
        Args: {
          p_branch_id: string;
          p_scope_type: ExceptionScopeTypeValue;
          p_exception_type: ExceptionTypeValue;
          p_start_date: string;
          p_end_date?: string | null;
          p_is_full_day?: boolean;
          p_start_time?: string | null;
          p_end_time?: string | null;
          p_department_id?: string | null;
          p_employee_id?: string | null;
          p_room_id?: string | null;
          p_title?: string | null;
          p_public_label?: string | null;
          p_private_reason?: string | null;
          p_auto_approve?: boolean;
        };
        Returns: Database['public']['Tables']['schedule_exceptions']['Row'];
      };
      review_schedule_exception: {
        Args: {
          p_exception_id: string;
          p_decision: 'approved' | 'rejected' | 'cancelled';
          p_review_notes?: string | null;
        };
        Returns: Database['public']['Tables']['schedule_exceptions']['Row'];
      };
      list_schedule_exceptions: {
        Args: {
          p_branch_id: string;
          p_scope_type?: ExceptionScopeTypeValue | null;
          p_department_id?: string | null;
          p_employee_id?: string | null;
          p_room_id?: string | null;
          p_start_date?: string | null;
          p_end_date?: string | null;
          p_include_unapproved?: boolean;
        };
        Returns: Array<{
          id: string;
          scope_type: ExceptionScopeTypeValue;
          exception_type: ExceptionTypeValue;
          branch_id: string;
          department_id: string | null;
          employee_id: string | null;
          employee_name: string | null;
          room_id: string | null;
          room_name: string | null;
          is_full_day: boolean;
          start_date: string;
          end_date: string;
          start_at: string;
          end_at: string;
          special_open_time: string | null;
          special_close_time: string | null;
          is_open_override: boolean;
          title: string;
          public_label: string;
          private_reason: string | null;
          approval_status: ExceptionApprovalStatusValue;
          is_active: boolean;
          reviewed_at: string | null;
          review_notes: string | null;
          created_at: string;
          updated_at: string;
        }>;
      };
      list_schedulable_clinicians: {
        Args: {
          p_branch_id: string;
          p_department_id?: string | null;
        };
        Returns: Array<{
          employee_id: string;
          full_name: string;
          job_title: string | null;
          role_codes: string[];
          assigned_department_ids: string[];
          accepts_appointments: boolean;
          require_explicit_schedule: boolean;
          slot_interval_minutes: number;
          default_duration_minutes: number;
          buffer_minutes: number;
        }>;
      };
      get_available_appointment_slots: {
        Args: {
          p_branch_id: string;
          p_department_id: string;
          p_date: string;
          p_duration_minutes?: number | null;
          p_provider_employee_id?: string | null;
          p_room_id?: string | null;
          p_patient_id?: string | null;
          p_exclude_appointment_id?: string | null;
        };
        Returns: Array<{
          slot_start_time: string;
          slot_end_time: string;
          start_at: string;
          end_at: string;
          is_available: boolean;
          blocker_code: string | null;
          blocker_reason: string | null;
          suggested_room_id: string | null;
          suggested_room_name: string | null;
          slot_interval_minutes: number;
          duration_minutes: number;
          buffer_minutes: number;
          branch_timezone: string;
        }>;
      };
      evaluate_booking_constraints: {
        Args: {
          p_branch_id: string;
          p_department_id: string;
          p_date: string;
          p_start_time: string;
          p_duration_minutes?: number;
          p_patient_id?: string | null;
          p_provider_employee_id?: string | null;
          p_room_id?: string | null;
          p_exclude_appointment_id?: string | null;
          p_allow_unconfigured_override?: boolean;
        };
        Returns: Array<{
          is_available: boolean;
          blocker_code: string | null;
          blocker_reason: string | null;
          resolved_room_id: string | null;
          buffer_minutes: number;
          start_at: string;
          end_at: string;
          effective_end_at: string;
          branch_timezone: string;
          overridden_scopes: string[];
        }>;
      };
      get_scheduling_configuration_status: {
        Args: {
          p_branch_id: string;
          p_department_id?: string | null;
          p_provider_employee_id?: string | null;
          p_room_id?: string | null;
        };
        Returns: unknown;
      };
      update_organization: {
        Args: {
          p_organization_id: string;
          p_name?: string | null;
          p_legal_name?: string | null;
          p_phone?: string | null;
          p_email?: string | null;
          p_address_line?: string | null;
          p_timezone?: string | null;
        };
        Returns: Database['public']['Tables']['organizations']['Row'];
      };
      list_branch_workflow_transitions: {
        Args: { p_branch_id: string };
        Returns: Array<{
          transition_id: string;
          workflow_definition_id: string;
          workflow_name: string;
          from_department_type: DepartmentTypeValue;
          to_department_type: DepartmentTypeValue;
          transition_label: string;
          default_order_type: string;
          requires_clinical_reason: boolean;
          is_return_transition: boolean;
          is_active: boolean;
          sort_order: number;
        }>;
      };
      upsert_workflow_transition: {
        Args: {
          p_branch_id: string;
          p_from_department_type: string;
          p_to_department_type: string;
          p_transition_label: string;
          p_default_order_type?: string;
          p_requires_clinical_reason?: boolean;
          p_is_return_transition?: boolean;
          p_is_active?: boolean;
          p_sort_order?: number;
        };
        Returns: Database['public']['Tables']['workflow_transitions']['Row'];
      };
      create_department_order: {
        Args: {
          p_branch_id: string;
          p_visit_id: string;
          p_origin_department_id: string;
          p_destination_department_id: string;
          p_order_type: string;
          p_requested_service: string;
          p_clinical_reason: string;
          p_origin_room_id?: string | null;
          p_destination_room_id?: string | null;
          p_assigned_employee_id?: string | null;
          p_instructions?: string | null;
          p_priority?: string;
          p_priority_reason?: string | null;
          p_send_immediately?: boolean;
          p_enqueue_destination?: boolean;
          p_parent_order_id?: string | null;
          p_is_return_referral?: boolean;
          p_return_to_department_id?: string | null;
          p_return_to_room_id?: string | null;
          p_return_to_employee_id?: string | null;
          p_allow_duplicate?: boolean;
          p_idempotency_key?: string | null;
        };
        Returns: Database['public']['Tables']['department_orders']['Row'];
      };
      transition_department_order: {
        Args: {
          p_order_id: string;
          p_target_status: string;
          p_room_id?: string | null;
          p_reason?: string | null;
          p_completion_notes?: string | null;
          p_clinical_response_summary?: string | null;
          p_create_return_referral?: boolean;
          p_return_service?: string | null;
          p_return_clinical_reason?: string | null;
        };
        Returns: unknown;
      };
      escalate_journey_priority: {
        Args: {
          p_journey_id: string;
          p_priority: string;
          p_reason: string;
        };
        Returns: Database['public']['Tables']['patient_journeys']['Row'];
      };
      record_triage_assessment: {
        Args: {
          p_branch_id: string;
          p_visit_id: string;
          p_triage_department_id: string;
          p_chief_complaint: string;
          p_pain_score?: number | null;
          p_temperature_c?: number | null;
          p_systolic_bp?: number | null;
          p_diastolic_bp?: number | null;
          p_pulse_bpm?: number | null;
          p_allergy_alert?: boolean;
          p_allergy_summary?: string | null;
          p_triage_urgency?: string;
          p_assessment_notes?: string | null;
          p_order_id?: string | null;
        };
        Returns: Database['public']['Tables']['triage_assessments']['Row'];
      };
      complete_patient_visit_journey: {
        Args: {
          p_journey_id: string;
          p_completion_notes?: string | null;
          p_cancel_remaining_open?: boolean;
          p_cancel_reason?: string | null;
        };
        Returns: Database['public']['Tables']['patient_journeys']['Row'];
      };
      list_branch_patient_journeys: {
        Args: {
          p_branch_id: string;
          p_include_terminal?: boolean;
        };
        Returns: Array<{
          journey_id: string;
          visit_id: string;
          visit_number: string;
          visit_status: string;
          patient_id: string;
          patient_number: string;
          patient_name: string;
          journey_status: string;
          priority: QueuePriorityValue;
          priority_reason: string | null;
          current_department_id: string | null;
          current_department_name: string | null;
          current_department_type: DepartmentTypeValue | null;
          current_room_id: string | null;
          current_room_name: string | null;
          current_queue_number: string | null;
          current_queue_status: string | null;
          open_orders_count: number;
          completed_orders_count: number;
          started_at: string;
          completed_at: string | null;
        }>;
      };
      list_branch_department_orders: {
        Args: {
          p_branch_id: string;
          p_department_id?: string | null;
          p_include_terminal?: boolean;
        };
        Returns: Array<{
          order_id: string;
          order_number: string;
          visit_id: string;
          visit_number: string;
          journey_id: string;
          patient_id: string;
          patient_number: string;
          patient_name: string;
          origin_department_id: string;
          origin_department_name: string;
          origin_room_id: string | null;
          origin_room_name: string | null;
          destination_department_id: string;
          destination_department_name: string;
          destination_department_type: DepartmentTypeValue;
          destination_room_id: string | null;
          destination_room_name: string | null;
          ordering_employee_id: string;
          ordering_employee_name: string;
          queue_entry_id: string | null;
          queue_number: string | null;
          queue_status: string | null;
          parent_order_id: string | null;
          is_return_referral: boolean;
          order_type: string;
          requested_service: string;
          clinical_reason: string;
          instructions: string | null;
          priority: QueuePriorityValue;
          priority_reason: string | null;
          order_status: string;
          completion_notes: string | null;
          clinical_response_summary: string | null;
          rejection_reason: string | null;
          cancellation_reason: string | null;
          created_at: string;
          sent_at: string | null;
          acknowledged_at: string | null;
          patient_arrived_at: string | null;
          service_started_at: string | null;
          completed_at: string | null;
        }>;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

let cachedClient: SupabaseClient<Database> | null = null;
let cachedConfigKey = '';

/**
 * Returns a configured Supabase browser client using ONLY public URL and anon key.
 * Returns null if public backend environment variables are not configured yet.
 */
export function getSupabaseClient(): SupabaseClient<Database> | null {
  if (
    publicRuntimeConfig.backendConfigStatus !== 'configured' ||
    !publicRuntimeConfig.supabaseUrl
  ) {
    return null;
  }

  const anonKey =
    typeof import.meta.env.VITE_SUPABASE_ANON_KEY === 'string'
      ? import.meta.env.VITE_SUPABASE_ANON_KEY.trim()
      : '';

  if (!anonKey) {
    return null;
  }

  const configKey = `${publicRuntimeConfig.supabaseUrl}::${anonKey.length}`;
  if (!cachedClient || cachedConfigKey !== configKey) {
    cachedClient = createClient<Database>(
      publicRuntimeConfig.supabaseUrl,
      anonKey,
      {
        auth: {
          flowType: 'pkce',
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,
        },
      },
    );
    cachedConfigKey = configKey;
  }

  return cachedClient;
}

export function requireSupabaseClient(): SupabaseClient<Database> {
  const client = getSupabaseClient();
  if (!client) {
    throw new ServiceError({
      code: 'BACKEND_NOT_CONFIGURED',
      message:
        'Authentication service is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.',
      retryable: false,
    });
  }
  return client;
}
