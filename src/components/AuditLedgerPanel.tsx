'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clipboard,
  FileCheck2,
  FlaskConical,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { verifyLedgerChain } from '@/lib/security';
import type { AuditLedgerEntry, ChainVerificationResult } from '@/types/telemetry';

type LedgerFilter = 'ALL' | 'CMD_EXEC' | 'CMD_REJECT';

interface AuditLedgerPanelProps {
  entries: AuditLedgerEntry[];
  onSimulateTamper: () => void;
  onResetMission: () => void;
}

function HashButton({ value, tone = 'text-zinc-400' }: { value: string; tone?: string }) {
  const [copied, setCopied] = useState(false);

  async function copyHash() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copyHash()}
      className={`group inline-flex max-w-full items-center gap-1.5 rounded px-1 py-0.5 text-left font-mono text-[9px] tabular-nums transition hover:bg-zinc-800 hover:text-zinc-100 ${tone}`}
      title={`${value}\nClick to copy full hash`}
    >
      <span className="truncate">{value === 'GENESIS' ? value : `${value.slice(0, 10)}…${value.slice(-6)}`}</span>
      {copied ? <Check size={10} className="shrink-0 text-emerald-300" /> : <Clipboard size={10} className="shrink-0 opacity-0 group-hover:opacity-60" />}
    </button>
  );
}

export default function AuditLedgerPanel({ entries, onSimulateTamper, onResetMission }: AuditLedgerPanelProps) {
  const [filter, setFilter] = useState<LedgerFilter>('ALL');
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState<ChainVerificationResult | null>(null);
  const [tamperedIndex, setTamperedIndex] = useState<number | null>(null);

  useEffect(() => {
    setVerification(null);
  }, [entries]);

  const filteredEntries = useMemo(
    () => entries.filter((entry) => filter === 'ALL' || entry.event_type === filter).reverse(),
    [entries, filter],
  );
  const headHash = entries.length > 0 ? entries[entries.length - 1].entry_hash : 'GENESIS';

  async function runVerification() {
    setVerifying(true);
    try {
      const result = await verifyLedgerChain(entries);
      setVerification(result);
      if (result.valid) setTamperedIndex(null);
    } finally {
      setVerifying(false);
    }
  }

  function tamperLatestEntry() {
    if (entries.length === 0) return;
    setTamperedIndex(entries.length - 1);
    setVerification(null);
    onSimulateTamper();
  }

  return (
    <section className="panel" aria-label="Verify tamper-proof log">
      <div className="panel-header flex-col items-stretch lg:flex-row lg:items-center">
        <div>
          <div className="panel-heading">
            <span className="step-chip">STEP 3</span>
            <FileCheck2 size={15} className="text-zinc-400" /> Verify Tamper-Proof Log
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
            Every command creates a SHA-256 hash linked to the previous entry. Alter one record and verification pinpoints it.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="button-secondary !border-emerald-400/25 !text-emerald-300 hover:!bg-emerald-400/10" onClick={() => void runVerification()} disabled={verifying}>
            <ShieldCheck size={13} /> {verifying ? 'Verifying…' : 'Verify Chain'}
          </button>
          <button type="button" className="button-secondary !border-amber-400/25 !text-amber-300 hover:!bg-amber-400/10" onClick={tamperLatestEntry} disabled={entries.length === 0 || verifying}>
            <FlaskConical size={13} /> Simulate Tamper
          </button>
          <button type="button" className="button-secondary !border-rose-400/25 !text-rose-300 hover:!bg-rose-400/10" onClick={onResetMission} disabled={verifying}>
            <RotateCcw size={13} /> Reset Mission State
          </button>
        </div>
      </div>

      <div className={`flex flex-col gap-2 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${verification?.valid === false ? 'border-rose-400/30 bg-rose-400/[0.055]' : verification?.valid ? 'border-emerald-400/25 bg-emerald-400/[0.04]' : 'border-zinc-800 bg-[#0e0e10]'}`}>
        <div className="flex min-w-0 items-start gap-2.5">
          {verification?.valid === false
            ? <ShieldAlert size={17} className="mt-0.5 shrink-0 text-rose-300" />
            : <ShieldCheck size={17} className={`mt-0.5 shrink-0 ${verification?.valid ? 'text-emerald-300' : 'text-zinc-500'}`} />}
          <div className="min-w-0">
            <div className={`font-mono text-[10px] font-bold tracking-wide ${verification?.valid === false ? 'text-rose-300' : verification?.valid ? 'text-emerald-300' : 'text-zinc-400'}`}>
              {verification
                ? verification.valid
                  ? `CHAIN VALID • ${verification.verifiedBlocks} BLOCKS VERIFIED`
                  : `CHAIN BROKEN • INDEX ${verification.brokenIndex} • ${verification.verifiedBlocks} PRECEDING BLOCKS VERIFIED`
                : 'CHAIN NOT VERIFIED IN THIS SESSION'}
            </div>
            <p className="mt-1 break-words text-[10px] leading-relaxed text-zinc-500">{verification?.message ?? 'Run verification to independently recompute every entry digest and previous-hash link.'}</p>
          </div>
        </div>
        <div className="shrink-0 sm:text-right">
          <div className="eyebrow">Ledger head / SHA-256</div>
          <div className="mt-1 flex sm:justify-end"><HashButton value={headHash} tone={verification?.valid === false ? 'text-rose-300' : 'text-zinc-300'} /></div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-[#121214] px-4 py-2.5">
        <div className="flex gap-1" role="group" aria-label="Filter ledger events">
          {(['ALL', 'CMD_EXEC', 'CMD_REJECT'] as LedgerFilter[]).map((filterOption) => (
            <button
              key={filterOption}
              type="button"
              onClick={() => setFilter(filterOption)}
              className={`rounded-md border px-2.5 py-1.5 font-mono text-[9px] font-semibold tracking-wider transition ${filter === filterOption ? 'border-zinc-600 bg-zinc-800 text-zinc-100' : 'border-transparent text-zinc-500 hover:bg-zinc-800/70 hover:text-zinc-300'}`}
            >
              {filterOption}
              <span className="ml-1.5 text-zinc-600">{filterOption === 'ALL' ? entries.length : entries.filter((entry) => entry.event_type === filterOption).length}</span>
            </button>
          ))}
        </div>
        <span className="hidden font-mono text-[8px] uppercase tracking-wider text-zinc-600 sm:inline">Click any hash to copy full 64-char hex</span>
      </div>

      <div className="max-h-[430px] overflow-auto">
        <table className="w-full min-w-[1250px] border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-[#0e0e10] shadow-[0_1px_0_#27272a]">
            <tr className="font-mono text-[8px] uppercase tracking-[0.13em] text-zinc-500">
              {['Index', 'UTC Timestamp', 'Event', 'Reason Code', 'Command', 'Nonce', 'Payload SHA-256', 'Prev Hash', 'Entry Hash'].map((heading) => (
                <th key={heading} className="whitespace-nowrap px-3 py-2.5 font-medium">{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/60">
            {filteredEntries.map((entry) => {
              const broken = verification?.brokenIndex === entry.index;
              const tampered = tamperedIndex === entry.index;
              return (
                <tr key={`${entry.index}-${entry.entry_hash}`} className={`font-mono text-[10px] tabular-nums transition ${broken ? 'bg-rose-400/15 text-rose-200 shadow-[inset_3px_0_0_#fb7185]' : tampered ? 'bg-amber-400/[0.07]' : 'hover:bg-zinc-800/25'}`}>
                  <td className={`px-3 py-2.5 ${broken ? 'font-bold text-rose-300' : 'text-zinc-500'}`}>{String(entry.index).padStart(4, '0')}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-zinc-400">{entry.timestamp_utc.replace('T', ' ')}</td>
                  <td className="px-3 py-2.5">
                    <span className={`status-pill ${entry.event_type === 'CMD_EXEC' ? 'border-emerald-400/25 bg-emerald-400/5 text-emerald-300' : 'border-rose-400/25 bg-rose-400/5 text-rose-300'}`}>{entry.event_type}</span>
                  </td>
                  <td className={`whitespace-nowrap px-3 py-2.5 text-[9px] font-semibold ${entry.reason_code === 'OK' ? 'text-emerald-300' : 'text-rose-300'}`}>{entry.reason_code}</td>
                  <td className="max-w-52 px-3 py-2.5">
                    <div className={`truncate ${broken ? 'text-rose-200 line-through' : 'text-zinc-300'}`} title={entry.command}>{entry.command}</div>
                    <div className="mt-0.5 text-[8px] text-zinc-600">NORAD {entry.sat_norad_id}{tampered && !broken ? ' • MUTATED IN MEMORY' : ''}</div>
                  </td>
                  <td className="px-3 py-2.5 text-zinc-300">{entry.nonce}</td>
                  <td className="hash-cell px-3 py-2.5"><HashButton value={entry.cmd_payload_hash} /></td>
                  <td className="hash-cell px-3 py-2.5"><HashButton value={entry.prev_entry_hash} /></td>
                  <td className="hash-cell px-3 py-2.5"><HashButton value={entry.entry_hash} tone={broken ? 'text-rose-300' : 'text-zinc-300'} /></td>
                </tr>
              );
            })}
            {filteredEntries.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-12 text-center">
                  <FileCheck2 size={24} className="mx-auto mb-2 text-zinc-700" />
                  <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-600">No ledger entries match this filter</p>
                  <p className="mt-1 text-[10px] text-zinc-600">Transmit a command or run a fault test to create the first hash-chained block.</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-1 border-t border-zinc-800 bg-[#0e0e10] px-4 py-2.5 font-mono text-[8px] uppercase tracking-wider text-zinc-600 sm:flex-row sm:justify-between">
        <span>Storage: localStorage / cyberorbit_v1_ledger</span>
        <span>Reset regenerates operator keypair • nonce 0 • GENESIS ledger</span>
      </div>
    </section>
  );
}
