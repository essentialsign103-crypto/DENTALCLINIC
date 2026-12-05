import { Badge } from '@/components/ui/badge';
import type { QueuePriority, QueueStatus } from '@/types/queue';

const STATUS_META: Record<
  QueueStatus,
  {
    label: string;
    variant: 'default' | 'secondary' | 'destructive' | 'outline';
  }
> = {
  waiting: { label: 'Waiting', variant: 'outline' },
  called: { label: 'Called', variant: 'default' },
  recalled: { label: 'Recalled', variant: 'default' },
  arrived: { label: 'Arrived', variant: 'secondary' },
  in_service: { label: 'In Service', variant: 'default' },
  completed: { label: 'Completed', variant: 'secondary' },
  skipped: { label: 'Skipped', variant: 'destructive' },
  cancelled: { label: 'Cancelled', variant: 'destructive' },
  transferred: { label: 'Transferred', variant: 'outline' },
};

const PRIORITY_META: Record<
  QueuePriority,
  {
    label: string;
    variant: 'default' | 'secondary' | 'destructive' | 'outline';
  }
> = {
  normal: { label: 'Normal', variant: 'outline' },
  priority: { label: 'Priority', variant: 'secondary' },
  urgent: { label: 'Urgent', variant: 'default' },
  emergency: { label: 'Emergency', variant: 'destructive' },
};

export function QueueStatusBadge({ status }: { status: QueueStatus }) {
  const meta = STATUS_META[status] ?? {
    label: status,
    variant: 'outline' as const,
  };
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

export function QueuePriorityBadge({ priority }: { priority: QueuePriority }) {
  const meta = PRIORITY_META[priority] ?? {
    label: priority,
    variant: 'outline' as const,
  };
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}
