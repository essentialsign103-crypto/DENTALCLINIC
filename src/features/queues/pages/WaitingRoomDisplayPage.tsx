import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Maximize2,
  Minimize2,
  Monitor,
  Radio,
  ShieldAlert,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useRuntimeConfig } from '@/app/providers/RuntimeConfigProvider';
import { EmptyState, ErrorState, LoadingState } from '@/components/shared/StateFeedback';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/authentication/context/authContext';
import { normalizeServiceError } from '@/services/api/client';
import {
  supabaseQueueService,
  type QueueService,
} from '@/services/queue/queueService';
import { QueuePriorityBadge, QueueStatusBadge } from '../components/QueueBadges';
import { queueKeys, useDisplayBoardRealtimeSync } from '../hooks/useQueueQueries';

interface WaitingRoomDisplayPageProps {
  queueService?: QueueService;
}

export function WaitingRoomDisplayPage({
  queueService = supabaseQueueService,
}: WaitingRoomDisplayPageProps) {
  const { branchCode = '', departmentCode = '' } = useParams<{
    branchCode: string;
    departmentCode: string;
  }>();
  const [searchParams] = useSearchParams();
  const rawToken = searchParams.get('token')?.trim() ?? '';

  const runtimeConfig = useRuntimeConfig();
  const { session, status, hasPermission } = useAuth();
  const authLoading = status === 'loading';
  const queryClient = useQueryClient();

  const canUseStaffDisplay =
    !rawToken && Boolean(session) && hasPermission('queues.display.view');
  const displayMode = rawToken ? 'kiosk' : 'staff';

  const [isFullscreen, setIsFullscreen] = useState(false);

  const queryKey = queueKeys.displayBoard(
    branchCode.toUpperCase(),
    departmentCode.toUpperCase(),
    displayMode,
  );

  const boardQuery = useQuery({
    queryKey,
    queryFn: () =>
      rawToken
        ? queueService.fetchPublicDisplay(branchCode, departmentCode, rawToken)
        : queueService.fetchAuthenticatedDisplay(branchCode, departmentCode),
    enabled:
      Boolean(branchCode && departmentCode) &&
      (Boolean(rawToken) || (!authLoading && canUseStaffDisplay)),
    refetchInterval: rawToken ? 15000 : false,
  });

  const handleRefresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  const board = boardQuery.data;

  useDisplayBoardRealtimeSync(
    board?.branchId,
    board?.departmentId,
    queueService === supabaseQueueService ? board?.realtimeTopic : undefined,
    Boolean(
      board &&
        canUseStaffDisplay &&
        queueService === supabaseQueueService,
    ),
    handleRefresh,
  );

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Fullscreen API may be unsupported in embedded test runners
    }
  };

  if (!rawToken && authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 p-6 text-slate-100">
        <LoadingState label="Initializing clinic display screen..." />
      </div>
    );
  }

  if (!rawToken && !canUseStaffDisplay) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
        <Alert className="max-w-lg border-slate-700 bg-slate-900 text-slate-100">
          <ShieldAlert className="size-5 text-amber-400" aria-hidden="true" />
          <AlertTitle>Waiting-Room Display Authorization Required</AlertTitle>
          <AlertDescription className="text-slate-300">
            This privacy-safe display requires either a valid branch/department
            kiosk display token (<code>?token=...</code>) or an authenticated
            staff session with <code>queues.display.view</code>. No patient or
            queue details are exposed publicly without authorization.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const nowCalling = (board?.items ?? []).filter((item) =>
    ['called', 'recalled'].includes(item.queueStatus),
  );
  const inProgressOrArrived = (board?.items ?? []).filter((item) =>
    ['arrived', 'in_service'].includes(item.queueStatus),
  );
  const waitingItems = (board?.items ?? []).filter(
    (item) => item.queueStatus === 'waiting',
  );

  return (
    <div
      className="min-h-screen bg-slate-950 p-6 text-slate-50"
      data-testid="waiting-room-display-root"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        {/* Privacy-Safe Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/90 px-6 py-4">
          <div className="flex items-center gap-4">
            <div className="flex size-12 items-center justify-center rounded-xl bg-teal-600 text-lg font-bold text-white">
              DSD
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">
                {runtimeConfig.appName}
              </h1>
              <p className="text-sm text-slate-300">
                {board
                  ? `${board.branchName} (${board.branchCode}) · ${board.departmentName}`
                  : `${branchCode.toUpperCase()} · ${departmentCode.toUpperCase()}`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Badge
              variant="secondary"
              className="gap-1.5 bg-emerald-950/80 text-emerald-300"
            >
              <Radio className="size-3.5 animate-pulse" aria-hidden="true" />
              Live Queue Display
            </Badge>
            {board ? (
              <Badge variant="outline" className="border-slate-700 text-slate-200">
                Date: {board.queueDate}
              </Badge>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800"
              onClick={() => void toggleFullscreen()}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="mr-1.5 size-4" aria-hidden="true" />
                  Exit Fullscreen
                </>
              ) : (
                <>
                  <Maximize2 className="mr-1.5 size-4" aria-hidden="true" />
                  Fullscreen TV
                </>
              )}
            </Button>
          </div>
        </header>

        {boardQuery.isLoading ? (
          <LoadingState label="Connecting to department waiting queue..." />
        ) : boardQuery.isError ? (
          <ErrorState
            title="Unable to connect waiting-room display"
            message={normalizeServiceError(boardQuery.error).message}
            onRetry={() => void boardQuery.refetch()}
          />
        ) : !board || board.items.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-12 text-center">
            <Monitor
              className="mx-auto mb-3 size-12 text-slate-500"
              aria-hidden="true"
            />
            <EmptyState
              title="No patients currently waiting or being called"
              description="Please watch this screen for your ticket number and room assignment."
            />
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Primary Now Calling Section */}
            <Card className="border-teal-700/60 bg-slate-900 text-slate-50 lg:col-span-2">
              <CardHeader className="border-b border-slate-800">
                <CardTitle className="flex items-center gap-2 text-lg text-teal-300">
                  <Volume2 className="size-5" aria-hidden="true" />
                  Now Calling / Active Service
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                {nowCalling.length === 0 && inProgressOrArrived.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-400">
                    Please wait comfortably. Your queue number will appear here
                    when called.
                  </p>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {[...nowCalling, ...inProgressOrArrived].map((item) => (
                      <div
                        key={item.queueNumber}
                        className={`rounded-xl border p-5 ${
                          ['called', 'recalled'].includes(item.queueStatus)
                            ? 'border-teal-500 bg-teal-950/40'
                            : 'border-slate-700 bg-slate-800/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-3xl font-extrabold tracking-wider text-white">
                            {item.queueNumber}
                          </span>
                          <QueueStatusBadge status={item.queueStatus} />
                        </div>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-300">
                          <span className="font-medium">
                            {item.roomName
                              ? `${item.roomName} (${item.roomCode})`
                              : board.departmentName}
                          </span>
                          {item.priority !== 'normal' ? (
                            <QueuePriorityBadge priority={item.priority} />
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Next Waiting Numbers */}
            <Card className="border-slate-800 bg-slate-900 text-slate-50">
              <CardHeader className="border-b border-slate-800">
                <CardTitle className="text-lg text-slate-200">
                  Waiting Queue ({waitingItems.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                {waitingItems.length === 0 ? (
                  <p className="py-6 text-center text-sm text-slate-400">
                    No numbers currently waiting.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {waitingItems.map((item) => (
                      <div
                        key={item.queueNumber}
                        className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-4 py-3"
                      >
                        <span className="font-mono text-lg font-bold text-slate-100">
                          {item.queueNumber}
                        </span>
                        <div className="flex items-center gap-2">
                          {item.priority !== 'normal' ? (
                            <QueuePriorityBadge priority={item.priority} />
                          ) : null}
                          <QueueStatusBadge status={item.queueStatus} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
