/** Граница дня для стриков — Europe/Warsaw, можно переопределить PULSE_TZ / хуком now. */

export const pulseHooks: {
  now: () => number
  tz: () => string
  graceHour: () => number
} = {
  now: () => Date.now(),
  tz: () => process.env.PULSE_TZ || 'Europe/Warsaw',
  graceHour: () => {
    const n = Number(process.env.PULSE_STREAK_GRACE_HOUR ?? 12)
    return Number.isFinite(n) && n >= 0 && n <= 23 ? n : 12
  },
}

export function now(): number {
  return pulseHooks.now()
}

export function tz(): string {
  return pulseHooks.tz()
}

export function dayKey(ts = now(), zone = tz()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ts))
}

/** Сдвиг календарного дня YYYY-MM-DD на delta дней (чисто по строке, без TZ). */
export function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + delta))
  return dt.toISOString().slice(0, 10)
}

export function hourInTz(ts = now(), zone = tz()): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ts))
  return Number(parts.find((p) => p.type === 'hour')?.value ?? 0)
}

/** Конец льготного окна в этот варшавский день (graceHour:00 местного). */
export function graceEnd(day: string, zone = tz(), hour = pulseHooks.graceHour()): number {
  let t = Date.parse(`${day}T00:00:00Z`) + hour * 3600_000
  for (let i = 0; i < 10; i++) {
    const localDay = dayKey(t, zone)
    const localHour = hourInTz(t, zone)
    let adj = (hour - localHour) * 3600_000
    if (localDay < day) adj += 24 * 3600_000
    if (localDay > day) adj -= 24 * 3600_000
    if (adj === 0) return t
    t += adj
  }
  return t
}

export function nightQuiet(ts = now(), zone = tz()): boolean {
  const h = hourInTz(ts, zone)
  return h >= 22 || h < 9
}
