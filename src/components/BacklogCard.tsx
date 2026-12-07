import { Check, ClipboardList, RotateCcw, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import clsx from "clsx";
import type { BacklogRow } from "../../shared/types.ts";
import { useBacklogDraft, useClearDraft, useDraftStatus, useSetItemState } from "../lib/api";
import { PriorityBadge, ProjectTag, SourceLinks } from "./Badges";
import { IconBtn } from "./ItemRow";
import { useToast } from "./Toast";

export function BacklogCard({ row, showProject = true, reorderControls }: { row: BacklogRow; showProject?: boolean; reorderControls?: React.ReactNode }) {
  const draft = useBacklogDraft();
  const draftStatus = useDraftStatus(row.key);
  const clearDraft = useClearDraft();
  const setState = useSetItemState();
  const toast = useToast();
  const st = row.override?.state;
  return (
    <div className={clsx("seg-card rounded-xl p-3.5", (st === "done" || st === "dismissed") && "opacity-55")}>
      <div className="flex items-start gap-3">
        {reorderControls}
        <PriorityBadge p={row.priority} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="badge kind-action">{row.type}</span>
            {showProject && (
              <Link to="/project/$id" params={{ id: row.projectId }}><ProjectTag name={row.projectName} color={row.projectColor} /></Link>
            )}
            {row.parent && <span className="badge bg-surface text-muted">↳ {row.parent}</span>}
            {row.existingWorkItemId && <span className="badge due-soon">update #{row.existingWorkItemId}</span>}
            {st === "done" && <span className="badge bg-surface text-muted">filed</span>}
            {st === "dismissed" && <span className="badge bg-surface text-muted">rejected</span>}
          </div>
          <div className="mt-1 font-medium">{row.title}</div>
          <p className="mt-0.5 text-sm text-muted">{row.description}</p>
          {row.acceptanceCriteria && row.acceptanceCriteria.length > 0 && (
            <ul className="mt-1.5 list-disc pl-5 text-xs text-muted">
              {row.acceptanceCriteria.map((a, i) => <li key={i}>{a}</li>)}
            </ul>
          )}
          {row.requestedBy && <div className="mt-1 text-xs text-muted">Requested by {row.requestedBy}</div>}
          {row.sources.length > 0 && <div className="mt-2"><SourceLinks sources={row.sources} /></div>}
        </div>
        <div className="flex shrink-0 gap-1">
          <button
            type="button"
            className="btn"
            disabled={draftStatus?.state === "pending"}
            title="Ask Copilot to draft this in Azure DevOps (it will confirm before creating anything)"
            onClick={() => draft.mutate(row.key)}
          >
            <ClipboardList /> Draft in ADO
          </button>
          {st ? (
            <IconBtn title="Reset" onClick={() => setState.mutate({ key: row.key, state: null })}><RotateCcw /></IconBtn>
          ) : (
            <>
              <IconBtn title="Mark filed" onClick={() => setState.mutate({ key: row.key, state: "done" }, { onSuccess: () => toast("Marked filed") })}><Check /></IconBtn>
              <IconBtn title="Reject" onClick={() => setState.mutate({ key: row.key, state: "dismissed" }, { onSuccess: () => toast("Rejected") })}><X /></IconBtn>
            </>
          )}
        </div>
        {draftStatus?.state === "pending" && <div className="mt-3 text-sm text-muted">Drafting in ADO…</div>}
        {draftStatus && draftStatus.state !== "pending" && (
          <div className="mt-3">
            <button type="button" className="btn" onClick={() => clearDraft(row.key)}>Close draft</button>
            {draftStatus.state === "error"
              ? <p role="alert" className="mt-2 text-sm text-red-600">{draftStatus.error}</p>
              : draftStatus.output
                ? <pre className="mt-2 whitespace-pre-wrap text-sm">{draftStatus.output}</pre>
                : <p className="mt-2 text-sm text-muted">Draft request sent to chat.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
