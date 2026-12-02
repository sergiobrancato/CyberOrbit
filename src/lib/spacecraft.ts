import type {
  AuditLedgerEntry,
  CommandPayload,
  PayloadMode,
  SpacecraftState,
  SystemStatus,
} from '@/types/telemetry';

export const SPACECRAFT_STORAGE_KEY = 'cyberorbit_v1_spacecraft';
export const LEDGER_STORAGE_KEY = 'cyberorbit_v1_ledger';

const SYSTEM_STATUSES: SystemStatus[] = ['NOMINAL', 'SAFE_MODE'];
const PAYLOAD_MODES: PayloadMode[] = ['STANDBY', 'IMAGING', 'DOWNLINK'];

export function createInitialSpacecraftState(satNoradId = 25544): SpacecraftState {
  return {
    satNoradId,
    systemStatus: 'NOMINAL',
    payloadMode: 'STANDBY',
    lastNonce: 0,
  };
}

export function applyCommandToSpacecraft(
  state: SpacecraftState,
  payload: CommandPayload,
): SpacecraftState {
  const next: SpacecraftState = { ...state, lastNonce: payload.nonce };

  switch (payload.command) {
    case 'START_IMAGING':
      next.systemStatus = 'NOMINAL';
      next.payloadMode = 'IMAGING';
      break;
    case 'DOWNLINK_DATA':
      next.systemStatus = 'NOMINAL';
      next.payloadMode = 'DOWNLINK';
      break;
    case 'ENTER_SAFE_MODE':
      next.systemStatus = 'SAFE_MODE';
      next.payloadMode = 'STANDBY';
      break;
  }

  return next;
}

export function loadSpacecraftState(): SpacecraftState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SPACECRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SpacecraftState;
    if (
      !Number.isInteger(parsed.satNoradId)
      || !Number.isInteger(parsed.lastNonce)
      || !SYSTEM_STATUSES.includes(parsed.systemStatus)
      || !PAYLOAD_MODES.includes(parsed.payloadMode)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveSpacecraftState(state: SpacecraftState): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(SPACECRAFT_STORAGE_KEY, JSON.stringify(state));
  }
}

export function loadLedger(): AuditLedgerEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LEDGER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AuditLedgerEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLedger(ledger: AuditLedgerEntry[]): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(ledger));
  }
}

export function clearMissionStorage(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(SPACECRAFT_STORAGE_KEY);
  window.localStorage.removeItem(LEDGER_STORAGE_KEY);
  window.localStorage.removeItem('cyberorbit_v1_keypair');
}
