import * as satellite from 'satellite.js';
import type { SatRec } from 'satellite.js';
import fallbackTleJson from '@/data/fallback-tles.json';
import type {
  GroundStation,
  GroundTrackPoint,
  OrbitSnapshot,
  PassWindow,
  TleFeedResult,
  TleRecord,
  Vector3Km,
} from '@/types/telemetry';

export const EARTH_RADIUS_KM = 6371;
export const DEFAULT_MASK_DEG = 10;
export const FALLBACK_TLES = fallbackTleJson as TleRecord[];

const TLE_TARGETS = [
  { noradId: 25544, name: 'ISS (ZARYA)' },
  { noradId: 28654, name: 'NOAA 18' },
  { noradId: 33591, name: 'NOAA 19' },
  { noradId: 57166, name: 'METEOR-M2 3' },
  { noradId: 20580, name: 'HUBBLE (HST)' },
];

function radiansToDegrees(radians: number): number {
  return radians * 180 / Math.PI;
}

function normalizeLongitude(longitudeDeg: number): number {
  return ((longitudeDeg + 540) % 360) - 180;
}

async function fetchOneTle(target: { noradId: number; name: string }): Promise<TleRecord> {
  const endpoint = `https://celestrak.org/NORAD/elements/gp.php?CATNR=${target.noradId}&FORMAT=TLE`;
  const response = await fetch(endpoint, {
    signal: AbortSignal.timeout(4000),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`CelesTrak returned HTTP ${response.status}`);

  const lines = (await response.text()).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const line1 = lines.find((line) => line.startsWith('1 '));
  const line2 = lines.find((line) => line.startsWith('2 '));
  if (!line1 || !line2) throw new Error(`No valid TLE returned for NORAD ${target.noradId}`);

  const satrec = satellite.twoline2satrec(line1, line2);
  if (Number(satrec.satnum) !== target.noradId) {
    throw new Error(`TLE identity mismatch for NORAD ${target.noradId}`);
  }

  return { ...target, line1, line2 };
}

export function bundledTleFeed(message = 'Bundled offline TLE snapshot active.'): TleFeedResult {
  return {
    tles: FALLBACK_TLES,
    status: 'BUNDLED_SNAPSHOT',
    message,
    updatedAtMs: Date.now(),
  };
}

export async function getTleFeed(): Promise<TleFeedResult> {
  const results = await Promise.allSettled(TLE_TARGETS.map(fetchOneTle));
  const tles: TleRecord[] = [];
  const failures: string[] = [];

  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      tles.push(result.value);
    } else {
      failures.push(`${TLE_TARGETS[index].noradId}: ${result.reason instanceof Error ? result.reason.message : 'request failed'}`);
    }
  });

  if (failures.length > 0 || tles.length !== TLE_TARGETS.length) {
    return bundledTleFeed(`CelesTrak unavailable or incomplete; using bundled snapshot (${failures.length} request${failures.length === 1 ? '' : 's'} failed).`);
  }

  return {
    tles,
    status: 'LIVE_CELESTRAK',
    message: 'Five current GP TLE sets received directly from CelesTrak.',
    updatedAtMs: Date.now(),
  };
}

export function estimateSunlit(position: Vector3Km, date: Date): boolean {
  const julianDate = date.getTime() / 86_400_000 + 2_440_587.5;
  const centuries = (julianDate - 2_451_545) / 36_525;
  const meanLongitude = (280.46646 + centuries * (36_000.76983 + centuries * 0.0003032)) % 360;
  const meanAnomaly = 357.52911 + centuries * (35_999.05029 - 0.0001537 * centuries);
  const anomalyRad = meanAnomaly * Math.PI / 180;
  const equationOfCenter = Math.sin(anomalyRad) * (1.914602 - centuries * (0.004817 + 0.000014 * centuries))
    + Math.sin(2 * anomalyRad) * (0.019993 - 0.000101 * centuries)
    + Math.sin(3 * anomalyRad) * 0.000289;
  const eclipticLongitude = (meanLongitude + equationOfCenter) * Math.PI / 180;
  const obliquity = (23.439291 - 0.0130042 * centuries) * Math.PI / 180;
  const sun = {
    x: Math.cos(eclipticLongitude),
    y: Math.cos(obliquity) * Math.sin(eclipticLongitude),
    z: Math.sin(obliquity) * Math.sin(eclipticLongitude),
  };
  const radiusSquared = position.x ** 2 + position.y ** 2 + position.z ** 2;
  const alongSun = position.x * sun.x + position.y * sun.y + position.z * sun.z;
  const perpendicularSquared = Math.max(0, radiusSquared - alongSun ** 2);

  // Cylindrical Earth-shadow approximation: sufficient for deterministic power telemetry.
  return alongSun >= 0 || perpendicularSquared > EARTH_RADIUS_KM ** 2;
}

function propagateGeodetic(satrec: SatRec, date: Date): GroundTrackPoint & { altitudeKm: number; positionEci: Vector3Km } | null {
  const posVel = satellite.propagate(satrec, date);
  if (typeof posVel.position === 'boolean' || !posVel.position) return null;

  const position = posVel.position;
  const gmst = satellite.gstime(date);
  const gd = satellite.eciToGeodetic(position, gmst);
  return {
    timeMs: date.getTime(),
    latitudeDeg: satellite.degreesLat(gd.latitude),
    longitudeDeg: satellite.degreesLong(gd.longitude),
    altitudeKm: gd.height,
    positionEci: { x: position.x, y: position.y, z: position.z },
  };
}

export function getOrbitSnapshot(
  satrec: SatRec,
  simDate: Date,
  station: GroundStation,
): OrbitSnapshot | null {
  const posVel = satellite.propagate(satrec, simDate);
  if (typeof posVel.position === 'boolean' || !posVel.position) return null;

  const position = posVel.position;
  const gmst = satellite.gstime(simDate);
  const gd = satellite.eciToGeodetic(position, gmst);
  const latRad = station.latDeg * Math.PI / 180;
  const lonRad = station.lonDeg * Math.PI / 180;
  const ecf = satellite.eciToEcf(position, gmst);
  const look = satellite.ecfToLookAngles(
    { longitude: lonRad, latitude: latRad, height: station.altKm },
    ecf,
  );

  const speedKmS = typeof posVel.velocity === 'boolean' || !posVel.velocity
    ? 0
    : Math.sqrt(posVel.velocity.x ** 2 + posVel.velocity.y ** 2 + posVel.velocity.z ** 2);
  const positionEci = { x: position.x, y: position.y, z: position.z };

  return {
    timeMs: simDate.getTime(),
    latitudeDeg: satellite.degreesLat(gd.latitude),
    longitudeDeg: satellite.degreesLong(gd.longitude),
    altitudeKm: gd.height,
    azimuthDeg: (radiansToDegrees(look.azimuth) + 360) % 360,
    elevationDeg: radiansToDegrees(look.elevation),
    rangeKm: look.rangeSat,
    speedKmS,
    positionEci,
    sunlit: estimateSunlit(positionEci, simDate),
  };
}

export function getElevationDeg(satrec: SatRec, station: GroundStation, date: Date): number | null {
  const posVel = satellite.propagate(satrec, date);
  if (typeof posVel.position === 'boolean' || !posVel.position) return null;
  const gmst = satellite.gstime(date);
  const ecf = satellite.eciToEcf(posVel.position, gmst);
  const look = satellite.ecfToLookAngles(
    {
      longitude: station.lonDeg * Math.PI / 180,
      latitude: station.latDeg * Math.PI / 180,
      height: station.altKm,
    },
    ecf,
  );
  return radiansToDegrees(look.elevation);
}

export function computeGroundTrack(satrec: SatRec, centerDate: Date): GroundTrackPoint[][] {
  const segments: GroundTrackPoint[][] = [];
  let segment: GroundTrackPoint[] = [];
  let previous: GroundTrackPoint | null = null;
  const centerMs = centerDate.getTime();

  for (let offsetSeconds = -45 * 60; offsetSeconds <= 45 * 60; offsetSeconds += 60) {
    const propagated = propagateGeodetic(satrec, new Date(centerMs + offsetSeconds * 1000));
    if (!propagated) {
      if (segment.length > 0) segments.push(segment);
      segment = [];
      previous = null;
      continue;
    }

    const point: GroundTrackPoint = {
      timeMs: propagated.timeMs,
      latitudeDeg: propagated.latitudeDeg,
      longitudeDeg: propagated.longitudeDeg,
    };
    if (previous && Math.abs(point.longitudeDeg - previous.longitudeDeg) > 180) {
      if (segment.length > 0) segments.push(segment);
      segment = [];
    }
    segment.push(point);
    previous = point;
  }

  if (segment.length > 0) segments.push(segment);
  return segments;
}

export function getFootprintRadiusKm(altitudeKm: number): number {
  const altitude = Math.max(0, altitudeKm);
  return EARTH_RADIUS_KM * Math.acos(EARTH_RADIUS_KM / (EARTH_RADIUS_KM + altitude));
}

export function getAcquisitionRadiusKm(altitudeKm: number, maskAngleDeg: number): number {
  const altitude = Math.max(0, altitudeKm);
  const maskRad = Math.max(0, Math.min(89, maskAngleDeg)) * Math.PI / 180;
  const centralAngle = Math.acos(EARTH_RADIUS_KM / (EARTH_RADIUS_KM + altitude) * Math.cos(maskRad)) - maskRad;
  return EARTH_RADIUS_KM * Math.max(0, centralAngle);
}

export function createGeodeticCircle(
  latitudeDeg: number,
  longitudeDeg: number,
  radiusKm: number,
  steps = 96,
): Array<{ latitudeDeg: number; longitudeDeg: number }> {
  const angularRadius = Math.max(0, radiusKm) / EARTH_RADIUS_KM;
  const lat1 = latitudeDeg * Math.PI / 180;
  const lon1 = longitudeDeg * Math.PI / 180;
  const points: Array<{ latitudeDeg: number; longitudeDeg: number }> = [];

  for (let index = 0; index <= steps; index += 1) {
    const bearing = index / steps * 2 * Math.PI;
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(angularRadius)
      + Math.cos(lat1) * Math.sin(angularRadius) * Math.cos(bearing),
    );
    const lon2 = lon1 + Math.atan2(
      Math.sin(bearing) * Math.sin(angularRadius) * Math.cos(lat1),
      Math.cos(angularRadius) - Math.sin(lat1) * Math.sin(lat2),
    );
    points.push({
      latitudeDeg: lat2 * 180 / Math.PI,
      longitudeDeg: normalizeLongitude(lon2 * 180 / Math.PI),
    });
  }

  return points;
}

function refineCrossing(
  satrec: SatRec,
  station: GroundStation,
  lowMs: number,
  highMs: number,
  maskDeg: number,
  rising: boolean,
): number {
  let low = lowMs;
  let high = highMs;
  while (high - low > 1000) {
    const middle = (low + high) / 2;
    const elevation = getElevationDeg(satrec, station, new Date(middle));
    const inside = elevation !== null && elevation >= maskDeg;
    if (rising) {
      if (inside) high = middle;
      else low = middle;
    } else {
      if (inside) low = middle;
      else high = middle;
    }
  }
  return Math.round(high / 1000) * 1000;
}

export function findNextPassWindow(
  satrec: SatRec,
  station: GroundStation,
  fromDate: Date,
  maskDeg: number,
): PassWindow | null {
  const fromMs = fromDate.getTime();
  const endMs = fromMs + 24 * 60 * 60 * 1000;
  const stepMs = 15_000;
  const initialElevation = getElevationDeg(satrec, station, fromDate);
  if (initialElevation === null) return null;

  let aosMs: number | null = null;
  let searchStartMs = fromMs;
  let maximumElevation = initialElevation;

  if (initialElevation >= maskDeg) {
    // For an active pass, the LOS epoch is the relevant forward crossing.
    aosMs = fromMs;
  } else {
    let previousMs = fromMs;
    let previousElevation = initialElevation;
    for (let timeMs = fromMs + stepMs; timeMs <= endMs; timeMs += stepMs) {
      const elevation = getElevationDeg(satrec, station, new Date(timeMs));
      if (elevation === null) return null;
      maximumElevation = Math.max(maximumElevation, elevation);
      if (previousElevation < maskDeg && elevation >= maskDeg) {
        aosMs = refineCrossing(satrec, station, previousMs, timeMs, maskDeg, true);
        searchStartMs = timeMs;
        break;
      }
      previousMs = timeMs;
      previousElevation = elevation;
    }
  }

  if (aosMs === null) return null;

  let previousMs = Math.max(searchStartMs, aosMs);
  let previousElevation = getElevationDeg(satrec, station, new Date(previousMs));
  if (previousElevation === null) return null;
  maximumElevation = Math.max(maximumElevation, previousElevation);

  for (let timeMs = previousMs + stepMs; timeMs <= endMs; timeMs += stepMs) {
    const elevation = getElevationDeg(satrec, station, new Date(timeMs));
    if (elevation === null) return null;
    maximumElevation = Math.max(maximumElevation, elevation);
    if (previousElevation >= maskDeg && elevation < maskDeg) {
      return {
        aosMs,
        losMs: refineCrossing(satrec, station, previousMs, timeMs, maskDeg, false),
        maxElevationDeg: maximumElevation,
      };
    }
    previousMs = timeMs;
    previousElevation = elevation;
  }

  return { aosMs, losMs: null, maxElevationDeg: maximumElevation };
}

export function findNextAos(
  satrec: SatRec,
  station: GroundStation,
  fromDate: Date,
  maskDeg: number,
): number | null {
  const elevation = getElevationDeg(satrec, station, fromDate);
  if (elevation !== null && elevation >= maskDeg) {
    const activeWindow = findNextPassWindow(satrec, station, fromDate, maskDeg);
    if (!activeWindow?.losMs) return null;
    const followingWindow = findNextPassWindow(
      satrec,
      station,
      new Date(activeWindow.losMs + 1000),
      maskDeg,
    );
    return followingWindow?.aosMs ?? null;
  }
  return findNextPassWindow(satrec, station, fromDate, maskDeg)?.aosMs ?? null;
}

export function formatDuration(milliseconds: number | null): string {
  if (milliseconds === null || !Number.isFinite(milliseconds)) return '--:--:--';
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':');
}
