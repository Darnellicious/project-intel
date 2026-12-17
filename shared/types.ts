// Data model shared by the extension server and the canvas client.
// Snapshots are written by the chat agent (see REFRESH.md); keep this in sync with it.

export type Priority = "P0" | "P1" | "P2";
export type ItemKind = "action" | "decision" | "risk" | "question" | "milestone" | "update";
export type ItemStatus = "open" | "in-progress" | "blocked" | "done";
export type Health = "green" | "yellow" | "red" | "unknown";
export type SourceType = "email" | "chat" | "channel" | "meeting" | "document" | "workitem" | "issue" | "discussion" | "other";
export type UserState = "pinned" | "snoozed" | "done" | "dismissed";

export interface Project {
  id: string;
  name: string;
  description?: string;
  keywords: string[];
  channels: string[];
  people?: string[];
  adoHints?: string;
  /** Slack channel names (for example `#launch`) searched like Teams channels. Empty means Slack is not used. */
  slackChannels?: string[];
  /** GitHub repositories as `owner/name`. Used only when githubIssues or githubDiscussions is on. */
  githubRepos?: string[];
  /** Look through GitHub issues in githubRepos. Off by default. */
  githubIssues?: boolean;
  /** Look through GitHub Discussions in githubRepos. Off by default. */
  githubDiscussions?: boolean;
  lookbackDays?: number;
  color?: string;
  active: boolean;
}

export interface ProjectsConfig {
  me: { name: string; aliases: string[] };
  projects: Project[];
}

export interface ProjectNotes {
  text: string;
}

export interface PackageRegistryConfiguration {
  available: boolean;
  file: string | null;
  registry: string | null;
}

export interface RefreshSettings {
  enabled: boolean;
  cron: string;
  timezone: string;
  instructions: string;
  refreshFile: string;
  historyDir: string;
}

export interface RefreshRun {
  id: string;
  trigger: "manual" | "scheduled";
  projectIds: string[];
  startedAt: string;
  finishedAt?: string;
  status: "running" | "dispatched" | "completed" | "failed";
  error?: string;
  refreshFile: string;
  historyDir: string;
}

export interface RefreshConfiguration {
  settings: RefreshSettings;
  nextRun: string | null;
  runs: RefreshRun[];
}

export interface Source {
  id: string;
  type: SourceType;
  title: string;
  url?: string;
  date?: string;
  from?: string;
}

export interface Artifact {
  title: string;
  url: string;
  type?: string;
  discoveries: { source: Source; discoveredAt: string }[];
}

export interface Item {
  id: string;
  kind: ItemKind;
  title: string;
  detail?: string;
  owner?: string;
  ownerIsMe?: boolean;
  due?: string;
  date?: string;
  priority?: Priority;
  severity?: "high" | "medium" | "low";
  status?: ItemStatus;
  sourceIds?: string[];
}

export interface Change {
  text: string;
  date?: string;
  sourceIds?: string[];
  itemId?: string;
}

export interface BacklogCandidate {
  id: string;
  title: string;
  description: string;
  type: "Epic" | "Feature" | "User Story" | "Task" | "Bug";
  parent?: string;
  acceptanceCriteria?: string[];
  requestedBy?: string;
  priority?: Priority;
  existingWorkItemId?: number;
  sourceIds?: string[];
}

export interface WorkItemRef {
  id: number;
  title?: string;
  state?: string;
  url?: string;
}

export interface Snapshot {
  projectId: string;
  generatedAt: string;
  windowDays?: number;
  summary: string;
  health: Health;
  healthReason?: string;
  changes: Change[];
  items: Item[];
  backlog: BacklogCandidate[];
  stakeholders: { name: string; role?: string }[];
  sources: Source[];
  workItems: WorkItemRef[];
  artifacts?: Artifact[];
}

export interface ItemOverride {
  state: UserState;
  until?: string;
  at: string;
}

export interface StateFile {
  items: Record<string, ItemOverride>;
  priorities?: Record<string, Priority>;
  order?: { items?: string[]; backlog?: string[] };
  refreshes?: Record<string, string>;
  /** Read for compatibility with state files written before per-project refresh tracking. */
  refresh?: { projectIds: string[]; at: string } | null;
}

export interface ScoredItem extends Item {
  key: string;
  projectId: string;
  projectName: string;
  projectColor: string;
  score: number;
  reasons: string[];
  isNew: boolean;
  override?: ItemOverride;
  hidden: boolean;
  sources: Source[];
}

export interface ProjectCard {
  id: string;
  name: string;
  color: string;
  description?: string;
  health: Health;
  healthReason?: string;
  summary?: string;
  lastRefreshed?: string;
  staleDays?: number;
  counts: { actions: number; risks: number; decisions: number; overdue: number; backlog: number; changes: number };
  refreshing: boolean;
}

export interface Overview {
  me: ProjectsConfig["me"];
  dataDir: string;
  projects: ProjectCard[];
  items: ScoredItem[];
  stats: { overdue: number; dueThisWeek: number; blocked: number; highRisks: number; newItems: number; mine: number };
  refresh: StateFile["refresh"];
}

export interface ProjectDetail {
  project: Project;
  card: ProjectCard;
  snapshot: Snapshot | null;
  previousDate?: string;
  history: string[];
  items: ScoredItem[];
  backlog: BacklogRow[];
}

export interface BacklogRow extends BacklogCandidate {
  key: string;
  projectId: string;
  projectName: string;
  projectColor: string;
  sources: Source[];
  override?: ItemOverride;
}
