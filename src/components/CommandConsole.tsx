'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClockAlert,
  CopyPlus,
  FlaskConical,
  KeyRound,
  Radio,
  Repeat2,
  Send,
  ShieldAlert,
  Signature,
  XCircle,
} from 'lucide-react';
import { canonicalStringify, signCommandPayload } from '@/lib/security';
import type {
  CommandPayload,
  LinkState,
  OperatorKeypairHex,
  PayloadMode,
  SignedCommandFrame,
  SpacecraftCommandType,
  SpacecraftState,
  ValidationResult,
} from '@/types/telemetry';

interface TransmissionOptions {
  bypassRfGateOverride?: boolean;
}

interface CommandConsoleProps {
  satNoradId: number;
  satelliteName: string;
  simTimeMs: number;
  spacecraftState: SpacecraftState;
  operatorKeypair: OperatorKeypairHex;
  elevationDeg: number;
  maskAngleDeg: number;
  linkState: LinkState;
  bypassRfGate: boolean;
  onBypassRfGateChange: (bypass: boolean) => void;
  onTransmit: (frame: SignedCommandFrame, options?: TransmissionOptions) => Promise<ValidationResult>;
}

type CommandParams = Record<string, string | number | boolean>;

const COMMAND_LABELS: Record<SpacecraftCommandType, string> = {
  SET_PAYLOAD_MODE: 'Set Payload Mode',
  SET_BUS_MODE: 'Set Bus Mode',
  REACTION_WHEEL_DESAT: 'Reaction Wheel Desaturation',
  THERMAL_HEATER_TOGGLE: 'Thermal Heater Toggle',
  PING_TELEMETRY: 'Ping Telemetry / ACK',
};

function defaultParams(command: SpacecraftCommandType): CommandParams {
  switch (command) {
    case 'SET_PAYLOAD_MODE': return { mode: 'STANDBY' };
    case 'SET_BUS_MODE': return { mode: 'NOMINAL' };
    case 'REACTION_WHEEL_DESAT': return { target_rpm: 1500 };
    case 'THERMAL_HEATER_TOGGLE': return { enabled: false };
    case 'PING_TELEMETRY': return { echo: 'ACK' };
  }
}

export default function CommandConsole({
  satNoradId,
  satelliteName,
  simTimeMs,
  spacecraftState,
  operatorKeypair,
  elevationDeg,
  maskAngleDeg,
  linkState,
  bypassRfGate,
  onBypassRfGateChange,
  onTransmit,
}: CommandConsoleProps) {
  const [command, setCommand] = useState<SpacecraftCommandType>('PING_TELEMETRY');
  const [params, setParams] = useState<CommandParams>({ echo: 'ACK' });
  const [nonce, setNonce] = useState(String(spacecraftState.lastNonce + 1));
  const [commandId, setCommandId] = useState(() => crypto.randomUUID());
  const [transmitting, setTransmitting] = useState(false);
  const [lastResult, setLastResult] = useState<ValidationResult | null>(null);
  const [lastAction, setLastAction] = useState('');

  useEffect(() => {
    setNonce(String(spacecraftState.lastNonce + 1));
  }, [spacecraftState.lastNonce, satNoradId]);

  const numericNonce = Number(nonce);
  const nonceValid = nonce.trim() !== '' && Number.isInteger(numericNonce);
  const timestampUtc = new Date(simTimeMs).toISOString();

  const payload = useMemo<CommandPayload>(() => ({
    cmd_id: commandId,
    sat_norad_id: satNoradId,
    command,
    params,
    nonce: nonceValid ? numericNonce : 0,
    timestamp_utc: timestampUtc,
  }), [commandId, satNoradId, command, params, nonceValid, numericNonce, timestampUtc]);

  const signedFrame = useMemo(
    () => signCommandPayload(payload, operatorKeypair),
    [payload, operatorKeypair],
  );

  function updateParam(key: string, value: string | number | boolean) {
    setParams((current) => ({ ...current, [key]: value }));
  }

  async function runTransmission(
    frame: SignedCommandFrame,
    action: string,
    options?: TransmissionOptions,
  ) {
    if (transmitting) return;
    setTransmitting(true);
    setLastAction(action);
    try {
      const result = await onTransmit(frame, options);
      setLastResult(result);
      setCommandId(crypto.randomUUID());
      if (result.accepted) setNonce(String(frame.payload.nonce + 1));
    } finally {
      setTransmitting(false);
    }
  }

  function makeFrame(overrides: Partial<CommandPayload> = {}): SignedCommandFrame {
    return signCommandPayload({ ...payload, ...overrides }, operatorKeypair);
  }

  async function injectSpoofedSignature() {
    const authenticFrame = makeFrame();
    const firstCharacter = authenticFrame.payload.cmd_id.charAt(0);
    const flippedCharacter = firstCharacter === '0' ? '1' : '0';
    const tamperedPayload = {
      ...authenticFrame.payload,
      cmd_id: `${flippedCharacter}${authenticFrame.payload.cmd_id.slice(1)}`,
    };
    await runTransmission(
      { ...authenticFrame, payload: tamperedPayload },
      'FAULT INJECTION • ONE POST-SIGNATURE PAYLOAD BYTE CHANGED',
      { bypassRfGateOverride: true },
    );
  }

  async function injectReplay() {
    await runTransmission(
      makeFrame({ nonce: spacecraftState.lastNonce }),
      `FAULT INJECTION • REPLAY NONCE ${spacecraftState.lastNonce}`,
      { bypassRfGateOverride: true },
    );
  }

  async function injectExpiredTimestamp() {
    await runTransmission(
      makeFrame({ timestamp_utc: new Date(simTimeMs - 120_000).toISOString() }),
      'FAULT INJECTION • TIMESTAMP OFFSET −120 SECONDS',
      { bypassRfGateOverride: true },
    );
  }

  const publicKeyFingerprint = `${operatorKeypair.publicKeyHex.slice(0, 12)}…${operatorKeypair.publicKeyHex.slice(-8)}`;

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <div className="panel-heading"><Radio size={15} className="text-orbit-cyan" /> Command Console &amp; Fault Injection</div>
          <p className="mt-1 truncate font-mono text-[9px] tracking-wider text-slate-500">UPLINK TARGET • {satelliteName} / {satNoradId}</p>
        </div>
        <span className="status-pill border-violet-400/25 bg-violet-400/5 text-violet-300" title={operatorKeypair.publicKeyHex}>
          <KeyRound size={10} /> OP KEY {publicKeyFingerprint}
        </span>
      </div>

      <div className="space-y-3 p-3.5">
        <div className="rounded border border-violet-400/15 bg-violet-400/[0.035] px-2.5 py-2 font-mono text-[8px] leading-relaxed tracking-wide text-violet-200/60">
          ONBOARD TRUST STORE PROVISIONED WITH OPERATOR PUBLIC KEY • PRIVATE KEY PERSISTS ONLY IN THIS BROWSER
        </div>

        <div>
          <label htmlFor="command-type" className="control-label">Structured command</label>
          <select
            id="command-type"
            className="input-dark cursor-pointer"
            value={command}
            onChange={(event) => {
              const nextCommand = event.target.value as SpacecraftCommandType;
              setCommand(nextCommand);
              setParams(defaultParams(nextCommand));
            }}
          >
            {(Object.keys(COMMAND_LABELS) as SpacecraftCommandType[]).map((commandType) => (
              <option key={commandType} value={commandType}>{commandType} — {COMMAND_LABELS[commandType]}</option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {command === 'SET_PAYLOAD_MODE' && (
            <div className="col-span-2">
              <label htmlFor="payload-mode" className="control-label">params.mode</label>
              <select id="payload-mode" className="input-dark" value={String(params.mode)} onChange={(event) => updateParam('mode', event.target.value as PayloadMode)}>
                {['STANDBY', 'IMAGING_LOW_RATE', 'IMAGING_HIGH_RES', 'DOWNLINK_X_BAND'].map((mode) => <option key={mode}>{mode}</option>)}
              </select>
            </div>
          )}
          {command === 'SET_BUS_MODE' && (
            <div className="col-span-2">
              <label htmlFor="bus-mode" className="control-label">params.mode</label>
              <select id="bus-mode" className="input-dark" value={String(params.mode)} onChange={(event) => updateParam('mode', event.target.value)}>
                <option>NOMINAL</option><option>SAFE</option>
              </select>
            </div>
          )}
          {command === 'REACTION_WHEEL_DESAT' && (
            <div className="col-span-2">
              <label htmlFor="target-rpm" className="control-label">params.target_rpm</label>
              <input id="target-rpm" type="number" min="0" max="6000" step="100" className="input-dark" value={Number(params.target_rpm)} onChange={(event) => updateParam('target_rpm', Number(event.target.value))} />
            </div>
          )}
          {command === 'THERMAL_HEATER_TOGGLE' && (
            <div className="col-span-2">
              <label htmlFor="heater-enabled" className="control-label">params.enabled</label>
              <select id="heater-enabled" className="input-dark" value={String(params.enabled)} onChange={(event) => updateParam('enabled', event.target.value === 'true')}>
                <option value="false">false — Heater OFF</option><option value="true">true — Heater ON</option>
              </select>
            </div>
          )}
          {command === 'PING_TELEMETRY' && (
            <div className="col-span-2">
              <label htmlFor="ping-echo" className="control-label">params.echo</label>
              <input id="ping-echo" className="input-dark" value={String(params.echo)} maxLength={64} onChange={(event) => updateParam('echo', event.target.value)} />
            </div>
          )}

          <div>
            <label htmlFor="command-nonce" className="control-label">Nonce / auto-increment</label>
            <input id="command-nonce" type="number" step="1" className={`input-dark ${!nonceValid ? '!border-rose-400' : ''}`} value={nonce} onChange={(event) => setNonce(event.target.value)} />
          </div>
          <div>
            <div className="control-label">RF geometry</div>
            <div className={`rounded border px-2.5 py-2 font-mono text-[10px] tabular-nums ${linkState === 'WINDOW_OPEN' ? 'border-emerald-400/25 bg-emerald-400/5 text-emerald-300' : 'border-rose-400/25 bg-rose-400/5 text-rose-300'}`}>
              EL {elevationDeg.toFixed(2)}° / ≥{maskAngleDeg}°
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="command-timestamp" className="control-label">timestamp_utc / mission clock ±30s</label>
          <input id="command-timestamp" className="input-dark !text-[10px] tabular-nums" readOnly value={timestampUtc} />
        </div>

        <div className="overflow-hidden rounded border border-slate-800 bg-[#070c14]">
          <div className="flex items-center justify-between border-b border-slate-800/80 px-2.5 py-2">
            <span className="eyebrow flex items-center gap-1.5"><Signature size={11} /> Canonical payload / signed UTF-8 bytes</span>
            <span className="font-mono text-[8px] text-slate-600">{canonicalStringify(payload).length} BYTES</span>
          </div>
          <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all px-2.5 py-2 font-mono text-[9px] leading-relaxed text-cyan-100/65">{canonicalStringify(payload)}</pre>
          <div className="border-t border-slate-800/80 px-2.5 py-2">
            <div className="eyebrow mb-1">Ed25519 detached signature / 64 bytes</div>
            <p className="break-all font-mono text-[9px] leading-relaxed text-violet-300/80">{signedFrame.signature_hex}</p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded border border-amber-400/20 bg-amber-400/[0.035] px-3 py-2.5">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-200"><FlaskConical size={12} /> Bypass RF Gate (Lab Mode)</div>
            <p className="mt-1 text-[9px] text-slate-500">Lab override only; signature, nonce and time checks remain enforced.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={bypassRfGate}
            aria-label="Bypass RF Gate Lab Mode"
            onClick={() => onBypassRfGateChange(!bypassRfGate)}
            className={`relative h-6 w-11 shrink-0 rounded-full border transition ${bypassRfGate ? 'border-amber-300/60 bg-amber-300/30' : 'border-slate-600 bg-slate-800'}`}
          >
            <span className={`absolute top-[3px] h-4 w-4 rounded-full transition-all ${bypassRfGate ? 'left-[23px] bg-amber-200' : 'left-[3px] bg-slate-400'}`} />
          </button>
        </div>

        <button
          type="button"
          className="button-primary w-full !py-3"
          disabled={!nonceValid || transmitting}
          onClick={() => void runTransmission(signedFrame, 'NORMAL SIGNED UPLINK')}
        >
          <Send size={15} /> {transmitting ? 'Evaluating Onboard Pipeline…' : 'Sign & Transmit Uplink'}
        </button>

        <div className="rounded border border-rose-400/15 bg-rose-400/[0.025] p-2.5">
          <div className="mb-2 flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.15em] text-rose-300/80"><ShieldAlert size={12} /> One-click fault injection suite</div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="button-secondary !border-rose-400/20 !text-rose-200/80 hover:!bg-rose-400/10" disabled={transmitting || !nonceValid} onClick={() => void injectSpoofedSignature()}>
              <Signature size={12} /> Spoof Signature
            </button>
            <button type="button" className="button-secondary !border-rose-400/20 !text-rose-200/80 hover:!bg-rose-400/10" disabled={transmitting} onClick={() => void injectReplay()}>
              <Repeat2 size={12} /> Replay Last Nonce
            </button>
            <button type="button" className="button-secondary !border-rose-400/20 !text-rose-200/80 hover:!bg-rose-400/10" disabled={transmitting || !nonceValid} onClick={() => void injectExpiredTimestamp()}>
              <ClockAlert size={12} /> Expired Timestamp
            </button>
            <button
              type="button"
              className="button-secondary !border-rose-400/20 !text-rose-200/80 hover:!bg-rose-400/10"
              disabled={transmitting || !nonceValid || linkState === 'WINDOW_OPEN' || bypassRfGate}
              title={linkState === 'WINDOW_OPEN' ? 'Wait for NO_LINK to test the RF gate' : bypassRfGate ? 'Disable RF Gate bypass to test ERR_NO_LOS' : 'Transmit a valid frame outside the acquisition window'}
              onClick={() => void runTransmission(signedFrame, 'FAULT INJECTION • OUT-OF-WINDOW TRANSMISSION', { bypassRfGateOverride: false })}
            >
              <Radio size={12} /> Out-of-Window TX
            </button>
          </div>
          <p className="mt-2 text-[8px] leading-relaxed text-slate-600">
            Crypto, replay and timestamp tests isolate their target stage with a one-shot RF bypass. Out-of-Window TX always enforces the RF gate and requires NO_LINK.
          </p>
        </div>

        {lastResult ? (
          <div className={`rounded border px-3 py-2.5 ${lastResult.accepted ? 'border-emerald-400/25 bg-emerald-400/5' : 'border-rose-400/25 bg-rose-400/5'}`} role="status">
            <div className={`flex items-center gap-2 font-mono text-xs font-bold ${lastResult.accepted ? 'text-emerald-300' : 'text-rose-300'}`}>
              {lastResult.accepted ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
              {lastResult.reasonCode}
              <span className="ml-auto text-[8px] font-normal text-slate-500">{lastResult.accepted ? '4 / 4 STAGES PASSED' : `REJECTED AT STAGE ${lastResult.failedStage}`}</span>
            </div>
            <p className="mt-1.5 text-[10px] leading-relaxed text-slate-400">{lastResult.message}</p>
            <p className="mt-1 font-mono text-[8px] uppercase tracking-wider text-slate-600">{lastAction}</p>
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-1 font-mono text-[8px] uppercase tracking-wide text-slate-600">
            {['1 Link gate', '2 Signature', '3 Nonce', '4 Timestamp'].map((stage) => (
              <div key={stage} className="rounded border border-slate-800 bg-slate-950/30 px-1 py-1.5 text-center">{stage}</div>
            ))}
          </div>
        )}

        <div className="flex items-start gap-1.5 text-[8px] leading-relaxed text-slate-600">
          {bypassRfGate ? <AlertTriangle size={11} className="mt-px shrink-0 text-amber-400" /> : <CopyPlus size={11} className="mt-px shrink-0" />}
          Every accepted or rejected attempt is hashed into the mission audit ledger. Accepted commands alone advance the spacecraft nonce.
        </div>
      </div>
    </section>
  );
}
