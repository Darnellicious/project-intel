import { useRef } from "react";
import { Check, ClipboardList, RotateCcw, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import clsx from "clsx";
import type { BacklogRow, UserState } from "../../shared/types.ts";
import { useBacklogDraft, useClearDraft, useDraftStatus, useSetItemState } from "../lib/api";
import { PriorityBadge, ProjectTag, SourceLinks } from "./Badges";
import { focusNeighbour, IconBtn } from "./ItemRow";
import { useToast } from "./Toast";

export function BacklogCard({ row, showProject = true, reorderControls }: { row: BacklogRow; showProject?: boolean; reorderControls?: React.ReactNode }) {
  const draft = useBacklogDraft();
  const draftStatus = useDraftStatus(row.key);
  const clearDraft = useClearDraft();
  const setState = useSetItemState();
  const toast = useToast();
  const rowRef = useRef<HTMLDivElement>(null);
  const st = row.override?.state;
  const closed = st === "done" || st === "dismissed";

  const set = (state: UserState | null, msg: string) => {
    const refocus = focusNeighbour(rowRef.current);
    const previous = st ?? null;
    // mutateAsync continuations survive this card unmounting, so Undo and focus are kept.
    setState.mutateAsync({ key: row.key, state }).then(
      () => {
        requestAnimationFrame(refocus);
        toast(msg, "ok", {
          label: "Undo",
          run: () => setState.mutateAsync({ key: row.key, state: previous }).then(
            () => toast("Undone"),
            (e: Error) => toast(e.message, "err"),
          ),
        });
      },
      (e: Error) => toast(e.message, "err"),
    );
  };

  return (
    <div ref={rowRef} tabIndex={-1} data-row-focus role="group" aria-label={row.title}
      className={clsx("seg-card rounded-xl p-3.5", closed && "is-muted")}>
      <div className="flex items-start gap-3">
        {reorderControls}
        <PriorityBadge p={row.priority} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="badge badge-neutral">{row.type}</span>
            {showProject && (
              <Link to="/project/$id" params={{ id: row.projectId }}><ProjectTag name={row.projectName} color={row.projectColor} /></Link>
            )}
            {row.parent && <span className="badge bg-surface text-muted">↳ {row.parent}</span>}
            {row.existingWorkItemId && <span className="badge badge-neutral">Updates #{row.existingWorkItemId}</span>}
            {st === "done" && <span className="badge bg-surface text-muted">Filed</span>}
            {st === "dismissed" && <span className="badge bg-surface text-muted">Rejected</span>}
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
            title="Ask Copilot to check for duplicates and draft this work item. It confirms with you before creating anything."
            onClick={() => draft.mutate(row.key)}
          >
            <ClipboardList aria-hidden="true" /> Draft with Copilot
          </button>
          {st ? (
            <IconBtn title="Reset" onClick={() => set(null, "Reset")}><RotateCcw /></IconBtn>
          ) : (
            <>
              <IconBtn title="Mark filed" onClick={() => set("done", "Marked filed")}><Check /></IconBtn>
              <IconBtn title="Reject" onClick={() => set("dismissed", "Rejected")}><X /></IconBtn>
            </>
          )}
        </div>
      </div>
      {/* Draft output sits below the row, at full width. */}
      {draftStatus?.state === "pending" && <div role="status" className="mt-3 text-sm text-muted">Drafting with Copilot…</div>}
      {draftStatus && draftStatus.state !== "pending" && (
        <div className="mt-3 border-t border-line pt-3">
          {draftStatus.state === "error"
            ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">{draftStatus.error}</p>
            : draftStatus.output
              ? <pre className="whitespace-pre-wrap text-sm">{draftStatus.output}</pre>
              : <p className="text-sm text-muted">Draft request sent to chat.</p>}
          <button type="button" className="btn mt-2" onClick={() => clearDraft(row.key)}>Close draft</button>
        </div>
      )}
    </div>
  );
}
