import { moveRelative } from "../shared/ordering.ts";
import { buildBacklog, buildOverview } from "./score.ts";
import { saveItemOrder } from "./store.ts";
import type { BacklogRow, ScoredItem } from "../shared/types.ts";

export interface ReorderRequest {
  key: string;
  targetKey: string;
  position: "before" | "after";
}

export class ReorderError extends Error {}

export function parseReorderRequest(value: unknown): ReorderRequest {
  if (!value || typeof value !== "object" ||
      !("key" in value) || typeof value.key !== "string" || !value.key ||
      !("targetKey" in value) || typeof value.targetKey !== "string" || !value.targetKey ||
      !("position" in value) || (value.position !== "before" && value.position !== "after")) {
    throw new ReorderError("key, targetKey and before/after position required");
  }
  return { key: value.key, targetKey: value.targetKey, position: value.position };
}

export function reorderItem({ key, targetKey, position }: ReorderRequest) {
  const family = key.includes(":backlog:") ? "backlog" : "items";
  if (targetKey.includes(":backlog:") !== (family === "backlog")) {
    throw new ReorderError("Move items within the same list.");
  }
  const rows: (ScoredItem | BacklogRow)[] = family === "backlog"
    ? buildBacklog(true)
    : buildOverview(true, true).items;
  const item = rows.find((r) => r.key === key);
  const target = rows.find((r) => r.key === targetKey);
  if (!item || !target || key === targetKey) throw new ReorderError("Items no longer available to reorder.");
  if ((item.override?.state === "pinned") !== (target.override?.state === "pinned")) {
    throw new ReorderError("Unpin the item before moving it between pinned and unpinned items.");
  }
  const priority = target.priority ?? "P2";
  const order = moveRelative(rows.map((r) => r.key), key, targetKey, position);
  saveItemOrder(key, priority, family, order);
  return { key, priority, order };
}
