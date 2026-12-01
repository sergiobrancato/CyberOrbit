'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Satellite } from 'lucide-react';
import * as satellite from 'satellite.js';
import AuditLedgerPanel from '@/components/AuditLedgerPanel';
import CommandConsole from '@/components/CommandConsole';
import HeaderBar from '@/components/HeaderBar';
import OrbitMapPanel from '@/components/OrbitMapPanel';
import TelemetryPanel from '@/components/TelemetryPanel';
import { GROUND_STATIONS } from '@/data/ground-stations';
import {
  computeGroundTrack,
  DEFAULT_MASK_DEG,
  FALLBACK_TLES,
  findNextAos,
  findNextPassWindow,
  getOrbitSnapshot,
  getTleFeed,
} from '@/lib/orbit';
import {
  appendAuditLedgerEntry,
  generateOperatorKeypair,
  loadOperatorKeypair,
  saveOperatorKeypair,
  validateCommandFrame,
} from '@/lib/security';
import {
  applyCommandToSpacecraft,
  clearMissionStorage,
  createInitialSpacecraftState,
  loadLedger,
  loadSpacecraftState,
  saveLedger,
  saveSpacecraftState,
  tickSpacecraft,
} from '@/lib/spacecraft';
import type {
  AuditLedgerEntry,
  GroundStation,
  LinkState,
  OperatorKeypairHex,
  PassWindow,
  SignedCommandFrame,
  SpacecraftState,
  TleFeedStatus,
  ValidationResult,
} from '@/types/telemetry';

interface PredictionCache {
  key: string;
  computedFromMs: number;
  pass: PassWindow | null;
}

interface TransmissionOptions {
  bypassRfGateOverride?: boolean;
}

const EMPTY_KEYPAIR: OperatorKeypairHex = { publicKeyHex: '', secretKeyHex: '' };

export default function CyberOrbitConsole() {
  const [mounted, setMounted] = useState(false);
  const [simTimeMs, setSimTimeMs] = useState(0);
  const [warpSpeed, setWarpSpeed] = useState(1);
  const [tles, setTles] = useState(FALLBACK_TLES);
  const [feedStatus, setFeedStatus] = useState<TleFeedStatus>('BUNDLED_SNAPSHOT');
  const [feedMessage, setFeedMessage] = useState('Bundled TLE snapshot ready; live CelesTrak synchronization pending.');
  const [selectedNoradId, setSelectedNoradId] = useState(25544);
  const [station, setStation] = useState<GroundStation>({ ...GROUND_STATIONS[0] });
  const [maskAngleDeg, setMaskAngleDeg] = useState(DEFAULT_MASK_DEG);
  const [operatorKeypair, setOperatorKeypair] = useState<OperatorKeypairHex>(EMPTY_KEYPAIR);
  const [spacecraftState, setSpacecraftState] = useState<SpacecraftState>(() => createInitialSpacecraftState());
  const [ledger, setLedger] = useState<AuditLedgerEntry[]>([]);
  const [bypassRfGate, setBypassRfGate] = useState(false);
  const [nextPass, setNextPass] = useState<PassWindow | null>(null);

  const simTimeRef = useRef(0);
  const warpSpeedRef = useRef(1);
  const spacecraftRef = useRef(spacecraftState);
  const ledgerRef = useRef<AuditLedgerEntry[]>([]);
  const keypairRef = useRef<OperatorKeypairHex>(EMPTY_KEYPAIR);
  const bypassRfGateRef = useRef(false);
  const maskAngleRef = useRef(DEFAULT_MASK_DEG);
  const snapshotRef = useRef<ReturnType<typeof getOrbitSnapshot>>(null);
  const predictionRef = useRef<PredictionCache | null>(null);
  const transmissionQueueRef = useRef<Promise<void>>(Promise.resolve());

  const selectedTle = tles.find((tle) => tle.noradId === selectedNoradId) ?? tles[0];
  const satrec = useMemo(
    () => selectedTle ? satellite.twoline2satrec(selectedTle.line1, selectedTle.line2) : null,
    [selectedTle],
  );

  const snapshot = useMemo(
    () => satrec ? getOrbitSnapshot(satrec, new Date(simTimeMs), station) : null,
    [satrec, simTimeMs, station],
  );
  snapshotRef.current = snapshot;
  bypassRfGateRef.current = bypassRfGate;
  maskAngleRef.current = maskAngleDeg;
  warpSpeedRef.current = warpSpeed;

  const linkState: LinkState = snapshot && snapshot.elevationDeg >= maskAngleDeg ? 'WINDOW_OPEN' : 'NO_LINK';
  const groundTrackBucketMs = Math.floor(simTimeMs / 60_000) * 60_000;
  const groundTrack = useMemo(
    () => satrec ? computeGroundTrack(satrec, new Date(groundTrackBucketMs)) : [],
    [satrec, groundTrackBucketMs],
  );

  const refreshTles = useCallback(async () => {
    setFeedStatus('LOADING');
    const feed = await getTleFeed();
    setTles(feed.tles);
    setFeedStatus(feed.status);
    setFeedMessage(feed.message);
  }, []);

  useEffect(() => {
    const restoredKeypair = loadOperatorKeypair() ?? generateOperatorKeypair();
    const restoredSpacecraft = loadSpacecraftState();
    const validRestoredSpacecraft = restoredSpacecraft
      && FALLBACK_TLES.some((tle) => tle.noradId === restoredSpacecraft.satNoradId)
      ? restoredSpacecraft
      : createInitialSpacecraftState();
    const restoredLedger = loadLedger();
    const now = Date.now();

    keypairRef.current = restoredKeypair;
    spacecraftRef.current = validRestoredSpacecraft;
    ledgerRef.current = restoredLedger;
    simTimeRef.current = now;
    setOperatorKeypair(restoredKeypair);
    setSpacecraftState(validRestoredSpacecraft);
    setLedger(restoredLedger);
    setSelectedNoradId(validRestoredSpacecraft.satNoradId);
    setSimTimeMs(now);
    saveOperatorKeypair(restoredKeypair);
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted) void refreshTles();
  }, [mounted, refreshTles]);

  useEffect(() => {
    if (!mounted) return;
    let previousRealTime = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const elapsedRealMs = Math.min(1000, Math.max(0, now - previousRealTime));
      previousRealTime = now;
      const elapsedSimMs = elapsedRealMs * warpSpeedRef.current;
      if (elapsedSimMs <= 0) return;

      const nextSimTime = simTimeRef.current + elapsedSimMs;
      simTimeRef.current = nextSimTime;
      setSimTimeMs(nextSimTime);

      const nextSpacecraft = tickSpacecraft(
        spacecraftRef.current,
        elapsedSimMs / 1000,
        snapshotRef.current?.sunlit ?? true,
      );
      spacecraftRef.current = nextSpacecraft;
      setSpacecraftState(nextSpacecraft);
    }, 250);
    return () => window.clearInterval(timer);
  }, [mounted]);

  useEffect(() => {
    if (mounted) saveSpacecraftState(spacecraftState);
  }, [mounted, spacecraftState]);

  useEffect(() => {
    if (mounted) saveLedger(ledger);
  }, [mounted, ledger]);

  const predictionKey = `${selectedNoradId}:${selectedTle?.line1 ?? ''}:${station.latDeg.toFixed(5)}:${station.lonDeg.toFixed(5)}:${station.altKm}:${maskAngleDeg}`;

  useEffect(() => {
    if (!mounted || !satrec) return;
    const cached = predictionRef.current;
    const relevantCrossing = linkState === 'WINDOW_OPEN' ? cached?.pass?.losMs : cached?.pass?.aosMs;
    const cacheMatches = cached?.key === predictionKey;
    const cacheIsCurrent = cacheMatches
      && relevantCrossing !== null
      && relevantCrossing !== undefined
      && relevantCrossing > simTimeMs - 1000
      && cached.computedFromMs <= simTimeMs + 1000;
    const recentEmptySearch = cacheMatches
      && cached.pass === null
      && simTimeMs - cached.computedFromMs < 5 * 60_000;

    if (cacheIsCurrent || recentEmptySearch) {
      if (nextPass !== cached.pass) setNextPass(cached.pass);
      return;
    }

    const pass = findNextPassWindow(satrec, station, new Date(simTimeMs), maskAngleDeg);
    predictionRef.current = { key: predictionKey, computedFromMs: simTimeMs, pass };
    setNextPass(pass);
  }, [mounted, satrec, predictionKey, linkState, simTimeMs, station, maskAngleDeg, nextPass]);

  const processTransmission = useCallback(async (
    frame: SignedCommandFrame,
    options?: TransmissionOptions,
  ): Promise<ValidationResult> => {
    const evaluationTimeMs = simTimeRef.current;
    const currentSnapshot = snapshotRef.current;
    const result = validateCommandFrame(frame, {
      bypassRfGate: options?.bypassRfGateOverride ?? bypassRfGateRef.current,
      elevationDeg: currentSnapshot?.elevationDeg ?? -90,
      maskAngleDeg: maskAngleRef.current,
      lastNonce: spacecraftRef.current.lastNonce,
      simTimeMs: evaluationTimeMs,
      trustedPublicKeyHex: keypairRef.current.publicKeyHex,
    });

    if (result.accepted) {
      const nextSpacecraft = applyCommandToSpacecraft(spacecraftRef.current, frame.payload);
      spacecraftRef.current = nextSpacecraft;
      setSpacecraftState(nextSpacecraft);
    }

    const entry = await appendAuditLedgerEntry(
      ledgerRef.current,
      frame,
      result,
      new Date(evaluationTimeMs).toISOString(),
    );
    const nextLedger = [...ledgerRef.current, entry];
    ledgerRef.current = nextLedger;
    setLedger(nextLedger);
    return result;
  }, []);

  const transmitFrame = useCallback((
    frame: SignedCommandFrame,
    options?: TransmissionOptions,
  ): Promise<ValidationResult> => {
    const resultPromise = transmissionQueueRef.current.then(() => processTransmission(frame, options));
    transmissionQueueRef.current = resultPromise.then(() => undefined, () => undefined);
    return resultPromise;
  }, [processTransmission]);

  function selectSatellite(noradId: number) {
    const nextSpacecraft = createInitialSpacecraftState(noradId);
    spacecraftRef.current = nextSpacecraft;
    predictionRef.current = null;
    setSelectedNoradId(noradId);
    setSpacecraftState(nextSpacecraft);
    setNextPass(null);
  }

  function jumpToNextAos() {
    if (!satrec) return;
    const nextAosMs = findNextAos(satrec, station, new Date(simTimeRef.current), maskAngleDeg);
    if (nextAosMs === null) return;
    const targetTimeMs = nextAosMs - 10_000;
    simTimeRef.current = targetTimeMs;
    predictionRef.current = null;
    setSimTimeMs(targetTimeMs);
    setNextPass(null);
    if (warpSpeedRef.current === 0) setWarpSpeed(1);
  }

  function simulateTamper() {
    const currentLedger = ledgerRef.current;
    if (currentLedger.length === 0) return;
    const lastIndex = currentLedger.length - 1;
    const nextLedger = currentLedger.map((entry, index) => index === lastIndex
      ? { ...entry, command: `${entry.command}_TAMPERED` }
      : entry);
    ledgerRef.current = nextLedger;
    setLedger(nextLedger);
  }

  function resetMission() {
    clearMissionStorage();
    const freshKeypair = generateOperatorKeypair();
    const initialSpacecraft = createInitialSpacecraftState(25544);
    const now = Date.now();
    keypairRef.current = freshKeypair;
    spacecraftRef.current = initialSpacecraft;
    ledgerRef.current = [];
    simTimeRef.current = now;
    predictionRef.current = null;
    bypassRfGateRef.current = false;
    setOperatorKeypair(freshKeypair);
    setSpacecraftState(initialSpacecraft);
    setLedger([]);
    setSelectedNoradId(25544);
    setSimTimeMs(now);
    setWarpSpeed(1);
    setBypassRfGate(false);
    setStation({ ...GROUND_STATIONS[0] });
    setMaskAngleDeg(DEFAULT_MASK_DEG);
    setNextPass(null);
    saveOperatorKeypair(freshKeypair);
  }

  if (!mounted) {
    return (
      <main className="tactical-grid flex min-h-screen items-center justify-center bg-orbit-bg px-6">
        <div className="w-full max-w-md rounded-lg border border-slate-800 bg-orbit-panel/90 p-8 text-center shadow-panel">
          <div className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-cyan-300/30 text-orbit-cyan">
            <Satellite size={29} strokeWidth={1.4} />
            <span className="absolute inset-[-7px] animate-spin rounded-full border border-transparent border-t-cyan-300/50 [animation-duration:2.5s]" />
          </div>
          <h1 className="mt-5 text-xl font-semibold tracking-tight text-white">CyberOrbit</h1>
          <p className="mt-2 font-mono text-[9px] uppercase tracking-[0.2em] text-cyan-300/70">Initializing tactical ground segment</p>
          <div className="mt-6 space-y-2 font-mono text-[9px] uppercase tracking-wider text-slate-500">
            <div className="flex justify-between border-b border-slate-800 pb-2"><span>SGP4 propagator</span><span className="text-emerald-300">READY</span></div>
            <div className="flex justify-between border-b border-slate-800 pb-2"><span>Browser trust store</span><span className="text-cyan-300">MOUNTING</span></div>
            <div className="flex justify-between"><span>Mission state</span><span className="text-cyan-300">RESTORING</span></div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen">
      <HeaderBar
        simTimeMs={simTimeMs}
        warpSpeed={warpSpeed}
        onWarpSpeedChange={setWarpSpeed}
        onJumpToNextAos={jumpToNextAos}
        jumpDisabled={!satrec}
      />

      <main className="mx-auto max-w-[1800px] space-y-4 p-4 sm:p-5">
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
          <div className="min-w-0 xl:col-span-7 2xl:col-span-8">
            <OrbitMapPanel
              tles={tles}
              selectedNoradId={selectedNoradId}
              onSelectSatellite={selectSatellite}
              feedStatus={feedStatus}
              feedMessage={feedMessage}
              onRefreshTles={() => void refreshTles()}
              station={station}
              onStationChange={setStation}
              maskAngleDeg={maskAngleDeg}
              onMaskAngleChange={setMaskAngleDeg}
              snapshot={snapshot}
              groundTrack={groundTrack}
              linkState={linkState}
              simTimeMs={simTimeMs}
              nextPass={nextPass}
            />
          </div>
          <div className="min-w-0 space-y-4 xl:col-span-5 2xl:col-span-4">
            <TelemetryPanel
              state={spacecraftState}
              satelliteName={selectedTle?.name ?? 'UNKNOWN'}
              sunlit={snapshot?.sunlit ?? false}
            />
            <CommandConsole
              satNoradId={selectedNoradId}
              satelliteName={selectedTle?.name ?? 'UNKNOWN'}
              simTimeMs={simTimeMs}
              spacecraftState={spacecraftState}
              operatorKeypair={operatorKeypair}
              elevationDeg={snapshot?.elevationDeg ?? -90}
              maskAngleDeg={maskAngleDeg}
              linkState={linkState}
              bypassRfGate={bypassRfGate}
              onBypassRfGateChange={setBypassRfGate}
              onTransmit={transmitFrame}
            />
          </div>
        </div>

        <AuditLedgerPanel entries={ledger} onSimulateTamper={simulateTamper} onResetMission={resetMission} />
      </main>

      <footer className="mx-auto flex max-w-[1800px] flex-col gap-2 px-5 pb-6 pt-1 font-mono text-[8px] uppercase leading-relaxed tracking-[0.12em] text-slate-600 sm:flex-row sm:items-center sm:justify-between">
        <span>CyberOrbit v1.0 • Pure client-side simulation • No backend / API keys</span>
        <span className="sm:text-right">Browser crypto is demonstrative, not an operational security boundary • HSM + isolated ground processors + flight software required in production</span>
      </footer>
    </div>
  );
}
