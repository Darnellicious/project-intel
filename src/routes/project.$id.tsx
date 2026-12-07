import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, RefreshCw } from "lucide-react";
import type { ItemKind, Source } from "../../shared/types.ts";
import { useProject, useRefresh } from "../lib/api";
import { relTime } from "../lib/format";
import { HealthDot, SourceLinks } from "../components/Badges";
import { ItemRow } from "../components/ItemRow";
import { BacklogCard } from "../components/BacklogCard";
import { useToast } from "../components/Toast";
import { SortableList } from "../components/SortableList";
import { ProjectNotes } from "../components/ProjectNotes";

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
  const { data, isLoading } = useProject(id);
  const refresh = useRefresh();
  const toast = useToast();

  if (isLoading) return <div className="p-8 text-muted">Loading…</div>;
  if (!data) return <div className="p-8 text-red-600">Project not found.</div>;

  const { project, card, snapshot } = data;
  const srcMap = new Map<string, Source>((snapshot?.sources ?? []).map((s) => [s.id, s]));
  const resolve = (ids?: string[]) => (ids ?? []).map((x) => srcMap.get(x)).filter(Boolean) as Source[];
  const visible = data.items.filter((i) => !i.hidden);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link to="/" className="inline-flex items-center gap-1 text-sm text-muted hover:underline"><ArrowLeft className="size-4" />Focus</Link>
      </div>
      <div className="seg-card rounded-xl p-5">
        <div className="flex flex-wrap items-start gap-3">
          <HealthDot h={card.health} className="mt-2" />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold" style={{ color: card.color }}>{project.name}</h1>
            <div className="text-xs text-muted">
              {card.refreshing || refresh.isPending ? <span className="pulse-ring">Refreshing…</span> : `Updated ${relTime(card.lastRefreshed)}`}
              {data.previousDate && <> · compared with {data.previousDate}</>}
              {snapshot?.windowDays && <> · last {snapshot.windowDays} days</>}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={refresh.isPending || card.refreshing}
            onClick={() => refresh.mutate([project.id], { onSuccess: () => toast("Refresh requested"), onError: (e) => toast(e.message, "err") })}
          >
            <RefreshCw className={card.refreshing ? "spin" : ""} /> Refresh
          </button>
        </div>
        {card.healthReason && <p className="mt-3 text-sm font-medium">{card.healthReason}</p>}
        {snapshot?.summary ? <p className="mt-2 whitespace-pre-line text-sm">{snapshot.summary}</p> : !snapshot && <p className="mt-3 text-sm text-muted">No snapshot yet — hit Refresh.</p>}
      </div>

      <ProjectNotes key={project.id} id={project.id} />

      {snapshot && snapshot.changes.length > 0 && (
        <section>
          <div className="mb-2 section-title">What changed since last run</div>
          <ul className="seg-card flex flex-col gap-2 rounded-xl p-4">
            {snapshot.changes.map((c, i) => (
              <li key={i} className="text-sm">
                <div>{c.date && <span className="mr-2 text-xs text-muted">{c.date}</span>}{c.text}</div>
                <div className="mt-1"><SourceLinks sources={resolve(c.sourceIds)} max={3} /></div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {GROUPS.map((g) => {
        const list = visible.filter((i) => i.kind === g.kind);
        if (!list.length) return null;
        return (
          <section key={g.kind}>
            <div className="mb-2 section-title">{g.label} ({list.length})</div>
            <SortableList rows={list}>
              {(item, controls) => <ItemRow item={item} showProject={false} reorderControls={controls} />}
            </SortableList>
          </section>
        );
      })}

      {snapshot && snapshot.backlog.length > 0 && (
        <section>
          <div className="mb-2 section-title">Backlog candidates ({snapshot.backlog.length})</div>
            <SortableList rows={data.backlog}>
              {(row, controls) => <BacklogCard row={row} showProject={false} reorderControls={controls} />}
            </SortableList>
        </section>
      )}

      {snapshot && (
        <div className="grid gap-4 md:grid-cols-3">
          <section className="seg-card rounded-xl p-4">
            <div className="mb-2 section-title">Stakeholders</div>
            <ul className="flex flex-col gap-1 text-sm">
              {snapshot.stakeholders.map((s) => (
                <li key={s.name}><span className="font-medium">{s.name}</span>{s.role && <span className="text-muted"> — {s.role}</span>}</li>
              ))}
              {!snapshot.stakeholders.length && <li className="text-muted">None recorded</li>}
            </ul>
          </section>
          <section className="seg-card rounded-xl p-4">
            <div className="mb-2 section-title">ADO work items</div>
            <ul className="flex flex-col gap-1 text-sm">
              {snapshot.workItems.map((w) => (
                <li key={w.id}>
                  {w.url ? <a href={w.url} target="_blank" rel="noreferrer" className="hover:underline">#{w.id} <ExternalLink className="inline size-3" /></a> : <>#{w.id}</>}
                  {w.title && <span> {w.title}</span>}
                  {w.state && <span className="ml-1 badge bg-surface text-muted">{w.state}</span>}
                </li>
              ))}
              {!snapshot.workItems.length && <li className="text-muted">None referenced</li>}
            </ul>
          </section>
          <section className="seg-card rounded-xl p-4">
            <div className="mb-2 section-title">Run history</div>
            <ul className="flex flex-col gap-1 text-sm text-muted">
              {data.history.slice(0, 10).map((h) => <li key={h}>{h}</li>)}
            </ul>
          </section>
        </div>
      )}

      {snapshot && snapshot.sources.length > 0 && (
        <section>
          <div className="mb-2 section-title">All sources ({snapshot.sources.length})</div>
          <div className="seg-card rounded-xl p-4"><SourceLinks sources={snapshot.sources} max={200} /></div>
        </section>
      )}
      {snapshot && (snapshot.artifacts?.length ?? 0) > 0 && (
        <section>
          <div className="mb-2 section-title">Project resources ({snapshot.artifacts!.length})</div>
          <ul className="seg-card flex flex-col gap-3 rounded-xl p-4">
            {snapshot.artifacts!.filter((artifact) => safeLink(artifact.url) && Array.isArray(artifact.discoveries)).map((artifact) => (
              <li key={artifact.url} className="text-sm">
                <a href={artifact.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                  {artifact.title} <ExternalLink className="inline size-3" />
                </a>
                {artifact.type && <span className="ml-2 text-xs text-muted">{artifact.type}</span>}
                {artifact.discoveries.map((discovery, i) => (
                  <div className="mt-1" key={i}>
                    <span className="text-xs text-muted">Discovered {discovery.discoveredAt} · </span>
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
