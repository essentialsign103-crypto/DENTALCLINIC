import { Badge } from '@/components/ui/badge';
import type { RegistrationRequestStatus } from '@/types/patient';

const STATUS_META: Record<
  RegistrationRequestStatus,
  {
    label: string;
    variant: 'default' | 'secondary' | 'destructive' | 'outline';
  }
> = {
  submitted: { label: 'Submitted (Pending Review)', variant: 'outline' },
  under_review: { label: 'Under Review', variant: 'secondary' },
  awaiting_patient_information: {
    label: 'Awaiting Patient Info',
    variant: 'secondary',
  },
  duplicate_suspected: {
    label: 'Duplicate Suspected',
    variant: 'destructive',
  },
  approved: { label: 'Approved', variant: 'default' },
  rejected: { label: 'Rejected', variant: 'destructive' },
  cancelled: { label: 'Cancelled', variant: 'outline' },
};

export function RegistrationStatusBadge({
  status,
}: {
  status: RegistrationRequestStatus;
}) {
  const meta = STATUS_META[status];
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}
