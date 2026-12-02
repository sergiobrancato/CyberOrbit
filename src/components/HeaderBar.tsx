'use client';

import { Clock3, Pause, Play, Satellite, ShieldCheck, SkipForward } from 'lucide-react';

interface HeaderBarProps {
  simTimeMs: number;
  isPaused: boolean;
  onPausedChange: (paused: boolean) => void;
  onJumpToNextPass: () => void;
  jumpDisabled: boolean;
}

export default function HeaderBar({
  simTimeMs,
  isPaused,
  onPausedChange,
  onJumpToNextPass,
  jumpDisabled,
}: HeaderBarProps) {
  const isoTime = new Date(simTimeMs).toISOString();
  const displayTime = `${isoTime.slice(0, 10)}  ${isoTime.slice(11, 23)} UTC`;

  return (
    <header className="border-b border-zinc-800 bg-[#0c0c0e]/95">
      <div className="mx-auto max-w-[1540px] px-4 pb-4 pt-5 sm:px-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-100">
              <Satellite size={25} strokeWidth={1.5} />
              <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.7)]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="text-2xl font-semibold tracking-[-0.03em] text-zinc-50">CyberOrbit</h1>
                <span className="font-mono text-[9px] tracking-[0.16em] text-zinc-500">THREE-STEP GROUND STATION DEMO</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-400 sm:text-xs">
                Browser-Simulated Satellite Telemetry, Tracking &amp; Command Ground Station
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="min-w-[245px]">
              <div className="control-label flex items-center gap-1.5"><Clock3 size={11} /> Mission clock / UTC</div>
              <div className="rounded-md border border-zinc-800 bg-[#18181b] px-3 py-2 font-mono text-sm font-medium tabular-nums tracking-wide text-zinc-100">
                {displayTime}
              </div>
            </div>
            <div>
              <div className="control-label">Time mode</div>
              <div className="inline-flex overflow-hidden rounded-md border border-zinc-700 bg-[#18181b] p-0.5" role="group" aria-label="Simulation time mode">
                <button
                  type="button"
                  aria-pressed={!isPaused}
                  onClick={() => onPausedChange(false)}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[10px] font-semibold transition ${!isPaused ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'}`}
                >
                  <Play size={11} /> Live (1x)
                </button>
                <button
                  type="button"
                  aria-pressed={isPaused}
                  onClick={() => onPausedChange(true)}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[10px] font-semibold transition ${isPaused ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'}`}
                >
                  <Pause size={11} /> Pause
                </button>
              </div>
            </div>
            <div>
              <div className="control-label">Pass acquisition</div>
              <button type="button" className="button-primary w-full sm:w-auto" onClick={onJumpToNextPass} disabled={jumpDisabled}>
                <SkipForward size={14} /> Jump to Next Pass
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-400/20 bg-amber-400/[0.045] px-3 py-2.5 text-amber-100/80">
          <ShieldCheck size={15} className="mt-px shrink-0 text-amber-400" />
          <p className="font-mono text-[9px] font-semibold uppercase leading-relaxed tracking-[0.08em] sm:text-[10px]">
            SIMULATION MODE: Client-side Ed25519 &amp; RF gating for interactive demo (Production uses HSM + Flight Software)
          </p>
        </div>
      </div>
    </header>
  );
}
