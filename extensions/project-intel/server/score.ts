// Hybrid prioritization: agent-assigned P0/P1/P2 plus deterministic urgency signals,
// with the user's pin/snooze/done overrides layered on top.
import type {
  BacklogRow,
  Item,
  ItemOverride,
  Overview,
  Project,
  ProjectCard,
  ProjectDetail,
  ProjectsConfig,
  ScoredItem,
  Snapshot,
  Source,
  StateFile,
} from "../shared/types.ts";
import { DATA_DIR, latestSnapshots, readConfig, readState } from "./store.ts";
import { applySavedOrder } from "../shared/ordering.ts";

const DAY = 86_400_000;
const REFRESH_TIMEOUT_MS = 60 * 60_000;

function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function dayDiff(date: string | undefined): number | null {
  if (!date) return null;
  const t = Date.parse(date.length === 10 ? `${date}T00:00:00` : date);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - startOfToday()) / DAY);
}

const PRIORITY_BASE: Record<string, number> = { P0: 60, P1: 35, P2: 15 };
const KIND_BONUS: Record<string, number> = { action: 10, risk: 8, question: 6, milestone: 4, decision: 0, update: -6 };

function isMine(item: Item, me: ProjectsConfig["me"]): boolean {
  if (item.ownerIsMe) return true;
  const owner = item.owner?.toLowerCase() ?? "";
  if (!owner) return false;
  return [me.name, ...me.aliases].some((a) => a && owner.includes(a.toLowerCase()));
}

export function scoreItem(item: Item, me: ProjectsConfig["me"], isNew: boolean): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = PRIORITY_BASE[item.priority ?? ""] ?? 20;
  if (item.priority) reasons.push(item.priority);
  score += KIND_BONUS[item.kind] ?? 0;

  const open = item.status !== "done";
  const due = dayDiff(item.due);
  if (open && due !== null && (item.kind === "action" || item.kind === "milestone" || item.kind === "question")) {
    if (due < 0) {
      score += 30 + Math.min(-due, 10);
      reasons.push(`Overdue ${-due}d`);
    } else if (due === 0) {
      score += 26;
      reasons.push("Due today");
    } else if (due <= 2) {
      score += 22;
      reasons.push(`Due in ${due}d`);
    } else if (due <= 7) {
      score += 12;
      reasons.push("Due this week");
    } else if (due <= 14) {
      score += 5;
    }
  }
  if (open && isMine(item, me)) {
    score += item.kind === "action" || item.kind === "question" ? 15 : 6;
    reasons.push("Yours");
  }
  if (item.kind === "risk") {
    if (item.severity === "high") {
      score += 15;
      reasons.push("High risk");
    } else if (item.severity === "medium") score += 6;
  }
  if (item.status === "blocked") {
    score += 12;
    reasons.push("Blocked");
  }
  const age = dayDiff(item.date);
  if (age !== null) {
    if (age >= -2) score += 8;
    else if (age >= -7) score += 4;
    else if (age < -21) score -= 8;
  }
  if (isNew) {
    score += 6;
    reasons.push("New");
  }
  if (item.status === "done") score -= 50;
  return { score, reasons };
}

function overrideHides(o: ItemOverride | undefined): boolean {
  if (!o) return false;
  if (o.state === "done" || o.state === "dismissed") return true;
  if (o.state === "snoozed") return !o.until || Date.parse(o.until) > Date.now();
  return false;
}

function sourceLookup(snap: Snapshot): Map<string, Source> {
  return new Map(snap.sources.map((s) => [s.id, s]));
}

function scoreSnapshot(project: Project, snap: Snapshot, prev: Snapshot | null, cfg: ProjectsConfig, state: StateFile): ScoredItem[] {
  const prevIds = prev ? new Set(prev.items.map((i) => i.id)) : null;
  const src = sourceLookup(snap);
  return snap.items.map((item) => {
    const key = `${project.id}:${item.id}`;
    const isNew = prevIds ? !prevIds.has(item.id) : false;
    const priority = state.priorities?.[key] ?? item.priority;
    const { score, reasons } = scoreItem({ ...item, priority }, cfg.me, isNew);
    const override = state.items[key];
    const pinned = override?.state === "pinned";
    return {
      ...item,
      priority,
      key,
      projectId: project.id,
      projectName: project.name,
      projectColor: project.color ?? "#2563eb",
      score: pinned ? score + 1000 : score,
      reasons: pinned ? ["Pinned", ...reasons] : reasons,
      isNew,
      override,
      hidden: overrideHides(override) || item.status === "done",
      sources: (item.sourceIds ?? []).map((id) => src.get(id)).filter((s): s is Source => !!s),
    };
  });
}

function isRefreshing(projectId: string, state: StateFile, snap: Snapshot | null): boolean {
  const at = state.refreshes?.[projectId] ??
    (state.refresh?.projectIds.includes(projectId) ? state.refresh.at : undefined);
  if (!at || Date.now() - Date.parse(at) > REFRESH_TIMEOUT_MS) return false;
  return !snap || Date.parse(snap.generatedAt) < Date.parse(at);
}

function buildCard(project: Project, snap: Snapshot | null, items: ScoredItem[], state: StateFile): ProjectCard {
  const live = items.filter((i) => !i.hidden);
  const staleDays = snap ? Math.floor((Date.now() - Date.parse(snap.generatedAt)) / DAY) : undefined;
  return {
    id: project.id,
    name: project.name,
    color: project.color ?? "#2563eb",
    description: project.description,
    health: snap?.health ?? "unknown",
    healthReason: snap?.healthReason,
    summary: snap?.summary,
    lastRefreshed: snap?.generatedAt,
    staleDays,
    counts: {
      actions: live.filter((i) => i.kind === "action").length,
      risks: live.filter((i) => i.kind === "risk").length,
      decisions: (snap?.items ?? []).filter((i) => i.kind === "decision").length,
      overdue: live.filter((i) => i.reasons.some((r) => r.startsWith("Overdue"))).length,
      backlog: snap?.backlog.length ?? 0,
      changes: snap?.changes.length ?? 0,
    },
    refreshing: isRefreshing(project.id, state, snap),
  };
}

const HEALTH_RANK = { red: 0, yellow: 1, unknown: 2, green: 3 } as const;

function sortItems(items: ScoredItem[], state: StateFile): ScoredItem[] {
  const ordered = applySavedOrder(items.sort((a, b) => b.score - a.score), state.order?.items);
  // Pinning remains an explicit top-of-queue action, independent of manual order.
  return ordered.sort((a, b) => Number(b.override?.state === "pinned") - Number(a.override?.state === "pinned"));
}

export function buildOverview(includeUpdates = false, includeInactive = false): Overview {
  const cfg = readConfig();
  const state = readState();
  const projects: ProjectCard[] = [];
  const items: ScoredItem[] = [];
  for (const p of cfg.projects.filter((x) => includeInactive || x.active)) {
    const { latest, previous } = latestSnapshots(p.id);
    const scored = latest ? scoreSnapshot(p, latest, previous, cfg, state) : [];
    projects.push(buildCard(p, latest, scored, state));
    items.push(...scored.filter((i) => includeUpdates || i.kind !== "update" || i.isNew));
  }
  const orderedItems = sortItems(items, state);
  projects.sort((a, b) => HEALTH_RANK[a.health] - HEALTH_RANK[b.health] || b.counts.overdue - a.counts.overdue);
  const live = items.filter((i) => !i.hidden);
  return {
    me: cfg.me,
    dataDir: DATA_DIR,
    projects,
    items: orderedItems,
    stats: {
      overdue: live.filter((i) => i.reasons.some((r) => r.startsWith("Overdue"))).length,
      dueThisWeek: live.filter((i) => i.reasons.some((r) => r === "Due today" || r.startsWith("Due in") || r === "Due this week")).length,
      blocked: live.filter((i) => i.status === "blocked").length,
      highRisks: live.filter((i) => i.kind === "risk" && i.severity === "high").length,
      newItems: live.filter((i) => i.isNew).length,
      mine: live.filter((i) => i.reasons.includes("Yours")).length,
    },
    refresh: state.refresh ?? null,
  };
}

export function buildProjectDetail(projectId: string): ProjectDetail | null {
  const cfg = readConfig();
  const project = cfg.projects.find((p) => p.id === projectId);
  if (!project) return null;
  const state = readState();
  const { latest, previous, dates } = latestSnapshots(projectId);
  const items = latest ? scoreSnapshot(project, latest, previous, cfg, state) : [];
  const orderedItems = sortItems(items, state);
  return {
    project,
    card: buildCard(project, latest, items, state),
    snapshot: latest,
    previousDate: dates[1],
    history: dates,
    items: orderedItems,
    backlog: buildBacklog(true).filter((row) => row.projectId === projectId),
  };
}

const PRI_ORDER: Record<string, number> = { P0: 0, P1: 1, P2: 2 };

export function buildBacklog(includeInactive = false): BacklogRow[] {
  const cfg = readConfig();
  const state = readState();
  const rows: BacklogRow[] = [];
  for (const p of cfg.projects.filter((x) => includeInactive || x.active)) {
    const { latest } = latestSnapshots(p.id);
    if (!latest) continue;
    const src = sourceLookup(latest);
    for (const b of latest.backlog) {
      const key = `${p.id}:backlog:${b.id}`;
      rows.push({
        ...b,
        priority: state.priorities?.[key] ?? b.priority,
        key,
        projectId: p.id,
        projectName: p.name,
        projectColor: p.color ?? "#2563eb",
        sources: (b.sourceIds ?? []).map((id) => src.get(id)).filter((s): s is Source => !!s),
        override: state.items[key],
      });
    }
  }
  return applySavedOrder(
    rows.sort((a, b) => (PRI_ORDER[a.priority ?? ""] ?? 3) - (PRI_ORDER[b.priority ?? ""] ?? 3)),
    state.order?.backlog,
  );
}

export function findItem(key: string): ScoredItem | BacklogRow | null {
  const [projectId] = key.split(":");
  if (key.includes(":backlog:")) return buildBacklog(true).find((b) => b.key === key) ?? null;
  return buildProjectDetail(projectId)?.items.find((i) => i.key === key) ?? null;
}
