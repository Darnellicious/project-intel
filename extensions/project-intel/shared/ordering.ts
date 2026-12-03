// Keep unranked/new items in their scored slots while restoring the saved order.
export function applySavedOrder<T extends { key: string }>(rows: T[], order: string[] = []): T[] {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const saved = [...new Set(order)].flatMap((key) => {
    const row = byKey.get(key);
    return row ? [row] : [];
  });
  const ranked = new Set(saved.map((row) => row.key));
  let index = 0;
  return rows.map((row) => ranked.has(row.key) ? saved[index++] : row);
}

export function moveRelative(order: string[], key: string, targetKey: string, position: "before" | "after"): string[] {
  const next = order.filter((k) => k !== key);
  const target = next.indexOf(targetKey);
  if (key === targetKey || !order.includes(key) || target < 0) throw new Error("Items no longer available to reorder.");
  next.splice(target + (position === "after" ? 1 : 0), 0, key);
  return next;
}
