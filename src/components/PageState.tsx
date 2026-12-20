import { AlertCircle, RotateCcw } from "lucide-react";

// Placeholders shaped like cards and rows, so the page doesn't jump when content arrives.
export function LoadingState({ what, rows = 3 }: { what: string; rows?: number }) {
  return (
    <div role="status" className="flex flex-col gap-3" aria-live="polite">
      <span className="sr-only">Loading {what}…</span>
      <div aria-hidden="true" className="skeleton h-5 w-40" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden="true" className="seg-card flex flex-col gap-2 rounded-xl p-4">
          <div className="skeleton h-4 w-24" />
          <div className="skeleton h-4 w-3/4" />
          <div className="skeleton h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

// A failed load says what failed and offers a retry, instead of looking like it's still loading.
export function ErrorState({ title, error, onRetry }: { title: string; error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div role="alert" className="seg-card flex flex-col items-start gap-2 rounded-xl p-5">
      <div className="flex items-center gap-2 font-semibold">
        <AlertCircle aria-hidden="true" className="size-4 text-red-700 dark:text-red-400" />
        {title}
      </div>
      <p className="text-sm text-muted">{message}</p>
      {onRetry && (
        <button type="button" className="btn" onClick={onRetry}>
          <RotateCcw aria-hidden="true" /> Try again
        </button>
      )}
    </div>
  );
}
