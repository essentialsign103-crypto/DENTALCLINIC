import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Loader2,
  Phone,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { useMemo, useState } from 'react';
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
import { useBranches } from '@/features/organization/hooks/useOrganizationQueries';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseOrganizationService,
  type OrganizationService,
} from '@/services/organization/organizationService';
import {
  supabasePatientService,
  type PatientService,
} from '@/services/patients/patientService';
import {
  usePatientBranchRegistrations,
  usePatientContacts,
  usePatientProfile,
  usePatientVisits,
  useUpdatePatientDetails,
} from '../hooks/usePatientQueries';
import {
  updatePatientProfileSchema,
  type UpdatePatientProfileFormValues,
} from '../schemas/patient.schemas';

interface PatientProfilePageProps {
  patientService?: PatientService;
  organizationService?: OrganizationService;
}

export function PatientProfilePage({
  patientService = supabasePatientService,
  organizationService = supabaseOrganizationService,
}: PatientProfilePageProps) {
  const { patientId } = useParams<{ patientId: string }>();
  const { hasPermission } = useAuth();
  const canViewPatients = hasPermission('patients.view');
  const canUpdatePatients = hasPermission('patients.update');
  const canViewRegistrations = hasPermission('patient_registrations.view');
  const canWalkIn = hasPermission('patient_registrations.create');
  const canViewVisits = hasPermission('visits.view');
  const canBookAppointment = hasPermission('appointments.create');
  const canCheckIn = hasPermission('visits.check_in');

  const patientQuery = usePatientProfile(
    patientId,
    patientService,
    canViewPatients,
  );
  const contactsQuery = usePatientContacts(
    patientId,
    patientService,
    canViewPatients,
  );
  const registrationsQuery = usePatientBranchRegistrations(
    patientId,
    patientService,
    canViewPatients && canViewRegistrations,
  );
  const visitsQuery = usePatientVisits(
    patientId,
    patientService,
    canViewPatients && canViewVisits,
  );
  const branchesQuery = useBranches(organizationService, canViewPatients);
  const updateMutation = useUpdatePatientDetails(patientService);

  const [isEditing, setIsEditing] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState(false);

  const branchMap = useMemo(() => {
    const map = new Map<string, { code: string; name: string }>();
    for (const b of branchesQuery.data ?? []) {
      map.set(b.id, { code: b.code, name: b.name });
    }
    return map;
  }, [branchesQuery.data]);

  const patient = patientQuery.data ?? null;

  const editForm = useForm<UpdatePatientProfileFormValues>({
    resolver: zodResolver(updatePatientProfileSchema),
    values: patient
      ? {
          firstName: patient.firstName,
          middleName: patient.middleName ?? '',
          lastName: patient.lastName,
          dateOfBirth: patient.dateOfBirth ?? '',
          sex: patient.sex,
          phone: patient.phone,
          alternativePhone: patient.alternativePhone ?? '',
          email: patient.email ?? '',
          city: patient.city ?? '',
          subcity: patient.subcity ?? '',
          addressLine: patient.addressLine ?? '',
          emergencyContactName: patient.emergencyContactName ?? '',
          emergencyContactPhone: patient.emergencyContactPhone ?? '',
          emergencyContactRelation: patient.emergencyContactRelation ?? '',
        }
      : {
          firstName: '',
          middleName: '',
          lastName: '',
          dateOfBirth: '',
          sex: 'unknown',
          phone: '',
          alternativePhone: '',
          email: '',
          city: '',
          subcity: '',
          addressLine: '',
          emergencyContactName: '',
          emergencyContactPhone: '',
          emergencyContactRelation: '',
        },
  });

  if (!canViewPatients) {
    return (
      <Alert>
        <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
        <AlertTitle>Patient Profile Restricted</AlertTitle>
        <AlertDescription>
          PostgreSQL RLS requires active <code>patients.view</code> authorization
          within a branch where the patient is registered.
        </AlertDescription>
      </Alert>
    );
  }

  if (patientQuery.isLoading) {
    return (
      <LoadingState label="Loading patient profile and branch registrations..." />
    );
  }

  if (patientQuery.isError) {
    return (
      <ErrorState
        title="Unable to load patient profile"
        message={normalizeServiceError(patientQuery.error).message}
        onRetry={() => void patientQuery.refetch()}
      />
    );
  }

  if (!patient) {
    return (
      <EmptyState
        title="Patient record not found"
        description="The patient does not exist or is not registered in your authorized branches."
      />
    );
  }

  const handleSaveProfile = async (values: UpdatePatientProfileFormValues) => {
    setEditError(null);
    setEditSuccess(false);
    try {
      await updateMutation.mutateAsync({
        patientId: patient.id,
        firstName: values.firstName,
        middleName: values.middleName,
        lastName: values.lastName,
        dateOfBirth: values.dateOfBirth || undefined,
        sex: values.sex,
        phone: values.phone,
        alternativePhone: values.alternativePhone,
        email: values.email,
        city: values.city,
        subcity: values.subcity,
        addressLine: values.addressLine,
        emergencyContactName: values.emergencyContactName,
        emergencyContactPhone: values.emergencyContactPhone,
        emergencyContactRelation: values.emergencyContactRelation,
      });
      setIsEditing(false);
      setEditSuccess(true);
    } catch (error) {
      setEditError(normalizeServiceError(error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/patients">
                <ArrowLeft className="mr-1 size-4" aria-hidden="true" />
                Back to Search
              </Link>
            </Button>
            <Badge variant="outline" className="font-mono text-xs">
              {patient.patientNumber}
            </Badge>
            <Badge variant="secondary">
              {patient.identityVerificationStatus}
            </Badge>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {patient.fullName}
          </h1>
          <p className="text-xs text-muted-foreground">
            Permanent Global Identity · Created{' '}
            {new Date(patient.createdAt).toLocaleString()}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canUpdatePatients ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsEditing((prev) => !prev);
                setEditSuccess(false);
              }}
            >
              <Edit3 className="mr-1.5 size-4" aria-hidden="true" />
              {isEditing ? 'Cancel Edit' : 'Edit Demographics'}
            </Button>
          ) : null}
          {canBookAppointment ? (
            <Button asChild variant="outline">
              <Link to={`/appointments/new?patientId=${patient.id}`}>
                <CalendarClock className="mr-1.5 size-4" aria-hidden="true" />
                Book Appointment
              </Link>
            </Button>
          ) : null}
          {canCheckIn ? (
            <Button asChild variant="outline">
              <Link to={`/reception/check-in?patientId=${patient.id}`}>
                <CheckCircle2 className="mr-1.5 size-4" aria-hidden="true" />
                Check In Arrival
              </Link>
            </Button>
          ) : null}
          {canWalkIn ? (
            <Button asChild>
              <Link to={`/patients/register?patientId=${patient.id}`}>
                <UserPlus className="mr-1.5 size-4" aria-hidden="true" />
                Register at Branch / Walk-In Visit
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      {editSuccess ? (
        <Alert className="border-emerald-300 bg-emerald-50/70">
          <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
          <AlertTitle className="text-emerald-900">
            Patient Profile Updated
          </AlertTitle>
          <AlertDescription className="text-emerald-900">
            Permitted demographic changes were saved and audited.
          </AlertDescription>
        </Alert>
      ) : null}

      {isEditing ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Edit Permitted Demographic &amp; Contact Information
            </CardTitle>
            <CardDescription>
              Permanent Patient ID ({patient.patientNumber}) cannot be changed.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {editError ? (
              <Alert variant="destructive" className="mb-4">
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertTitle>Update Failed</AlertTitle>
                <AlertDescription>{editError}</AlertDescription>
              </Alert>
            ) : null}

            <form
              onSubmit={editForm.handleSubmit(handleSaveProfile)}
              noValidate
              className="space-y-4"
            >
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-first-name">First Name *</Label>
                  <Input
                    id="edit-first-name"
                    {...editForm.register('firstName')}
                  />
                  <FormFieldError
                    message={editForm.formState.errors.firstName?.message}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-middle-name">Middle Name</Label>
                  <Input
                    id="edit-middle-name"
                    {...editForm.register('middleName')}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-last-name">Last Name *</Label>
                  <Input
                    id="edit-last-name"
                    {...editForm.register('lastName')}
                  />
                  <FormFieldError
                    message={editForm.formState.errors.lastName?.message}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-phone">Primary Phone *</Label>
                  <Input
                    id="edit-phone"
                    type="tel"
                    {...editForm.register('phone')}
                  />
                  <FormFieldError
                    message={editForm.formState.errors.phone?.message}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-dob">Date of Birth</Label>
                  <Input
                    id="edit-dob"
                    type="date"
                    {...editForm.register('dateOfBirth')}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-sex">Sex</Label>
                  <select
                    id="edit-sex"
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                    {...editForm.register('sex')}
                  >
                    <option value="unknown">Unknown</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-alt-phone">Alternative Phone</Label>
                  <Input
                    id="edit-alt-phone"
                    {...editForm.register('alternativePhone')}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-email">Email</Label>
                  <Input id="edit-email" {...editForm.register('email')} />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-city">City</Label>
                  <Input id="edit-city" {...editForm.register('city')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-subcity">Sub-City</Label>
                  <Input id="edit-subcity" {...editForm.register('subcity')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-address">Address Line</Label>
                  <Input
                    id="edit-address"
                    {...editForm.register('addressLine')}
                  />
                </div>
              </div>

              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? (
                  <>
                    <Loader2
                      className="mr-1.5 size-4 animate-spin"
                      aria-hidden="true"
                    />
                    Saving...
                  </>
                ) : (
                  'Save Patient Details'
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Phone className="size-4 text-primary" aria-hidden="true" />
              Identity &amp; Contact Information
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Primary Phone</p>
              <p className="font-medium">{patient.phone}</p>
            </div>
            {patient.alternativePhone ? (
              <div>
                <p className="text-xs text-muted-foreground">
                  Alternative Phone
                </p>
                <p className="font-medium">{patient.alternativePhone}</p>
              </div>
            ) : null}
            <div>
              <p className="text-xs text-muted-foreground">
                Date of Birth / Sex
              </p>
              <p className="font-medium">
                {patient.dateOfBirth ?? 'Not provided'} · {patient.sex}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Email</p>
              <p className="font-medium">{patient.email ?? 'Not provided'}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Address</p>
              <p className="font-medium">
                {[patient.addressLine, patient.subcity, patient.city]
                  .filter(Boolean)
                  .join(', ') || 'Not provided'}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Emergency Contact</p>
              <p className="font-medium">
                {[
                  patient.emergencyContactName,
                  patient.emergencyContactRelation,
                  patient.emergencyContactPhone,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Not provided'}
              </p>
            </div>
            {(contactsQuery.data ?? []).length > 0 ? (
              <div className="space-y-1 border-t border-border pt-2">
                <p className="text-xs font-medium text-muted-foreground">
                  Additional Recorded Contacts
                </p>
                {(contactsQuery.data ?? []).map((c) => (
                  <p key={c.id} className="text-xs">
                    {c.contactType}: {c.contactName ?? 'Contact'} — {c.phone}
                  </p>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Building2 className="size-4 text-primary" aria-hidden="true" />
                Branch Registrations
              </CardTitle>
              <CardDescription>
                Branch-specific registrations linked to this permanent patient
                within your authorized branch scope.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {registrationsQuery.isLoading ? (
                <LoadingState label="Loading branch-scoped registration history..." />
              ) : (registrationsQuery.data ?? []).length === 0 ? (
                <EmptyState
                  title="No visible branch registrations"
                  description="Register this patient at an authorized branch to issue a branch registration ID."
                />
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border">
                  {(registrationsQuery.data ?? []).map((reg) => {
                    const branch = branchMap.get(reg.branchId);
                    return (
                      <div
                        key={reg.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold">
                              {reg.registrationNumber}
                            </span>
                            {branch ? (
                              <Badge variant="outline">
                                {branch.name} ({branch.code})
                              </Badge>
                            ) : null}
                            <Badge variant="secondary">
                              {reg.registrationSource}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Registered{' '}
                            {new Date(reg.registeredAt).toLocaleString()}
                          </p>
                        </div>
                        <Badge>{reg.registrationStatus}</Badge>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <CalendarClock
                  className="size-4 text-primary"
                  aria-hidden="true"
                />
                Visits History (Minimal Foundation)
              </CardTitle>
              <CardDescription>
                Separate per-visit identifiers (<code>YYYYMMDD-NNNNN-BRANCH</code>
                ). Clinical encounters and department journeys are managed in
                Phases 3–4.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!canViewVisits ? (
                <p className="text-xs text-muted-foreground">
                  Visit history requires <code>visits.view</code> permission.
                </p>
              ) : visitsQuery.isLoading ? (
                <LoadingState label="Loading authorized branch visit records..." />
              ) : (visitsQuery.data ?? []).length === 0 ? (
                <EmptyState
                  title="No visit records created yet"
                  description="Walk-in visits created during reception registration appear here."
                />
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border">
                  {(visitsQuery.data ?? []).map((visit) => {
                    const branch = branchMap.get(visit.branchId);
                    return (
                      <div
                        key={visit.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold">
                              {visit.visitNumber}
                            </span>
                            {branch ? (
                              <Badge variant="outline">
                                {branch.name} ({branch.code})
                              </Badge>
                            ) : null}
                            <Badge variant="secondary">{visit.visitType}</Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Registered{' '}
                            {new Date(visit.registeredAt).toLocaleString()}
                          </p>
                        </div>
                        <Badge variant="outline">{visit.visitStatus}</Badge>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
