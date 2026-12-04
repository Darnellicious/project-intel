import clsx from "clsx";
import { Check, Clock, MessageSquareReply, Pin, PinOff, RotateCcw, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { ScoredItem } from "../../shared/types.ts";
import { useClearDraft, useDraftStatus, useFollowUp, useSetItemState } from "../lib/api.ts";
import { addDays, dueLabel } from "../lib/format.ts";
import { KindBadge, PriorityBadge, ProjectTag, SourceLinks } from "./Badges.tsx";
import { useToast } from "./Toast.tsx";

export function ItemRow({ item, showProject = true, reorderControls }: { item: ScoredItem; showProject?: boolean; reorderControls?: React.ReactNode }) {
  const setState = useSetItemState();
  const followUp = useFollowUp();
  const draft = useDraftStatus(item.key);
  const clearDraft = useClearDraft();
  const toast = useToast();
  const due = dueLabel(item.due);
  const ov = item.override;
  const pinned = ov?.state === "pinned";
  const reasons = item.reasons.filter((r) => !/^P[012]$/.test(r) && r !== "New");

  const set = (state: Parameters<typeof setState.mutate>[0]["state"], until?: string, msg?: string) =>
    setState.mutate({ key: item.key, state, until }, { onSuccess: () => msg && toast(msg), onError: (e) => toast(e.message, "err") });

  return (
    <div className={clsx("seg-card rounded-xl p-3.5", pinned && "is-pinned", item.hidden && "opacity-55")}>
      <div className="flex items-start gap-3">
        {reorderControls}
        <div className="flex flex-col items-center gap-1 pt-0.5">
          <PriorityBadge p={item.priority} />
          <span className="text-[10px] tabular-nums text-muted" title="Priority score">{Math.round(item.score)}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <KindBadge kind={item.kind} />
            {showProject && (
              <Link to="/project/$id" params={{ id: item.projectId }}>
                <ProjectTag name={item.projectName} color={item.projectColor} />
              </Link>
            )}
            {item.isNew && <span className="badge badge-new">NEW</span>}
            {item.status === "blocked" && <span className="badge pri-p0">Blocked</span>}
            {due && <span className={clsx("badge", `due-${due.tone}`)}>{due.text}</span>}
            {ov?.state === "snoozed" && <span className="badge bg-surface text-muted">snoozed</span>}
            {ov?.state === "done" && <span className="badge bg-surface text-muted">done</span>}
          </div>
          <div className="mt-1 font-medium leading-snug">{item.title}</div>
          {item.detail && <div className="mt-0.5 text-sm text-muted line-clamp-2">{item.detail}</div>}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            {item.owner && <span>Owner: <span className={clsx(item.ownerIsMe && "font-semibold text-fg")}>{item.ownerIsMe ? `${item.owner} (you)` : item.owner}</span></span>}
            {item.date && <span>{item.date}</span>}
            {reasons.length > 0 && <span className="italic">{reasons.slice(0, 4).join(" · ")}</span>}
          </div>
          {item.sources.length > 0 && (
            <div className="mt-2">
              <SourceLinks sources={item.sources} />
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          {ov ? (
            <IconBtn title="Reset triage" onClick={() => set(null, undefined, "Reset")}><RotateCcw /></IconBtn>
          ) : null}
          <IconBtn title={pinned ? "Unpin" : "Pin to top"} onClick={() => set(pinned ? null : "pinned", undefined, pinned ? "Unpinned" : "Pinned")}>
            {pinned ? <PinOff /> : <Pin />}
          </IconBtn>
          <IconBtn title="Snooze 1 day" onClick={() => set("snoozed", addDays(1), "Snoozed 1 day")}><Clock /></IconBtn>
          <IconBtn title="Snooze 1 week" onClick={() => set("snoozed", addDays(7), "Snoozed 1 week")}>
            <span className="text-[10px] font-semibold">1w</span>
          </IconBtn>
          <IconBtn title="Mark done" onClick={() => set("done", undefined, "Marked done")}><Check /></IconBtn>
          <IconBtn title="Dismiss (not relevant)" onClick={() => set("dismissed", undefined, "Dismissed")}><X /></IconBtn>
          <IconBtn
            title="Ask Copilot to draft a follow-up"
            disabled={draft?.state === "pending"}
            onClick={() => followUp.mutate(item.key)}
          >
            <MessageSquareReply />
          </IconBtn>
        </div>
        {draft?.state === "pending" && <div className="mt-3 text-sm text-muted">Drafting follow-up…</div>}
        {draft && draft.state !== "pending" && (
          <div className="mt-3">
            <button type="button" className="btn" onClick={() => clearDraft(item.key)}>Close draft</button>
            {draft.state === "error"
              ? <p role="alert" className="mt-2 text-sm text-red-600">{draft.error}</p>
              : draft.output
                ? <pre className="mt-2 whitespace-pre-wrap text-sm">{draft.output}</pre>
                : <p className="mt-2 text-sm text-muted">Follow-up request sent to chat.</p>}
          </div>
        )}
      </div>
    </div>
  );
}

export function IconBtn({ title, onClick, children, disabled }: { title: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled} className="icon-btn">
      {children}
    </button>
  );
}
