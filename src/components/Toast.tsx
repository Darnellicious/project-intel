import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, X } from "lucide-react";

export type ToastAction = { label: string; run: () => void };
type Toast = { id: number; text: string; tone: "ok" | "err"; action?: ToastAction };
type Push = (text: string, tone?: Toast["tone"], action?: ToastAction) => void;

const Ctx = createContext<Push>(() => {});

// Confirmations stay long enough to read and act on (Undo); errors stay until closed.
const OK_MS = 7000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const paused = useRef(false);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const schedule = useCallback((id: number) => {
    const expire = () => {
      // While the pointer or keyboard focus is on a toast, wait instead of removing it.
      if (paused.current) timers.current.set(id, setTimeout(expire, 1000));
      else dismiss(id);
    };
    timers.current.set(id, setTimeout(expire, OK_MS));
  }, [dismiss]);

  const push = useCallback<Push>((text, tone = "ok", action) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone, action }]);
    if (tone === "ok") schedule(id);
  }, [schedule]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((t) => clearTimeout(t));
  }, []);

  const render = (t: Toast) => (
    <div
      key={t.id}
      className={`toast-card toast-enter flex max-w-sm items-start gap-2 rounded-lg px-3 py-2 text-sm shadow-lg ${t.tone === "err" ? "toast-err" : ""}`}
    >
      {t.tone === "err" && <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-red-700 dark:text-red-400" />}
      <div className="min-w-0 flex-1">
        {t.tone === "err" && <span className="font-semibold">Error: </span>}
        {t.text}
      </div>
      {t.action && (
        <button
          type="button"
          className="shrink-0 font-semibold underline"
          onClick={() => { t.action?.run(); dismiss(t.id); }}
        >
          {t.action.label}
        </button>
      )}
      <button type="button" className="shrink-0 text-muted" aria-label="Close notification" onClick={() => dismiss(t.id)}>
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );

  return (
    <Ctx.Provider value={push}>
      {children}
      <div
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2"
        onMouseEnter={() => { paused.current = true; }}
        onMouseLeave={() => { paused.current = false; }}
        onFocus={() => { paused.current = true; }}
        onBlur={() => { paused.current = false; }}
      >
        {/* Two persistent live regions, so screen readers announce every message as it arrives. */}
        <div role="status" aria-live="polite" className="flex flex-col gap-2">
          {toasts.filter((t) => t.tone === "ok").map(render)}
        </div>
        <div role="alert" aria-live="assertive" className="flex flex-col gap-2">
          {toasts.filter((t) => t.tone === "err").map(render)}
        </div>
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
