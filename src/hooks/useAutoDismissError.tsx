import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export const ERROR_AUTO_DISMISS_MS = 3000;

/**
 * Drop-in replacement for useState('') that automatically clears any non-empty
 * message after 3 seconds. Calling setMessage clears any existing timer first so
 * consecutive messages always get a fresh 3-second display window.
 */
export function useAutoDismissState(
  initialValue = '',
  durationMs = ERROR_AUTO_DISMISS_MS
): [string, (nextValue: string) => void] {
  const [value, setValue] = useState(initialValue);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const setAutoDismissValue = useCallback(
    (nextValue: string) => {
      clearTimer();
      setValue(nextValue);
      if (nextValue) {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          setValue('');
        }, durationMs);
      }
    },
    [clearTimer, durationMs]
  );

  useEffect(() => {
    return clearTimer;
  }, [clearTimer]);

  return [value, setAutoDismissValue];
}

interface ToastState {
  id: number;
  message: string;
  variant: 'error' | 'info';
}

interface ToastContextValue {
  showError: (message: string) => void;
  showInfo: (message: string) => void;
  dismissToast: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<number | null>(null);
  const idCounterRef = useRef(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback(() => {
    clearTimer();
    setToast(null);
  }, [clearTimer]);

  const show = useCallback(
    (message: string, variant: 'error' | 'info') => {
      const trimmed = message.trim();
      if (!trimmed) return;
      clearTimer();
      idCounterRef.current += 1;
      setToast({ id: idCounterRef.current, message: trimmed, variant });
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setToast(null);
      }, ERROR_AUTO_DISMISS_MS);
    },
    [clearTimer]
  );

  const showError = useCallback((message: string) => show(message, 'error'), [show]);
  const showInfo = useCallback((message: string) => show(message, 'info'), [show]);

  useEffect(() => clearTimer, [clearTimer]);

  return (
    <ToastContext.Provider value={{ showError, showInfo, dismissToast }}>
      {children}
      {toast && (
        <div
          key={toast.id}
          role={toast.variant === 'error' ? 'alert' : 'status'}
          aria-live={toast.variant === 'error' ? 'assertive' : 'polite'}
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-2rem)] max-w-sm pointer-events-auto"
        >
          <div
            className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 shadow-2xl backdrop-blur-md text-sm ${
              toast.variant === 'error'
                ? 'bg-[#1F151A]/95 border-red-500/40 text-red-200'
                : 'bg-[#161A23]/95 border-[#6366F1]/40 text-[#F4F6FA]'
            }`}
          >
            {toast.variant === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#818CF8]" aria-hidden="true" />
            )}
            <span className="flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={dismissToast}
              aria-label="Dismiss notification"
              className="shrink-0 -mr-1 -mt-0.5 flex h-6 w-6 items-center justify-center rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
