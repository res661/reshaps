import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/theme.css';
import App from './App';
import { ToastProvider } from './components/Toast/Toast';
import { initTelegram } from './lib/telegram';
import { initPreviewTheme } from './lib/theme';

initTelegram();
initPreviewTheme();

const container = document.getElementById('root');
if (!container) {
  throw new Error('Не найден #root');
}

createRoot(container).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
