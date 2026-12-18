import clsx from "clsx";
import { CircleDot, ExternalLink, FileText, Mail, MessageSquare, MessagesSquare, Hash, Video, ListChecks, Link2 } from "lucide-react";
import type { Health, ItemKind, Priority, Source, SourceType } from "../../shared/types.ts";

export function PriorityBadge({ p }: { p?: Priority }) {
  if (!p) return <span className="badge bg-surface text-muted">—</span>;
  return <span className={clsx("badge font-semibold", p === "P0" && "pri-p0", p === "P1" && "pri-p1", p === "P2" && "pri-p2")}>{p}</span>;
}

const KIND_LABEL: Record<ItemKind, string> = {
  action: "Action",
  decision: "Decision",
  risk: "Risk",
  question: "Question",
  milestone: "Milestone",
  update: "Update",
};
export function KindBadge({ kind }: { kind: ItemKind }) {
  return <span className={`badge kind-${kind}`}>{KIND_LABEL[kind]}</span>;
}

// Health is spelled out in words, so it never depends on telling red from green.
export const HEALTH_LABEL: Record<Health, string> = {
  red: "At risk",
  yellow: "Needs attention",
  green: "On track",
  unknown: "Not assessed",
};

export function HealthDot({ h, className }: { h: Health; className?: string }) {
  return <span aria-hidden="true" className={clsx("inline-block size-2.5 shrink-0 rounded-full", `health-${h}`, className)} />;
}

export function HealthLabel({ h }: { h: Health }) {
  return (
    <span className="badge badge-neutral">
      <HealthDot h={h} className="size-2" />
      <span><span className="sr-only">Health: </span>{HEALTH_LABEL[h]}</span>
    </span>
  );
}

// The project's colour is a swatch only; the name keeps the normal text colour so any
// colour a user picks stays readable.
export function ColorSwatch({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden="true" className={clsx("inline-block size-2 shrink-0 rounded-full", className)} style={{ background: color }} />;
}

export function ProjectTag({ name, color }: { name: string; color: string }) {
  return (
    <span className="badge badge-neutral text-fg">
      <ColorSwatch color={color} />
      {name}
    </span>
  );
}

const SRC_ICON: Record<SourceType, typeof Mail> = {
  email: Mail,
  chat: MessageSquare,
  channel: Hash,
  meeting: Video,
  document: FileText,
  workitem: ListChecks,
  issue: CircleDot,
  discussion: MessagesSquare,
  other: Link2,
};

export function SourceLinks({ sources, max = 4 }: { sources: Source[]; max?: number }) {
  if (!sources.length) return null;
  const shown = sources.slice(0, max);
  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map((s) => {
        const Icon = SRC_ICON[s.type] ?? Link2;
        const body = (
          <>
            <Icon className="size-3 shrink-0" />
            <span className="truncate max-w-56">{s.title}</span>
            {s.url && <><ExternalLink aria-hidden="true" className="size-3 shrink-0 opacity-60" /><span className="sr-only"> (opens in a new tab)</span></>}
          </>
        );
        return s.url ? (
          <a key={s.id} href={s.url} target="_blank" rel="noreferrer" className="src-chip" title={s.title}>
            {body}
          </a>
        ) : (
          <span key={s.id} className="src-chip" title={s.title}>
            {body}
          </span>
        );
      })}
      {sources.length > max && <span className="src-chip">+{sources.length - max} more</span>}
    </div>
  );
}
