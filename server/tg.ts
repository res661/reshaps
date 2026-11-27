// Тонкая обёртка над Bot API. Токен берётся только из окружения и нигде не печатается.
export class TgError extends Error {
  code: number
  constructor(method: string, code: number, description: string) {
    super(`${method}: ${code} ${description}`)
    this.code = code
  }
}

function token(): string {
  const t = process.env.BOT_TOKEN ?? ''
  if (!t) throw new Error('BOT_TOKEN is not set')
  return t
}

type OutgoingHook = (method: string, params: Record<string, any>) => Record<string, any>
let outgoingHook: OutgoingHook | null = null
/** Последняя правка исходящего вызова (например, ссылки вместо кнопок) */
export function setOutgoingHook(h: OutgoingHook | null) {
  outgoingHook = h
}

export async function tg<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs = 20000): Promise<T> {
  if (outgoingHook) params = outgoingHook(method, params)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`https://api.telegram.org/bot${token()}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
      signal: ctrl.signal,
    })
    const json = (await res.json()) as { ok: boolean; result?: T; error_code?: number; description?: string }
    if (!json.ok) throw new TgError(method, json.error_code ?? res.status, json.description ?? 'error')
    return json.result as T
  } finally {
    clearTimeout(timer)
  }
}

export async function tgSafe<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T | null> {
  try {
    return await tg<T>(method, params)
  } catch (err) {
    console.warn('[tg]', (err as Error).message)
    return null
  }
}

export function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

type Upload = { field: string; data: Buffer; filename: string; type: string }

/** Тот же вызов, но с файлом (multipart): для sendPhoto / editMessageMedia */
export async function tgUpload<T = unknown>(method: string, params: Record<string, unknown>, file: Upload, timeoutMs = 30000): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const form = new FormData()
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null) continue
      form.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v))
    }
    form.append(file.field, new Blob([new Uint8Array(file.data)], { type: file.type }), file.filename)
    const res = await fetch(`https://api.telegram.org/bot${token()}/${method}`, { method: 'POST', body: form, signal: ctrl.signal })
    const json = (await res.json()) as { ok: boolean; result?: T; error_code?: number; description?: string }
    if (!json.ok) throw new TgError(method, json.error_code ?? res.status, json.description ?? 'error')
    return json.result as T
  } finally {
    clearTimeout(timer)
  }
}

/** Скачать файл Telegram по file_path (например, маленькую аватарку). Ссылка с токеном нигде не логируется */
export async function tgDownload(filePath: string, maxBytes = 512_000): Promise<Buffer | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 15000)
  try {
    const res = await fetch(`https://api.telegram.org/file/bot${token()}/${filePath}`, { signal: ctrl.signal })
    if (!res.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    return buf.length > maxBytes ? null : buf
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
