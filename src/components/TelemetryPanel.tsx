'use client';

import { Activity, BatteryCharging, Cpu, Gauge, Hash, Sun, Thermometer } from 'lucide-react';
import type { SpacecraftState } from '@/types/telemetry';

interface TelemetryPanelProps {
  state: SpacecraftState;
  satelliteName: string;
  sunlit: boolean;
}

export default function TelemetryPanel({ state, satelliteName, sunlit }: TelemetryPanelProps) {
  const busTone = state.busMode === 'SAFE'
    ? 'text-amber-300 border-amber-400/25 bg-amber-400/5'
    : state.busMode === 'PAYLOAD_ACTIVE'
      ? 'text-cyan-300 border-cyan-400/25 bg-cyan-400/5'
      : 'text-emerald-300 border-emerald-400/25 bg-emerald-400/5';
  const batteryTone = state.batteryPct < 20 ? 'text-rose-300' : state.batteryPct < 40 ? 'text-amber-300' : 'text-emerald-300';
  const batteryBar = state.batteryPct < 20 ? 'bg-rose-400' : state.batteryPct < 40 ? 'bg-amber-400' : 'bg-emerald-400';

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <div className="panel-heading"><Activity size={15} className="text-orbit-emerald" /> Spacecraft Bus Telemetry</div>
          <p className="mt-1 truncate font-mono text-[9px] tracking-wider text-slate-500">{satelliteName} • SIMULATED FLIGHT STATE</p>
        </div>
        <span className={`status-pill ${sunlit ? 'border-amber-400/25 bg-amber-400/5 text-amber-300' : 'border-slate-600 bg-slate-800/50 text-slate-400'}`}>
          <Sun size={10} /> {sunlit ? 'SUNLIT' : 'ECLIPSE'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 p-3 lg:grid-cols-3 xl:grid-cols-2 2xl:grid-cols-3">
        <div className={`metric-card col-span-2 lg:col-span-1 xl:col-span-2 2xl:col-span-1 ${busTone}`}>
          <div className="eyebrow flex items-center gap-1.5"><Cpu size={11} /> Bus mode</div>
          <div className="mt-2 truncate font-mono text-sm font-bold tracking-wide">{state.busMode}</div>
          <div className="mt-1 font-mono text-[8px] uppercase tracking-wider opacity-60">Flight software state</div>
        </div>

        <div className="metric-card col-span-2 lg:col-span-2 xl:col-span-2 2xl:col-span-2">
          <div className="eyebrow">Payload mode</div>
          <div className="mt-2 truncate font-mono text-xs font-semibold text-cyan-200" title={state.payloadMode}>{state.payloadMode}</div>
          <div className="mt-1 font-mono text-[8px] uppercase tracking-wider text-slate-600">Active payload profile</div>
        </div>

        <div className="metric-card">
          <div className="eyebrow flex items-center gap-1.5"><BatteryCharging size={11} /> Battery</div>
          <div className={`mt-2 font-mono text-xl font-medium tabular-nums ${batteryTone}`}>
            {state.batteryPct.toFixed(1)}<span className="ml-1 text-xs">%</span>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-800">
            <div className={`h-full rounded-full transition-[width] ${batteryBar}`} style={{ width: `${state.batteryPct}%` }} />
          </div>
        </div>

        <div className="metric-card">
          <div className="eyebrow flex items-center gap-1.5"><Gauge size={11} /> Reaction wheel</div>
          <div className="mt-2 font-mono text-xl font-medium tabular-nums text-slate-100">
            {Math.round(state.reactionWheelRpm).toLocaleString('en-US')}<span className="ml-1 text-[10px] text-slate-500">RPM</span>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full rounded-full bg-cyan-400/70" style={{ width: `${Math.max(0, Math.min(100, (state.reactionWheelRpm - 1200) / 3600 * 100))}%` }} />
          </div>
        </div>

        <div className="metric-card">
          <div className="eyebrow flex items-center gap-1.5"><Thermometer size={11} /> Bus temperature</div>
          <div className="mt-2 font-mono text-xl font-medium tabular-nums text-slate-100">
            {state.tempC >= 0 ? '+' : ''}{state.tempC.toFixed(1)}<span className="ml-1 text-xs text-slate-500">°C</span>
          </div>
          <div className={`mt-2 font-mono text-[8px] uppercase tracking-wider ${state.heaterOn ? 'text-amber-300' : 'text-slate-600'}`}>
            Heater {state.heaterOn ? 'ENABLED' : 'DISABLED'}
          </div>
        </div>

        <div className="metric-card">
          <div className="eyebrow flex items-center gap-1.5"><Hash size={11} /> Last accepted nonce</div>
          <div className="mt-2 font-mono text-xl font-medium tabular-nums text-violet-300">{state.lastNonce}</div>
          <div className="mt-2 font-mono text-[8px] uppercase tracking-wider text-slate-600">Strictly monotonic anti-replay</div>
        </div>
      </div>
    </section>
  );
}
