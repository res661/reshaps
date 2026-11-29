/** Неброский вход в Общий огонёк (строка в профиле). */
import { ChevronRight } from 'lucide-react'
import { hapticPress } from '../../lib/telegram.ts'
import { openFlame } from './api.ts'
import { FlameArt } from './FlameArt.tsx'
import s from './flame.module.css'

export function FlameEntry() {
  return (
    <button type="button" className={s.entry} data-testid="flame-entry" onClick={() => { hapticPress(); openFlame() }}>
      <span className={s.entryArt}><FlameArt visual="steady" tier={1} mood="calm" size={40} /></span>
      <span style={{ flex: 1 }}>
        <b>Общий огонёк</b>
        <small>Одна живая искра на двоих</small>
      </span>
      <ChevronRight size={18} strokeWidth={2} style={{ opacity: 0.4 }} />
    </button>
  )
}
