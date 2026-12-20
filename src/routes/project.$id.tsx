import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft, ExternalLink, RefreshCw } from "lucide-react";
import type { ItemKind, Source } from "../../shared/types.ts";
import { ApiError, useProject, useRefresh } from "../lib/api";
import { formatDate, updatedLabel } from "../lib/format";
import { useDocumentTitle } from "../lib/title";
import { ColorSwatch, HealthLabel, SourceGroups, SourceLinks } from "../components/Badges";
import { ItemRow } from "../components/ItemRow";
import { BacklogCard } from "../components/BacklogCard";
import { ErrorState, LoadingState } from "../components/PageState";
import { useToast } from "../components/Toast";
import { REORDER_HINT, SortableList } from "../components/SortableList";
import { ProjectNotes } from "../components/ProjectNotes";

const NEW_TAB = <span className="sr-only"> (opens in a new tab)</span>;

export const Route = createFileRoute("/project/$id")({ component: ProjectPage });

const GROUPS: { kind: ItemKind; label: string }[] = [
  { kind: "action", label: "Action items" },
  { kind: "risk", label: "Risks & blockers" },
  { kind: "question", label: "Open questions" },
  { kind: "decision", label: "Decisions" },
  { kind: "milestone", label: "Timeline & milestones" },
  { kind: "update", label: "Updates" },
];

function safeLink(url: string | undefined): string | undefined {
  try {
    const parsed = new URL(url ?? "");
    return (parsed.protocol === "https:" || parsed.protocol === "http:") && !parsed.username && !parsed.password ? url : undefined;
  } catch {
    return undefined;
  }
}

function ProjectPage() {
  const { id } = Route.useParams();
  const { data, isLoading, error, refetch } = useProject(id);
  const refresh = useRefresh();
  const toast = useToast();
  const [showHidden, setShowHidden] = useState(false);
  useDocumentTitle(data?.project.name ?? "Project");

  if (isLoading) return <LoadingState what="this project" />;
  if (!data) {
    const missing = error instanceof ApiError && error.status === 404;
    return (
      <div className="flex flex-col gap-3">
        <BackLink />
        {missing
          ? <ErrorState title="Project not found" error={new Error("It may have been removed or renamed in Settings.")} />
          : <ErrorState title="Couldn't load this project" error={error} onRetry={() => void refetch()} />}
      </div>
    );
  }

  const { project, card, snapshot } = data;
  const srcMap = new Map<string, Source>((snapshot?.sources ?? []).map((s) => [s.id, s]));
  const resolve = (ids?: string[]) => (ids ?? []).map((x) => srcMap.get(x)).filter(Boolean) as Source[];
  const hiddenCount = data.items.filter((i) => i.hidden).length;
  const visible = data.items.filter((i) => showHidden || !i.hidden);
  const hasLists = visible.length > 0 || data.backlog.length > 0;

  return (
    <div className="flex flex-col gap-5">
      <BackLink />
      <div className="seg-card rounded-xl p-5">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <ColorSwatch color={card.color} className="size-3" />
              <h1 className="text-xl font-bold">{project.name}</h1>
              <HealthLabel h={card.health} />
            </div>
            <div className="text-xs text-muted">
              {card.refreshing || refresh.isPending ? <span className="pulse-ring">Refreshing…</span> : updatedLabel(card.lastRefreshed)}
              {data.previousDate && <> · compared with {formatDate(data.previousDate)}</>}
              {snapshot?.windowDays && <> · last {snapshot.windowDays} days</>}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={refresh.isPending || card.refreshing}
            onClick={() => refresh.mutate([project.id], { onSuccess: () => toast(`Refreshing ${project.name}`), onError: (e) => toast(e.message, "err") })}
          >
            <RefreshCw aria-hidden="true" className={card.refreshing ? "spin" : ""} /> Refresh
          </button>
        </div>
        {card.healthReason && <p className="mt-3 text-sm font-medium">{card.healthReason}</p>}
        {snapshot?.summary ? <p className="mt-2 whitespace-pre-line text-sm">{snapshot.summary}</p> : !snapshot && <p className="mt-3 text-sm text-muted">No intel yet. Refresh this project to collect it.</p>}
      </div>

      {snapshot && snapshot.changes.length > 0 && (
        <section>
          <h2 className="mb-2 section-title">What changed since the last refresh</h2>
          <ul className="seg-card flex flex-col gap-2 rounded-xl p-4">
            {snapshot.changes.map((c, i) => (
              <li key={i} className="text-sm">
                <div>{c.date && <span className="mr-2 text-xs text-muted">{formatDate(c.date)}</span>}{c.text}</div>
                <div className="mt-1"><SourceLinks sources={resolve(c.sourceIds)} max={3} /></div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(hasLists || hiddenCount > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {hasLists && <p className="text-xs text-muted">{REORDER_HINT}</p>}
          {hiddenCount > 0 && (
            <label className="ml-auto flex items-center gap-1.5 text-xs text-muted">
              <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
              Show done/snoozed ({hiddenCount})
            </label>
          )}
        </div>
      )}

      {GROUPS.map((g) => {
        const list = visible.filter((i) => i.kind === g.kind);
        if (!list.length) return null;
        return (
          <section key={g.kind}>
            <h2 className="mb-2 section-title">{g.label} ({list.length})</h2>
            <SortableList rows={list} hint={false}>
              {(item, controls) => <ItemRow item={item} showProject={false} reorderControls={controls} />}
            </SortableList>
          </section>
        );
      })}

      {data.backlog.length > 0 && (
        <section>
          <h2 className="mb-2 section-title">Backlog candidates ({data.backlog.length})</h2>
            <SortableList rows={data.backlog} hint={false}>
              {(row, controls) => <BacklogCard row={row} showProject={false} reorderControls={controls} />}
            </SortableList>
        </section>
      )}

      {/* Your own notes come after the generated intel, so the intel stays above the fold. */}
      <ProjectNotes key={project.id} id={project.id} />

      {snapshot && (
        <div className="grid gap-4 md:grid-cols-3">
          <section className="seg-card rounded-xl p-4">
            <h2 className="mb-2 section-title">Stakeholders</h2>
            <ul className="flex flex-col gap-1 text-sm">
              {snapshot.stakeholders.map((s) => (
                <li key={s.name}><span className="font-medium">{s.name}</span>{s.role && <span className="text-muted"> — {s.role}</span>}</li>
              ))}
              {!snapshot.stakeholders.length && <li className="text-muted">None recorded</li>}
            </ul>
          </section>
          <section className="seg-card rounded-xl p-4">
            <h2 className="mb-2 section-title">Work items</h2>
            <ul className="flex flex-col gap-1 text-sm">
              {snapshot.workItems.map((w) => (
                <li key={w.id}>
                  {safeLink(w.url) ? <a href={w.url} target="_blank" rel="noreferrer" className="hover:underline">#{w.id} <ExternalLink aria-hidden="true" className="inline size-3" />{NEW_TAB}</a> : <>#{w.id}</>}
                  {w.title && <span> {w.title}</span>}
                  {w.state && <span className="ml-1 badge bg-surface text-muted">{w.state}</span>}
                </li>
              ))}
              {!snapshot.workItems.length && <li className="text-muted">None referenced</li>}
            </ul>
          </section>
          <section className="seg-card rounded-xl p-4">
            <h2 className="mb-2 section-title">Refresh history</h2>
            <ul className="flex flex-col gap-1 text-sm text-muted">
              {data.history.slice(0, 10).map((h) => <li key={h}>{formatDate(h)}</li>)}
            </ul>
          </section>
        </div>
      )}

      {snapshot && snapshot.sources.length > 0 && (
        <section>
          <h2 className="mb-2 section-title">All sources ({snapshot.sources.length})</h2>
          <SourceGroups sources={snapshot.sources} />
        </section>
      )}
      {snapshot && (snapshot.artifacts?.length ?? 0) > 0 && (
        <section>
          <h2 className="mb-2 section-title">Project resources ({snapshot.artifacts!.length})</h2>
          <ul className="seg-card flex flex-col gap-3 rounded-xl p-4">
            {snapshot.artifacts!.filter((artifact) => safeLink(artifact.url) && Array.isArray(artifact.discoveries)).map((artifact) => (
              <li key={artifact.url} className="text-sm">
                <a href={artifact.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                  {artifact.title} <ExternalLink aria-hidden="true" className="inline size-3" />{NEW_TAB}
                </a>
                {artifact.type && <span className="ml-2 text-xs text-muted">{artifact.type}</span>}
                {artifact.discoveries.map((discovery, i) => (
                  <div className="mt-1" key={i}>
                    <span className="text-xs text-muted">Discovered {formatDate(discovery.discoveredAt)} · </span>
                    <SourceLinks sources={[{ ...discovery.source, url: safeLink(discovery.source.url) }]} />
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function BackLink() {
  return (
    <div>
      <Link to="/" className="inline-flex items-center gap-1 text-sm text-muted hover:underline"><ArrowLeft aria-hidden="true" className="size-4" />Back to Focus</Link>
    </div>
  );
}
