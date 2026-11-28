/** Расстояние и «вместе» / «в пути». История точек не хранится — скорость берётся из апдейта или из замены предыдущей точки. */

import { LOCATION_FRESH_MS, TOGETHER_METERS, type LatestLocation } from './types.ts'
import { now } from './time.ts'

const R = 6371_000

export function haversine(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r1 = (aLat * Math.PI) / 180
  const r2 = (bLat * Math.PI) / 180
  const dLat = r2 - r1
  const dLon = ((bLon - aLon) * Math.PI) / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r1) * Math.cos(r2) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function speedBetween(prev: LatestLocation, next: { lat: number; lon: number; at: number }): number | undefined {
  const dt = (next.at - prev.at) / 1000
  if (dt <= 0 || dt > 30 * 60) return undefined
  const d = haversine(prev.lat, prev.lon, next.lat, next.lon)
  return d / dt
}

export function isFresh(loc: LatestLocation | undefined, at = now(), maxAge = LOCATION_FRESH_MS): loc is LatestLocation {
  return Boolean(loc && at - loc.at >= 0 && at - loc.at <= maxAge)
}

export function isTogether(
  a: LatestLocation | undefined,
  b: LatestLocation | undefined,
  at = now(),
  meters = TOGETHER_METERS,
): boolean {
  if (!isFresh(a, at) || !isFresh(b, at)) return false
  return haversine(a.lat, a.lon, b.lat, b.lon) <= meters
}

export function isTransit(loc: LatestLocation | undefined, at = now()): boolean {
  if (!isFresh(loc, at) || loc.speed == null) return false
  return loc.speed >= 1.5
}

/** Грубая дистанция для UI — без точных метров. */
export function coarseDistance(meters: number): string {
  if (meters < 80) return 'рядом'
  if (meters < 400) return 'в паре кварталов'
  if (meters < 1500) return 'в районе'
  if (meters < 5000) return 'в паре километров'
  if (meters < 30_000) return 'в городе'
  return 'далеко'
}
