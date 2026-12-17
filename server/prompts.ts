// Chat prompts the canvas dispatches into the session. The agent does the M365/ADO/GitHub/Slack work.
import path from "node:path";
import { githubScope, slackChannels } from "../shared/sources.ts";
import type { BacklogRow, Project, RefreshSettings, ScoredItem } from "../shared/types.ts";
import { DATA_DIR, latestSnapshots, readRefreshSettings, snapshotPath, today } from "./store.ts";

function githubLine(p: Project): string {
  const scope = githubScope(p);
  if (!scope) return "";
  const kinds = [scope.issues ? "issues" : "", scope.discussions ? "discussions" : ""].filter(Boolean).join(" and ");
  return `  - GitHub ${kinds}: ${scope.repos.join(", ")}`;
}

function slackLine(p: Project): string {
  const channels = slackChannels(p);
  return channels.length ? `  - Slack channels: ${channels.join(", ")}` : "";
}

export function refreshPrompt(projects: Project[], playbook: string, date = today(), settings: RefreshSettings = readRefreshSettings(playbook)): string {
  const lines = projects.map((p) => {
    const { dates } = latestSnapshots(p.id);
    const prev = dates[0];
    return [
      `- **${p.name}** (id \`${p.id}\`)`,
      `  - keywords: ${p.keywords.join(", ") || "(none)"}; channels: ${p.channels.join(", ") || "(none)"}; people: ${(p.people ?? []).join(", ") || "(none)"}; lookback: ${p.lookbackDays ?? 14}d`,
      p.adoHints ? `  - ADO hints: ${p.adoHints}` : "",
      githubLine(p),
      slackLine(p),
      `  - write: \`${snapshotPath(p.id, date)}\``,
      prev ? `  - previous snapshot: \`${snapshotPath(p.id, prev)}\`` : `  - previous snapshot: none (first run)`,
    ]
      .filter(Boolean)
      .join("\n");
  });
  return [
    `Project Intel: refresh intel for ${projects.length === 1 ? projects[0].name : `${projects.length} projects`}.`,
    ``,
    `Read and follow the playbook at \`${settings.refreshFile}\` (data dir \`${DATA_DIR}\`).`,
    `Read project configuration and user state only from \`${DATA_DIR}\`. Store snapshots in \`${path.join(settings.historyDir, "snapshots")}\` and digests in \`${path.join(settings.historyDir, "digests")}\`, overriding the playbook's default output locations. The server owns run records in \`${path.join(settings.historyDir, "runs")}\`; do not modify them.`,
    settings.instructions ? `Additional refresh instructions (do not override read-only rules or publication validation):\n${settings.instructions}` : "",
    `Projects:`,
    ``,
    ...lines,
    ``,
    `Reconcile previous items against their linked Teams threads, PRs, and ADO work items beyond the discovery lookback, using the configured me.name and me.aliases. Preserve IDs and user state, cite status transitions, and report unavailable or ambiguous evidence as described in the playbook.`,
    projects.some((p) => githubScope(p) || slackChannels(p).length)
      ? `Also reconcile items linked to GitHub issues, GitHub discussions, and Slack threads for projects that configure those sources. Use only read tools for them.`
      : "",
    `Read-only: do not send messages or modify external systems or state.json. Keep chat output brief.`,
  ].join("\n");
}

function srcList(sources: { title: string; url?: string }[]): string {
  return sources.map((s) => `  - ${s.title}${s.url ? ` — ${s.url}` : ""}`).join("\n") || "  - (none recorded)";
}

export function followUpPrompt(item: ScoredItem): string {
  return [
    `Project Intel: help me follow up on this **${item.kind}** from **${item.projectName}**.`,
    ``,
    `- Title: ${item.title}`,
    item.detail ? `- Detail: ${item.detail}` : "",
    item.owner ? `- Owner: ${item.owner}` : "",
    item.due ? `- Due: ${item.due}` : "",
    item.status ? `- Status: ${item.status}` : "",
    `- Sources:`,
    srcList(item.sources),
    ``,
    `Use the available authorized read tools that match the sources (WorkIQ for Microsoft 365, GitHub for issues and discussions, Slack for Slack threads) to check the latest on this thread; the workiq skill is optional. If source tools are unavailable, report that explicitly rather than claiming current evidence. Then draft a concise follow-up message (and suggest who to send it to and via which channel). Load the drafting-voice skill if available. Present the draft inline for me to review — do not send anything.`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

export function backlogDraftPrompt(row: BacklogRow): string {
  return [
    `Project Intel: prepare an Azure DevOps **${row.type}** from this backlog candidate (${row.projectName}).`,
    ``,
    `- Title: ${row.title}`,
    `- Description: ${row.description}`,
    row.parent ? `- Parent/theme: ${row.parent}` : "",
    row.requestedBy ? `- Requested by: ${row.requestedBy}` : "",
    row.existingWorkItemId ? `- Possibly existing work item: ${row.existingWorkItemId}` : "",
    row.acceptanceCriteria?.length ? `- Acceptance criteria:\n${row.acceptanceCriteria.map((a) => `  - ${a}`).join("\n")}` : "",
    `- Sources:`,
    srcList(row.sources),
    ``,
    `Search ADO for duplicates first (search_workitem). Then show me the full draft (title, description, acceptance criteria, area/iteration, parent link). **Do not create or modify anything until I explicitly confirm.**`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

export function playbookPath(extDir: string): string {
  return path.join(extDir, "REFRESH.md");
}
