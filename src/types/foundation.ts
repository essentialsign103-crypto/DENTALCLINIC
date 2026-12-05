import type { AppEnvironment } from './common';

export type PhaseStatus = 'completed' | 'in_progress' | 'planned';

export type BackendConfigStatus = 'unconfigured' | 'configured' | 'invalid';

export interface PublicRuntimeConfig {
  appName: string;
  appEnv: AppEnvironment;
  supabaseUrl: string | null;
  hasSupabaseAnonKey: boolean;
  backendConfigStatus: BackendConfigStatus;
  configWarnings: string[];
}

export interface RoadmapStepSummary {
  stepNumber: number;
  phaseNumber: number;
  phaseTitle: string;
  title: string;
  summary: string;
  status: PhaseStatus;
}
