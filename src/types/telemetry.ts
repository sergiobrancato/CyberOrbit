export interface TleRecord {
  noradId: number;
  name: string;
  line1: string;
  line2: string;
}

export type TleFeedStatus = 'LOADING' | 'LIVE_CELESTRAK' | 'BUNDLED_SNAPSHOT';

export interface TleFeedResult {
  tles: TleRecord[];
  status: Exclude<TleFeedStatus, 'LOADING'>;
  message: string;
  updatedAtMs: number;
}

export interface GroundStation {
  id: string;
  name: string;
  latDeg: number;
  lonDeg: number;
  altKm: number;
}

export interface GroundTrackPoint {
  timeMs: number;
  latitudeDeg: number;
  longitudeDeg: number;
}

export interface Vector3Km {
  x: number;
  y: number;
  z: number;
}

export interface OrbitSnapshot {
  timeMs: number;
  latitudeDeg: number;
  longitudeDeg: number;
  altitudeKm: number;
  azimuthDeg: number;
  elevationDeg: number;
  rangeKm: number;
  speedKmS: number;
  positionEci: Vector3Km;
  sunlit: boolean;
}

export interface PassWindow {
  aosMs: number;
  losMs: number | null;
  maxElevationDeg: number;
}

export type LinkState = 'WINDOW_OPEN' | 'NO_LINK';

export type BusMode = 'NOMINAL' | 'SAFE' | 'PAYLOAD_ACTIVE';

export type PayloadMode =
  | 'STANDBY'
  | 'IMAGING_LOW_RATE'
  | 'IMAGING_HIGH_RES'
  | 'DOWNLINK_X_BAND';

export interface SpacecraftState {
  satNoradId: number;
  busMode: BusMode;
  payloadMode: string;
  batteryPct: number;
  reactionWheelRpm: number;
  tempC: number;
  heaterOn: boolean;
  lastNonce: number;
}

export type SpacecraftCommandType =
  | 'SET_PAYLOAD_MODE'
  | 'SET_BUS_MODE'
  | 'REACTION_WHEEL_DESAT'
  | 'THERMAL_HEATER_TOGGLE'
  | 'PING_TELEMETRY';

export interface CommandPayload {
  cmd_id: string;
  sat_norad_id: number;
  command: SpacecraftCommandType;
  params: Record<string, string | number | boolean>;
  nonce: number;
  timestamp_utc: string;
}

export interface SignedCommandFrame {
  payload: CommandPayload;
  signature_hex: string;
  signer_pubkey_hex: string;
}

export interface OperatorKeypairHex {
  publicKeyHex: string;
  secretKeyHex: string;
}

export type ReasonCode =
  | 'OK'
  | 'ERR_NO_LOS'
  | 'ERR_INVALID_SIG'
  | 'ERR_REPLAY_NONCE'
  | 'ERR_STALE_TS';

export interface ValidationResult {
  accepted: boolean;
  reasonCode: ReasonCode;
  failedStage: 0 | 1 | 2 | 3 | 4;
  message: string;
}

export interface AuditLedgerEntry {
  index: number;
  timestamp_utc: string;
  event_type: 'CMD_EXEC' | 'CMD_REJECT';
  reason_code: ReasonCode;
  sat_norad_id: number;
  command: string;
  nonce: number;
  cmd_payload_hash: string;
  prev_entry_hash: string;
  entry_hash: string;
}

export interface ChainVerificationResult {
  valid: boolean;
  brokenIndex: number | null;
  message: string;
  verifiedBlocks: number;
}
