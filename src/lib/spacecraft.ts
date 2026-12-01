import type {
  AuditLedgerEntry,
  CommandPayload,
  PayloadMode,
  SpacecraftState,
} from '@/types/telemetry';

export const SPACECRAFT_STORAGE_KEY = 'cyberorbit_v1_spacecraft';
export const LEDGER_STORAGE_KEY = 'cyberorbit_v1_ledger';

const PAYLOAD_LOAD_WATTS: Record<PayloadMode, number> = {
  STANDBY: 0,
  IMAGING_LOW_RATE: 180,
  IMAGING_HIGH_RES: 460,
  DOWNLINK_X_BAND: 380,
};

export function createInitialSpacecraftState(satNoradId = 25544): SpacecraftState {
  return {
    satNoradId,
    busMode: 'NOMINAL',
    payloadMode: 'STANDBY',
    batteryPct: 87.5,
    reactionWheelRpm: 2400,
    tempC: 18.5,
    heaterOn: false,
    lastNonce: 0,
  };
}

export function applyCommandToSpacecraft(
  state: SpacecraftState,
  payload: CommandPayload,
): SpacecraftState {
  const next: SpacecraftState = { ...state, lastNonce: payload.nonce };

  switch (payload.command) {
    case 'SET_PAYLOAD_MODE': {
      const requested = payload.params.mode;
      const validModes: PayloadMode[] = [
        'STANDBY',
        'IMAGING_LOW_RATE',
        'IMAGING_HIGH_RES',
        'DOWNLINK_X_BAND',
      ];
      if (validModes.includes(requested as PayloadMode)) {
        next.payloadMode = requested as PayloadMode;
        next.busMode = requested === 'STANDBY' ? 'NOMINAL' : 'PAYLOAD_ACTIVE';
      }
      break;
    }
    case 'SET_BUS_MODE': {
      const requestedMode = payload.params.mode;
      if (requestedMode === 'NOMINAL' || requestedMode === 'SAFE') {
        next.busMode = requestedMode;
        if (requestedMode === 'SAFE') next.payloadMode = 'STANDBY';
      }
      break;
    }
    case 'REACTION_WHEEL_DESAT': {
      const requestedRpm = Number(payload.params.target_rpm);
      next.reactionWheelRpm = Number.isFinite(requestedRpm)
        ? Math.max(0, Math.min(6000, requestedRpm))
        : 1500;
      break;
    }
    case 'THERMAL_HEATER_TOGGLE':
      next.heaterOn = payload.params.enabled === true;
      break;
    case 'PING_TELEMETRY':
      break;
  }

  return next;
}

export function tickSpacecraft(
  state: SpacecraftState,
  elapsedSeconds: number,
  sunlit: boolean,
): SpacecraftState {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return state;

  // A bounded integration step avoids unstable jumps after a suspended browser tab resumes.
  const dt = Math.min(elapsedSeconds, 7200);
  const payloadMode = (state.payloadMode in PAYLOAD_LOAD_WATTS
    ? state.payloadMode
    : 'STANDBY') as PayloadMode;
  const baseLoad = state.busMode === 'SAFE' ? 290 : 420;
  const heaterLoad = state.heaterOn ? 95 : 0;
  const loadWatts = baseLoad + PAYLOAD_LOAD_WATTS[payloadMode] + heaterLoad;
  const solarWatts = sunlit ? 980 : 0;
  const batteryCapacityWh = 1200;
  const batteryDeltaPct = ((solarWatts - loadWatts) * dt / 3600) / batteryCapacityWh * 100;
  const batteryPct = Math.max(0, Math.min(100, state.batteryPct + batteryDeltaPct));

  const targetRpm = state.busMode === 'SAFE'
    ? 1200
    : payloadMode === 'IMAGING_HIGH_RES'
      ? 4200
      : payloadMode === 'IMAGING_LOW_RATE'
        ? 3400
        : payloadMode === 'DOWNLINK_X_BAND'
          ? 3000
          : 2400;
  const wheelBlend = 1 - Math.exp(-dt / 240);
  const reactionWheelRpm = state.reactionWheelRpm + (targetRpm - state.reactionWheelRpm) * wheelBlend;

  let targetTempC = state.busMode === 'SAFE' ? 8 : 15;
  targetTempC += PAYLOAD_LOAD_WATTS[payloadMode] / 55;
  targetTempC += sunlit ? 4 : -5;
  if (state.heaterOn) targetTempC = Math.max(targetTempC, 23);
  const thermalBlend = 1 - Math.exp(-dt / 900);
  const tempC = Math.max(-10, Math.min(45, state.tempC + (targetTempC - state.tempC) * thermalBlend));

  const safeByLowPower = batteryPct <= 4;
  return {
    ...state,
    batteryPct,
    reactionWheelRpm,
    tempC,
    busMode: safeByLowPower ? 'SAFE' : state.busMode,
    payloadMode: safeByLowPower ? 'STANDBY' : state.payloadMode,
  };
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
      || !Number.isFinite(parsed.batteryPct)
      || !Number.isFinite(parsed.reactionWheelRpm)
      || !Number.isFinite(parsed.tempC)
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
