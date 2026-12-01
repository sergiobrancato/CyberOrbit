import nacl from 'tweetnacl';
import type {
  AuditLedgerEntry,
  ChainVerificationResult,
  CommandPayload,
  OperatorKeypairHex,
  SignedCommandFrame,
  ValidationResult,
} from '@/types/telemetry';

export const OPERATOR_KEY_STORAGE_KEY = 'cyberorbit_v1_keypair';

const textEncoder = new TextEncoder();

function sortRecursively(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortRecursively);
  }

  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    return Object.keys(source)
      .sort()
      .reduce<Record<string, unknown>>((sorted, key) => {
        sorted[key] = sortRecursively(source[key]);
        return sorted;
      }, {});
  }

  return value;
}

export function canonicalStringify(value: unknown): string {
  return JSON.stringify(sortRecursively(value));
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) {
    throw new Error('Invalid hexadecimal input');
  }

  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

export function generateOperatorKeypair(): OperatorKeypairHex {
  const keypair = nacl.sign.keyPair();
  return {
    publicKeyHex: bytesToHex(keypair.publicKey),
    secretKeyHex: bytesToHex(keypair.secretKey),
  };
}

export function signCommandPayload(
  payload: CommandPayload,
  keypair: OperatorKeypairHex,
): SignedCommandFrame {
  const message = textEncoder.encode(canonicalStringify(payload));
  const signature = nacl.sign.detached(message, hexToBytes(keypair.secretKeyHex));
  return {
    payload,
    signature_hex: bytesToHex(signature),
    signer_pubkey_hex: keypair.publicKeyHex,
  };
}

export function verifyCommandSignature(
  frame: SignedCommandFrame,
  trustedPublicKeyHex: string,
): boolean {
  try {
    if (frame.signer_pubkey_hex.toLowerCase() !== trustedPublicKeyHex.toLowerCase()) {
      return false;
    }

    const signature = hexToBytes(frame.signature_hex);
    const publicKey = hexToBytes(trustedPublicKeyHex);
    if (signature.length !== nacl.sign.signatureLength || publicKey.length !== nacl.sign.publicKeyLength) {
      return false;
    }

    const message = textEncoder.encode(canonicalStringify(frame.payload));
    return nacl.sign.detached.verify(message, signature, publicKey);
  } catch {
    return false;
  }
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

interface CommandValidationContext {
  bypassRfGate: boolean;
  elevationDeg: number;
  maskAngleDeg: number;
  lastNonce: number;
  simTimeMs: number;
  trustedPublicKeyHex: string;
}

export function validateCommandFrame(
  frame: SignedCommandFrame,
  context: CommandValidationContext,
): ValidationResult {
  // Stage 1 deliberately precedes all cryptographic and onboard state checks.
  if (!context.bypassRfGate && context.elevationDeg < context.maskAngleDeg) {
    return {
      accepted: false,
      reasonCode: 'ERR_NO_LOS',
      failedStage: 1,
      message: `RF gate closed: elevation ${context.elevationDeg.toFixed(2)}° is below the ${context.maskAngleDeg.toFixed(1)}° mask.`,
    };
  }

  // Stage 2 authenticates the exact canonical payload bytes against the provisioned key.
  if (!verifyCommandSignature(frame, context.trustedPublicKeyHex)) {
    return {
      accepted: false,
      reasonCode: 'ERR_INVALID_SIG',
      failedStage: 2,
      message: 'Detached Ed25519 signature does not authenticate this payload with the onboard trusted key.',
    };
  }

  // Stage 3 rejects duplicate or out-of-order nonces before evaluating command time.
  if (frame.payload.nonce <= context.lastNonce) {
    return {
      accepted: false,
      reasonCode: 'ERR_REPLAY_NONCE',
      failedStage: 3,
      message: `Nonce ${frame.payload.nonce} must be greater than last accepted nonce ${context.lastNonce}.`,
    };
  }

  // Stage 4 binds the command to the current simulated onboard mission clock.
  const commandTimeMs = Date.parse(frame.payload.timestamp_utc);
  if (!Number.isFinite(commandTimeMs) || Math.abs(commandTimeMs - context.simTimeMs) > 30_000) {
    return {
      accepted: false,
      reasonCode: 'ERR_STALE_TS',
      failedStage: 4,
      message: 'Command timestamp is invalid or outside the ±30 second simulated uplink window.',
    };
  }

  return {
    accepted: true,
    reasonCode: 'OK',
    failedStage: 0,
    message: 'All four validation stages passed. Command executed by the simulated flight software.',
  };
}

function ledgerHashSource(entry: Omit<AuditLedgerEntry, 'entry_hash'>): string {
  return canonicalStringify({
    index: entry.index,
    timestamp_utc: entry.timestamp_utc,
    event_type: entry.event_type,
    reason_code: entry.reason_code,
    sat_norad_id: entry.sat_norad_id,
    command: entry.command,
    nonce: entry.nonce,
    cmd_payload_hash: entry.cmd_payload_hash,
    prev_entry_hash: entry.prev_entry_hash,
  });
}

export async function appendAuditLedgerEntry(
  ledger: AuditLedgerEntry[],
  frame: SignedCommandFrame,
  result: ValidationResult,
  timestampUtc: string,
): Promise<AuditLedgerEntry> {
  const index = ledger.length;
  const cmdPayloadHash = await sha256Hex(canonicalStringify(frame.payload));
  const unsignedEntry: Omit<AuditLedgerEntry, 'entry_hash'> = {
    index,
    timestamp_utc: timestampUtc,
    event_type: result.accepted ? 'CMD_EXEC' : 'CMD_REJECT',
    reason_code: result.reasonCode,
    sat_norad_id: frame.payload.sat_norad_id,
    command: frame.payload.command,
    nonce: frame.payload.nonce,
    cmd_payload_hash: cmdPayloadHash,
    prev_entry_hash: index === 0 ? 'GENESIS' : ledger[index - 1].entry_hash,
  };

  return {
    ...unsignedEntry,
    entry_hash: await sha256Hex(ledgerHashSource(unsignedEntry)),
  };
}

export async function verifyLedgerChain(
  ledger: AuditLedgerEntry[],
): Promise<ChainVerificationResult> {
  for (let position = 0; position < ledger.length; position += 1) {
    const entry = ledger[position];
    const expectedPrevious = position === 0 ? 'GENESIS' : ledger[position - 1].entry_hash;

    if (entry.index !== position || entry.prev_entry_hash !== expectedPrevious) {
      return {
        valid: false,
        brokenIndex: position,
        verifiedBlocks: position,
        message: `Chain linkage or sequence mismatch detected at ledger index ${position}.`,
      };
    }

    const { entry_hash: storedHash, ...unsignedEntry } = entry;
    const recomputedHash = await sha256Hex(ledgerHashSource(unsignedEntry));
    if (storedHash !== recomputedHash) {
      return {
        valid: false,
        brokenIndex: position,
        verifiedBlocks: position,
        message: `Entry hash mismatch detected at ledger index ${position}; ${position} preceding block${position === 1 ? '' : 's'} verified.`,
      };
    }
  }

  return {
    valid: true,
    brokenIndex: null,
    verifiedBlocks: ledger.length,
    message: ledger.length === 0
      ? 'Genesis state verified. No command entries have been recorded.'
      : `All ${ledger.length} ledger blocks verified from GENESIS through head ${ledger[ledger.length - 1].entry_hash}.`,
  };
}

export function loadOperatorKeypair(): OperatorKeypairHex | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(OPERATOR_KEY_STORAGE_KEY);
    if (!stored) return null;
    const parsed = JSON.parse(stored) as OperatorKeypairHex;
    if (
      !/^[0-9a-f]{64}$/.test(parsed.publicKeyHex)
      || !/^[0-9a-f]{128}$/.test(parsed.secretKeyHex)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveOperatorKeypair(keypair: OperatorKeypairHex): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(OPERATOR_KEY_STORAGE_KEY, JSON.stringify(keypair));
  }
}
