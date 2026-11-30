import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, Info, TriangleAlert, X } from 'lucide-react';
import { cx } from '../../lib/cx';
import styles from './Toast.module.css';

export type ToastTone = 'default' | 'success' | 'error' | 'warning';

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** По умолчанию 2400 мс. */
  duration?: number;
}

type ShowToast = (options: ToastOptions) => void;

const ToastContext = createContext<ShowToast | null>(null);

interface ToastState extends ToastOptions {
  id: number;
}

const ICONS = {
  default: Info,
  success: Check,
  error: X,
  warning: TriangleAlert,
} as const;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const [shown, setShown] = useState(false);
  const visibleRef = useRef(false);
  const hideTimer = useRef<number | undefined>(undefined);
  const unmountTimer = useRef<number | undefined>(undefined);

  const hide = useCallback(() => {
    visibleRef.current = false;
    setShown(false);
    window.clearTimeout(unmountTimer.current);
    unmountTimer.current = window.setTimeout(() => setToast(null), 220);
  }, []);

  const show = useCallback<ShowToast>(
    (options) => {
      window.clearTimeout(hideTimer.current);
      window.clearTimeout(unmountTimer.current);
      setToast({ ...options, id: Date.now() });
      if (!visibleRef.current) {
        visibleRef.current = true;
        window.requestAnimationFrame(() => setShown(true));
      }
      hideTimer.current = window.setTimeout(() => hide(), options.duration ?? 2400);
    },
    [hide],
  );

  useEffect(
    () => () => {
      window.clearTimeout(hideTimer.current);
      window.clearTimeout(unmountTimer.current);
    },
    [],
  );

  const tone = toast?.tone ?? 'default';
  const Icon = ICONS[tone];

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast
        ? createPortal(
            <div
              className={cx(styles.toast, shown && styles.visible)}
              data-tone={tone}
              role="status"
              aria-live="polite"
            >
              <Icon className={styles.icon} size={18} strokeWidth={2.4} aria-hidden="true" />
              <span className={styles.text}>
                <span className={styles.title}>{toast.title}</span>
                {toast.description ? (
                  <span className={styles.description}>{toast.description}</span>
                ) : null}
              </span>
            </div>,
            document.body,
          )
        : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ShowToast {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast должен вызываться внутри ToastProvider');
  }
  return context;
}
