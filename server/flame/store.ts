import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { EMPTY_FLAME, type FlameData } from './types.ts'

/** Отдельный файл рядом с остальными данными: существующие хранилища не трогаем. */
function file() {
  const dir = process.env.RESHAPS_FLAME_DATA
    ? resolve(process.env.RESHAPS_FLAME_DATA)
    : process.env.RESHAPS_ETHER_DATA
      ? resolve(process.env.RESHAPS_ETHER_DATA)
      : process.env.RESHAPS_PULSE_DATA
        ? resolve(process.env.RESHAPS_PULSE_DATA)
        : resolve(process.env.RESHAPS_SWIPE_DATA || resolve(process.cwd(), 'data'))
  return resolve(dir, 'flame.json')
}

function load(): FlameData {
  try {
    const raw = JSON.parse(readFileSync(file(), 'utf8')) as Partial<FlameData>
    return { flames: raw.flames ?? {}, codes: raw.codes ?? {} }
  } catch {
    return structuredClone(EMPTY_FLAME)
  }
}

export const flameDb: FlameData = load()

let timer: ReturnType<typeof setTimeout> | undefined
export function saveFlame() {
  if (process.env.RESHAPS_FLAME_NOSAVE === '1') return
  clearTimeout(timer)
  timer = setTimeout(flushFlame, 120)
}

export function flushFlame() {
  clearTimeout(timer)
  if (process.env.RESHAPS_FLAME_NOSAVE === '1') return
  const f = file()
  mkdirSync(dirname(f), { recursive: true })
  writeFileSync(f + '.tmp', JSON.stringify(flameDb))
  renameSync(f + '.tmp', f)
}

export function resetFlame(data: FlameData = structuredClone(EMPTY_FLAME)) {
  flameDb.flames = data.flames
  flameDb.codes = data.codes
}
