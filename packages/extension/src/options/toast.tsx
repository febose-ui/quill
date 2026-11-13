import { useCallback, useEffect, useRef, useState } from "preact/hooks";

export type ToastAction = { label: string; run(): void };
export type ShowToast = (message: string, action?: ToastAction) => void;
type ToastState = { id: number; message: string; action?: ToastAction } | null;

const TOAST_MS = 5000;

export function useToast(): { toast: ToastState; show: ShowToast; dismiss(): void } {
  const [toast, setToast] = useState<ToastState>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const dismiss = useCallback(() => { clearTimeout(timer.current); setToast(null); }, []);
  const show = useCallback<ShowToast>((message, action) => {
    clearTimeout(timer.current);
    setToast({ id: Date.now(), message, action });
    timer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { toast, show, dismiss };
}

export function Toast({ toast, dismiss }: { toast: ToastState; dismiss(): void }) {
  return (
    <div class="o-toast-wrap" aria-live="polite">
      {toast && (
        <div class="o-toast" key={toast.id} role="status" data-testid="toast">
          <span>{toast.message}</span>
          {toast.action && (
            <button type="button" class="o-toast-btn" onClick={() => { toast.action!.run(); dismiss(); }}>
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
