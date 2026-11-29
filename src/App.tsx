import { ToastProvider } from './components/Toast.tsx'
import { TelegramDialogHost } from './lib/TelegramDialogHost.tsx'
import { useTelegramInit } from './lib/telegram.ts'
import { Reshaps } from './screens/reshaps/Reshaps.tsx'
import { FlameHost } from './features/flame/FlameHost.tsx'

export default function App() {
  useTelegramInit()
  return (
    <ToastProvider>
      <div className="app">
        <Reshaps />
      </div>
      <FlameHost />
      <TelegramDialogHost />
    </ToastProvider>
  )
}
