'use client';

import { useEffect, useMemo, useState } from 'react';
import { Crosshair, LocateFixed, MapPinned, RefreshCw, Satellite } from 'lucide-react';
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
  onMaskAngleChange: (angle: number) => void;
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
  if (tle.noradId === 25544) return 'ISS';
  if (tle.noradId === 20580) return 'HUBBLE';
  return tle.name.replace(/\s+/g, ' ').toUpperCase();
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
  onMaskAngleChange,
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
  const nextEventMs = linkOpen ? nextPass?.losMs : nextPass?.aosMs;
  const nextEventLabel = linkOpen ? 'NEXT LOS' : 'NEXT AOS';

  function handleMapClick(event: React.MouseEvent<SVGSVGElement>) {
    if (station.id !== 'CUSTOM') return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    onStationChange({
      ...station,
      lonDeg: Math.max(-180, Math.min(180, x * 360 - 180)),
      latDeg: Math.max(-90, Math.min(90, 90 - y * 180)),
    });
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <div className="panel-heading"><MapPinned size={15} className="text-orbit-cyan" /> Orbital Map &amp; Pass Geometry</div>
          <p className="mt-1 font-mono text-[9px] tracking-wider text-slate-500">SGP4 / SDP4 • WGS-84 TOPOCENTRIC SOLUTION</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`status-pill ${feedStatus === 'LIVE_CELESTRAK' ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : feedStatus === 'LOADING' ? 'border-cyan-400/30 bg-cyan-400/10 text-cyan-300' : 'border-amber-400/30 bg-amber-400/10 text-amber-300'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${feedStatus === 'BUNDLED_SNAPSHOT' ? 'bg-amber-300' : 'bg-current'}`} />
            {feedStatus === 'LIVE_CELESTRAK' ? 'LIVE CELESTRAK' : feedStatus === 'LOADING' ? 'TLE SYNC' : 'FALLBACK SNAPSHOT'}
          </span>
          <button type="button" className="button-secondary !px-2" onClick={onRefreshTles} disabled={feedStatus === 'LOADING'} title={feedMessage} aria-label="Refresh TLEs">
            <RefreshCw size={13} className={feedStatus === 'LOADING' ? 'animate-spin' : ''} />
            <span className="hidden 2xl:inline">Refresh TLEs</span>
          </button>
        </div>
      </div>

      <div className="border-b border-slate-800/80 bg-slate-950/20 px-3 py-2.5">
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Tracked satellites">
          {tles.map((tle) => (
            <button
              key={tle.noradId}
              type="button"
              role="tab"
              aria-selected={selectedNoradId === tle.noradId}
              onClick={() => onSelectSatellite(tle.noradId)}
              className={`shrink-0 rounded-sm border px-2.5 py-2 font-mono text-[9px] font-semibold tracking-wide transition ${selectedNoradId === tle.noradId ? 'border-cyan-300/40 bg-cyan-300/10 text-cyan-200' : 'border-transparent text-slate-500 hover:bg-slate-800/60 hover:text-slate-300'}`}
            >
              {satelliteTabName(tle)}
              <span className="ml-1.5 text-[8px] text-slate-600">#{tle.noradId}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 border-b border-slate-800/80 px-4 py-3 md:grid-cols-[minmax(220px,1fr)_minmax(210px,0.85fr)]">
        <div>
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
                {item.name}{item.id === 'CUSTOM' ? ' coordinates' : ` ${formatStationCoordinates(item)}`}
              </option>
            ))}
          </select>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="elevation-mask" className="text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-500">Elevation mask</label>
            <output htmlFor="elevation-mask" className="font-mono text-xs tabular-nums text-cyan-200">{maskAngleDeg.toFixed(0)}°</output>
          </div>
          <input
            id="elevation-mask"
            type="range"
            min="0"
            max="30"
            step="1"
            value={maskAngleDeg}
            onChange={(event) => onMaskAngleChange(Number(event.target.value))}
            className="mt-2.5 w-full accent-cyan-300"
          />
          <div className="mt-1 flex justify-between font-mono text-[8px] text-slate-600"><span>0° HORIZON</span><span>30°</span></div>
        </div>
        {station.id === 'CUSTOM' && (
          <div className="grid grid-cols-2 gap-2 md:col-span-2">
            <div>
              <label htmlFor="custom-lat" className="control-label">Custom latitude / °</label>
              <input id="custom-lat" className="input-dark" type="number" min="-90" max="90" step="0.01" value={station.latDeg} onChange={(event) => onStationChange({ ...station, latDeg: Math.max(-90, Math.min(90, Number(event.target.value))) })} />
            </div>
            <div>
              <label htmlFor="custom-lon" className="control-label">Custom longitude / °</label>
              <input id="custom-lon" className="input-dark" type="number" min="-180" max="180" step="0.01" value={station.lonDeg} onChange={(event) => onStationChange({ ...station, lonDeg: Math.max(-180, Math.min(180, Number(event.target.value))) })} />
            </div>
          </div>
        )}
      </div>

      <div className="relative border-b border-slate-800 bg-[#080e18]">
        <svg
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
          className={`block h-auto w-full ${station.id === 'CUSTOM' ? 'cursor-crosshair' : ''}`}
          onClick={handleMapClick}
          role="img"
          aria-label={`Equirectangular ground track map for ${selectedTle?.name ?? 'selected satellite'}`}
        >
          <rect width={MAP_WIDTH} height={MAP_HEIGHT} fill="#080e18" />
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
          {mapError && <text x={20} y={30} fill="#f5bb4f" fontSize={11} fontFamily="monospace">LAND GEOMETRY UNAVAILABLE • ORBIT SOLUTION ACTIVE</text>}

          {groundTrack.map((segment, segmentIndex) => {
            const past = segment.filter((point) => point.timeMs <= simTimeMs);
            const future = segment.filter((point) => point.timeMs >= simTimeMs);
            return (
              <g key={`track-${segmentIndex}`}>
                {pathsFromGeodetic(segment).map((path, index) => (
                  <path key={`base-${index}`} d={path} className="map-track" stroke="#3c566c" strokeWidth={1} opacity={0.45} />
                ))}
                {pathsFromGeodetic(past).map((path, index) => (
                  <path key={`past-${index}`} d={path} className="map-track" stroke="#4c728c" strokeWidth={1.2} strokeDasharray="3 4" />
                ))}
                {pathsFromGeodetic(future).map((path, index) => (
                  <path key={`future-${index}`} d={path} className="map-track" stroke="#39d7f2" strokeWidth={1.55} opacity={0.9} />
                ))}
              </g>
            );
          })}

          {footprintPaths.map((path, index) => (
            <path key={`footprint-${index}`} d={path} fill="rgba(57,215,242,0.025)" stroke="#39d7f2" strokeWidth={1} strokeDasharray="4 4" opacity={0.75} vectorEffect="non-scaling-stroke" />
          ))}
          {acquisitionPaths.map((path, index) => (
            <path key={`acquisition-${index}`} d={path} fill="none" stroke="#f5bb4f" strokeWidth={0.9} strokeDasharray="2 6" opacity={0.55} vectorEffect="non-scaling-stroke" />
          ))}

          <g transform={`translate(${stationPoint[0]},${stationPoint[1]})`}>
            <circle r={10} fill="none" stroke="#f5bb4f" strokeWidth={0.8} opacity={0.35} />
            <circle r={4.2} fill="#0d131f" stroke="#f5bb4f" strokeWidth={1.4} />
            <path d="M-7 0H7M0-7V7" stroke="#f5bb4f" strokeWidth={0.8} />
          </g>

          {satellitePoint && (
            <g transform={`translate(${satellitePoint[0]},${satellitePoint[1]})`}>
              <circle r={13} fill="rgba(65,230,173,0.08)" stroke="#41e6ad" strokeWidth={0.8} opacity={0.65}>
                <animate attributeName="r" values="9;15;9" dur="2.8s" repeatCount="indefinite" />
              </circle>
              <rect x={-4.5} y={-4.5} width={9} height={9} rx={1} fill="#41e6ad" />
              <path d="M-13 0H-6M6 0H13M0-13V-6M0 6V13" stroke="#b5ffe7" strokeWidth={1.2} />
            </g>
          )}

          <g fontFamily="monospace" fontSize={9} fill="#52647b">
            <text x={8} y={17}>180°W</text><text x={488} y={17}>0°</text><text x={942} y={17}>180°E</text>
            <text x={8} y={35}>90°N</text><text x={8} y={255}>0°</text><text x={8} y={482}>90°S</text>
          </g>
        </svg>
        <div className="pointer-events-none absolute bottom-2 left-3 flex flex-wrap gap-x-4 gap-y-1 rounded bg-slate-950/70 px-2 py-1 font-mono text-[8px] uppercase tracking-wider text-slate-500 backdrop-blur-sm">
          <span><i className="mr-1 inline-block h-px w-3 bg-cyan-300 align-middle" /> Predicted track</span>
          <span><i className="mr-1 inline-block h-px w-3 bg-slate-500 align-middle" /> Past track</span>
          <span className="text-amber-300/70">○ Station mask</span>
          {station.id === 'CUSTOM' && <span className="text-cyan-300/70">Click map to place station</span>}
        </div>
      </div>

      <div className="grid grid-cols-2 divide-x divide-y divide-slate-800/70 sm:grid-cols-3 xl:grid-cols-6">
        {[
          { label: 'Azimuth', value: snapshot ? `${snapshot.azimuthDeg.toFixed(2)}°` : '---' },
          { label: 'Elevation', value: snapshot ? `${snapshot.elevationDeg.toFixed(2)}°` : '---', tone: linkOpen ? 'text-emerald-300' : 'text-rose-300' },
          { label: 'Slant range', value: snapshot ? `${snapshot.rangeKm.toFixed(1)} km` : '---' },
          { label: 'Altitude', value: snapshot ? `${snapshot.altitudeKm.toFixed(1)} km` : '---' },
        ].map((metric) => (
          <div key={metric.label} className="px-3 py-3">
            <div className="eyebrow">{metric.label}</div>
            <div className={`mt-1.5 whitespace-nowrap font-mono text-sm tabular-nums text-slate-200 ${metric.tone ?? ''}`}>{metric.value}</div>
          </div>
        ))}
        <div className="px-3 py-3">
          <div className="eyebrow">Link status</div>
          <span className={`status-pill mt-1.5 ${linkOpen ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : 'border-rose-400/30 bg-rose-400/10 text-rose-300'}`}>
            {linkOpen ? <LocateFixed size={10} /> : <Crosshair size={10} />}{linkState}
          </span>
        </div>
        <div className="px-3 py-3">
          <div className="eyebrow">{nextEventLabel} countdown</div>
          <div className="mt-1.5 font-mono text-sm tabular-nums text-amber-200" title={nextEventMs ? new Date(nextEventMs).toISOString() : 'No crossing found in the next 24 hours'}>
            {formatDuration(nextEventMs ? nextEventMs - simTimeMs : null)}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1 border-t border-slate-800/80 bg-slate-950/25 px-4 py-2 font-mono text-[9px] text-slate-500 sm:flex-row sm:items-center sm:justify-between">
        <span className="flex items-center gap-1.5"><Satellite size={11} /> {selectedTle?.name} • {snapshot ? `${snapshot.speedKmS.toFixed(3)} km/s` : 'PROPAGATION UNAVAILABLE'}</span>
        <span className="tabular-nums">SUBPOINT {snapshot ? `${snapshot.latitudeDeg.toFixed(3)}°, ${snapshot.longitudeDeg.toFixed(3)}°` : '---'} • {snapshot?.sunlit ? 'SUNLIT' : 'EARTH SHADOW'}</span>
      </div>
    </section>
  );
}
