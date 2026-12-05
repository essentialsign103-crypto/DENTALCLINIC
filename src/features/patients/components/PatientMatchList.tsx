import { AlertTriangle, CheckCircle2, UserCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { PatientCandidateMatch } from '@/types/patient';

const REASON_LABELS: Record<string, string> = {
  patient_number_exact: 'Exact Patient ID',
  branch_registration_exact: 'Branch Registration Match',
  phone_exact: 'Matching Phone Number',
  phone_partial: 'Partial Phone Match',
  name_exact: 'Exact Name Match',
  name_similar: 'Similar Name',
  dob_exact: 'Matching Date of Birth',
  shared_phone_possible: 'Shared Family Phone (Possible)',
};

interface PatientMatchListProps {
  candidates: PatientCandidateMatch[];
  selectedPatientId?: string | null;
  onSelectCandidate?: (candidate: PatientCandidateMatch) => void;
  actionLabel?: string;
}

export function PatientMatchList({
  candidates,
  selectedPatientId,
  onSelectCandidate,
  actionLabel = 'Select Existing Patient',
}: PatientMatchListProps) {
  if (candidates.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3" data-testid="patient-match-list">
      {candidates.map((candidate) => {
        const isSelected = selectedPatientId === candidate.id;
        return (
          <div
            key={candidate.id}
            className={`rounded-lg border p-3 text-sm transition-colors ${
              isSelected
                ? 'border-primary bg-primary/5'
                : 'border-border bg-background'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-foreground">
                    {candidate.fullName}
                  </span>
                  <Badge variant="outline">{candidate.patientNumber}</Badge>
                  <Badge
                    variant={
                      candidate.matchStrength === 'exact'
                        ? 'destructive'
                        : candidate.matchStrength === 'strong'
                          ? 'default'
                          : 'secondary'
                    }
                  >
                    {candidate.matchStrength === 'exact'
                      ? 'Exact Match'
                      : candidate.matchStrength === 'strong'
                        ? 'Strong Match'
                        : 'Possible Match'}
                  </Badge>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>Phone: {candidate.phone}</span>
                  {candidate.alternativePhone ? (
                    <span>Alt: {candidate.alternativePhone}</span>
                  ) : null}
                  <span>
                    DOB: {candidate.dateOfBirth ? candidate.dateOfBirth : 'Not set'}
                  </span>
                  <span>Sex: {candidate.sex}</span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {candidate.matchReasons.map((reason) => (
                    <Badge key={reason} variant="secondary" className="text-[11px]">
                      {reason === 'shared_phone_possible' ? (
                        <AlertTriangle
                          className="mr-1 size-3 text-amber-600"
                          aria-hidden="true"
                        />
                      ) : null}
                      {REASON_LABELS[reason] ?? reason}
                    </Badge>
                  ))}

                  {candidate.registeredBranchCodes.map((code) => (
                    <Badge key={code} variant="outline" className="text-[11px]">
                      Branch: {code}
                    </Badge>
                  ))}
                </div>

                {candidate.hasSelectedBranchRegistration &&
                candidate.selectedBranchRegistrationNumber ? (
                  <p className="text-xs font-medium text-emerald-700">
                    Already registered at this branch (
                    {candidate.selectedBranchRegistrationNumber})
                  </p>
                ) : null}
              </div>

              {onSelectCandidate ? (
                <Button
                  type="button"
                  size="sm"
                  variant={isSelected ? 'default' : 'outline'}
                  onClick={() => onSelectCandidate(candidate)}
                >
                  {isSelected ? (
                    <>
                      <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                      Selected
                    </>
                  ) : (
                    <>
                      <UserCheck className="mr-1.5 size-3.5" aria-hidden="true" />
                      {actionLabel}
                    </>
                  )}
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
