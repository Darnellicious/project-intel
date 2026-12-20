import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useBacklog } from "../lib/api";
import { useDocumentTitle } from "../lib/title";
import { BacklogCard } from "../components/BacklogCard";
import { ErrorState, LoadingState } from "../components/PageState";
import { SortableList } from "../components/SortableList";

export const Route = createFileRoute("/backlog")({ component: Backlog });

function Backlog() {
  useDocumentTitle("Backlog");
  const { data, isLoading, error, refetch } = useBacklog();
  const [showClosed, setShowClosed] = useState(false);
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
        <div className="seg-card rounded-xl p-8 text-center text-muted">No open candidates. Refresh your projects to find new ones.</div>
      ) : (
        <SortableList rows={rows}>
          {(row, controls) => <BacklogCard row={row} reorderControls={controls} />}
        </SortableList>
      )}
    </div>
  );
}
