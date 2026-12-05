import { Badge } from '@/components/ui/badge';
import type { AppointmentStatus, ReceptionVisitStatus } from '@/types/reception';

const APT_META: Record<
  AppointmentStatus,
  { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  scheduled: { label: 'Scheduled', variant: 'outline' },
  confirmed: { label: 'Confirmed', variant: 'default' },
  rescheduled: { label: 'Rescheduled', variant: 'secondary' },
  checked_in: { label: 'Checked In', variant: 'default' },
  completed: { label: 'Completed', variant: 'secondary' },
  no_show: { label: 'No-Show', variant: 'destructive' },
  cancelled: { label: 'Cancelled', variant: 'destructive' },
};

const VISIT_META: Record<
  ReceptionVisitStatus,
  { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  registered: { label: 'Registered', variant: 'outline' },
  checked_in: { label: 'Checked In', variant: 'default' },
  awaiting_next_step: { label: 'Awaiting Next Step', variant: 'secondary' },
  in_progress: { label: 'In Progress', variant: 'default' },
  completed: { label: 'Completed', variant: 'secondary' },
  closed: { label: 'Closed', variant: 'outline' },
  cancelled: { label: 'Cancelled', variant: 'destructive' },
};

export function AppointmentStatusBadge({
  status,
}: {
  status: AppointmentStatus;
}) {
  const meta = APT_META[status];
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

export function VisitStatusBadge({ status }: { status: ReceptionVisitStatus }) {
  const meta = VISIT_META[status];
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}
