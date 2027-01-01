import { CronExpressionParser } from "cron-parser";

export type SchedulePreview = { ok: true; runs: string[] } | { ok: false; error: string };

// The same checks the server makes when you save, plus the next few run times, so the
// schedule can be checked while you type instead of after saving.
export function previewSchedule(cron: string, timezone: string, count = 3, now: Date = new Date()): SchedulePreview {
  const expr = cron.trim();
  const tz = timezone.trim();
  if (expr.split(/\s+/).length !== 5) return { ok: false, error: "Use five fields: minute hour day month weekday." };
  if (!tz) return { ok: false, error: "Choose a timezone." };
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
  } catch {
    return { ok: false, error: `"${tz}" isn't a timezone name. Pick one from the list.` };
  }
  try {
    const parsed = CronExpressionParser.parse(expr, { tz, currentDate: now });
    const runs: string[] = [];
    for (let i = 0; i < count; i++) runs.push(parsed.next().toISOString() ?? "");
    return { ok: true, runs: runs.filter(Boolean) };
  } catch (err) {
    return { ok: false, error: `That schedule isn't valid: ${(err as Error).message}` };
  }
}

// Every timezone name the browser knows, for the picker. Older browsers fall back to a few.
export function timezoneNames(): string[] {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] };
  try {
    const names = intl.supportedValuesOf?.("timeZone");
    if (names?.length) return names;
  } catch {
    // fall through
  }
  return ["UTC", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "Europe/London", "Europe/Berlin", "Asia/Kolkata", "Asia/Tokyo", "Australia/Sydney"];
}
