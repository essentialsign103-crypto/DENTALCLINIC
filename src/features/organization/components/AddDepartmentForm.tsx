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
import { useCreateDepartment } from '../hooks/useOrganizationQueries';
import {
  createDepartmentSchema,
  DEPARTMENT_TYPE_OPTIONS,
  type CreateDepartmentFormInput,
  type CreateDepartmentFormValues,
} from '../schemas/organization.schemas';

interface AddDepartmentFormProps {
  branchId: string;
  service: OrganizationService;
  onSuccess?: () => void;
}

export function AddDepartmentForm({
  branchId,
  service,
  onSuccess,
}: AddDepartmentFormProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const createDepartmentMutation = useCreateDepartment(service);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<
    CreateDepartmentFormInput,
    unknown,
    CreateDepartmentFormValues
  >({
    resolver: zodResolver(createDepartmentSchema),
    defaultValues: {
      code: '',
      name: '',
      departmentType: 'dental',
      description: '',
    },
  });

  const onSubmit = async (values: CreateDepartmentFormValues) => {
    setSubmitError(null);
    try {
      await createDepartmentMutation.mutateAsync({
        branchId,
        code: values.code,
        name: values.name,
        departmentType: values.departmentType,
        description: values.description || undefined,
      });
      reset();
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
          Add Branch Department
        </h3>
        <p className="text-xs text-muted-foreground">
          Create a configurable clinical or operational department scoped to
          this branch.
        </p>
      </div>

      {submitError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>Unable to Create Department</AlertTitle>
          <AlertDescription>{submitError}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="dept-code">Department Code</Label>
          <Input
            id="dept-code"
            placeholder="e.g. ORTHO"
            aria-invalid={Boolean(errors.code)}
            {...register('code')}
          />
          <FormFieldError message={errors.code?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="dept-name">Department Name</Label>
          <Input
            id="dept-name"
            placeholder="Department display name"
            aria-invalid={Boolean(errors.name)}
            {...register('name')}
          />
          <FormFieldError message={errors.name?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="dept-type">Department Type</Label>
          <select
            id="dept-type"
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            {...register('departmentType')}
          >
            {DEPARTMENT_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <FormFieldError message={errors.departmentType?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="dept-description">Description (Optional)</Label>
          <Input
            id="dept-description"
            placeholder="Brief scope summary"
            aria-invalid={Boolean(errors.description)}
            {...register('description')}
          />
          <FormFieldError message={errors.description?.message} />
        </div>
      </div>

      <Button type="submit" size="sm" disabled={isSubmitting}>
        {isSubmitting ? (
          <>
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            <span>Adding Department...</span>
          </>
        ) : (
          <>
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Add Department</span>
          </>
        )}
      </Button>
    </form>
  );
}
