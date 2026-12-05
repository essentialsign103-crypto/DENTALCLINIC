/**
 * Feature slices are organized under `src/features/<module>/` and enabled
 * strictly in the confirmed roadmap order:
 * - Phase 1 Step 1: `foundation` (active)
 * - Phase 1 Steps 2–4: `authentication`, `branches`, `staff`
 * - Phase 2 Step 5: `patients`, `registration`
 * - Phase 3 Steps 6–10: `appointments`, `reception`, `queues`, `departments`,
 *   `patient-journey`
 * - Phase 4 Steps 11–14: `clinical-records`, `dental-chart`, `investigations`,
 *   `treatment`
 * - Phase 5 Steps 15–17: `pharmacy`, `billing`, `inventory`
 * - Phase 6 Steps 18–19: `reports`, `notifications`
 */
export const ACTIVE_PHASE = 'phase-1-project-foundation' as const;
