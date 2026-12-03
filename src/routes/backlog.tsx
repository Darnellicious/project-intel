import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useBacklog } from "../lib/api";
import { BacklogCard } from "../components/BacklogCard";
import { SortableList } from "../components/SortableList";

export const Route = createFileRoute("/backlog")({ component: Backlog });

function Backlog() {
  const { data, isLoading } = useBacklog();
  const [showClosed, setShowClosed] = useState(false);
  if (isLoading || !data) return <div className="p-8 text-muted">Loading…</div>;
  const closed = (r: (typeof data)[number]) => r.override?.state === "done" || r.override?.state === "dismissed";
  const rows = data.filter((r) => showClosed || !closed(r));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <div className="section-title">Azure DevOps backlog candidates</div>
        <span className="text-xs text-muted">proposed only — nothing is created without your confirmation</span>
        <label className="ml-auto flex items-center gap-1.5 text-xs text-muted">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          Show filed/rejected ({data.filter(closed).length})
        </label>
      </div>
      {rows.length === 0 ? (
        <div className="seg-card rounded-xl p-8 text-center text-muted">No open candidates. Refresh projects to extract new ones.</div>
      ) : (
        <SortableList rows={rows}>
          {(row, controls) => <BacklogCard row={row} reorderControls={controls} />}
        </SortableList>
      )}
    </div>
  );
}
