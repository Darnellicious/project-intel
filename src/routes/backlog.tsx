import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { useBacklog, useOverview, useRefresh } from "../lib/api";
import { useToast } from "../components/Toast";
import { useDocumentTitle } from "../lib/title";
import { BacklogCard } from "../components/BacklogCard";
import { ErrorState, LoadingState } from "../components/PageState";
import { SortableList } from "../components/SortableList";

export const Route = createFileRoute("/backlog")({ component: Backlog });

function Backlog() {
  useDocumentTitle("Backlog");
  const { data, isLoading, error, refetch } = useBacklog();
  const [showClosed, setShowClosed] = useState(false);
  const refresh = useRefresh();
  const toast = useToast();
  // A refresh started anywhere (header, a project, the schedule) keeps this button off.
  const overview = useOverview();
  const refreshing = refresh.isPending || !!overview.data?.projects.some((p) => p.refreshing);
  if (isLoading) return <LoadingState what="backlog candidates" />;
  if (error || !data) return <ErrorState title="Couldn't load backlog candidates" error={error} onRetry={() => void refetch()} />;
  const closed = (r: (typeof data)[number]) => r.override?.state === "done" || r.override?.state === "dismissed";
  const rows = data.filter((r) => showClosed || !closed(r));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="section-title">Backlog candidates</h1>
        <span className="text-xs text-muted">Proposed only. Nothing is created without your confirmation.</span>
        <label className="ml-auto flex items-center gap-1.5 text-xs text-muted">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          Show filed/rejected ({data.filter(closed).length})
        </label>
      </div>
      {rows.length === 0 ? (
        <div className="seg-card flex flex-col items-center gap-3 rounded-xl p-8 text-center text-muted">
          <p>No open candidates. A refresh looks for new ones and can take a few minutes.</p>
          <button
            type="button"
            className="btn"
            disabled={refreshing}
            onClick={() => refresh.mutate(undefined, { onSuccess: () => toast("Refreshing your projects"), onError: (e) => toast(e.message, "err") })}
          >
            <RefreshCw aria-hidden="true" className={refreshing ? "spin" : ""} /> {refreshing ? "Refreshing…" : "Refresh all"}
          </button>
        </div>
      ) : (
        <SortableList rows={rows}>
          {(row, controls) => <BacklogCard row={row} reorderControls={controls} />}
        </SortableList>
      )}
    </div>
  );
}
