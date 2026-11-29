/** Иконки в духе Telegram iOS. Стрелка «поделиться» — как у кнопки пересылки у постов каналов:
 *  заливка, скруглённые углы, геометрический центр совпадает с центром 24×24 (x 4…20, y 5.3…18.7). */
export function ShareArrow({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false" style={{ display: 'block' }}>
      <path
        fill="currentColor"
        d="M12 9V6.06c0-.66.78-1.01 1.27-.57l6.36 5.7c.49.44.49 1.2 0 1.63l-6.36 5.7c-.49.44-1.27.09-1.27-.57V15c-3.1.05-5.3 1.1-7.13 3.5-.32.42-.98.15-.9-.37C4.6 12.7 7.4 9.4 12 9z"
      />
    </svg>
  )
}

/** Отправить — круглая стрелка вверх, как в поле ввода Telegram. */
export function SendArrow({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false" style={{ display: 'block' }}>
      <path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" d="M12 19V5.5M6 11l6-6 6 6" />
    </svg>
  )
}
