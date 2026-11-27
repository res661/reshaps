import { Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import { hapticPress, isTelegramEnv } from '../../lib/telegram.ts'
import { Button } from '../../components/Button.tsx'
import styles from './reshaps.module.css'

export function LargeHeader({ title, subtitle, onAdd }: { title: string; subtitle?: string; onAdd?: () => void }) {
  return (
    <header className={styles.largeHeader}>
      <div>
        <h1 className={styles.largeTitle}>{title}</h1>
        {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
      </div>
      {onAdd ? (
        <button
          type="button"
          className={styles.glass}
          aria-label="Создать"
          onClick={() => {
            hapticPress()
            onAdd()
          }}
        >
          <Plus size={22} strokeWidth={2.4} />
        </button>
      ) : null}
    </header>
  )
}

export function Group({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  return (
    <section className={styles.group}>
      {title ? <h2 className={styles.groupTitle}>{title}</h2> : null}
      <div className={styles.card}>{children}</div>
      {footer ? <p className={styles.groupFooter}>{footer}</p> : null}
    </section>
  )
}




export function ActionRow({ children, onClick, danger, icon }: { children: ReactNode; onClick: () => void; danger?: boolean; icon?: ReactNode }) {
  return (
    <button
      type="button"
      className={`${styles.actionRow} ${danger ? styles.danger : ''}`}
      onClick={() => {
        hapticPress()
        onClick()
      }}
    >
      {icon}
      {children}
    </button>
  )
}

export function Empty({ icon, title, text }: { icon: ReactNode; title: string; text?: string }) {
  return (
    <div className={styles.empty}>
      {icon}
      <span className={styles.emptyTitle}>{title}</span>
      {text ? <span>{text}</span> : null}
    </div>
  )
}


/** Вне Telegram MainButton нет — показываем обычную кнопку внизу */
export function BrowserMain({ text, onClick, disabled }: { text: string; onClick: () => void; disabled?: boolean }) {
  if (isTelegramEnv()) return null
  return (
    <div className={styles.browserMain}>
      <Button onClick={onClick} disabled={disabled}>
        {text}
      </Button>
    </div>
  )
}

/** Главная кнопка создания на рабочем экране — заметная, всегда наверху */
export function NewButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      className={styles.newBtn}
      onClick={() => {
        hapticPress()
        onClick()
      }}
    >
      <Plus size={20} strokeWidth={2.6} />
      {children}
    </button>
  )
}
