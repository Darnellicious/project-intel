import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import clsx from "clsx";
import type { ItemOverride, Priority } from "../../shared/types.ts";
import { useReorderItem } from "../lib/api";
import { useToast } from "./Toast";

interface Row {
  key: string;
  title: string;
  priority?: Priority;
  override?: ItemOverride;
}

export const REORDER_HINT = "Drag the grip or use the arrows to reorder. A moved item takes the priority of the place you move it to. Pinned items stay on top.";

export function SortableList<T extends Row>({ rows, children, hint = true }: {
  rows: T[];
  children: (row: T, controls: ReactNode) => ReactNode;
  /** Show the reorder hint above this list. Pages with several lists show it once instead. */
  hint?: boolean;
}) {
  const reorder = useReorderItem();
  const toast = useToast();
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ key: string; position: "before" | "after" } | null>(null);
  const canMove = (from: T | undefined, to: T | undefined) =>
    !!from && !!to && from.key !== to.key &&
    (from.override?.state === "pinned") === (to.override?.state === "pinned");
  // Says when a move would change the item's priority, so it never happens silently.
  const priorityNote = (from: T, to: T | undefined) =>
    to && (to.priority ?? "P2") !== (from.priority ?? "P2") ? ` (becomes ${to.priority ?? "P2"})` : "";
  const move = (key: string, target: T, position: "before" | "after") => {
    if (reorder.isPending) return;
    setDragKey(null);
    setDrop(null);
    reorder.mutate({ key, targetKey: target.key, position }, {
      onSuccess: () => toast(`Moved. Its priority is now ${target.priority ?? "P2"}.`),
      onError: (e) => toast(e.message, "err"),
    });
  };

  return (
    <div className="flex flex-col gap-2" aria-busy={reorder.isPending}>
      {hint && <p className="text-xs text-muted">{REORDER_HINT}</p>}
      <span className="sr-only" role="status">{reorder.isPending ? "Saving order" : ""}</span>
      {rows.map((row, index) => {
        const dragged = dragKey ? rows.find((r) => r.key === dragKey) : undefined;
        const dropNote = drop?.key === row.key && dragged ? priorityNote(dragged, row) : "";
        return (
        <div
          key={row.key}
          className={clsx("sortable-row", dragKey === row.key && "is-dragging",
            drop?.key === row.key && `drop-${drop.position}`)}
          onDragOver={(event) => {
            if (reorder.isPending || !canMove(rows.find((r) => r.key === dragKey), row)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            const rect = event.currentTarget.getBoundingClientRect();
            setDrop({ key: row.key, position: event.clientY < rect.top + rect.height / 2 ? "before" : "after" });
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(null);
          }}
          onDrop={(event) => {
            event.preventDefault();
            if (!dragKey || !canMove(rows.find((r) => r.key === dragKey), row)) return;
            const rect = event.currentTarget.getBoundingClientRect();
            move(dragKey, row, event.clientY < rect.top + rect.height / 2 ? "before" : "after");
          }}
        >
          {dropNote && <span className="drop-label" aria-hidden="true">Moves to {row.priority ?? "P2"}</span>}
          {children(row, (
            <div className="flex flex-col items-center">
              {/* Pointer-only drag handle: kept out of the tab order and the accessibility tree,
                  because the move up/down buttons below are the keyboard path. */}
              <button
                type="button"
                className="icon-btn drag-grip"
                title={`Drag to reorder ${row.title}`}
                tabIndex={-1}
                aria-hidden="true"
                draggable={!reorder.isPending}
                disabled={reorder.isPending}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", row.key);
                  setDragKey(row.key);
                }}
                onDragEnd={() => { setDragKey(null); setDrop(null); }}
              ><GripVertical /></button>
              <button type="button" className="icon-btn" title={`Move up${priorityNote(row, rows[index - 1])}`}
                aria-label={`Move up: ${row.title}${priorityNote(row, rows[index - 1])}`}
                disabled={reorder.isPending || !canMove(row, rows[index - 1])}
                onClick={() => move(row.key, rows[index - 1], "before")}><ArrowUp /></button>
              <button type="button" className="icon-btn" title={`Move down${priorityNote(row, rows[index + 1])}`}
                aria-label={`Move down: ${row.title}${priorityNote(row, rows[index + 1])}`}
                disabled={reorder.isPending || !canMove(row, rows[index + 1])}
                onClick={() => move(row.key, rows[index + 1], "after")}><ArrowDown /></button>
            </div>
          ))}
        </div>
        );
      })}
    </div>
  );
}
