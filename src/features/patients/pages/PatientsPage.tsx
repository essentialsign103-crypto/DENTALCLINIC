import {
  ChevronRight,
  Loader2,
  Search,
  ShieldAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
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
import type { PatientCandidateMatch } from '@/types/patient';
import {
  usePatients,
  useSearchPatientCandidates,
} from '../hooks/usePatientQueries';

interface PatientsPageProps {
  patientService?: PatientService;
  organizationService?: OrganizationService;
}

export function PatientsPage({
  patientService = supabasePatientService,
  organizationService = supabaseOrganizationService,
}: PatientsPageProps) {
  const { hasPermission } = useAuth();
  const canViewPatients = hasPermission('patients.view');
  const canSearchPatients = hasPermission('patients.search');
  const canWalkIn = hasPermission('patient_registrations.create');

  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<
    PatientCandidateMatch[] | null
  >(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const branchesQuery = useBranches(
    organizationService,
    canViewPatients || canSearchPatients,
  );
  const patientsQuery = usePatients(patientService, canViewPatients);
  const searchMutation = useSearchPatientCandidates(patientService);

  if (!canViewPatients && !canSearchPatients) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          Patient Search &amp; Directory
        </h1>
        <Alert>
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>Patient Records Access Restricted</AlertTitle>
          <AlertDescription>
            PostgreSQL Row Level Security denies access unless your active
            branch role grants <code>patients.view</code> or{' '}
            <code>patients.search</code>.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const handleRunSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchTerm.trim();
    if (!trimmed) {
      setSearchResults(null);
      setSearchError(null);
      return;
    }

    setSearchError(null);
    try {
      const targetBranchId =
        selectedBranchId || branchesQuery.data?.[0]?.id || null;
      const results = await searchMutation.mutateAsync({
        branchId: targetBranchId,
        searchTerm: trimmed,
      });
      setSearchResults(results);
    } catch (error) {
      setSearchError(normalizeServiceError(error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Patients &amp; Global Identity Lookup
          </h1>
          <p className="text-sm text-muted-foreground">
            Search permanent patients by Patient ID (<code>DSD-P-*</code>),
            Branch Registration Number (<code>0000125-AA</code>), name, or
            phone number before creating a walk-in registration.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to="/patients/requests">Verification Queue</Link>
          </Button>
          {canWalkIn ? (
            <Button asChild>
              <Link to="/patients/register">
                <UserPlus className="mr-1.5 size-4" aria-hidden="true" />
                Walk-In Registration
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      {canSearchPatients ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Search className="size-4 text-primary" aria-hidden="true" />
              Search Existing Patients
            </CardTitle>
            <CardDescription>
              Detects global patient identities across branches to prevent
              duplicate patient records.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              onSubmit={(e) => void handleRunSearch(e)}
              className="grid gap-3 md:grid-cols-4"
            >
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Patient ID, reg number, full name, or phone..."
                className="md:col-span-2"
                aria-label="Search patients"
              />
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                aria-label="Branch search context"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">
                  {branchesQuery.data?.[0]
                    ? `Default (${branchesQuery.data[0].code})`
                    : 'Authorized Scope'}
                </option>
                {(branchesQuery.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
              <Button type="submit" disabled={searchMutation.isPending}>
                {searchMutation.isPending ? (
                  <Loader2
                    className="mr-1.5 size-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Search className="mr-1.5 size-4" aria-hidden="true" />
                )}
                Search
              </Button>
            </form>

            {searchError ? (
              <Alert variant="destructive">
                <AlertTitle>Search Failed</AlertTitle>
                <AlertDescription>{searchError}</AlertDescription>
              </Alert>
            ) : null}

            {searchResults !== null ? (
              searchResults.length === 0 ? (
                <EmptyState
                  title="No matching patients found"
                  description="You may proceed to Walk-In Registration to create a new patient record."
                />
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border">
                  {searchResults.map((match) => (
                    <div
                      key={match.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-sm"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-foreground">
                            {match.fullName}
                          </span>
                          <Badge variant="outline">{match.patientNumber}</Badge>
                          {match.registeredBranchCodes.map((code) => (
                            <Badge key={code} variant="secondary">
                              {code}
                            </Badge>
                          ))}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Phone: {match.phone} · DOB:{' '}
                          {match.dateOfBirth ?? 'Not specified'} · Reasons:{' '}
                          {match.matchReasons.join(', ')}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {canWalkIn && !match.hasSelectedBranchRegistration ? (
                          <Button asChild size="sm" variant="outline">
                            <Link to={`/patients/register?patientId=${match.id}`}>
                              Register at Branch
                            </Link>
                          </Button>
                        ) : null}
                        {match.hasSelectedBranchRegistration ||
                        canViewPatients ? (
                          <Button asChild size="sm" variant="outline">
                            <Link to={`/patients/${match.id}`}>
                              View Profile
                              <ChevronRight
                                className="ml-1 size-4"
                                aria-hidden="true"
                              />
                            </Link>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {canViewPatients ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-4 text-primary" aria-hidden="true" />
              Patients in Authorized Branches
            </CardTitle>
            <CardDescription>
              Patients holding registrations within branches your role is
              authorized to view.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {patientsQuery.isLoading ? (
              <LoadingState label="Loading authorized patient records..." />
            ) : patientsQuery.isError ? (
              <ErrorState
                title="Unable to load patient directory"
                message={normalizeServiceError(patientsQuery.error).message}
                onRetry={() => void patientsQuery.refetch()}
              />
            ) : (patientsQuery.data ?? []).length === 0 ? (
              <EmptyState
                title="No patients registered yet"
                description="Approve an online registration request or complete a walk-in registration."
              />
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border">
                {(patientsQuery.data ?? []).map((patient) => (
                  <div
                    key={patient.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-sm"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground">
                          {patient.fullName}
                        </span>
                        <Badge variant="outline" className="font-mono text-xs">
                          {patient.patientNumber}
                        </Badge>
                        <Badge variant="secondary">
                          {patient.identityVerificationStatus}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Phone: {patient.phone} · DOB:{' '}
                        {patient.dateOfBirth ?? 'Not specified'} · Sex:{' '}
                        {patient.sex}
                      </p>
                    </div>

                    <Button asChild size="sm" variant="outline">
                      <Link to={`/patients/${patient.id}`}>
                        Open Profile
                        <ChevronRight
                          className="ml-1 size-4"
                          aria-hidden="true"
                        />
                      </Link>
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
