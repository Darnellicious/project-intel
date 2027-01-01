export function relTime(iso?: string): string {
  if (!iso) return "never";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
}

// "Updated 5m ago", or a plain sentence when a project has never been refreshed.
export function updatedLabel(iso?: string): string {
  return iso ? `Updated ${relTime(iso)}` : "Not refreshed yet";
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

// Short weekday + date for a snooze end, e.g. "Tue, Dec 22".
export function shortDate(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

export function dueLabel(due?: string): { text: string; tone: "overdue" | "today" | "soon" | "later" } | null {
  if (!due) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(due.length <= 10 ? `${due}T00:00:00` : due);
  if (Number.isNaN(d.getTime())) return { text: due, tone: "later" };
  d.setHours(0, 0, 0, 0);
  const days = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (days < 0) return { text: `${-days}d overdue`, tone: "overdue" };
  if (days === 0) return { text: "Due today", tone: "today" };
  if (days === 1) return { text: "Due tomorrow", tone: "soon" };
  if (days <= 7) return { text: `Due in ${days}d`, tone: "soon" };
  return { text: `Due ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`, tone: "later" };
}

export function addDays(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString();
}

// One date format everywhere: "Dec 18" this year, "Dec 18, 2025" otherwise, plus the
// time when the value has one. Text that isn't a date is shown as it is.
export function formatDate(value?: string, now: Date = new Date(), timeZone?: string): string {
  if (!value) return "";
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = new Date(dateOnly ? `${value}T00:00:00` : value);
  if (!/^\d{4}-\d{2}-\d{2}/.test(value) || Number.isNaN(d.getTime())) return value;
  const options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
  // Compare years where the date is shown: in a named zone, Dec 31 can already be Jan 1.
  const zone = timeZone && !dateOnly ? timeZone : undefined;
  const yearOf = (x: Date) => new Intl.DateTimeFormat("en", { year: "numeric", timeZone: zone }).format(x);
  if (yearOf(d) !== yearOf(now)) options.year = "numeric";
  if (!dateOnly) {
    options.hour = "numeric";
    options.minute = "2-digit";
  }
  // Show a time in a named zone with that zone's abbreviation, so it can't be misread.
  if (timeZone && !dateOnly) {
    options.timeZone = timeZone;
    options.timeZoneName = "short";
  }
  return d.toLocaleString(undefined, options);
}
