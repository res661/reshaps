/** Фото в карточке: высота по пропорциям картинки, без обрезки и пустот; размытая заглушка, пока грузится. */
import { useState } from 'react'
import s from './pulse.module.css'
import { mediaBox } from './format.ts'

const measured = new Map<string, number>()

export function PostMedia({ src, meta, onClick }: { src: string; meta?: { w: number; h: number; thumb?: string }; onClick?: () => void }) {
  const [ratio, setRatio] = useState<number | undefined>(() => (meta ? meta.w / meta.h : measured.get(src)))
  const [loaded, setLoaded] = useState(false)
  const { box, fit } = mediaBox(ratio)
  const bg = meta?.thumb ?? src
  return (
    <button type="button" className={s.media} onClick={onClick} data-testid="post-media" data-fit={fit} style={{ aspectRatio: String(box) }}>
      <span className={`${s.mediaBlur} ${loaded && fit === 'cover' ? s.mediaBlurOff : ''}`} style={{ backgroundImage: `url("${bg}")` }} aria-hidden />
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        className={`${s.mediaImg} ${loaded ? s.mediaImgOn : ''}`}
        style={{ objectFit: fit }}
        onLoad={(e) => {
          const im = e.currentTarget
          if (!meta && im.naturalWidth && im.naturalHeight) {
            const r = im.naturalWidth / im.naturalHeight
            measured.set(src, r)
            setRatio(r)
          }
          setLoaded(true)
        }}
      />
    </button>
  )
}

/** Альбом как в Telegram: 2 — рядом, 3 — одно большое + два, 4 — одно большое + три. */
export function Album({ items }: { items: { src: string; meta?: { w: number; h: number; thumb?: string } }[] }) {
  const list = items.slice(0, 4)
  return (
    <div className={`${s.album} ${s['album' + list.length]}`} data-testid="post-album">
      {list.map((x, i) => (
        <AlbumTile key={x.src} src={x.src} thumb={x.meta?.thumb} big={i === 0 && list.length > 2} />
      ))}
    </div>
  )
}

function AlbumTile({ src, thumb, big }: { src: string; thumb?: string; big: boolean }) {
  const [loaded, setLoaded] = useState(false)
  return (
    <span className={`${s.albumTile} ${big ? s.albumBig : ''}`}>
      <span className={`${s.mediaBlur} ${loaded ? s.mediaBlurOff : ''}`} style={{ backgroundImage: `url("${thumb ?? src}")` }} aria-hidden />
      <img src={src} alt="" loading="lazy" decoding="async" className={`${s.mediaImg} ${loaded ? s.mediaImgOn : ''}`} style={{ objectFit: 'cover' }} onLoad={() => setLoaded(true)} />
    </span>
  )
}
