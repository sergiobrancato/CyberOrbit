'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ClockAlert,
  Copy,
  Download,
  KeyRound,
  Radio,
  Repeat2,
  Send,
  Shield,
  ShieldAlert,
  Signature,
  XCircle,
} from 'lucide-react';
import { canonicalStringify, signCommandPayload } from '@/lib/security';
import type {
  CommandPayload,
  LinkState,
  OperatorKeypairHex,
  SignedCommandFrame,
  SpacecraftCommandType,
  SpacecraftState,
  ValidationResult,
} from '@/types/telemetry';

interface CommandConsoleProps {
  satNoradId: number;
  satelliteName: string;
  simTimeMs: number;
  spacecraftState: SpacecraftState;
  operatorKeypair: OperatorKeypairHex;
  elevationDeg: number;
  maskAngleDeg: number;
  linkState: LinkState;
  onTransmit: (frame: SignedCommandFrame) => Promise<ValidationResult>;
}

const COMMANDS: Array<{
  type: SpacecraftCommandType;
  label: string;
  description: string;
}> = [
  {
    type: 'START_IMAGING',
    label: 'Start Imaging',
    description: 'Capture imagery and set the payload to IMAGING.',
  },
  {
    type: 'DOWNLINK_DATA',
    label: 'Downlink Data',
    description: 'Send stored data to the ground station.',
  },
  {
    type: 'ENTER_SAFE_MODE',
    label: 'Enter Safe Mode',
    description: 'Reset the payload and hold the spacecraft safe.',
  },
];

const FIREWALL_STAGES = [
  { number: 1, label: 'Satellite in Range (Elevation ≥ 10°)' },
  { number: 2, label: 'Ed25519 Signature Verified' },
  { number: 3, label: 'Fresh Nonce (Anti-Replay)' },
  { number: 4, label: 'Timestamp Freshness (±30s)' },
] as const;

type FirewallStatus = 'WAIT' | 'PASS' | 'FAIL' | 'NOT REACHED';

export default function CommandConsole({
  satNoradId,
  satelliteName,
  simTimeMs,
  spacecraftState,
  operatorKeypair,
  elevationDeg,
  maskAngleDeg,
  linkState,
  onTransmit,
}: CommandConsoleProps) {
  const [command, setCommand] = useState<SpacecraftCommandType>('START_IMAGING');
  const [commandId, setCommandId] = useState(() => crypto.randomUUID());
  const [transmitting, setTransmitting] = useState(false);
  const [lastResult, setLastResult] = useState<ValidationResult | null>(null);
  const [lastAction, setLastAction] = useState('');
  const [signatureCopied, setSignatureCopied] = useState(false);

  const nextNonce = spacecraftState.lastNonce + 1;
  const timestampUtc = new Date(simTimeMs).toISOString();
  const linkOpen = linkState === 'WINDOW_OPEN';

  const payload: CommandPayload = {
    cmd_id: commandId,
    sat_norad_id: satNoradId,
    command,
    params: {},
    nonce: nextNonce,
    timestamp_utc: timestampUtc,
  };
  const signedFrame = signCommandPayload(payload, operatorKeypair);
  const signatureShort = `${signedFrame.signature_hex.slice(0, 8)}…${signedFrame.signature_hex.slice(-8)}`;
  const publicKeyFingerprint = `${operatorKeypair.publicKeyHex.slice(0, 8)}…${operatorKeypair.publicKeyHex.slice(-6)}`;

  async function runTransmission(frame: SignedCommandFrame, action: string) {
    if (transmitting) return;
    setTransmitting(true);
    setLastAction(action);
    try {
      const result = await onTransmit(frame);
      setLastResult(result);
      setCommandId(crypto.randomUUID());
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
    await runTransmission(
      {
        ...authenticFrame,
        payload: {
          ...authenticFrame.payload,
          cmd_id: `${flippedCharacter}${authenticFrame.payload.cmd_id.slice(1)}`,
        },
      },
      'Spoof test: one payload byte changed after signing',
    );
  }

  async function injectReplay() {
    await runTransmission(
      makeFrame({ nonce: spacecraftState.lastNonce }),
      `Replay test: nonce ${spacecraftState.lastNonce} reused`,
    );
  }

  async function injectExpiredTimestamp() {
    await runTransmission(
      makeFrame({ timestamp_utc: new Date(simTimeMs - 120_000).toISOString() }),
      'Expired timestamp test: shifted 120 seconds into the past',
    );
  }

  async function copySignature() {
    try {
      await navigator.clipboard.writeText(signedFrame.signature_hex);
      setSignatureCopied(true);
      window.setTimeout(() => setSignatureCopied(false), 1200);
    } catch {
      setSignatureCopied(false);
    }
  }

  function firewallStatus(stageNumber: number): FirewallStatus {
    if (!lastResult) return 'WAIT';
    if (lastResult.accepted) return 'PASS';
    if (stageNumber < lastResult.failedStage) return 'PASS';
    if (stageNumber === lastResult.failedStage) return 'FAIL';
    return 'NOT REACHED';
  }

  const cryptoTestsEnabled = linkOpen && !transmitting;
  const outOfWindowEnabled = !linkOpen && !transmitting;

  return (
    <section className="panel" aria-label="Sign and uplink command">
      <div className="panel-header flex-col items-stretch sm:flex-row sm:items-center">
        <div>
          <div className="panel-heading">
            <span className="step-chip">STEP 2</span>
            <Radio size={15} className="text-zinc-400" /> Sign &amp; Uplink Command
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
            Target: {satelliteName} / #{satNoradId}. Select a command, inspect the signed message, and run it through the four-stage command firewall.
          </p>
        </div>
        <span className="status-pill self-start border-zinc-700 bg-zinc-900 text-zinc-400 sm:self-auto" title={operatorKeypair.publicKeyHex}>
          <KeyRound size={10} /> OPERATOR KEY {publicKeyFingerprint}
        </span>
      </div>

      <div className="space-y-4 p-4">
        <div>
          <div className="control-label">Choose a command</div>
          <div className="grid gap-2 sm:grid-cols-3">
            {COMMANDS.map((item) => {
              const selected = command === item.type;
              const CommandIcon = item.type === 'START_IMAGING' ? Camera : item.type === 'DOWNLINK_DATA' ? Download : Shield;
              return (
                <button
                  key={item.type}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setCommand(item.type)}
                  className={`rounded-lg border p-3 text-left transition ${selected ? 'border-zinc-500 bg-zinc-800' : 'border-zinc-800 bg-[#18181b] hover:border-zinc-700 hover:bg-zinc-800/60'}`}
                >
                  <div className={`flex items-center gap-1.5 font-mono text-[10px] font-bold ${selected ? 'text-zinc-50' : 'text-zinc-300'}`}>
                    <CommandIcon size={12} /> {item.type}
                  </div>
                  <div className="mt-1.5 text-[10px] leading-relaxed text-zinc-500">{item.description}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-md border border-zinc-800 bg-[#18181b] p-2.5">
                <div className="eyebrow">Next nonce</div>
                <div className="mt-1 font-mono text-sm font-bold tabular-nums text-zinc-100">#{nextNonce}</div>
              </div>
              <div className="rounded-md border border-zinc-800 bg-[#18181b] p-2.5 sm:col-span-2">
                <div className="eyebrow">Timestamp / UTC</div>
                <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-zinc-200" title={timestampUtc}>{timestampUtc}</div>
              </div>
            </div>

            <div className={`flex items-center justify-between rounded-md border px-3 py-2.5 ${linkOpen ? 'border-emerald-400/25 bg-emerald-400/5' : 'border-rose-400/25 bg-rose-400/5'}`}>
              <div>
                <div className="eyebrow">RF link</div>
                <div className={`mt-0.5 font-mono text-xs font-bold ${linkOpen ? 'text-emerald-300' : 'text-rose-300'}`}>{linkState}</div>
              </div>
              <div className="font-mono text-[10px] tabular-nums text-zinc-400">EL {elevationDeg.toFixed(2)}° / MIN {maskAngleDeg}°</div>
            </div>

            <div className="overflow-hidden rounded-lg border border-zinc-800 bg-[#18181b]">
              <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
                <span className="eyebrow flex items-center gap-1.5"><Signature size={11} /> Canonical JSON payload</span>
                <span className="font-mono text-[8px] text-zinc-600">{canonicalStringify(payload).length} BYTES</span>
              </div>
              <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all px-3 py-2.5 font-mono text-[9px] leading-relaxed text-zinc-400">{canonicalStringify(payload)}</pre>
              <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800 px-3 py-2">
                <span className="eyebrow mr-1">Signature</span>
                <button
                  type="button"
                  onClick={() => void copySignature()}
                  className="group inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[9px] text-zinc-300 transition hover:border-zinc-500 hover:text-white"
                  title={`${signedFrame.signature_hex}\nClick to copy full signature`}
                >
                  <span className="text-zinc-500">ed25519:</span> {signatureShort}
                  {signatureCopied ? <Check size={11} className="text-emerald-300" /> : <Copy size={11} className="text-zinc-500 group-hover:text-zinc-300" />}
                </button>
                {signatureCopied && <span className="text-[9px] text-emerald-300">Copied</span>}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              className="button-primary w-full !py-3"
              disabled={transmitting}
              onClick={() => void runTransmission(signedFrame, 'Normal signed uplink')}
            >
              <Send size={15} /> {transmitting ? 'Running command firewall…' : 'Sign & Transmit Command'}
            </button>

            <div className={`overflow-hidden rounded-lg border ${lastResult?.accepted === false ? 'border-rose-400/25' : lastResult?.accepted ? 'border-emerald-400/25' : 'border-zinc-800'}`}>
              <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-[#0e0e10] px-3 py-2">
                <span className="eyebrow flex items-center gap-1.5"><ShieldAlert size={11} /> Command firewall</span>
                {lastResult ? (
                  <span className={`font-mono text-[9px] font-bold ${lastResult.accepted ? 'text-emerald-300' : 'text-rose-300'}`}>{lastResult.reasonCode}</span>
                ) : (
                  <span className="font-mono text-[9px] text-zinc-600">WAITING</span>
                )}
              </div>
              <div className="divide-y divide-zinc-800/80 bg-[#121214]">
                {FIREWALL_STAGES.map((stage) => {
                  const status = firewallStatus(stage.number);
                  return (
                    <div key={stage.number} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className={`flex items-center gap-2 text-[10px] ${status === 'FAIL' ? 'text-rose-300' : status === 'PASS' ? 'text-emerald-300' : 'text-zinc-500'}`}>
                        <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border font-mono text-[8px] ${status === 'FAIL' ? 'border-rose-400/40 bg-rose-400/10' : status === 'PASS' ? 'border-emerald-400/40 bg-emerald-400/10' : 'border-zinc-700 bg-zinc-900'}`}>
                          {stage.number}
                        </span>
                        {stage.label}
                      </span>
                      <span className={`shrink-0 font-mono text-[8px] font-bold tracking-wide ${status === 'FAIL' ? 'text-rose-300' : status === 'PASS' ? 'text-emerald-300' : status === 'NOT REACHED' ? 'text-zinc-700' : 'text-zinc-600'}`}>
                        {status === 'FAIL' ? `FAIL · ${lastResult?.reasonCode}` : status}
                      </span>
                    </div>
                  );
                })}
              </div>
              {lastResult && (
                <div className={`border-t border-zinc-800 px-3 py-2.5 ${lastResult.accepted ? 'bg-emerald-400/[0.04]' : 'bg-rose-400/[0.04]'}`}>
                  <div className={`flex items-center gap-1.5 font-mono text-[10px] font-bold ${lastResult.accepted ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {lastResult.accepted ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                    {lastResult.accepted ? 'ALL FOUR CHECKS PASSED' : `REJECTED AT STAGE ${lastResult.failedStage}`}
                  </div>
                  <p className="mt-1 text-[9px] leading-relaxed text-zinc-400">{lastResult.message}</p>
                  <p className="mt-1 font-mono text-[8px] uppercase tracking-wider text-zinc-600">{lastAction}</p>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-rose-400/15 bg-rose-400/[0.025] p-3">
              <div className="mb-2 flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-rose-300/90">
                <ShieldAlert size={12} /> Fault injection tests
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="button-secondary !border-rose-400/20 !text-rose-200/85 hover:!border-rose-400/40 hover:!bg-rose-400/10"
                  disabled={!outOfWindowEnabled}
                  title={linkOpen ? 'Available when the RF link is NO_LINK' : 'Transmit a valid command with no communication window'}
                  onClick={() => void runTransmission(signedFrame, 'Out-of-window transmission test')}
                >
                  <Radio size={12} /> Out-of-Window TX
                </button>
                <button
                  type="button"
                  className="button-secondary !border-rose-400/20 !text-rose-200/85 hover:!border-rose-400/40 hover:!bg-rose-400/10"
                  disabled={!cryptoTestsEnabled}
                  title="Available while the RF link is open"
                  onClick={() => void injectSpoofedSignature()}
                >
                  <Signature size={12} /> Spoof Signature
                </button>
                <button
                  type="button"
                  className="button-secondary !border-rose-400/20 !text-rose-200/85 hover:!border-rose-400/40 hover:!bg-rose-400/10"
                  disabled={!cryptoTestsEnabled}
                  title="Available while the RF link is open"
                  onClick={() => void injectReplay()}
                >
                  <Repeat2 size={12} /> Replay Old Nonce
                </button>
                <button
                  type="button"
                  className="button-secondary !border-rose-400/20 !text-rose-200/85 hover:!border-rose-400/40 hover:!bg-rose-400/10"
                  disabled={!cryptoTestsEnabled}
                  title="Available while the RF link is open"
                  onClick={() => void injectExpiredTimestamp()}
                >
                  <ClockAlert size={12} /> Expired Timestamp
                </button>
              </div>
              <p className="mt-2 flex items-start gap-1.5 text-[9px] leading-relaxed text-zinc-500">
                <AlertTriangle size={11} className="mt-0.5 shrink-0 text-amber-400/80" />
                {linkOpen
                  ? 'The three crypto tests can run during an open pass. Out-of-Window TX unlocks after the pass closes.'
                  : 'Use “Jump to Next Pass” to unlock the three crypto tests. Out-of-Window TX is ready now.'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-1.5 border-t border-zinc-800 pt-3 text-[9px] leading-relaxed text-zinc-500">
          <KeyRound size={11} className="mt-0.5 shrink-0" />
          Every attempt, accepted or rejected, is signed into the hash-chained audit log below. The signing key exists only in this browser for the demo.
        </div>
      </div>
    </section>
  );
}
