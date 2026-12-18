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

export function HealthDot({ h, className }: { h: Health; className?: string }) {
  return <span title={`Health: ${h}`} className={clsx("inline-block size-2.5 rounded-full", `health-${h}`, className)} />;
}

export function ProjectTag({ name, color }: { name: string; color: string }) {
  return (
    <span className="badge" style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}>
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
            {s.url && <ExternalLink className="size-3 shrink-0 opacity-60" />}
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
      {sources.length > max && <span className="src-chip">+{sources.length - max}</span>}
    </div>
  );
}
