import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import type { PhaseStatus, RoadmapStepSummary } from '@/types/foundation';
import { ROADMAP_STEPS } from '../data/roadmapSummary';

function groupByPhase(steps: RoadmapStepSummary[]) {
  const groups = new Map<number, { title: string; steps: RoadmapStepSummary[] }>();

  for (const step of steps) {
    const existing = groups.get(step.phaseNumber);
    if (existing) {
      existing.steps.push(step);
    } else {
      groups.set(step.phaseNumber, {
        title: step.phaseTitle,
        steps: [step],
      });
    }
  }

  return Array.from(groups.entries());
}

function getStatusBadgeVariant(
  status: PhaseStatus,
): 'default' | 'secondary' | 'outline' {
  switch (status) {
    case 'completed':
      return 'default';
    case 'in_progress':
      return 'secondary';
    case 'planned':
      return 'outline';
  }
}

function getStatusLabel(status: PhaseStatus): string {
  switch (status) {
    case 'completed':
      return 'Completed';
    case 'in_progress':
      return 'In Progress';
    case 'planned':
      return 'Planned';
  }
}

export function RoadmapPage() {
  const phaseGroups = groupByPhase(ROADMAP_STEPS);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Confirmed Implementation Roadmap
        </h1>
        <p className="text-sm text-muted-foreground">
          Sequential 7-Phase / 20-Step delivery order. Each phase must pass
          verification and testing before advancing.
        </p>
      </div>

      <div className="space-y-4">
        {phaseGroups.map(([phaseNumber, group]) => (
          <Card key={phaseNumber}>
            <CardHeader>
              <CardTitle>{group.title}</CardTitle>
              <CardDescription>
                {group.steps.length}{' '}
                {group.steps.length === 1 ? 'module step' : 'module steps'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {group.steps.map((step) => (
                <div
                  key={step.stepNumber}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-muted/20 p-3 sm:flex-row sm:items-start"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">
                      Step {step.stepNumber}: {step.title}
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {step.summary}
                    </p>
                  </div>
                  <Badge variant={getStatusBadgeVariant(step.status)}>
                    {getStatusLabel(step.status)}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
