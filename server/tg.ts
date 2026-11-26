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

export async function tg<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs = 20000): Promise<T> {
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
