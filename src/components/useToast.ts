import { createContext, useContext } from 'react'

export type ToastTone = 'default' | 'success' | 'error'

export type ToastAction = { label: string; onClick: () => void }

export type ToastApi = {
  /** С action тост встаёт внизу, в зоне большого пальца, и живёт 5 с — для «Отменить». */
  showToast: (message: string, tone?: ToastTone, action?: ToastAction) => void
}

export const ToastContext = createContext<ToastApi | null>(null)

export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast must be used within ToastProvider')
  return api
}
