import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Loader2, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormFieldError } from '@/components/forms/FormFieldError';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { normalizeServiceError } from '@/services/api/client';
import type { OrganizationService } from '@/services/organization/organizationService';
import type { Department } from '@/types/organization';
import { useCreateRoom } from '../hooks/useOrganizationQueries';
import {
  createRoomSchema,
  ROOM_TYPE_OPTIONS,
  type CreateRoomFormInput,
  type CreateRoomFormValues,
} from '../schemas/organization.schemas';

interface AddRoomFormProps {
  branchId: string;
  departments: Department[];
  service: OrganizationService;
  onSuccess?: () => void;
}

export function AddRoomForm({
  branchId,
  departments,
  service,
  onSuccess,
}: AddRoomFormProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const createRoomMutation = useCreateRoom(service);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateRoomFormInput, unknown, CreateRoomFormValues>({
    resolver: zodResolver(createRoomSchema),
    defaultValues: {
      departmentId: departments[0]?.id ?? '',
      roomCode: '',
      name: '',
      roomType: 'general',
      floorLabel: '',
    },
  });

  const onSubmit = async (values: CreateRoomFormValues) => {
    setSubmitError(null);
    try {
      await createRoomMutation.mutateAsync({
        branchId,
        departmentId: values.departmentId,
        roomCode: values.roomCode,
        name: values.name,
        roomType: values.roomType,
        floorLabel: values.floorLabel || undefined,
      });
      reset({
        departmentId: values.departmentId,
        roomCode: '',
        name: '',
        roomType: values.roomType,
        floorLabel: '',
      });
      onSuccess?.();
    } catch (error) {
      setSubmitError(normalizeServiceError(error).message);
    }
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className="space-y-4 rounded-xl border border-border bg-muted/20 p-4"
    >
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-foreground">
          Add Department Room
        </h3>
        <p className="text-xs text-muted-foreground">
          Rooms are strictly scoped to a department within this branch.
        </p>
      </div>

      {submitError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>Unable to Create Room</AlertTitle>
          <AlertDescription>{submitError}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="room-department">Department</Label>
          <select
            id="room-department"
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            {...register('departmentId')}
          >
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name} ({dept.code})
              </option>
            ))}
          </select>
          <FormFieldError message={errors.departmentId?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="room-code">Room Code</Label>
          <Input
            id="room-code"
            placeholder="e.g. DEN-02"
            aria-invalid={Boolean(errors.roomCode)}
            {...register('roomCode')}
          />
          <FormFieldError message={errors.roomCode?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="room-name">Room Name</Label>
          <Input
            id="room-name"
            placeholder="Configurable room label"
            aria-invalid={Boolean(errors.name)}
            {...register('name')}
          />
          <FormFieldError message={errors.name?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="room-type">Room Type</Label>
          <select
            id="room-type"
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            {...register('roomType')}
          >
            {ROOM_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <FormFieldError message={errors.roomType?.message} />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="room-floor">Floor / Wing Label (Optional)</Label>
          <Input
            id="room-floor"
            placeholder="e.g. Floor 1"
            aria-invalid={Boolean(errors.floorLabel)}
            {...register('floorLabel')}
          />
          <FormFieldError message={errors.floorLabel?.message} />
        </div>
      </div>

      <Button
        type="submit"
        size="sm"
        disabled={isSubmitting || departments.length === 0}
      >
        {isSubmitting ? (
          <>
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            <span>Adding Room...</span>
          </>
        ) : (
          <>
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Add Room</span>
          </>
        )}
      </Button>
    </form>
  );
}
