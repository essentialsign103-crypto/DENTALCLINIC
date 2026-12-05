/**
 * Portable Realtime connection types prepared for Phase 3 (Step 10) live
 * department queue and order synchronization. The PostgreSQL database remains
 * the authoritative source of truth.
 */
export type RealtimeConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting';

export interface RealtimeChannelHealth {
  channelName: string;
  state: RealtimeConnectionState;
  lastReconciledAt: string | null;
}
