import { Badge } from '@/components/ui/badge';
import type {
  DepartmentOrderStatusValue,
  JourneyStatusValue,
} from '@/types/journey';

const JOURNEY_STATUS_META: Record<
  JourneyStatusValue,
  { label: string; className: string }
> = {
  active: {
    label: 'Active',
    className: 'border-sky-300 bg-sky-50 text-sky-900',
  },
  awaiting_department: {
    label: 'Awaiting Department',
    className: 'border-amber-300 bg-amber-50 text-amber-900',
  },
  in_department: {
    label: 'In Department',
    className: 'border-indigo-300 bg-indigo-50 text-indigo-900',
  },
  returning: {
    label: 'Returning Referral',
    className: 'border-purple-300 bg-purple-50 text-purple-900',
  },
  completed: {
    label: 'Completed',
    className: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'border-rose-300 bg-rose-50 text-rose-900',
  },
};

const ORDER_STATUS_META: Record<
  DepartmentOrderStatusValue,
  { label: string; className: string }
> = {
  created: {
    label: 'Draft / Created',
    className: 'border-slate-300 bg-slate-50 text-slate-800',
  },
  sent: {
    label: 'Sent (Not Arrived)',
    className: 'border-amber-300 bg-amber-50 text-amber-900',
  },
  received: {
    label: 'Received',
    className: 'border-amber-300 bg-amber-50 text-amber-900',
  },
  acknowledged: {
    label: 'Acknowledged',
    className: 'border-sky-300 bg-sky-50 text-sky-900',
  },
  patient_waiting: {
    label: 'Patient Waiting',
    className: 'border-sky-300 bg-sky-50 text-sky-900',
  },
  patient_arrived: {
    label: 'Patient Arrived',
    className: 'border-teal-300 bg-teal-50 text-teal-900',
  },
  in_service: {
    label: 'In Service',
    className: 'border-indigo-300 bg-indigo-50 text-indigo-900',
  },
  completed: {
    label: 'Completed',
    className: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  },
  returned_to_requesting_department: {
    label: 'Returned to Clinician',
    className: 'border-purple-300 bg-purple-50 text-purple-900',
  },
  rejected: {
    label: 'Rejected',
    className: 'border-rose-300 bg-rose-50 text-rose-900',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'border-rose-300 bg-rose-50 text-rose-900',
  },
  on_hold: {
    label: 'On Hold',
    className: 'border-orange-300 bg-orange-50 text-orange-900',
  },
};

export function JourneyStatusBadge({ status }: { status: JourneyStatusValue }) {
  const meta = JOURNEY_STATUS_META[status] ?? {
    label: status,
    className: 'border-border bg-muted text-foreground',
  };
  return (
    <Badge variant="outline" className={meta.className}>
      {meta.label}
    </Badge>
  );
}

export function DepartmentOrderStatusBadge({
  status,
}: {
  status: DepartmentOrderStatusValue;
}) {
  const meta = ORDER_STATUS_META[status] ?? {
    label: status,
    className: 'border-border bg-muted text-foreground',
  };
  return (
    <Badge variant="outline" className={meta.className}>
      {meta.label}
    </Badge>
  );
}
