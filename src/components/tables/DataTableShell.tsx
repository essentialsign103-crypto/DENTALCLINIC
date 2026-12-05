import type { ReactNode } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '@/components/shared/StateFeedback';
import type { AsyncLoadStatus } from '@/types/common';

interface DataTableShellProps {
  title: string;
  description?: string;
  toolbar?: ReactNode;
  status: AsyncLoadStatus;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  errorMessage?: string;
  onRetry?: () => void;
  children: ReactNode;
}

export function DataTableShell({
  title,
  description,
  toolbar,
  status,
  isEmpty = false,
  emptyTitle = 'No records available',
  emptyDescription = 'Records will appear here once this module is populated.',
  errorMessage = 'An error occurred while loading records.',
  onRetry,
  children,
}: DataTableShellProps) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <CardTitle>{title}</CardTitle>
          {description ? (
            <CardDescription>{description}</CardDescription>
          ) : null}
        </div>
        {toolbar ? <div className="flex items-center gap-2">{toolbar}</div> : null}
      </CardHeader>
      <CardContent>
        {status === 'loading' ? <LoadingState /> : null}
        {status === 'error' ? (
          <ErrorState message={errorMessage} onRetry={onRetry} />
        ) : null}
        {status === 'success' && isEmpty ? (
          <EmptyState title={emptyTitle} description={emptyDescription} />
        ) : null}
        {status !== 'loading' && status !== 'error' && !isEmpty ? children : null}
      </CardContent>
    </Card>
  );
}
