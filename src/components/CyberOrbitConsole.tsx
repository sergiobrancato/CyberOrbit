"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Satellite } from "lucide-react";
import * as satellite from "satellite.js";
import AuditLedgerPanel from "@/components/AuditLedgerPanel";
import CommandConsole from "@/components/CommandConsole";
import HeaderBar from "@/components/HeaderBar";
import OrbitMapPanel from "@/components/OrbitMapPanel";
import TelemetryPanel from "@/components/TelemetryPanel";
import { GROUND_STATIONS } from "@/data/ground-stations";
import {
  computeGroundTrack,
  DEFAULT_MASK_DEG,
  FALLBACK_TLES,
  findNextAos,
  findNextPassWindow,
  getOrbitSnapshot,
  getTleFeed,
} from "@/lib/orbit";
import {
  appendAuditLedgerEntry,
  generateOperatorKeypair,
  loadOperatorKeypair,
  saveOperatorKeypair,
  validateCommandFrame,
} from "@/lib/security";
import {
  applyCommandToSpacecraft,
  clearMissionStorage,
  createInitialSpacecraftState,
  loadLedger,
  loadSpacecraftState,
  saveLedger,
  saveSpacecraftState,
} from "@/lib/spacecraft";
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
} from "@/types/telemetry";

interface PredictionCache {
  key: string;
  computedFromMs: number;
  pass: PassWindow | null;
}

const EMPTY_KEYPAIR: OperatorKeypairHex = {
  publicKeyHex: "",
  secretKeyHex: "",
};
const ELEVATION_MASK_DEG = DEFAULT_MASK_DEG;

export default function CyberOrbitConsole() {
  const [mounted, setMounted] = useState(false);
  const [simTimeMs, setSimTimeMs] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [tles, setTles] = useState(FALLBACK_TLES);
  const [feedStatus, setFeedStatus] =
    useState<TleFeedStatus>("BUNDLED_SNAPSHOT");
  const [feedMessage, setFeedMessage] = useState(
    "Bundled TLE snapshot ready; live CelesTrak sync pending.",
  );
  const [selectedNoradId, setSelectedNoradId] = useState(25544);
  const [station, setStation] = useState<GroundStation>({
    ...GROUND_STATIONS[0],
  });
  const [operatorKeypair, setOperatorKeypair] =
    useState<OperatorKeypairHex>(EMPTY_KEYPAIR);
  const [spacecraftState, setSpacecraftState] = useState<SpacecraftState>(() =>
    createInitialSpacecraftState(),
  );
  const [ledger, setLedger] = useState<AuditLedgerEntry[]>([]);
  const [nextPass, setNextPass] = useState<PassWindow | null>(null);

  const simTimeRef = useRef(0);
  const pausedRef = useRef(false);
  const spacecraftRef = useRef(spacecraftState);
  const ledgerRef = useRef<AuditLedgerEntry[]>([]);
  const keypairRef = useRef<OperatorKeypairHex>(EMPTY_KEYPAIR);
  const snapshotRef = useRef<ReturnType<typeof getOrbitSnapshot>>(null);
  const predictionRef = useRef<PredictionCache | null>(null);
  const transmissionQueueRef = useRef<Promise<void>>(Promise.resolve());

  pausedRef.current = isPaused;

  const selectedTle =
    tles.find((tle) => tle.noradId === selectedNoradId) ?? tles[0];
  const satrec = useMemo(
    () =>
      selectedTle
        ? satellite.twoline2satrec(selectedTle.line1, selectedTle.line2)
        : null,
    [selectedTle],
  );

  const snapshot = useMemo(
    () =>
      satrec ? getOrbitSnapshot(satrec, new Date(simTimeMs), station) : null,
    [satrec, simTimeMs, station],
  );
  snapshotRef.current = snapshot;

  const linkState: LinkState =
    snapshot && snapshot.elevationDeg >= ELEVATION_MASK_DEG
      ? "WINDOW_OPEN"
      : "NO_LINK";
  const groundTrackBucketMs = Math.floor(simTimeMs / 60_000) * 60_000;
  const groundTrack = useMemo(
    () =>
      satrec ? computeGroundTrack(satrec, new Date(groundTrackBucketMs)) : [],
    [satrec, groundTrackBucketMs],
  );

  const refreshTles = useCallback(async () => {
    setFeedStatus("LOADING");
    const feed = await getTleFeed();
    setTles(feed.tles);
    setFeedStatus(feed.status);
    setFeedMessage(feed.message);
  }, []);

  useEffect(() => {
    const restoredKeypair = loadOperatorKeypair() ?? generateOperatorKeypair();
    const restoredSpacecraft = loadSpacecraftState();
    const validRestoredSpacecraft =
      restoredSpacecraft &&
      FALLBACK_TLES.some((tle) => tle.noradId === restoredSpacecraft.satNoradId)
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
      if (pausedRef.current) return;

      const nextSimTime = simTimeRef.current + elapsedRealMs;
      simTimeRef.current = nextSimTime;
      setSimTimeMs(nextSimTime);
    }, 250);
    return () => window.clearInterval(timer);
  }, [mounted]);

  useEffect(() => {
    if (mounted) saveSpacecraftState(spacecraftState);
  }, [mounted, spacecraftState]);

  useEffect(() => {
    if (mounted) saveLedger(ledger);
  }, [mounted, ledger]);

  const predictionKey = `${selectedNoradId}:${selectedTle?.line1 ?? ""}:${station.latDeg.toFixed(5)}:${station.lonDeg.toFixed(5)}:${station.altKm}:${ELEVATION_MASK_DEG}`;

  useEffect(() => {
    if (!mounted || !satrec) return;
    const cached = predictionRef.current;
    const relevantCrossing =
      linkState === "WINDOW_OPEN" ? cached?.pass?.losMs : cached?.pass?.aosMs;
    const cacheMatches = cached?.key === predictionKey;
    const cacheIsCurrent =
      cacheMatches &&
      relevantCrossing !== null &&
      relevantCrossing !== undefined &&
      relevantCrossing > simTimeMs - 1000 &&
      cached.computedFromMs <= simTimeMs + 1000;
    const recentEmptySearch =
      cacheMatches &&
      cached.pass === null &&
      simTimeMs - cached.computedFromMs < 5 * 60_000;

    if (cacheIsCurrent || recentEmptySearch) {
      if (nextPass !== cached.pass) setNextPass(cached.pass);
      return;
    }

    const pass = findNextPassWindow(
      satrec,
      station,
      new Date(simTimeMs),
      ELEVATION_MASK_DEG,
    );
    predictionRef.current = {
      key: predictionKey,
      computedFromMs: simTimeMs,
      pass,
    };
    setNextPass(pass);
  }, [mounted, satrec, predictionKey, linkState, simTimeMs, station, nextPass]);

  const processTransmission = useCallback(
    async (frame: SignedCommandFrame): Promise<ValidationResult> => {
      const evaluationTimeMs = simTimeRef.current;
      const currentSnapshot = snapshotRef.current;
      const result = validateCommandFrame(frame, {
        elevationDeg: currentSnapshot?.elevationDeg ?? -90,
        maskAngleDeg: ELEVATION_MASK_DEG,
        lastNonce: spacecraftRef.current.lastNonce,
        simTimeMs: evaluationTimeMs,
        trustedPublicKeyHex: keypairRef.current.publicKeyHex,
      });

      if (result.accepted) {
        const nextSpacecraft = applyCommandToSpacecraft(
          spacecraftRef.current,
          frame.payload,
        );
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
    },
    [],
  );

  const transmitFrame = useCallback(
    (frame: SignedCommandFrame): Promise<ValidationResult> => {
      const resultPromise = transmissionQueueRef.current.then(() =>
        processTransmission(frame),
      );
      transmissionQueueRef.current = resultPromise.then(
        () => undefined,
        () => undefined,
      );
      return resultPromise;
    },
    [processTransmission],
  );

  function selectSatellite(noradId: number) {
    const nextSpacecraft = createInitialSpacecraftState(noradId);
    spacecraftRef.current = nextSpacecraft;
    predictionRef.current = null;
    setSelectedNoradId(noradId);
    setSpacecraftState(nextSpacecraft);
    setNextPass(null);
  }

  function jumpToNextPass() {
    if (!satrec) return;
    const nextAosMs = findNextAos(
      satrec,
      station,
      new Date(simTimeRef.current),
      ELEVATION_MASK_DEG,
    );
    if (nextAosMs === null) return;
    const targetTimeMs = nextAosMs - 10_000;
    simTimeRef.current = targetTimeMs;
    predictionRef.current = null;
    setSimTimeMs(targetTimeMs);
    setNextPass(null);
    setIsPaused(false);
  }

  function simulateTamper() {
    const currentLedger = ledgerRef.current;
    if (currentLedger.length === 0) return;
    const lastIndex = currentLedger.length - 1;
    const nextLedger = currentLedger.map((entry, index) =>
      index === lastIndex
        ? { ...entry, command: `${entry.command}_TAMPERED` }
        : entry,
    );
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
    setOperatorKeypair(freshKeypair);
    setSpacecraftState(initialSpacecraft);
    setLedger([]);
    setSelectedNoradId(25544);
    setSimTimeMs(now);
    setIsPaused(false);
    setStation({ ...GROUND_STATIONS[0] });
    setNextPass(null);
    saveOperatorKeypair(freshKeypair);
  }

  if (!mounted) {
    return (
      <main className="tactical-grid flex min-h-screen items-center justify-center bg-[#09090b] px-6">
        <div className="w-full max-w-md rounded-xl border border-zinc-800 bg-[#121214] p-8 text-center shadow-panel">
          <div className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 text-zinc-200">
            <Satellite size={29} strokeWidth={1.4} />
            <span className="absolute inset-[-7px] animate-spin rounded-full border border-transparent border-t-zinc-500 [animation-duration:2.5s]" />
          </div>
          <h1 className="mt-5 text-xl font-semibold tracking-tight text-zinc-50">
            CyberOrbit
          </h1>
          <p className="mt-2 font-mono text-[9px] uppercase tracking-[0.2em] text-zinc-400">
            Preparing the three-step ground station
          </p>
          <div className="mt-6 space-y-2 font-mono text-[9px] uppercase tracking-wider text-zinc-500">
            <div className="flex justify-between border-b border-zinc-800 pb-2">
              <span>Orbit propagator</span>
              <span className="text-emerald-400">READY</span>
            </div>
            <div className="flex justify-between border-b border-zinc-800 pb-2">
              <span>Browser signing key</span>
              <span className="text-zinc-300">LOADING</span>
            </div>
            <div className="flex justify-between">
              <span>Mission state</span>
              <span className="text-zinc-300">RESTORING</span>
            </div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen">
      <HeaderBar
        simTimeMs={simTimeMs}
        isPaused={isPaused}
        onPausedChange={setIsPaused}
        onJumpToNextPass={jumpToNextPass}
        jumpDisabled={!satrec}
      />

      <main className="mx-auto max-w-[1540px] space-y-6 p-4 sm:p-6">
        <nav
          className="grid gap-2 sm:grid-cols-3"
          aria-label="Three-step workflow"
        >
          {[
            {
              href: "#step-1",
              number: "01",
              title: "Track Satellite Pass",
              detail: "Find the next communication window.",
            },
            {
              href: "#step-2",
              number: "02",
              title: "Sign & Uplink Command",
              detail: "Pass a signed command through four checks.",
            },
            {
              href: "#step-3",
              number: "03",
              title: "Verify Tamper-Proof Log",
              detail: "Audit every attempt in a hash chain.",
            },
          ].map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="group flex items-center gap-3 rounded-lg border border-zinc-800 bg-[#121214] px-3.5 py-3 transition hover:border-zinc-600 hover:bg-zinc-900"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-zinc-700 bg-zinc-900 font-mono text-[10px] font-bold text-zinc-300">
                {item.number}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
                  {item.title}{" "}
                  <ArrowRight
                    size={11}
                    className="text-zinc-600 transition group-hover:translate-x-0.5 group-hover:text-zinc-400"
                  />
                </div>
                <p className="mt-0.5 text-[10px] text-zinc-500">
                  {item.detail}
                </p>
              </div>
            </a>
          ))}
        </nav>

        <section id="step-1" className="scroll-mt-5">
          <OrbitMapPanel
            tles={tles}
            selectedNoradId={selectedNoradId}
            onSelectSatellite={selectSatellite}
            feedStatus={feedStatus}
            feedMessage={feedMessage}
            onRefreshTles={() => void refreshTles()}
            station={station}
            onStationChange={setStation}
            maskAngleDeg={ELEVATION_MASK_DEG}
            snapshot={snapshot}
            groundTrack={groundTrack}
            linkState={linkState}
            simTimeMs={simTimeMs}
            nextPass={nextPass}
          />
        </section>

        <section id="step-2" className="scroll-mt-5 space-y-4">
          <TelemetryPanel
            state={spacecraftState}
            satelliteName={selectedTle?.name ?? "UNKNOWN"}
          />
          <CommandConsole
            satNoradId={selectedNoradId}
            satelliteName={selectedTle?.name ?? "UNKNOWN"}
            simTimeMs={simTimeMs}
            spacecraftState={spacecraftState}
            operatorKeypair={operatorKeypair}
            elevationDeg={snapshot?.elevationDeg ?? -90}
            maskAngleDeg={ELEVATION_MASK_DEG}
            linkState={linkState}
            onTransmit={transmitFrame}
          />
        </section>

        <section id="step-3" className="scroll-mt-5">
          <AuditLedgerPanel
            entries={ledger}
            onSimulateTamper={simulateTamper}
            onResetMission={resetMission}
          />
        </section>
      </main>

      <footer className="mx-auto flex max-w-[1540px] flex-col gap-2 px-6 pb-7 pt-1 font-mono text-[8px] uppercase leading-relaxed tracking-[0.12em] text-zinc-600 sm:flex-row sm:items-center sm:justify-between">
        <span>CyberOrbit v1.1</span>
        <span className="sm:text-right">© Sergio Brancato 2027</span>
      </footer>
    </div>
  );
}
