import { useRef } from "react";
import clsx from "clsx";
import { Check, Clock, MessageSquareReply, Ellipsis, Pin, PinOff, RotateCcw, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { ScoredItem, UserState } from "../../shared/types.ts";
import { useClearDraft, useDraftStatus, useFollowUp, useSetItemState } from "../lib/api.ts";
import { addDays, dueLabel, formatDate, shortDate } from "../lib/format.ts";
import { KindBadge, PriorityBadge, ProjectTag, SourceLinks } from "./Badges.tsx";
import { Menu, type MenuItem } from "./Menu.tsx";
import { useToast } from "./Toast.tsx";

// Move keyboard focus to the next or previous row on the page (j / k).
export function focusSiblingRow(from: HTMLElement, step: 1 | -1): void {
  const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-row-focus]"));
  const at = rows.indexOf(from);
  const next = rows[at + step];
  if (next) {
    next.focus();
    next.scrollIntoView({ block: "nearest" });
  }
}

/** Keys a focused row answers to. Shown in the shortcuts help on Focus. */
export const ROW_SHORTCUTS: [string, string][] = [
  ["j / k", "Next / previous item"],
  ["d", "Mark done"],
  ["s", "Snooze for 1 day"],
  ["w", "Snooze for 1 week"],
  ["p", "Pin or unpin"],
  ["x", "Dismiss"],
  ["Space", "Select for bulk actions"],
];

function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.matches("input, textarea, select, [contenteditable='true']") || !!el.closest('[role="menu"]'));
}

// After a row leaves the list, keep keyboard focus nearby instead of dropping it on <body>:
// the next row, else the previous row, else the main region when it was the only row.
export function focusNeighbour(row: HTMLElement | null): () => void {
  const slot = row?.closest(".sortable-row") ?? row;
  const sibling = (dir: "nextElementSibling" | "previousElementSibling") => {
    let el = slot?.[dir] as HTMLElement | null | undefined;
    while (el && !el.matches(".sortable-row, [data-row-focus]")) el = el[dir] as HTMLElement | null;
    return el ?? null;
  };
  const neighbours = [sibling("nextElementSibling"), sibling("previousElementSibling")];
  return () => {
    if (document.activeElement && document.activeElement !== document.body && document.contains(document.activeElement)) return;
    for (const el of neighbours) {
      if (!el || !document.contains(el)) continue;
      const target = el.matches("[data-row-focus]") ? el : el.querySelector<HTMLElement>("[data-row-focus]");
      if (target) return target.focus();
    }
    document.getElementById("main")?.focus();
  };
}

export function ItemRow({ item, showProject = true, reorderControls, selected, onToggleSelect }: {
  item: ScoredItem;
  showProject?: boolean;
  reorderControls?: React.ReactNode;
  /** When given, the row shows a checkbox for bulk actions. */
  selected?: boolean;
  onToggleSelect?: () => void;
}) {
  const setState = useSetItemState();
  const followUp = useFollowUp();
  const draft = useDraftStatus(item.key);
  const clearDraft = useClearDraft();
  const toast = useToast();
  const rowRef = useRef<HTMLDivElement>(null);
  const due = dueLabel(item.due);
  const ov = item.override;
  const pinned = ov?.state === "pinned";
  const snoozedUntil = ov?.state === "snoozed" ? shortDate(ov.until) : null;
  const reasons = item.reasons.filter((r) => !/^P[012]$/.test(r) && r !== "New");

  const set = (state: UserState | null, until?: string, msg?: string) => {
    const refocus = focusNeighbour(rowRef.current);
    const previous = ov ? { state: ov.state, until: ov.until } : null;
    // mutateAsync continuations still run after this row unmounts (a done or snoozed row
    // leaves the list), unlike per-call mutate callbacks, so Undo and focus are never lost.
    setState.mutateAsync({ key: item.key, state, until }).then(
      () => {
        requestAnimationFrame(refocus);
        if (!msg) return;
        // Every triage change can be taken back from the confirmation itself.
        toast(msg, "ok", {
          label: "Undo",
          run: () => setState.mutateAsync({ key: item.key, state: previous?.state ?? null, until: previous?.until }).then(
            () => toast("Undone"),
            (e: Error) => toast(e.message, "err"),
          ),
        });
      },
      (e: Error) => toast(e.message, "err"),
    );
  };

  const togglePin = () => set(pinned ? null : "pinned", undefined, pinned ? "Unpinned" : "Pinned");
  const more: MenuItem[] = [
    { label: pinned ? "Unpin" : "Pin to top", icon: pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />, onSelect: togglePin },
    { label: "Dismiss (not relevant)", icon: <X aria-hidden="true" />, onSelect: () => set("dismissed", undefined, "Dismissed") },
    {
      label: "Ask Copilot to draft a follow-up",
      icon: <MessageSquareReply aria-hidden="true" />,
      disabled: draft?.state === "pending",
      onSelect: () => followUp.mutate(item.key),
    },
    ...(ov ? [{ label: "Reset triage", icon: <RotateCcw aria-hidden="true" />, onSelect: () => set(null, undefined, "Reset") }] : []),
  ];

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || typingIn(e.target)) return;
    const key = e.key;
    const act: Record<string, () => void> = {
      j: () => rowRef.current && focusSiblingRow(rowRef.current, 1),
      k: () => rowRef.current && focusSiblingRow(rowRef.current, -1),
      d: () => set("done", undefined, "Marked done"),
      s: () => set("snoozed", addDays(1), "Snoozed for 1 day"),
      w: () => set("snoozed", addDays(7), "Snoozed for 1 week"),
      p: togglePin,
      x: () => set("dismissed", undefined, "Dismissed"),
    };
    if (act[key]) {
      e.preventDefault();
      act[key]();
    } else if (key === " " && e.target === rowRef.current && onToggleSelect) {
      e.preventDefault();
      onToggleSelect();
    }
  };

  return (
    <div
      ref={rowRef}
      tabIndex={-1}
      data-row-focus
      role="group"
      aria-label={item.title}
      onKeyDown={onKeyDown}
      className={clsx("seg-card rounded-xl p-3.5", pinned && "is-pinned", item.hidden && "is-muted", selected && "is-selected")}
    >
      <div className="flex items-start gap-3">
        {onToggleSelect && (
          <input
            type="checkbox"
            className="mt-1.5 size-4 shrink-0"
            checked={!!selected}
            onChange={onToggleSelect}
            aria-label={`Select: ${item.title}`}
          />
        )}
        {reorderControls}
        <div className="flex flex-col items-center gap-1 pt-0.5">
          <PriorityBadge p={item.priority} />
          <span className="text-xs tabular-nums text-muted" title="Priority score: higher ranks first">
            <span className="sr-only">Priority score </span>{Math.round(item.score)}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <KindBadge kind={item.kind} />
            {showProject && (
              <Link to="/project/$id" params={{ id: item.projectId }}>
                <ProjectTag name={item.projectName} color={item.projectColor} />
              </Link>
            )}
            {pinned && <span className="badge badge-neutral"><Pin aria-hidden="true" className="size-3" />Pinned</span>}
            {item.isNew && <span className="badge badge-new">New</span>}
            {item.status === "blocked" && <span className="badge badge-alert">Blocked</span>}
            {due && <span className={clsx("badge", `due-${due.tone}`)}>{due.text}</span>}
            {ov?.state === "snoozed" && <span className="badge bg-surface text-muted">{snoozedUntil ? `Snoozed until ${snoozedUntil}` : "Snoozed"}</span>}
            {ov?.state === "done" && <span className="badge bg-surface text-muted">Done</span>}
            {ov?.state === "dismissed" && <span className="badge bg-surface text-muted">Dismissed</span>}
          </div>
          {/* Why this needs you: the ranking reasons lead the row, in the normal text colour. */}
          {reasons.length > 0 && (
            <div className="mt-1.5 text-xs font-medium text-fg">
              <span className="sr-only">Why it's ranked here: </span>{reasons.slice(0, 4).join(" · ")}
            </div>
          )}
          <div className="mt-0.5 font-medium leading-snug">{item.title}</div>
          {item.detail && <div className="mt-0.5 text-sm text-muted line-clamp-2">{item.detail}</div>}
          {(item.owner || item.date) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              {item.owner && <span>Owner: <span className={clsx(item.ownerIsMe && "font-semibold text-fg")}>{item.ownerIsMe ? `${item.owner} (you)` : item.owner}</span></span>}
              {item.date && <span>{formatDate(item.date)}</span>}
            </div>
          )}
          {item.sources.length > 0 && (
            <div className="mt-2">
              <SourceLinks sources={item.sources} />
            </div>
          )}
        </div>
        {/* One primary action stays visible; the rest sit in two labelled menus. */}
        <div className="flex shrink-0 items-start gap-1">
          <IconBtn title="Mark done" onClick={() => set("done", undefined, "Marked done")}><Check /></IconBtn>
          <Menu
            label={`Snooze: ${item.title}`}
            title="Snooze"
            icon={<Clock aria-hidden="true" />}
            items={[
              { label: "Snooze for 1 day", onSelect: () => set("snoozed", addDays(1), "Snoozed for 1 day") },
              { label: "Snooze for 3 days", onSelect: () => set("snoozed", addDays(3), "Snoozed for 3 days") },
              { label: "Snooze for 1 week", onSelect: () => set("snoozed", addDays(7), "Snoozed for 1 week") },
            ]}
          />
          <Menu label={`More actions: ${item.title}`} title="More actions" icon={<Ellipsis aria-hidden="true" />} items={more} />
        </div>
      </div>
      {/* Draft output sits below the row, at full width. */}
      {draft?.state === "pending" && <div role="status" className="mt-3 text-sm text-muted">Drafting follow-up…</div>}
      {draft && draft.state !== "pending" && (
        <div className="mt-3 border-t border-line pt-3">
          {draft.state === "error"
            ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">{draft.error}</p>
            : draft.output
              ? <pre className="whitespace-pre-wrap text-sm">{draft.output}</pre>
              : <p className="text-sm text-muted">Follow-up request sent to chat.</p>}
          <button type="button" className="btn mt-2" onClick={() => clearDraft(item.key)}>Close draft</button>
        </div>
      )}
    </div>
  );
}

export function IconBtn({ title, label, onClick, children, disabled }: {
  title: string;
  /** Accessible name when it should differ from the tooltip (it must start with any visible text). */
  label?: string;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button type="button" title={title} aria-label={label ?? title} onClick={onClick} disabled={disabled} className="icon-btn">
      {children}
    </button>
  );
}
