import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { AlertTriangle, CalendarClock, Inbox, Octagon, RefreshCw, Sparkles, User } from "lucide-react";
import type { ItemKind, ProjectCard, ScoredItem } from "../../shared/types.ts";
import { useOverview, useRefresh } from "../lib/api";
import { relTime } from "../lib/format";
import { HealthDot } from "../components/Badges";
import { ItemRow } from "../components/ItemRow";
import { SortableList } from "../components/SortableList";
import { useToast } from "../components/Toast";

export const Route = createFileRoute("/")({ component: Focus });

type StatKey = "overdue" | "dueThisWeek" | "blocked" | "highRisks" | "newItems" | "mine";
const STATS: { key: StatKey; label: string; icon: typeof Inbox; hot?: boolean }[] = [
  { key: "overdue", label: "Overdue", icon: AlertTriangle, hot: true },
  { key: "dueThisWeek", label: "Due this week", icon: CalendarClock },
  { key: "blocked", label: "Blocked", icon: Octagon, hot: true },
  { key: "highRisks", label: "High risks", icon: AlertTriangle, hot: true },
  { key: "newItems", label: "New", icon: Sparkles },
  { key: "mine", label: "Mine", icon: User },
];

function matchStat(i: ScoredItem, k: StatKey): boolean {
  switch (k) {
    case "overdue": return i.reasons.some((r) => r.startsWith("Overdue"));
    case "dueThisWeek": return i.reasons.some((r) => r === "Due today" || r.startsWith("Due in") || r === "Due this week");
    case "blocked": return i.status === "blocked";
    case "highRisks": return i.kind === "risk" && i.severity === "high";
    case "newItems": return i.isNew;
    case "mine": return i.reasons.includes("Yours");
  }
}

const KINDS: ItemKind[] = ["action", "risk", "decision", "question", "milestone", "update"];

function Focus() {
  const { data, isLoading, error } = useOverview();
  const [project, setProject] = useState<string | null>(null);
  const [kinds, setKinds] = useState<Set<ItemKind>>(new Set());
  const [stat, setStat] = useState<StatKey | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [limit, setLimit] = useState(40);

  const items = useMemo(() => {
    if (!data) return [];
    return data.items.filter(
      (i) =>
        (showHidden || !i.hidden) &&
        (!project || i.projectId === project) &&
        (!kinds.size || kinds.has(i.kind)) &&
        (!stat || matchStat(i, stat)),
    );
  }, [data, project, kinds, stat, showHidden]);

  if (isLoading) return <div className="p-8 text-muted">Loading…</div>;
  if (error || !data) return <div className="p-8 text-red-600">Failed to load: {(error as Error)?.message}</div>;

  const hasData = data.projects.some((p) => p.lastRefreshed);
  const hiddenCount = data.items.filter((i) => i.hidden).length;

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {STATS.map((s) => {
          const n = data.stats[s.key];
          const Icon = s.icon;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => setStat(stat === s.key ? null : s.key)}
              className={clsx("stat-tile", stat === s.key && "active", s.hot && n > 0 && "stat-hot")}
            >
              <div className="flex items-center gap-1.5 text-xs text-muted"><Icon className="size-3.5" />{s.label}</div>
              <div className="mt-0.5 text-2xl font-semibold tabular-nums">{n}</div>
            </button>
          );
        })}
      </div>

      <section>
        <div className="mb-2 section-title">Projects · by health</div>
        <div className="grid gap-3 md:grid-cols-2">
          {data.projects.map((p) => (
            <ProjectHealthCard key={p.id} p={p} selected={project === p.id} onSelect={() => setProject(project === p.id ? null : p.id)} />
          ))}
        </div>
      </section>

      <section>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="section-title mr-2">Priority queue</div>
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className={clsx("chip-filter capitalize", kinds.has(k) && "on")}
              onClick={() => {
                const next = new Set(kinds);
                next.has(k) ? next.delete(k) : next.add(k);
                setKinds(next);
              }}
            >
              {k}
            </button>
          ))}
          {(project || kinds.size > 0 || stat) && (
            <button type="button" className="chip-filter" onClick={() => { setProject(null); setKinds(new Set()); setStat(null); }}>
              Clear filters
            </button>
          )}
          <label className="ml-auto flex items-center gap-1.5 text-xs text-muted">
            <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
            Show done/snoozed ({hiddenCount})
          </label>
        </div>

        {!hasData ? (
          <EmptyState hasProjects={data.projects.length > 0} />
        ) : items.length === 0 ? (
          <div className="seg-card rounded-xl p-8 text-center text-muted">Nothing matches — you're clear here. 🎉</div>
        ) : (
          <div className="flex flex-col gap-2">
            <SortableList rows={items.slice(0, limit)}>
              {(item, controls) => <ItemRow item={item} reorderControls={controls} />}
            </SortableList>
            {items.length > limit && (
              <button type="button" className="btn self-center" onClick={() => setLimit(limit + 40)}>
                Show more ({items.length - limit})
              </button>
            )}
          </div>
        )}
      </section>
      <div className="pb-4 text-center text-[11px] text-muted">Data: {data.dataDir}</div>
    </div>
  );
}

function ProjectHealthCard({ p, selected, onSelect }: { p: ProjectCard; selected: boolean; onSelect: () => void }) {
  const refresh = useRefresh();
  const toast = useToast();
  const stale = p.staleDays !== undefined && p.staleDays >= 3;
  return (
    <div className={clsx("seg-card relative overflow-hidden rounded-xl p-4", selected && "ring-2 ring-teal-600")}>
      <div className={`absolute inset-y-0 left-0 w-1 health-bar-${p.health}`} />
      <div className="flex items-start gap-2">
        <HealthDot h={p.health} className="mt-1.5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Link to="/project/$id" params={{ id: p.id }} className="font-semibold hover:underline" style={{ color: p.color }}>
              {p.name}
            </Link>
          </div>
          <div className="mt-0.5 text-xs text-muted">
            {p.refreshing ? <span className="pulse-ring">Refreshing…</span> : <>Updated {relTime(p.lastRefreshed)}</>}
            {stale && !p.refreshing && <span className="ml-2 font-semibold text-amber-600">stale</span>}
          </div>
        </div>
        <button
          type="button"
          className="icon-btn"
          title={`Refresh ${p.name}`}
          disabled={refresh.isPending || p.refreshing}
          onClick={() =>
            refresh.mutate([p.id], { onSuccess: () => toast(`Refresh requested for ${p.name}`), onError: (e) => toast(e.message, "err") })
          }
        >
          <RefreshCw className={p.refreshing ? "spin" : ""} />
        </button>
      </div>
      {(p.healthReason || p.summary) && (
        <p className="mt-2 line-clamp-3 text-sm">{p.healthReason || p.summary}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
        <Count n={p.counts.overdue} label="overdue" hot />
        <Count n={p.counts.actions} label="actions" />
        <Count n={p.counts.risks} label="risks" />
        <Count n={p.counts.decisions} label="decisions" />
        <Count n={p.counts.changes} label="changes" />
        <Count n={p.counts.backlog} label="backlog" />
        <button type="button" className="chip-filter ml-auto" onClick={onSelect}>{selected ? "Show all" : "Filter queue"}</button>
      </div>
    </div>
  );
}

function Count({ n, label, hot }: { n: number; label: string; hot?: boolean }) {
  return (
    <span className={clsx("badge", hot && n > 0 ? "due-overdue" : "bg-surface text-muted")}>
      <b className="tabular-nums">{n}</b> {label}
    </span>
  );
}

function EmptyState({ hasProjects }: { hasProjects: boolean }) {
  const refresh = useRefresh();
  const toast = useToast();
  return (
    <div className="seg-card flex flex-col items-center gap-3 rounded-xl p-10 text-center">
      <Inbox className="size-10 text-muted" />
      <div className="text-lg font-semibold">No intel yet</div>
      {hasProjects ? (
        <>
          <p className="max-w-md text-sm text-muted">
            Refresh asks Copilot to mine your email, Teams chats &amp; channels, meetings, SharePoint and ADO (plus any GitHub issues, discussions or Slack channels you turn on) for each project,
            then writes a snapshot this dashboard prioritizes.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={refresh.isPending}
            onClick={() => refresh.mutate(undefined, { onSuccess: () => toast("Refresh requested"), onError: (e) => toast(e.message, "err") })}
          >
            <RefreshCw /> Refresh now
          </button>
        </>
      ) : (
        <>
          <p className="max-w-md text-sm text-muted">Add or activate a project in settings to start collecting intel.</p>
          <Link to="/settings" className="btn btn-primary">Open settings</Link>
        </>
      )}
    </div>
  );
}
