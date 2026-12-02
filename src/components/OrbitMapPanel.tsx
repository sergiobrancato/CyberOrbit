'use client';

import { useEffect, useMemo, useState } from 'react';
import { Crosshair, LocateFixed, MapPinned, Radio, RefreshCw } from 'lucide-react';
import { formatStationCoordinates, GROUND_STATIONS } from '@/data/ground-stations';
import {
  createGeodeticCircle,
  formatDuration,
  getAcquisitionRadiusKm,
  getFootprintRadiusKm,
} from '@/lib/orbit';
import type {
  GroundStation,
  GroundTrackPoint,
  LinkState,
  OrbitSnapshot,
  PassWindow,
  TleFeedStatus,
  TleRecord,
} from '@/types/telemetry';

const MAP_WIDTH = 1000;
const MAP_HEIGHT = 500;

type Coordinate = [number, number];
interface WorldGeometry {
  type: 'Polygon' | 'MultiPolygon';
  coordinates: Coordinate[][] | Coordinate[][][];
}
interface WorldFeature {
  geometry: WorldGeometry;
}
interface WorldData {
  features: WorldFeature[];
}

interface OrbitMapPanelProps {
  tles: TleRecord[];
  selectedNoradId: number;
  onSelectSatellite: (noradId: number) => void;
  feedStatus: TleFeedStatus;
  feedMessage: string;
  onRefreshTles: () => void;
  station: GroundStation;
  onStationChange: (station: GroundStation) => void;
  maskAngleDeg: number;
  snapshot: OrbitSnapshot | null;
  groundTrack: GroundTrackPoint[][];
  linkState: LinkState;
  simTimeMs: number;
  nextPass: PassWindow | null;
}

function project(longitudeDeg: number, latitudeDeg: number): Coordinate {
  return [
    (longitudeDeg + 180) / 360 * MAP_WIDTH,
    (90 - latitudeDeg) / 180 * MAP_HEIGHT,
  ];
}

function splitCoordinates<T extends { longitudeDeg: number; latitudeDeg: number }>(points: T[]): T[][] {
  const segments: T[][] = [];
  let current: T[] = [];
  points.forEach((point, index) => {
    const previous = points[index - 1];
    if (previous && Math.abs(point.longitudeDeg - previous.longitudeDeg) > 180) {
      if (current.length > 0) segments.push(current);
      current = [];
    }
    current.push(point);
  });
  if (current.length > 0) segments.push(current);
  return segments;
}

function pathsFromGeodetic<T extends { longitudeDeg: number; latitudeDeg: number }>(
  points: T[],
  close = false,
): string[] {
  return splitCoordinates(points).map((segment) => {
    const commands = segment.map((point, index) => {
      const [x, y] = project(point.longitudeDeg, point.latitudeDeg);
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
    });
    return `${commands.join(' ')}${close ? ' Z' : ''}`;
  });
}

function ringPaths(ring: Coordinate[]): string[] {
  const points = ring.map(([longitudeDeg, latitudeDeg]) => ({ longitudeDeg, latitudeDeg }));
  return pathsFromGeodetic(points, true);
}

function satelliteTabName(tle: TleRecord): string {
  return tle.noradId === 25544 ? 'ISS (ZARYA)' : tle.name.replace(/\s+/g, ' ').toUpperCase();
}

export default function OrbitMapPanel({
  tles,
  selectedNoradId,
  onSelectSatellite,
  feedStatus,
  feedMessage,
  onRefreshTles,
  station,
  onStationChange,
  maskAngleDeg,
  snapshot,
  groundTrack,
  linkState,
  simTimeMs,
  nextPass,
}: OrbitMapPanelProps) {
  const [world, setWorld] = useState<WorldData | null>(null);
  const [mapError, setMapError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
    fetch(`${basePath}/world-land.json`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Map asset unavailable');
        return response.json() as Promise<WorldData>;
      })
      .then(setWorld)
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        setMapError(true);
      });
    return () => controller.abort();
  }, []);

  const landPaths = useMemo(() => {
    if (!world) return [];
    return world.features.flatMap((feature) => {
      const polygons = feature.geometry.type === 'Polygon'
        ? [feature.geometry.coordinates as Coordinate[][]]
        : feature.geometry.coordinates as Coordinate[][][];
      return polygons.flatMap((rings) => rings.flatMap(ringPaths));
    });
  }, [world]);

  const footprintPaths = useMemo(() => {
    if (!snapshot) return [];
    return pathsFromGeodetic(createGeodeticCircle(
      snapshot.latitudeDeg,
      snapshot.longitudeDeg,
      getFootprintRadiusKm(snapshot.altitudeKm),
    ), true);
  }, [snapshot]);

  const acquisitionPaths = useMemo(() => {
    if (!snapshot) return [];
    return pathsFromGeodetic(createGeodeticCircle(
      station.latDeg,
      station.lonDeg,
      getAcquisitionRadiusKm(snapshot.altitudeKm, maskAngleDeg),
    ), true);
  }, [snapshot, station, maskAngleDeg]);

  const selectedTle = tles.find((tle) => tle.noradId === selectedNoradId);
  const satellitePoint = snapshot ? project(snapshot.longitudeDeg, snapshot.latitudeDeg) : null;
  const stationPoint = project(station.lonDeg, station.latDeg);
  const linkOpen = linkState === 'WINDOW_OPEN';
  const nextPassEventMs = linkOpen ? nextPass?.losMs : nextPass?.aosMs;

  return (
    <section className="panel" aria-label="Track satellite pass">
      <div className="panel-header flex-col items-stretch sm:flex-row sm:items-center">
        <div>
          <div className="panel-heading">
            <span className="step-chip">STEP 1</span>
            <MapPinned size={15} className="text-zinc-400" /> Track Satellite Pass
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
            Choose a satellite and ground station to see its orbit and when the two can communicate.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`status-pill ${feedStatus === 'LIVE_CELESTRAK' ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : feedStatus === 'LOADING' ? 'border-zinc-700 bg-zinc-900 text-zinc-400' : 'border-amber-400/30 bg-amber-400/10 text-amber-300'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${feedStatus === 'LIVE_CELESTRAK' ? 'bg-emerald-400' : feedStatus === 'LOADING' ? 'bg-zinc-500' : 'bg-amber-400'}`} />
            {feedStatus === 'LIVE_CELESTRAK' ? 'LIVE CELESTRAK' : feedStatus === 'LOADING' ? 'FETCHING TLEs' : 'OFFLINE TLEs'}
          </span>
          <button type="button" className="button-secondary !px-2.5" onClick={onRefreshTles} disabled={feedStatus === 'LOADING'} title={feedMessage} aria-label="Refresh TLE data">
            <RefreshCw size={13} className={feedStatus === 'LOADING' ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="border-b border-zinc-800 bg-[#0e0e10] px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Tracked satellites">
          <span className="mr-1 font-mono text-[8px] uppercase tracking-[0.14em] text-zinc-600">Satellite</span>
          {tles.map((tle) => (
            <button
              key={tle.noradId}
              type="button"
              role="tab"
              aria-selected={selectedNoradId === tle.noradId}
              onClick={() => onSelectSatellite(tle.noradId)}
              className={`rounded-md border px-3 py-2 font-mono text-[10px] font-semibold tracking-wide transition ${selectedNoradId === tle.noradId ? 'border-zinc-500 bg-zinc-800 text-zinc-50' : 'border-zinc-800 bg-transparent text-zinc-500 hover:border-zinc-700 hover:text-zinc-200'}`}
            >
              {satelliteTabName(tle)}
              <span className="ml-2 text-[8px] text-zinc-500">#{tle.noradId}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3 border-b border-zinc-800 bg-[#121214] px-4 py-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="w-full max-w-md">
          <label htmlFor="ground-station" className="control-label">Ground station / observer</label>
          <select
            id="ground-station"
            className="input-dark cursor-pointer"
            value={station.id}
            onChange={(event) => {
              const preset = GROUND_STATIONS.find((item) => item.id === event.target.value);
              if (preset) onStationChange({ ...preset });
            }}
          >
            {GROUND_STATIONS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} — {formatStationCoordinates(item)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <span className="status-pill border-zinc-700 bg-zinc-900 text-zinc-300">
            <Radio size={10} /> Min Elevation: {maskAngleDeg}°
          </span>
          <span className="hidden text-[10px] text-zinc-500 sm:inline">Communication requires the satellite to be 10° above the horizon.</span>
        </div>
      </div>

      <div className="relative border-b border-zinc-800 bg-[#0c0c0e]">
        <svg
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
          className="block h-auto w-full"
          role="img"
          aria-label={`Equirectangular ground track map for ${selectedTle?.name ?? 'the selected satellite'}`}
        >
          <rect width={MAP_WIDTH} height={MAP_HEIGHT} fill="#0c0c0e" />
          {Array.from({ length: 11 }, (_, index) => {
            const longitude = -180 + index * 36;
            const [x] = project(longitude, 0);
            return <line key={`lon-${longitude}`} x1={x} y1={0} x2={x} y2={MAP_HEIGHT} className="map-graticule" />;
          })}
          {[-60, -30, 0, 30, 60].map((latitude) => {
            const [, y] = project(0, latitude);
            return <line key={`lat-${latitude}`} x1={0} y1={y} x2={MAP_WIDTH} y2={y} className="map-graticule" />;
          })}

          {landPaths.map((path, index) => <path key={`land-${index}`} d={path} className="map-land" fillRule="evenodd" />)}
          {mapError && <text x={20} y={30} fill="#fbbf24" fontSize={11} fontFamily="monospace">LAND GEOMETRY UNAVAILABLE • ORBIT SOLUTION ACTIVE</text>}

          {groundTrack.map((segment, segmentIndex) => {
            const past = segment.filter((point) => point.timeMs <= simTimeMs);
            const future = segment.filter((point) => point.timeMs >= simTimeMs);
            return (
              <g key={`track-${segmentIndex}`}>
                {pathsFromGeodetic(segment).map((path, index) => (
                  <path key={`base-${index}`} d={path} className="map-track" stroke="#3f3f46" strokeWidth={1} opacity={0.55} />
                ))}
                {pathsFromGeodetic(past).map((path, index) => (
                  <path key={`past-${index}`} d={path} className="map-track" stroke="#71717a" strokeWidth={1.15} strokeDasharray="3 4" />
                ))}
                {pathsFromGeodetic(future).map((path, index) => (
                  <path key={`future-${index}`} d={path} className="map-track" stroke="#22d3ee" strokeWidth={1.6} opacity={0.95} />
                ))}
              </g>
            );
          })}

          {footprintPaths.map((path, index) => (
            <path key={`footprint-${index}`} d={path} fill="rgba(34,211,238,0.025)" stroke="#22d3ee" strokeWidth={1} strokeDasharray="4 4" opacity={0.72} vectorEffect="non-scaling-stroke" />
          ))}
          {acquisitionPaths.map((path, index) => (
            <path key={`acquisition-${index}`} d={path} fill="none" stroke="#fbbf24" strokeWidth={0.9} strokeDasharray="2 6" opacity={0.6} vectorEffect="non-scaling-stroke" />
          ))}

          <g transform={`translate(${stationPoint[0]},${stationPoint[1]})`}>
            <circle r={10} fill="none" stroke="#fbbf24" strokeWidth={0.8} opacity={0.35} />
            <circle r={4.2} fill="#18181b" stroke="#fbbf24" strokeWidth={1.4} />
            <path d="M-7 0H7M0-7V7" stroke="#fbbf24" strokeWidth={0.8} />
          </g>

          {satellitePoint && (
            <g transform={`translate(${satellitePoint[0]},${satellitePoint[1]})`}>
              <circle r={13} fill="rgba(52,211,153,0.08)" stroke="#34d399" strokeWidth={0.8} opacity={0.65}>
                <animate attributeName="r" values="9;15;9" dur="2.8s" repeatCount="indefinite" />
              </circle>
              <rect x={-4.5} y={-4.5} width={9} height={9} rx={1} fill="#34d399" />
              <path d="M-13 0H-6M6 0H13M0-13V-6M0 6V13" stroke="#a7f3d0" strokeWidth={1.2} />
            </g>
          )}

          <g fontFamily="monospace" fontSize={9} fill="#71717a">
            <text x={8} y={17}>180°W</text><text x={488} y={17}>0°</text><text x={942} y={17}>180°E</text>
            <text x={8} y={35}>90°N</text><text x={8} y={255}>0°</text><text x={8} y={482}>90°S</text>
          </g>
        </svg>
        <div className="pointer-events-none absolute bottom-2 left-3 flex flex-wrap gap-x-4 gap-y-1 rounded-md border border-zinc-800/80 bg-[#09090b]/85 px-2 py-1 font-mono text-[8px] uppercase tracking-wider text-zinc-500 backdrop-blur-sm">
          <span><i className="mr-1 inline-block h-px w-3 bg-cyan-400 align-middle" /> Ground track</span>
          <span><i className="mr-1 inline-block h-px w-3 bg-zinc-500 align-middle" /> Past path</span>
          <span className="text-amber-300/80">○ Ground-station range</span>
        </div>
      </div>

      <div className="grid grid-cols-2 divide-x divide-y divide-zinc-800 lg:grid-cols-4 lg:divide-y-0">
        <div className="px-4 py-3.5">
          <div className="eyebrow">Elevation</div>
          <div className="mt-1.5 whitespace-nowrap font-mono text-lg tabular-nums text-zinc-100">
            {snapshot ? `${snapshot.elevationDeg.toFixed(2)}°` : '---'}
          </div>
          <div className="mt-1 text-[9px] text-zinc-500">Height above the local horizon</div>
        </div>
        <div className="px-4 py-3.5">
          <div className="eyebrow">Altitude</div>
          <div className="mt-1.5 whitespace-nowrap font-mono text-lg tabular-nums text-zinc-100">
            {snapshot ? `${snapshot.altitudeKm.toFixed(1)} km` : '---'}
          </div>
          <div className="mt-1 text-[9px] text-zinc-500">Satellite height above Earth</div>
        </div>
        <div className="px-4 py-3.5">
          <div className="eyebrow">Link status</div>
          <span className={`status-pill mt-1.5 ${linkOpen ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : 'border-rose-400/30 bg-rose-400/10 text-rose-300'}`}>
            {linkOpen ? <LocateFixed size={10} /> : <Crosshair size={10} />}{linkState}
          </span>
          <div className="mt-1 text-[9px] text-zinc-500">{linkOpen ? 'Ground station can communicate' : 'Outside communication window'}</div>
        </div>
        <div className="px-4 py-3.5">
          <div className="eyebrow">{linkOpen ? 'Pass Closes In' : 'Pass Opens In'}</div>
          <div className="mt-1.5 font-mono text-lg tabular-nums text-zinc-100" title={nextPassEventMs ? new Date(nextPassEventMs).toISOString() : 'No pass found in the next 24 hours'}>
            {formatDuration(nextPassEventMs ? nextPassEventMs - simTimeMs : null)}
          </div>
          <div className="mt-1 text-[9px] text-zinc-500">{linkOpen ? 'Until the satellite drops below 10°' : 'Until the satellite rises above 10°'}</div>
        </div>
      </div>

      <div className="flex flex-col gap-1 border-t border-zinc-800 bg-[#0e0e10] px-4 py-2.5 font-mono text-[9px] text-zinc-500 sm:flex-row sm:items-center sm:justify-between">
        <span>{selectedTle?.name} • SGP4 ORBIT PROPAGATION</span>
        <span className="truncate" title={feedMessage}>{feedMessage}</span>
      </div>
    </section>
  );
}
