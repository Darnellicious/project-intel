import { AlertCircle, RotateCcw } from "lucide-react";

export function LoadingState({ what }: { what: string }) {
  return <div role="status" className="p-8 text-muted">Loading {what}…</div>;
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
