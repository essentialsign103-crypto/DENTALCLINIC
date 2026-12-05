import { CalendarDays, CheckCircle2, Clock, Plus, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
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
import { Label } from '@/components/ui/label';
import { normalizeServiceError } from '@/services/api/client';
import type { DayOfWeek, SchedulePeriodType, WorkingPeriodInput } from '@/types/scheduling';
import { getTodayInTimezone } from '@/utils/format';
import { workingPeriodSchema } from '../schemas/scheduling.schemas';
import { DAY_OF_WEEK_OPTIONS, formatShortTime } from '../utils/schedulingConstants';

interface WorkingPeriodsEditorCardProps {
  title: string;
  description: string;
  initialPeriods: WorkingPeriodInput[];
  canManage: boolean;
  isSaving: boolean;
  allowShiftLabel?: boolean;
  onSave: (periods: WorkingPeriodInput[]) => Promise<void>;
}

export function WorkingPeriodsEditorCard({
  title,
  description,
  initialPeriods,
  canManage,
  isSaving,
  allowShiftLabel = false,
  onSave,
}: WorkingPeriodsEditorCardProps) {
  const [periods, setPeriods] = useState<WorkingPeriodInput[]>(initialPeriods);
  const [prevInitial, setPrevInitial] = useState(initialPeriods);
  if (initialPeriods !== prevInitial) {
    setPrevInitial(initialPeriods);
    setPeriods(initialPeriods);
  }

  const todayIso = getTodayInTimezone('Africa/Addis_Ababa');
  const [dayOfWeek, setDayOfWeek] = useState<DayOfWeek>(1);
  const [periodType, setPeriodType] = useState<SchedulePeriodType>('working');
  const [isClosedDay, setIsClosedDay] = useState(false);
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('17:00');
  const [effectiveFrom, setEffectiveFrom] = useState(todayIso);
  const [effectiveTo, setEffectiveTo] = useState('');
  const [shiftLabel, setShiftLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const handleAddPeriod = () => {
    setErrorMsg(null);
    setSavedMsg(null);

    const candidate: WorkingPeriodInput = {
      dayOfWeek,
      periodType: isClosedDay ? 'working' : periodType,
      isClosedDay,
      startTime: isClosedDay ? null : startTime,
      endTime: isClosedDay ? null : endTime,
      effectiveFrom,
      effectiveTo: effectiveTo.trim() ? effectiveTo.trim() : null,
      shiftLabel: allowShiftLabel && shiftLabel.trim() ? shiftLabel.trim() : null,
      notes: notes.trim() ? notes.trim() : null,
    };

    const parsed = workingPeriodSchema.safeParse(candidate);
    if (!parsed.success) {
      setErrorMsg(
        parsed.error.issues[0]?.message ?? 'Invalid schedule period values.',
      );
      return;
    }

    setPeriods((prev) => [...prev, candidate]);
    setNotes('');
    setShiftLabel('');
  };

  const handleRemovePeriod = (idx: number) => {
    setSavedMsg(null);
    setErrorMsg(null);
    setPeriods((prev) => prev.filter((_, i) => i !== idx));
  };

  const handlePersist = async () => {
    setErrorMsg(null);
    setSavedMsg(null);
    try {
      await onSave(periods);
      setSavedMsg(
        periods.length === 0
          ? 'Cleared active recurring schedule rows cleanly.'
          : `Saved ${periods.length} recurring schedule period(s) in PostgreSQL.`,
      );
    } catch (err) {
      setErrorMsg(normalizeServiceError(err).message);
    }
  };

  const periodsWithIndex = periods.map((p, idx) => ({ ...p, idx }));

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarDays className="size-4 text-primary" aria-hidden="true" />
            {title}
          </CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        {canManage ? (
          <Button
            type="button"
            size="sm"
            disabled={isSaving}
            onClick={() => void handlePersist()}
          >
            <Save className="mr-1.5 size-4" aria-hidden="true" />
            {isSaving ? 'Saving Schedule...' : 'Save Weekly Schedule'}
          </Button>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-5">
        {errorMsg ? (
          <Alert variant="destructive">
            <AlertTitle>Schedule Validation Error</AlertTitle>
            <AlertDescription>{errorMsg}</AlertDescription>
          </Alert>
        ) : null}

        {savedMsg ? (
          <Alert className="border-emerald-300 bg-emerald-50/70">
            <CheckCircle2
              className="size-4 text-emerald-700"
              aria-hidden="true"
            />
            <AlertTitle className="text-emerald-900">Schedule Saved</AlertTitle>
            <AlertDescription className="text-emerald-900">
              {savedMsg}
            </AlertDescription>
          </Alert>
        ) : null}

        {canManage ? (
          <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Add Working Session, Break, or Closed Day
            </p>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="wh-day">Day of Week</Label>
                <select
                  id="wh-day"
                  value={dayOfWeek}
                  onChange={(e) =>
                    setDayOfWeek(Number(e.target.value) as DayOfWeek)
                  }
                  className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  {DAY_OF_WEEK_OPTIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="wh-type">Period Type</Label>
                <select
                  id="wh-type"
                  value={isClosedDay ? 'closed' : periodType}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === 'closed') {
                      setIsClosedDay(true);
                      setPeriodType('working');
                    } else {
                      setIsClosedDay(false);
                      setPeriodType(v as SchedulePeriodType);
                    }
                  }}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="working">Working Session</option>
                  <option value="break">Break / Lunch</option>
                  <option value="closed">Marked Closed</option>
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="wh-start">Start Time</Label>
                <Input
                  id="wh-start"
                  type="time"
                  disabled={isClosedDay}
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="wh-end">End Time</Label>
                <Input
                  id="wh-end"
                  type="time"
                  disabled={isClosedDay}
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="wh-eff-from">Effective From</Label>
                <Input
                  id="wh-eff-from"
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wh-eff-to">Effective To (Optional)</Label>
                <Input
                  id="wh-eff-to"
                  type="date"
                  value={effectiveTo}
                  onChange={(e) => setEffectiveTo(e.target.value)}
                />
              </div>
              {allowShiftLabel ? (
                <div className="space-y-1">
                  <Label htmlFor="wh-shift">Shift Label</Label>
                  <Input
                    id="wh-shift"
                    value={shiftLabel}
                    onChange={(e) => setShiftLabel(e.target.value)}
                    placeholder="e.g. Morning Shift"
                  />
                </div>
              ) : null}
              <div className={allowShiftLabel ? 'space-y-1' : 'space-y-1 sm:col-span-2'}>
                <Label htmlFor="wh-notes">Notes (Optional)</Label>
                <div className="flex gap-2">
                  <Input
                    id="wh-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional operational note"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleAddPeriod}
                  >
                    <Plus className="mr-1 size-4" aria-hidden="true" />
                    Add Period
                  </Button>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        <div className="space-y-2.5">
          {DAY_OF_WEEK_OPTIONS.map((day) => {
            const dayItems = periodsWithIndex.filter(
              (p) => p.dayOfWeek === day.value,
            );
            return (
              <div
                key={day.value}
                className="flex flex-col justify-between gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-[110px]">
                  <p className="text-sm font-semibold">{day.label}</p>
                </div>
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  {dayItems.length === 0 ? (
                    <span className="text-xs text-muted-foreground">
                      No explicit rule configured for {day.label}.
                    </span>
                  ) : (
                    dayItems.map((item) => (
                      <div
                        key={item.idx}
                        className="flex items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2.5 py-1 text-xs"
                      >
                        <Clock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                        {item.isClosedDay ? (
                          <Badge variant="destructive">Closed</Badge>
                        ) : (
                          <>
                            <Badge
                              variant={
                                item.periodType === 'break'
                                  ? 'outline'
                                  : 'secondary'
                              }
                            >
                              {item.periodType === 'break'
                                ? 'Break'
                                : 'Working'}
                            </Badge>
                            <span className="font-mono font-medium">
                              {formatShortTime(item.startTime)}–
                              {formatShortTime(item.endTime)}
                            </span>
                          </>
                        )}
                        {item.shiftLabel ? (
                          <span className="text-muted-foreground">
                            ({item.shiftLabel})
                          </span>
                        ) : null}
                        {canManage ? (
                          <button
                            type="button"
                            onClick={() => handleRemovePeriod(item.idx)}
                            aria-label={`Remove period on ${day.label}`}
                            className="ml-1 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
