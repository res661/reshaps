/** Рестайм: «Отправить в чат» и «Попросить спасти» — сообщением via @бот с картинкой поста и кнопкой (вместо голой ссылки). */
import type { ServerResponse } from 'node:http'
import { ether } from './store.ts'
import { checkSig, renderShareCard, shareData } from './sharecard.ts'
import { decodePostId, encodePostId, shareLinks } from './share.ts'
import { answerInline, articleResult, escHtml, photoResult, savePrepared, toJpeg } from '../share/inline.ts'
import { etherHooks, expiresOf } from './logic.ts'

export type PostShareMode = 'chat' | 'teaser' | 'invite'

export function postShareResult(id: string, base: string, mode: PostShareMode) {
  const links = shareLinks(id, base)
  const enc = encodePostId(id)
  const k = links.preview.split('k=')[1] ?? ''
  const button = { text: mode === 'invite' ? 'Спасти пост ⭐' : 'Открыть пост', url: links.startapp ?? links.deep }
  const caption = mode === 'invite' ? links.inviteText : mode === 'teaser' ? 'Открой, пока не исчез ⏳' : links.shareText
  const rid = `${mode}_${enc}`
  if (!/^https:\/\//.test(base)) return articleResult(rid, 'Пост в Рестайме', escHtml(caption), button)
  const photo = `${base}/sj/${enc}/preview.jpg?k=${k}${mode === 'teaser' ? '&t=1' : ''}`
  return photoResult(rid, photo, { w: 1200, h: 630 }, escHtml(caption), button, 'Пост в Рестайме')
}

export const postQuery = (id: string, mode: PostShareMode) => `${mode === 'invite' ? 'ps' : mode === 'teaser' ? 'pt' : 'p'}_${encodePostId(id)}`

export async function preparePostShare(userId: number, id: string, base: string, mode: PostShareMode) {
  const prepared = await savePrepared(userId, postShareResult(id, base, mode))
  return { prepared, query: postQuery(id, mode) }
}

/** Инлайн-запрос @бот p_/pt_/ps_<id> — та же карточка, если клиент не умеет shareMessage */
export async function handlePostInline(q: { id: string; query?: string }, base: string): Promise<boolean> {
  const m = String(q.query ?? '').trim().match(/^(p|pt|ps)_([A-Za-z0-9_-]{4,64})$/)
  if (!m) return false
  const id = decodePostId(m[2]!)
  const p = ether.posts.find((x) => x.id === id)
  const mode: PostShareMode = m[1] === 'ps' ? 'invite' : m[1] === 'pt' ? 'teaser' : 'chat'
  await answerInline(q.id, p && expiresOf(p) > etherHooks.now() ? [postShareResult(id, base, mode)] : [])
  return true
}

/** /sj/<id>/preview.jpg?k= — превью поста в JPEG для инлайн-фото */
export function serveShareJpg(res: ServerResponse, url: URL): boolean {
  const m = url.pathname.match(/^\/sj\/([A-Za-z0-9_-]{4,64})\/preview\.jpg$/)
  if (!m) return false
  const id = decodePostId(m[1]!)
  if (!checkSig(id, url.searchParams.get('k'))) {
    res.writeHead(403)
    res.end()
    return true
  }
  const p = ether.posts.find((x) => x.id === id)
  void renderShareCard(shareData(p, id), 'preview', url.searchParams.get('t') === '1').then(toJpeg).then((buf) => {
    if (!buf) {
      res.writeHead(503)
      return res.end()
    }
    res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': buf.length, 'cache-control': 'public, max-age=60' })
    res.end(buf)
  })
  return true
}
