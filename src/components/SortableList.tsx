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

export function SortableList<T extends Row>({ rows, children }: {
  rows: T[];
  children: (row: T, controls: ReactNode) => ReactNode;
}) {
  const reorder = useReorderItem();
  const toast = useToast();
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ key: string; position: "before" | "after" } | null>(null);
  const canMove = (from: T | undefined, to: T | undefined) =>
    !!from && !!to && from.key !== to.key &&
    (from.override?.state === "pinned") === (to.override?.state === "pinned");
  const move = (key: string, target: T, position: "before" | "after") => {
    if (reorder.isPending) return;
    setDragKey(null);
    setDrop(null);
    reorder.mutate({ key, targetKey: target.key, position }, {
      onSuccess: () => toast(`Order saved - priority ${target.priority ?? "P2"}`),
      onError: (e) => toast(e.message, "err"),
    });
  };

  return (
    <div className="flex flex-col gap-2" aria-busy={reorder.isPending}>
      <p className="text-xs text-muted">Drag the grip or use the arrows to reorder and match the destination priority. Pinned items stay on top.</p>
      <span className="sr-only" role="status">{reorder.isPending ? "Saving order" : ""}</span>
      {rows.map((row, index) => (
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
          {children(row, (
            <div className="flex flex-col items-center">
              <button
                type="button"
                className="icon-btn drag-grip"
                title={`Drag to reorder ${row.title}`}
                aria-label={`Drag to reorder ${row.title}; use move buttons for keyboard access`}
                draggable={!reorder.isPending}
                disabled={reorder.isPending}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", row.key);
                  setDragKey(row.key);
                }}
                onDragEnd={() => { setDragKey(null); setDrop(null); }}
              ><GripVertical /></button>
              <button type="button" className="icon-btn" title="Move up" aria-label={`Move up: ${row.title}`}
                disabled={reorder.isPending || !canMove(row, rows[index - 1])}
                onClick={() => move(row.key, rows[index - 1], "before")}><ArrowUp /></button>
              <button type="button" className="icon-btn" title="Move down" aria-label={`Move down: ${row.title}`}
                disabled={reorder.isPending || !canMove(row, rows[index + 1])}
                onClick={() => move(row.key, rows[index + 1], "after")}><ArrowDown /></button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
