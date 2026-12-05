import {
  ArrowRight,
  CheckCircle2,
  Database,
  Layers,
  Lock,
  Network,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useRuntimeConfig } from '@/app/providers/RuntimeConfigProvider';
import { useAuth } from '@/features/authentication/context/authContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { BackendReadinessAlert } from '../components/BackendReadinessAlert';
import { ROADMAP_STEPS } from '../data/roadmapSummary';

const foundationCapabilities = [
  {
    title: 'Modular React + TypeScript Shell',
    description:
      'Feature-sliced directory layout with strict TypeScript, React Router navigation, and safe Error Boundary recovery.',
    icon: Layers,
    status: 'Ready',
  },
  {
    title: 'Design System & Accessibility',
    description:
      'Tailwind CSS v4 clinical theme tokens paired with reusable shadcn/ui components and responsive layouts.',
    icon: ShieldCheck,
    status: 'Ready',
  },
  {
    title: 'Query & Reconnection Layer',
    description:
      'TanStack Query client configured with reconnection refetching, non-retryable error handling, and cache defaults.',
    icon: Network,
    status: 'Ready',
  },
  {
    title: 'Validation & Idempotency Core',
    description:
      'React Hook Form + Zod schema pipeline and idempotency key utilities prepared to protect clinical mutations.',
    icon: Lock,
    status: 'Ready',
  },
  {
    title: 'Authenticated Session & Audit Guard',
    description:
      'Supabase Auth PKCE session management, admin-provisioned access, password reset, user_profiles RLS, and immutable auth audit logging.',
    icon: Database,
    status: 'Active',
  },
];

const architecturalGuardrails = [
  'Separate permanent patient identity, branch registration, individual visit, and department order tables.',
  'Atomic backend PostgreSQL sequence/transaction ID generation — never generated on the client.',
  'Backend-enforced PostgreSQL Row Level Security (RLS) for branch and role isolation.',
  'Data-driven configurable workflows and room definitions without hardcoded branch or room identifiers.',
  'Immutable clinical record audit trails and independent clinical vs financial completion states.',
];

export function FoundationHomePage() {
  const runtimeConfig = useRuntimeConfig();
  const { hasPermission } = useAuth();
  const completedCount = ROADMAP_STEPS.filter(
    (step) => step.status === 'completed',
  ).length;
  const canSeeOrg =
    hasPermission('organization.view') || hasPermission('branches.view');
  const canSeeEmployees = hasPermission('employees.view');
  const canSeePatients =
    hasPermission('patients.view') || hasPermission('patients.search');
  const canSeeRequests = hasPermission('patient_registrations.view');
  const canSeeReception = hasPermission('reception.dashboard.view');
  const canSeeAppointments = hasPermission('appointments.view');
  const canSeeQueues = hasPermission('queues.view');
  const canSeeScheduling = hasPermission('scheduling.view');

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-6 shadow-xs">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge>Phase 3 — Step 8</Badge>
              <Badge variant="outline">
                {completedCount} of {ROADMAP_STEPS.length} Steps Complete
              </Badge>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              {runtimeConfig.appName}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
              Digital Clinic Management System authenticated foundation
              workspace. Built as a portable, multi-branch platform connecting
              reception, triage, dental rooms, investigation, treatment,
              pharmacy, billing, inventory, and central oversight.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {canSeeReception ? (
              <Button asChild>
                <Link to="/reception">
                  Reception Dashboard
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            ) : null}
            {canSeeAppointments ? (
              <Button asChild variant="outline">
                <Link to="/appointments">Appointments</Link>
              </Button>
            ) : null}
            {canSeeQueues ? (
              <Button asChild variant="outline">
                <Link to="/department-queues">Department Queues</Link>
              </Button>
            ) : null}
            {canSeeScheduling ? (
              <Button asChild variant="outline">
                <Link to="/scheduling">Schedules &amp; Availability</Link>
              </Button>
            ) : null}
            {canSeePatients ? (
              <Button asChild variant={canSeeReception ? 'outline' : 'default'}>
                <Link to="/patients">
                  Patient Search
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            ) : null}
            {canSeeRequests ? (
              <Button asChild variant="outline">
                <Link to="/patients/requests">Registration Requests</Link>
              </Button>
            ) : null}
            {canSeeOrg ? (
              <Button asChild variant={canSeePatients ? 'outline' : 'default'}>
                <Link to="/organization">
                  Organization &amp; Branches
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            ) : null}
            {canSeeEmployees ? (
              <Button asChild variant="outline">
                <Link to="/staff/employees">Staff Directory</Link>
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link to="/roadmap">View Roadmap</Link>
            </Button>
          </div>
        </div>
      </section>

      <BackendReadinessAlert />

      <section aria-labelledby="foundation-capabilities-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2
            id="foundation-capabilities-heading"
            className="text-base font-semibold text-foreground"
          >
            Phase 1 Foundation Capabilities
          </h2>
          <span className="text-xs text-muted-foreground">
            Frontend architecture baseline
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {foundationCapabilities.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.title} size="sm">
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="size-4" aria-hidden="true" />
                    </div>
                    <Badge variant="secondary">{item.status}</Badge>
                  </div>
                  <CardTitle className="pt-2">{item.title}</CardTitle>
                  <CardDescription>{item.description}</CardDescription>
                </CardHeader>
              </Card>
            );
          })}
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Confirmed Architectural Guardrails</CardTitle>
          <CardDescription>
            Core system invariants enforced across all upcoming phases
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2.5">
            {architecturalGuardrails.map((rule) => (
              <li
                key={rule}
                className="flex items-start gap-2.5 text-sm text-foreground"
              >
                <CheckCircle2
                  className="mt-0.5 size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span>{rule}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
