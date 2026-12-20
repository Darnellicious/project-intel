import clsx from "clsx";
import { AlertTriangle, CircleDot, CircleHelp, ExternalLink, FileText, Flag, Info, Mail, MessageSquare, MessagesSquare, Hash, Video, ListChecks, ListTodo, Link2, Scale } from "lucide-react";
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
const KIND_ICON: Record<ItemKind, typeof Info> = {
  action: ListTodo,
  decision: Scale,
  risk: AlertTriangle,
  question: CircleHelp,
  milestone: Flag,
  update: Info,
};
export function KindBadge({ kind }: { kind: ItemKind }) {
  const Icon = KIND_ICON[kind];
  return <span className="badge kind-badge"><Icon aria-hidden="true" />{KIND_LABEL[kind]}</span>;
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

const SRC_GROUP: Record<SourceType, string> = {
  email: "Email",
  chat: "Chats",
  channel: "Channels",
  meeting: "Meetings",
  document: "Documents",
  workitem: "Work items",
  issue: "Issues",
  discussion: "Discussions",
  other: "Other",
};

// Every source of a snapshot, grouped by type with a count, each group collapsed so a
// long list doesn't bury the page.
export function SourceGroups({ sources }: { sources: Source[] }) {
  const groups = new Map<SourceType, Source[]>();
  for (const s of sources) {
    const type = SRC_ICON[s.type] ? s.type : "other";
    groups.set(type, [...(groups.get(type) ?? []), s]);
  }
  const ordered = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  return (
    <div className="seg-card flex flex-col divide-y divide-line rounded-xl">
      {ordered.map(([type, list]) => {
        const Icon = SRC_ICON[type];
        return (
          <details key={type} className="p-3" open={ordered.length === 1}>
            <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <Icon aria-hidden="true" className="size-4 text-muted" />
              {SRC_GROUP[type]} <span className="text-muted">({list.length})</span>
            </summary>
            <div className="mt-2"><SourceLinks sources={list} max={list.length} /></div>
          </details>
        );
      })}
    </div>
  );
}
