import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Building2, CheckCircle2, Save, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router-dom';
import { FormFieldError } from '@/components/forms/FormFieldError';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '@/components/shared/StateFeedback';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/features/authentication/context/authContext';
import { useBranch } from '@/features/organization/hooks/useOrganizationQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  supabaseSchedulingService,
  type SchedulingService,
} from '@/services/scheduling/schedulingService';
import { WorkingPeriodsEditorCard } from '../components/WorkingPeriodsEditorCard';
import {
  useBranchWorkingHours,
  useSetBranchWorkingHours,
  useUpsertBranchScheduleSettings,
} from '../hooks/useSchedulingQueries';
import { branchScheduleSettingsSchema } from '../schemas/scheduling.schemas';
import {
  COMMON_CLINIC_TIMEZONES,
  normalizePeriodRowsToInputs,
} from '../utils/schedulingConstants';

interface BranchSchedulePageProps {
  schedulingService?: SchedulingService;
  organizationService?: OrganizationService;
}

export function BranchSchedulePage({
  schedulingService = supabaseSchedulingService,
  organizationService = supabaseOrganizationService,
}: BranchSchedulePageProps) {
  const { branchId = '' } = useParams<{ branchId: string }>();
  const { hasPermission } = useAuth();
  const canView = hasPermission('scheduling.view', branchId);
  const canManage = hasPermission('scheduling.manage_branch', branchId);

  const branchQuery = useBranch(organizationService, branchId, canView);
  const hoursQuery = useBranchWorkingHours(
    branchId || undefined,
    schedulingService,
    canView,
  );

  const settingsMutation = useUpsertBranchScheduleSettings(schedulingService);
  const hoursMutation = useSetBranchWorkingHours(schedulingService);

  const [settingsSaved, setSettingsSaved] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const branch = branchQuery.data ?? null;

  const settingsForm = useForm({
    resolver: zodResolver(branchScheduleSettingsSchema),
    values: branch
      ? {
          timezone: branch.timezone,
          requireExplicitSchedule: Boolean(branch.requireExplicitSchedule),
          defaultSlotIntervalMinutes: branch.defaultSlotIntervalMinutes ?? 30,
        }
      : {
          timezone: 'Africa/Addis_Ababa',
          requireExplicitSchedule: false,
          defaultSlotIntervalMinutes: 30,
        },
  });

  if (!canView) {
    return (
      <Alert>
        <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
        <AlertTitle>Branch Schedule Access Restricted</AlertTitle>
        <AlertDescription>
          Requires <code>scheduling.view</code> in this branch.
        </AlertDescription>
      </Alert>
    );
  }

  if (branchQuery.isLoading || hoursQuery.isLoading) {
    return <LoadingState label="Loading branch operating schedule..." />;
  }

  if (branchQuery.error || hoursQuery.error) {
    return (
      <ErrorState
        message={
          normalizeServiceError(branchQuery.error ?? hoursQuery.error).message
        }
      />
    );
  }

  if (!branch) {
    return (
      <EmptyState
        title="Branch Not Found"
        description="Target clinic branch was not found in your scope."
      />
    );
  }

  const handleSaveSettings = async (values: {
    timezone: string;
    requireExplicitSchedule: boolean;
    defaultSlotIntervalMinutes: unknown;
  }) => {
    setSettingsError(null);
    setSettingsSaved(false);
    try {
      await settingsMutation.mutateAsync({
        branchId: branch.id,
        timezone: values.timezone,
        requireExplicitSchedule: values.requireExplicitSchedule,
        defaultSlotIntervalMinutes: Number(values.defaultSlotIntervalMinutes),
      });
      setSettingsSaved(true);
    } catch (err) {
      setSettingsError(normalizeServiceError(err).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/scheduling">
                <ArrowLeft className="mr-1 size-4" aria-hidden="true" />
                Scheduling Hub
              </Link>
            </Button>
            <Badge variant="secondary" className="font-mono">
              {branch.code}
            </Badge>
            {(hoursQuery.data?.length ?? 0) === 0 ? (
              <Badge variant="destructive">
                Unconfigured — Operating Hours Required
              </Badge>
            ) : null}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {branch.name} — Branch Operating Schedule
          </h1>
          <p className="text-sm text-muted-foreground">
            Configure branch IANA timezone, default booking grid interval, strict
            enforcement mode, and recurring branch hours.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to={`/organization/branches/${branch.id}`}>Branch Overview</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="size-4 text-primary" aria-hidden="true" />
            Timezone &amp; Branch Scheduling Policy
          </CardTitle>
          <CardDescription>
            All appointments and working sessions at {branch.name} are evaluated
            strictly inside the branch&apos;s configured IANA timezone.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {settingsError ? (
            <Alert variant="destructive">
              <AlertTitle>Unable to Update Branch Settings</AlertTitle>
              <AlertDescription>{settingsError}</AlertDescription>
            </Alert>
          ) : null}
          {settingsSaved ? (
            <Alert className="border-emerald-300 bg-emerald-50/70">
              <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
              <AlertTitle className="text-emerald-900">Settings Saved</AlertTitle>
            </Alert>
          ) : null}

          <form
            onSubmit={settingsForm.handleSubmit(handleSaveSettings)}
            className="grid gap-4 sm:grid-cols-3"
          >
            <div className="space-y-1.5">
              <Label htmlFor="branch-tz">Branch IANA Timezone</Label>
              <Input
                id="branch-tz"
                list="clinic-iana-timezones"
                disabled={!canManage}
                {...settingsForm.register('timezone')}
              />
              <datalist id="clinic-iana-timezones">
                {COMMON_CLINIC_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz} />
                ))}
              </datalist>
              <FormFieldError
                message={settingsForm.formState.errors.timezone?.message}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="branch-slot-interval">
                Default Slot Interval (min)
              </Label>
              <Input
                id="branch-slot-interval"
                type="number"
                min={5}
                max={120}
                disabled={!canManage}
                {...settingsForm.register('defaultSlotIntervalMinutes')}
              />
            </div>

            <div className="flex flex-col justify-between space-y-2 rounded-md border border-border p-3">
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  {...settingsForm.register('requireExplicitSchedule')}
                />
                <span>
                  Require explicit working hours before accepting bookings
                </span>
              </label>
              {canManage ? (
                <Button
                  type="submit"
                  size="sm"
                  disabled={settingsMutation.isPending}
                >
                  <Save className="mr-1.5 size-4" aria-hidden="true" />
                  Save Policy
                </Button>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>

      <WorkingPeriodsEditorCard
        title="Branch Weekly Operating Hours & Breaks"
        description="Configure opening sessions, midday breaks, and closed days without affecting other clinic branches."
        initialPeriods={normalizePeriodRowsToInputs(hoursQuery.data ?? [])}
        canManage={canManage}
        isSaving={hoursMutation.isPending}
        onSave={async (periods) => {
          await hoursMutation.mutateAsync({ branchId: branch.id, periods });
        }}
      />
    </div>
  );
}
