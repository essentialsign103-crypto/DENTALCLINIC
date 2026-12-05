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
import { useCreateBranch } from '../hooks/useOrganizationQueries';
import {
  createBranchSchema,
  type CreateBranchFormInput,
  type CreateBranchFormValues,
} from '../schemas/organization.schemas';

interface AddBranchFormProps {
  organizationId: string;
  service: OrganizationService;
  onSuccess?: () => void;
}

export function AddBranchForm({
  organizationId,
  service,
  onSuccess,
}: AddBranchFormProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const createBranchMutation = useCreateBranch(service);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateBranchFormInput, unknown, CreateBranchFormValues>({
    resolver: zodResolver(createBranchSchema),
    defaultValues: {
      code: '',
      name: '',
      city: '',
      region: '',
      addressLine: '',
      timezone: 'Africa/Addis_Ababa',
    },
  });

  const onSubmit = async (values: CreateBranchFormValues) => {
    setSubmitError(null);
    try {
      await createBranchMutation.mutateAsync({
        organizationId,
        code: values.code,
        name: values.name,
        city: values.city || undefined,
        region: values.region || undefined,
        addressLine: values.addressLine || undefined,
        timezone: values.timezone,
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
          Add Clinic Branch
        </h3>
        <p className="text-xs text-muted-foreground">
          Branch codes are normalized to uppercase (e.g., 2–10 alphanumeric
          characters) and audited automatically.
        </p>
      </div>

      {submitError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertTitle>Unable to Create Branch</AlertTitle>
          <AlertDescription>{submitError}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="branch-code">Branch Code</Label>
          <Input
            id="branch-code"
            placeholder="e.g. BR"
            aria-invalid={Boolean(errors.code)}
            {...register('code')}
          />
          <FormFieldError message={errors.code?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="branch-name">Branch Name</Label>
          <Input
            id="branch-name"
            placeholder="Branch display name"
            aria-invalid={Boolean(errors.name)}
            {...register('name')}
          />
          <FormFieldError message={errors.name?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="branch-city">City</Label>
          <Input
            id="branch-city"
            placeholder="Optional city"
            aria-invalid={Boolean(errors.city)}
            {...register('city')}
          />
          <FormFieldError message={errors.city?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="branch-region">Region</Label>
          <Input
            id="branch-region"
            placeholder="Optional region"
            aria-invalid={Boolean(errors.region)}
            {...register('region')}
          />
          <FormFieldError message={errors.region?.message} />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="branch-address">Address (Optional)</Label>
          <Input
            id="branch-address"
            placeholder="Street or landmark; leave blank if placeholder"
            aria-invalid={Boolean(errors.addressLine)}
            {...register('addressLine')}
          />
          <FormFieldError message={errors.addressLine?.message} />
        </div>
      </div>

      <Button type="submit" size="sm" disabled={isSubmitting}>
        {isSubmitting ? (
          <>
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            <span>Creating Branch...</span>
          </>
        ) : (
          <>
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Create Branch</span>
          </>
        )}
      </Button>
    </form>
  );
}
