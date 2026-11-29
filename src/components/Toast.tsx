import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { hapticError, hapticSuccess } from '../lib/telegram.ts'
import styles from './Toast.module.css'
import { ToastContext, type ToastAction, type ToastTone } from './useToast.ts'

type ToastItem = {
  id: number
  message: string
  tone: ToastTone
  action?: ToastAction
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null)
  const timer = useRef<number | null>(null)

  const showToast = useCallback((message: string, tone: ToastTone = 'default', action?: ToastAction) => {
    if (tone === 'success') hapticSuccess()
    if (tone === 'error') hapticError()
    if (timer.current) window.clearTimeout(timer.current)
    setToast({ id: Date.now(), message, tone, action })
    timer.current = window.setTimeout(() => setToast(null), action ? 5000 : 2500)
  }, [])

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [])

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toast
        ? createPortal(
            <div className={`${styles.wrap} ${toast.action ? styles.wrapBottom : ''}`}>
              <div key={toast.id} className={`${styles.toast} ${toast.action ? styles.toastAction : ''}`} role="status" aria-live="polite" data-testid="toast">
                <span
                  className={`${styles.dot} ${toast.tone === 'success' ? styles.success : ''} ${toast.tone === 'error' ? styles.error : ''}`}
                  aria-hidden
                />
                {toast.action ? (
                  <span className={styles.count} aria-hidden>
                    <svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="10" className={styles.countRing} /></svg>
                    <span className={styles.countNum} />
                  </span>
                ) : null}
                <span className={styles.msg}>{toast.message}</span>
                {toast.action ? (
                  <button
                    type="button"
                    className={styles.undo}
                    data-testid="toast-undo"
                    onClick={() => {
                      const a = toast.action
                      if (timer.current) window.clearTimeout(timer.current)
                      setToast(null)
                      a?.onClick()
                    }}
                  >
                    {toast.action.label}
                  </button>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </ToastContext.Provider>
  )
}
