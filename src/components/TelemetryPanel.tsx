'use client';

import { Camera, Cpu, Hash, Radio } from 'lucide-react';
import type { SpacecraftState } from '@/types/telemetry';

interface TelemetryPanelProps {
  state: SpacecraftState;
  satelliteName: string;
}

export default function TelemetryPanel({ state, satelliteName }: TelemetryPanelProps) {
  const safe = state.systemStatus === 'SAFE_MODE';

  return (
    <section className="rounded-xl border border-zinc-800 bg-[#121214] p-3.5 shadow-panel sm:p-4" aria-label="Current spacecraft state">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-100">
            <Radio size={14} className="text-zinc-400" /> Current Spacecraft State
          </div>
          <p className="mt-1 font-mono text-[9px] uppercase tracking-wider text-zinc-500">
            {satelliteName} • Live state used by the command firewall
          </p>
        </div>
        <span className="status-pill border-zinc-700 bg-zinc-900 text-zinc-400">SIMULATED TELEMETRY</span>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className={`flex items-center justify-between rounded-lg border px-3 py-2.5 ${safe ? 'border-amber-400/25 bg-amber-400/5' : 'border-emerald-400/25 bg-emerald-400/5'}`}>
          <div>
            <div className="eyebrow flex items-center gap-1.5"><Cpu size={11} /> System status</div>
            <div className={`mt-1 font-mono text-sm font-bold ${safe ? 'text-amber-300' : 'text-emerald-300'}`}>{state.systemStatus}</div>
          </div>
          <span className={`h-2 w-2 rounded-full ${safe ? 'bg-amber-400' : 'bg-emerald-400'}`} />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-2.5">
          <div>
            <div className="eyebrow flex items-center gap-1.5"><Camera size={11} /> Payload</div>
            <div className="mt-1 font-mono text-sm font-bold text-zinc-100">{state.payloadMode}</div>
          </div>
          <span className="h-2 w-2 rounded-full bg-zinc-500" />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-2.5">
          <div>
            <div className="eyebrow flex items-center gap-1.5"><Hash size={11} /> Command counter</div>
            <div className="mt-1 font-mono text-sm font-bold tabular-nums text-zinc-100">#{state.lastNonce}</div>
          </div>
          <span className="font-mono text-[8px] uppercase tracking-wider text-zinc-600">ANTI-REPLAY</span>
        </div>
      </div>
    </section>
  );
}
