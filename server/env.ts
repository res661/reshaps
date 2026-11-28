import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Минимальная загрузка .env без зависимостей. Значения не логируются.
export function loadEnv(file = resolve(process.cwd(), '.env')) {
  if (!existsSync(file)) return
  const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!m) continue
    const key = m[1]
    let value = m[2]
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (process.env[key] === undefined || process.env[key] === '') process.env[key] = value
  }
}

/** Токен с бокса. Значение из файла перекрывает чужой BOT_TOKEN в окружении (другой бот). Ничего не логируем. */
export function loadBoxEnv() {
  const keepWebapp = process.env.WEBAPP_URL
  delete process.env.BOT_TOKEN
  loadEnv('/home/box/.reshaps/.env')
  loadEnv() // на ПК — локальный .env, на боксе не перезапишет уже заданный токен
  if (!process.env.BOT_TOKEN && process.env.RESHAPS_BOT_TOKEN) {
    process.env.BOT_TOKEN = process.env.RESHAPS_BOT_TOKEN
  }
  if (keepWebapp) process.env.WEBAPP_URL = keepWebapp
}
