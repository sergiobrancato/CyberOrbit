'use client';

import { Clock3, Satellite, ShieldCheck, SkipForward } from 'lucide-react';

interface HeaderBarProps {
  simTimeMs: number;
  warpSpeed: number;
  onWarpSpeedChange: (speed: number) => void;
  onJumpToNextAos: () => void;
  jumpDisabled: boolean;
}

const WARP_OPTIONS = [
  { value: 0, label: 'PAUSE' },
  { value: 1, label: '1x' },
  { value: 10, label: '10x' },
  { value: 60, label: '60x' },
  { value: 600, label: '600x' },
];

export default function HeaderBar({
  simTimeMs,
  warpSpeed,
  onWarpSpeedChange,
  onJumpToNextAos,
  jumpDisabled,
}: HeaderBarProps) {
  const isoTime = new Date(simTimeMs).toISOString();
  const displayTime = `${isoTime.slice(0, 10)}  ${isoTime.slice(11, 23)} UTC`;

  return (
    <header className="border-b border-slate-800 bg-[#080d16]/95">
      <div className="mx-auto max-w-[1800px] px-4 pb-4 pt-5 sm:px-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded border border-cyan-300/30 bg-cyan-300/5 text-orbit-cyan">
              <Satellite size={25} strokeWidth={1.5} />
              <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-orbit-emerald shadow-[0_0_12px_#41e6ad]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="text-2xl font-semibold tracking-[-0.03em] text-white">CyberOrbit</h1>
                <span className="font-mono text-[9px] tracking-[0.18em] text-cyan-300/70">GS // WEB-01</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400 sm:text-xs">
                Browser-Simulated Satellite Telemetry, Tracking &amp; Command Ground Station
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-[250px]">
              <div className="control-label flex items-center gap-1.5"><Clock3 size={11} /> Mission clock / UTC</div>
              <div className="rounded border border-slate-700/80 bg-slate-950/70 px-3 py-2 font-mono text-sm font-medium tabular-nums tracking-wide text-cyan-100">
                {displayTime}
              </div>
            </div>
            <div>
              <label htmlFor="time-warp" className="control-label">Time warp</label>
              <select
                id="time-warp"
                className="input-dark min-w-24 cursor-pointer"
                value={warpSpeed}
                onChange={(event) => onWarpSpeedChange(Number(event.target.value))}
              >
                {WARP_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
            <div>
              <div className="control-label">Pass acquisition</div>
              <button type="button" className="button-primary w-full sm:w-auto" onClick={onJumpToNextAos} disabled={jumpDisabled}>
                <SkipForward size={14} /> Jump to Next AOS
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded border border-amber-300/20 bg-amber-300/[0.045] px-3 py-2.5 text-amber-100/80">
          <ShieldCheck size={15} className="mt-px shrink-0 text-orbit-amber" />
          <p className="font-mono text-[9px] font-semibold uppercase leading-relaxed tracking-[0.09em] sm:text-[10px]">
            SIMULATION MODE: Client-side Ed25519 &amp; RF gating for interactive evaluation (Production uses HSM + Flight Software enforcement)
          </p>
        </div>
      </div>
    </header>
  );
}
