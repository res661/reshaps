import { ToastProvider } from './components/Toast.tsx'
import { TelegramDialogHost } from './lib/TelegramDialogHost.tsx'
import { useTelegramInit } from './lib/telegram.ts'
import { Lichka } from './screens/lichka/Lichka.tsx'

export default function App() {
  useTelegramInit()
  return (
    <ToastProvider>
      <div className="app">
        <Lichka />
      </div>
      <TelegramDialogHost />
    </ToastProvider>
  )
}
