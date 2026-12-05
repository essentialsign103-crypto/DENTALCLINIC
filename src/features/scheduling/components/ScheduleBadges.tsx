import { Badge } from '@/components/ui/badge';
import type { ExceptionApprovalStatus, ExceptionType } from '@/types/scheduling';
import {
  EXCEPTION_APPROVAL_LABELS,
  EXCEPTION_TYPE_LABELS,
} from '../utils/schedulingConstants';

export function ApprovalStatusBadge({
  status,
}: {
  status: ExceptionApprovalStatus;
}) {
  switch (status) {
    case 'approved':
      return (
        <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
          {EXCEPTION_APPROVAL_LABELS[status]}
        </Badge>
      );
    case 'pending':
      return (
        <Badge className="bg-amber-600 text-white hover:bg-amber-600">
          {EXCEPTION_APPROVAL_LABELS[status]}
        </Badge>
      );
    case 'rejected':
      return <Badge variant="destructive">{EXCEPTION_APPROVAL_LABELS[status]}</Badge>;
    case 'cancelled':
      return <Badge variant="outline">{EXCEPTION_APPROVAL_LABELS[status]}</Badge>;
  }
}

export function ExceptionTypeBadge({
  exceptionType,
}: {
  exceptionType: ExceptionType;
}) {
  const variant =
    exceptionType === 'special_hours' ? 'secondary' : 'outline';
  return <Badge variant={variant}>{EXCEPTION_TYPE_LABELS[exceptionType]}</Badge>;
}
