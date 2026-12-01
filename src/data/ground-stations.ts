import type { GroundStation } from '@/types/telemetry';

export const GROUND_STATIONS: GroundStation[] = [
  {
    id: 'COPENHAGEN',
    name: 'Copenhagen',
    latDeg: 55.6761,
    lonDeg: 12.5683,
    altKm: 0.014,
  },
  {
    id: 'SVALBARD',
    name: 'Svalbard',
    latDeg: 78.2297,
    lonDeg: 15.3869,
    altKm: 0.458,
  },
  {
    id: 'KOUROU',
    name: 'Kourou',
    latDeg: 5.1597,
    lonDeg: -52.6503,
    altKm: 0.012,
  },
  {
    id: 'NEW_TAIPEI',
    name: 'New Taipei',
    latDeg: 24.9669,
    lonDeg: 121.5376,
    altKm: 0.035,
  },
  {
    id: 'CUSTOM',
    name: 'Custom',
    latDeg: 55.6761,
    lonDeg: 12.5683,
    altKm: 0.02,
  },
];

export function formatStationCoordinates(station: GroundStation): string {
  const lat = `${Math.abs(station.latDeg).toFixed(2)}°${station.latDeg >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(station.lonDeg).toFixed(2)}°${station.lonDeg >= 0 ? 'E' : 'W'}`;
  return `${lat}, ${lon}`;
}
