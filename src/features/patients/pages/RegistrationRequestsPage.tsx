import {
  ChevronRight,
  ClipboardList,
  Search,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { useMemo, useState } from 'react';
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
import type { RegistrationRequestStatus } from '@/types/patient';
import { RegistrationStatusBadge } from '../components/RegistrationStatusBadge';
import { useRegistrationRequests } from '../hooks/usePatientQueries';

interface RegistrationRequestsPageProps {
  patientService?: PatientService;
  organizationService?: OrganizationService;
}

type RequestFilterStatus = 'pending_queue' | 'all' | RegistrationRequestStatus;

const PENDING_STATUSES = new Set<RegistrationRequestStatus>([
  'submitted',
  'under_review',
  'awaiting_patient_information',
  'duplicate_suspected',
]);

export function RegistrationRequestsPage({
  patientService = supabasePatientService,
  organizationService = supabaseOrganizationService,
}: RegistrationRequestsPageProps) {
  const { hasPermission } = useAuth();
  const canViewRequests = hasPermission('patient_registrations.view');
  const canWalkInRegister = hasPermission('patient_registrations.create');

  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [statusFilter, setStatusFilter] =
    useState<RequestFilterStatus>('pending_queue');
  const [searchQuery, setSearchQuery] = useState('');

  const branchesQuery = useBranches(organizationService, canViewRequests);
  const requestsQuery = useRegistrationRequests(
    selectedBranchId || undefined,
    patientService,
    canViewRequests,
  );

  const branchMap = useMemo(() => {
    const map = new Map<string, { code: string; name: string }>();
    for (const b of branchesQuery.data ?? []) {
      map.set(b.id, { code: b.code, name: b.name });
    }
    return map;
  }, [branchesQuery.data]);

  const filteredRequests = useMemo(() => {
    const all = requestsQuery.data ?? [];
    const term = searchQuery.trim().toLowerCase();
    return all.filter((req) => {
      if (statusFilter === 'pending_queue') {
        if (!PENDING_STATUSES.has(req.requestStatus)) return false;
      } else if (statusFilter !== 'all' && req.requestStatus !== statusFilter) {
        return false;
      }

      if (!term) return true;
      return (
        req.referenceNumber.toLowerCase().includes(term) ||
        req.fullName.toLowerCase().includes(term) ||
        req.phone.toLowerCase().includes(term)
      );
    });
  }, [requestsQuery.data, searchQuery, statusFilter]);

  if (!canViewRequests) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          Online Registration Requests
        </h1>
        <Alert>
          <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>Registration Queue Access Restricted</AlertTitle>
          <AlertDescription>
            PostgreSQL Row Level Security requires{' '}
            <code>patient_registrations.view</code> for an active assigned
            branch.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Registration Verification Queue
          </h1>
          <p className="text-sm text-muted-foreground">
            Online patient registration requests routed exclusively to your
            authorized branches. Requests require verification before creating a
            branch registration.
          </p>
        </div>

        {canWalkInRegister ? (
          <Button asChild>
            <Link to="/patients/register">
              <UserPlus className="mr-1.5 size-4" aria-hidden="true" />
              Walk-In Registration
            </Link>
          </Button>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ClipboardList className="size-4 text-primary" aria-hidden="true" />
            Branch Verification Queue
          </CardTitle>
          <CardDescription>
            Filter by authorized branch, status, reference number, name, or
            phone.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search reference, name, or phone..."
                className="pl-9"
                aria-label="Search registration requests"
              />
            </div>

            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              aria-label="Filter by branch"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="">All Authorized Branches</option>
              {(branchesQuery.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as RequestFilterStatus)
              }
              aria-label="Filter by status"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="pending_queue">
                Pending Verification (Submitted / In Review / Hold)
              </option>
              <option value="all">All Statuses</option>
              <option value="submitted">Submitted</option>
              <option value="under_review">Under Review</option>
              <option value="awaiting_patient_information">
                Awaiting Patient Info
              </option>
              <option value="duplicate_suspected">Duplicate Suspected</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          {requestsQuery.isLoading ? (
            <LoadingState label="Querying branch-scoped verification queue..." />
          ) : requestsQuery.isError ? (
            <ErrorState
              title="Unable to load registration requests"
              message={normalizeServiceError(requestsQuery.error).message}
              onRetry={() => void requestsQuery.refetch()}
            />
          ) : filteredRequests.length === 0 ? (
            <EmptyState
              title="No matching registration requests"
              description="Adjust your branch or status filter to inspect processed requests."
            />
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {filteredRequests.map((req) => {
                const branch = branchMap.get(req.branchId);
                return (
                  <div
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground">
                          {req.fullName}
                        </span>
                        <Badge variant="outline" className="font-mono text-xs">
                          {req.referenceNumber}
                        </Badge>
                        {branch ? (
                          <Badge variant="secondary">
                            {branch.name} ({branch.code})
                          </Badge>
                        ) : null}
                        <RegistrationStatusBadge status={req.requestStatus} />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Phone: {req.phone} · DOB:{' '}
                        {req.dateOfBirth ?? 'Not specified'} · Submitted{' '}
                        {new Date(req.submittedAt).toLocaleString()}
                      </p>
                    </div>

                    <Button asChild size="sm" variant="outline">
                      <Link to={`/patients/requests/${req.id}`}>
                        Review Request
                        <ChevronRight className="ml-1 size-4" aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
