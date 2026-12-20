import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { AlertTriangle, CalendarClock, Check, Clock, Inbox, Octagon, RefreshCw, Sparkles, User, X } from "lucide-react";
import type { ItemKind, ProjectCard, RefreshRun, ScoredItem, UserState } from "../../shared/types.ts";
import { useOverview, useRefresh, useRefreshSettings, useSetItemState } from "../lib/api";
import { addDays, plural, relTime, updatedLabel } from "../lib/format";
import { useDocumentTitle } from "../lib/title";
import { ColorSwatch, HealthLabel } from "../components/Badges";
import { ItemRow, ROW_SHORTCUTS } from "../components/ItemRow";
import { ErrorState, LoadingState } from "../components/PageState";
import { SortableList } from "../components/SortableList";
import { useToast } from "../components/Toast";

export const Route = createFileRoute("/")({ component: Focus });

type StatKey = "overdue" | "dueThisWeek" | "blocked" | "highRisks" | "newItems" | "mine";
const STATS: { key: StatKey; label: string; icon: typeof Inbox; hot?: boolean }[] = [
  { key: "overdue", label: "Overdue", icon: AlertTriangle, hot: true },
  { key: "dueThisWeek", label: "Due this week", icon: CalendarClock },
  { key: "blocked", label: "Blocked", icon: Octagon, hot: true },
  { key: "highRisks", label: "High risks", icon: AlertTriangle },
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
const KIND_CHIP: Record<ItemKind, string> = {
  action: "Actions", risk: "Risks", decision: "Decisions", question: "Questions", milestone: "Milestones", update: "Updates",
};

// The newest refresh run that covered this project, if it failed.
function lastFailedRun(runs: RefreshRun[] | undefined, projectId: string): RefreshRun | undefined {
  const latest = (runs ?? [])
    .filter((r) => r.projectIds.length === 0 || r.projectIds.includes(projectId))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  return latest?.status === "failed" ? latest : undefined;
}

function Focus() {
  useDocumentTitle("Focus");
  const { data, isLoading, error, refetch } = useOverview();
  const runs = useRefreshSettings().data?.runs;
  const [project, setProject] = useState<string | null>(null);
  const [kinds, setKinds] = useState<Set<ItemKind>>(new Set());
  const [stat, setStat] = useState<StatKey | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [limit, setLimit] = useState(40);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // One mutation observer only tracks its latest call, so a batch keeps its own busy flag.
  const [bulkBusy, setBulkBusy] = useState(false);
  const setState = useSetItemState();
  const toast = useToast();

  // When the bulk bar closes while one of its buttons has focus, keep focus in the queue.
  const keepFocus = () => requestAnimationFrame(() => {
    const active = document.activeElement;
    if (active && active !== document.body && document.contains(active)) return;
    (document.querySelector<HTMLElement>("[data-row-focus]") ?? document.getElementById("main"))?.focus();
  });

  // Rows that pass every filter except the stat tiles, so each tile's count matches the
  // list you get when you click it.
  const base = useMemo(() => {
    if (!data) return [];
    return data.items.filter(
      (i) =>
        (showHidden || !i.hidden) &&
        (!project || i.projectId === project) &&
        (!kinds.size || kinds.has(i.kind)),
    );
  }, [data, project, kinds, showHidden]);
  const items = useMemo(() => (stat ? base.filter((i) => matchStat(i, stat)) : base), [base, stat]);

  if (isLoading) return <LoadingState what="your projects" />;
  if (error || !data) {
    return (
      <ErrorState
        title="Couldn't load your projects"
        error={error}
        onRetry={() => void refetch()}
      />
    );
  }

  const hasData = data.projects.some((p) => p.lastRefreshed);
  const hiddenCount = data.items.filter((i) => i.hidden).length;
  const presentKinds = KINDS.filter((k) => kinds.has(k) || data.items.some((i) => i.kind === k));
  const filtered = !!project || kinds.size > 0 || !!stat;
  const total = data.items.filter((i) => showHidden || !i.hidden).length;
  const projectName = project ? data.projects.find((p) => p.id === project)?.name : undefined;
  const clearFilters = () => { setProject(null); setKinds(new Set()); setStat(null); };
  const shown = items.slice(0, limit);
  // Only rows still on screen count as selected, so a filter change can't act on hidden rows.
  const chosen = shown.filter((i) => selected.has(i.key));
  const toggle = (key: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });
  const bulk = (state: UserState, until: string | undefined, done: string) => {
    if (bulkBusy) return;
    const targets = chosen.map((i) => ({ key: i.key, previous: i.override }));
    setBulkBusy(true);
    // Settle every request, so items that did change can still be undone if others fail.
    void Promise.allSettled(targets.map((t) => setState.mutateAsync({ key: t.key, state, until }))).then((results) => {
      setBulkBusy(false);
      const changed = targets.filter((_, n) => results[n].status === "fulfilled");
      const failed = targets.filter((_, n) => results[n].status === "rejected");
      // Drop only what changed; failures and anything selected meanwhile stay selected.
      setSelected((current) => {
        const next = new Set(current);
        for (const t of changed) next.delete(t.key);
        return next;
      });
      keepFocus();
      if (changed.length) {
        toast(`${done} ${plural(changed.length, "item")}`, "ok", {
          label: "Undo",
          run: () => {
            setBulkBusy(true);
            void Promise.allSettled(changed.map((t) =>
              setState.mutateAsync({ key: t.key, state: t.previous?.state ?? null, until: t.previous?.until }),
            )).then((undo) => {
              setBulkBusy(false);
              const stuck = undo.filter((r) => r.status === "rejected").length;
              if (stuck) toast(`Couldn't undo ${plural(stuck, "item")}. Try again from each item.`, "err");
              else toast("Undone");
            });
          },
        });
      }
      if (failed.length) {
        const reason = results.find((r): r is PromiseRejectedResult => r.status === "rejected")?.reason;
        toast(`${plural(failed.length, "item")} didn't change and ${failed.length === 1 ? "is" : "are"} still selected. ${reason instanceof Error ? reason.message : ""}`.trim(), "err");
      }
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Focus: what needs you, first</h1>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6" role="group" aria-label="Filter by status">
        {STATS.map((s) => {
          const n = base.filter((i) => matchStat(i, s.key)).length;
          const Icon = s.icon;
          const on = stat === s.key;
          return (
            <button
              key={s.key}
              type="button"
              aria-pressed={on}
              onClick={() => setStat(on ? null : s.key)}
              className={clsx("stat-tile", on && "active", s.hot && n > 0 && "stat-hot")}
            >
              <div className="flex items-center gap-1.5 text-xs text-muted">
                {on ? <Check aria-hidden="true" className="size-3.5" /> : <Icon aria-hidden="true" className="size-3.5" />}{s.label}
              </div>
              <div className="mt-0.5 text-2xl font-semibold tabular-nums">{n}</div>
            </button>
          );
        })}
      </div>

      <section aria-labelledby="projects-heading">
        <h2 id="projects-heading" className="mb-2 section-title">Projects · by health</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {data.projects.map((p) => (
            <ProjectHealthCard key={p.id} p={p} failed={lastFailedRun(runs, p.id)} selected={project === p.id} onSelect={() => setProject(project === p.id ? null : p.id)} />
          ))}
        </div>
      </section>

      <section aria-labelledby="queue-heading">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 id="queue-heading" className="section-title mr-2">Priority queue</h2>
          <div role="group" aria-label="Filter by kind" className="flex flex-wrap items-center gap-2">
            {presentKinds.map((k) => {
              const on = kinds.has(k);
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  className={clsx("chip-filter", on && "on")}
                  onClick={() => {
                    const next = new Set(kinds);
                    if (on) next.delete(k);
                    else next.add(k);
                    setKinds(next);
                  }}
                >
                  {on && <Check aria-hidden="true" className="size-3" />}{KIND_CHIP[k]}
                </button>
              );
            })}
          </div>
          {filtered && (
            <button type="button" className="chip-filter" onClick={clearFilters}>
              Clear filters
            </button>
          )}
          <label className="ml-auto flex items-center gap-1.5 text-xs text-muted">
            <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
            Show done/snoozed ({hiddenCount})
          </label>
        </div>
        {hasData && items.length > 0 && (
          <details className="mb-2 text-xs text-muted">
            <summary className="cursor-pointer">Keyboard shortcuts</summary>
            <p className="mt-1">These work while an item, or one of its buttons, has keyboard focus:</p>
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              {ROW_SHORTCUTS.map(([keys, what]) => (
                <div key={keys} className="contents">
                  <dt><kbd>{keys}</kbd></dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}
        {chosen.length > 0 && (
          <div role="region" aria-label="Bulk actions" className="seg-card sticky top-0 z-20 mb-2 flex flex-wrap items-center gap-2 rounded-xl p-2 text-sm">
            <span role="status" className="px-1 font-medium">{chosen.length} selected</span>
            <button type="button" className="btn" disabled={bulkBusy} onClick={() => bulk("done", undefined, "Marked done:")}>
              <Check aria-hidden="true" /> Mark done
            </button>
            <button type="button" className="btn" disabled={bulkBusy} onClick={() => bulk("snoozed", addDays(1), "Snoozed for 1 day:")}>
              <Clock aria-hidden="true" /> Snooze 1 day
            </button>
            <button type="button" className="btn" disabled={bulkBusy} onClick={() => bulk("dismissed", undefined, "Dismissed:")}>
              <X aria-hidden="true" /> Dismiss
            </button>
            <button type="button" className="btn" onClick={() => setSelected(new Set(shown.map((i) => i.key)))}>Select all {shown.length}</button>
            <button type="button" className="btn ml-auto" onClick={() => { setSelected(new Set()); keepFocus(); }}>Clear selection</button>
          </div>
        )}
        {hasData && filtered && (
          <p role="status" className="mb-2 text-xs text-muted">
            Showing {items.length} of {total}
            {projectName && <> · project: {projectName}</>}
            {stat && <> · {STATS.find((s) => s.key === stat)?.label}</>}
            {kinds.size > 0 && <> · {[...kinds].map((k) => KIND_CHIP[k]).join(", ")}</>}
          </p>
        )}

        {!hasData ? (
          <EmptyState hasProjects={data.projects.length > 0} />
        ) : items.length === 0 && filtered ? (
          <div className="seg-card flex flex-col items-center gap-3 rounded-xl p-8 text-center text-muted">
            <p>No items match these filters.</p>
            <button type="button" className="btn" onClick={clearFilters}>Clear filters</button>
          </div>
        ) : items.length === 0 ? (
          <div className="seg-card rounded-xl p-8 text-center text-muted">
            Nothing needs you right now.{hiddenCount > 0 && <> {hiddenCount} done or snoozed {hiddenCount === 1 ? "item is" : "items are"} hidden.</>}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <SortableList rows={shown}>
              {(item, controls) => (
                <ItemRow item={item} reorderControls={controls} selected={selected.has(item.key)} onToggleSelect={() => toggle(item.key)} />
              )}
            </SortableList>
            {items.length > limit && (
              <button type="button" className="btn self-center" onClick={() => setLimit(limit + 40)}>
                Show more ({items.length - limit})
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function ProjectHealthCard({ p, failed, selected, onSelect }: { p: ProjectCard; failed?: RefreshRun; selected: boolean; onSelect: () => void }) {
  const refresh = useRefresh();
  const toast = useToast();
  const stale = p.staleDays !== undefined && p.staleDays >= 3;
  return (
    <div className={clsx("seg-card rounded-xl p-4", selected && "ring-2 ring-teal-700")}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <ColorSwatch color={p.color} className="size-2.5" />
            <h3 className="min-w-0">
              <Link to="/project/$id" params={{ id: p.id }} className="font-semibold hover:underline">
                {p.name}
              </Link>
            </h3>
            <HealthLabel h={p.health} />
          </div>
          <div className="mt-0.5 text-xs text-muted">
            {p.refreshing ? <span className="pulse-ring">Refreshing…</span> : updatedLabel(p.lastRefreshed)}
            {stale && !p.refreshing && <span className="ml-2 font-semibold text-amber-800 dark:text-amber-400">Stale</span>}
          </div>
          {failed && !p.refreshing && (
            <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-red-700 dark:text-red-400">
              <AlertTriangle aria-hidden="true" className="size-3.5" />
              <span>Last refresh failed {relTime(failed.finishedAt ?? failed.startedAt)}.</span>
              <Link to="/settings" hash="refresh-runs" className="underline">See the error</Link>
            </div>
          )}
        </div>
        <button
          type="button"
          className="icon-btn"
          title={`Refresh ${p.name}`}
          aria-label={`Refresh ${p.name}`}
          disabled={refresh.isPending || p.refreshing}
          onClick={() =>
            refresh.mutate([p.id], { onSuccess: () => toast(`Refreshing ${p.name}`), onError: (e) => toast(e.message, "err") })
          }
        >
          <RefreshCw aria-hidden="true" className={p.refreshing ? "spin" : ""} />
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
        <button type="button" className="chip-filter ml-auto" aria-pressed={selected} onClick={onSelect}>
          {selected && <Check aria-hidden="true" className="size-3" />}{selected ? "Show all" : "Filter queue"}
        </button>
      </div>
    </div>
  );
}

// Zero counts are left out so the numbers that matter stand out.
function Count({ n, label, hot }: { n: number; label: string; hot?: boolean }) {
  if (!n) return null;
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
      <h3 className="text-lg font-semibold">No intel yet</h3>
      {hasProjects ? (
        <>
          <p className="max-w-md text-sm text-muted">
            Refresh asks Copilot to read your project's mail, chats, meetings and work items, plus any GitHub or Slack sources
            you turn on, and rank what needs you. It runs in the background and can take a few minutes.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={refresh.isPending}
            onClick={() => refresh.mutate(undefined, { onSuccess: () => toast("Refreshing your projects"), onError: (e) => toast(e.message, "err") })}
          >
            <RefreshCw aria-hidden="true" /> Refresh all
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
