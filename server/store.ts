// Durable data for Project Intel. Config and triage live under DATA_DIR;
// refresh-owned data and run records use the configurable history directory.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { CronExpressionParser } from "cron-parser";
import { normalizeGithubRepo } from "../shared/sources.ts";
import type { ItemOverride, Priority, Project, ProjectsConfig, RefreshRun, RefreshSettings, Snapshot, StateFile, UserState } from "../shared/types.ts";

export const DATA_DIR =
  path.resolve(process.env.PROJECT_INTEL_DATA ?? path.join(os.homedir(), "Documents", "CopilotAutomations", "project-intel"));

// intel-config.json is the canvas's config. projects.json belongs to the legacy
// Search-ProjectIntel.ps1 script (array of {name, shortName, context, channels}); we
// only read it to seed, never write it.
const PROJECTS_FILE = path.join(DATA_DIR, "intel-config.json");
const LEGACY_PROJECTS_FILE = path.join(DATA_DIR, "projects.json");
export const LEGACY_SCRIPT = path.join(DATA_DIR, "Search-ProjectIntel.ps1");
const STATE_FILE = path.join(DATA_DIR, "state.json");
const REFRESH_SETTINGS_FILE = path.join(DATA_DIR, "refresh-settings.json");
const NOTES_DIR = path.join(DATA_DIR, "notes");

const PALETTE = ["#2563eb", "#7c3aed", "#0d9488", "#db2777", "#ea580c", "#16a34a", "#0891b2", "#ca8a04"];

const SEED: ProjectsConfig = {
  me: { name: "", aliases: [] },
  projects: [],
};

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, data: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", "utf8");
  renameSync(tmp, file);
}

export function ensureDataDir(): void {
  mkdirSync(path.join(readRefreshSettings().historyDir, "snapshots"), { recursive: true });
  mkdirSync(path.join(readRefreshSettings().historyDir, "digests"), { recursive: true });
  if (!existsSync(PROJECTS_FILE)) writeJson(PROJECTS_FILE, seedFromLegacy());
  if (!existsSync(STATE_FILE)) writeJson(STATE_FILE, { items: {}, refresh: null } satisfies StateFile);
}

interface LegacyProject { name?: string; shortName?: string; context?: string; channels?: string[] }

// Prefer the legacy script's project list so ids line up with its -Only names and digest files.
function seedFromLegacy(): ProjectsConfig {
  const legacy = readJson<LegacyProject[] | null>(LEGACY_PROJECTS_FILE, null);
  if (!Array.isArray(legacy) || !legacy.length) return SEED;
  return {
    me: SEED.me,
    projects: legacy.map((l, i) => {
      const id = l.shortName || slugify(l.name ?? `project-${i}`);
      return {
        id,
        name: l.name || id,
        description: l.context,
        keywords: [],
        channels: l.channels ?? [],
        lookbackDays: 14,
        color: PALETTE[i % PALETTE.length],
        active: true,
      };
    }),
  };
}

export function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "project";
}

export function readConfig(): ProjectsConfig {
  const cfg = readJson<ProjectsConfig>(PROJECTS_FILE, SEED);
  cfg.me ??= SEED.me;
  cfg.projects = (cfg.projects ?? []).map((p, i) => normalizeProject(p, i));
  return cfg;
}

function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry === "string" && entry.trim()) seen.add(entry.trim());
  }
  return [...seen];
}

function normalizeProject(p: Partial<Project>, i: number): Project {
  return {
    id: p.id || slugify(p.name ?? `project-${i}`),
    name: p.name ?? p.id ?? `Project ${i + 1}`,
    description: p.description,
    keywords: p.keywords ?? [],
    channels: p.channels ?? [],
    people: p.people ?? [],
    adoHints: p.adoHints,
    slackChannels: cleanList(p.slackChannels),
    githubRepos: [...new Set(cleanList(p.githubRepos).map((repo) => normalizeGithubRepo(repo) ?? repo))],
    githubIssues: p.githubIssues === true,
    githubDiscussions: p.githubDiscussions === true,
    lookbackDays: p.lookbackDays ?? 14,
    color: p.color ?? PALETTE[i % PALETTE.length],
    active: p.active ?? true,
  };
}

export function writeConfig(cfg: ProjectsConfig): ProjectsConfig {
  const seen = new Set<string>();
  const projects = cfg.projects.map((p, i) => {
    const n = normalizeProject(p, i);
    while (seen.has(n.id)) n.id = `${n.id}-x`;
    seen.add(n.id);
    return n;
  });
  const next = { me: cfg.me ?? SEED.me, projects };
  writeJson(PROJECTS_FILE, next);
  return next;
}

export function upsertProject(p: Partial<Project> & { name: string }): Project {
  const cfg = readConfig();
  const id = p.id || slugify(p.name);
  const idx = cfg.projects.findIndex((x) => x.id === id);
  const merged = { ...(idx >= 0 ? cfg.projects[idx] : {}), ...p, id } as Project;
  if (idx >= 0) cfg.projects[idx] = merged;
  else cfg.projects.push({ ...merged, color: merged.color ?? PALETTE[cfg.projects.length % PALETTE.length] });
  return writeConfig(cfg).projects.find((x) => x.id === id)!;
}

function notesPath(projectId: string): string {
  const name = createHash("sha256").update(projectId).digest("hex");
  return path.join(NOTES_DIR, `${name}.md`);
}

export function readProjectNotes(projectId: string): string {
  try {
    return readFileSync(notesPath(projectId), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw err;
  }
}

export function writeProjectNotes(projectId: string, text: string): void {
  mkdirSync(NOTES_DIR, { recursive: true });
  const file = notesPath(projectId);
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, text, { encoding: "utf8", flag: "wx" });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function snapshotPath(projectId: string, date: string): string {
  return path.join(readRefreshSettings().historyDir, "snapshots", projectId, `${date}.json`);
}

export function snapshotDates(projectId: string): string[] {
  const dir = path.join(readRefreshSettings().historyDir, "snapshots", projectId);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .map((f) => f.slice(0, -5))
    .sort()
    .reverse();
}

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export function readSnapshot(projectId: string, date: string): Snapshot | null {
  const raw = readJson<Partial<Snapshot> | null>(snapshotPath(projectId, date), null);
  if (!raw) return null;
  return {
    projectId,
    generatedAt: raw.generatedAt ?? `${date}T00:00:00`,
    windowDays: raw.windowDays,
    summary: raw.summary ?? "",
    health: raw.health ?? "unknown",
    healthReason: raw.healthReason,
    changes: arr(raw.changes),
    items: arr<Snapshot["items"][number]>(raw.items).filter((i) => i && i.id && i.title),
    backlog: arr<Snapshot["backlog"][number]>(raw.backlog).filter((b) => b && b.id && b.title),
    stakeholders: arr(raw.stakeholders),
    sources: arr(raw.sources),
    workItems: arr(raw.workItems),
    artifacts: arr(raw.artifacts),
  };
}

export function latestSnapshots(projectId: string): { latest: Snapshot | null; previous: Snapshot | null; dates: string[] } {
  const dates = snapshotDates(projectId);
  return {
    latest: dates[0] ? readSnapshot(projectId, dates[0]) : null,
    previous: dates[1] ? readSnapshot(projectId, dates[1]) : null,
    dates,
  };
}

export function readState(): StateFile {
  const s = readJson<StateFile>(STATE_FILE, { items: {}, refresh: null });
  s.items ??= {};
  s.refreshes ??= {};
  if (s.refresh) {
    for (const projectId of s.refresh.projectIds) s.refreshes[projectId] ??= s.refresh.at;
    s.refresh = null;
  }
  return s;
}

export function setItemState(key: string, state: UserState | null, until?: string): ItemOverride | null {
  const s = readState();
  if (!state) delete s.items[key];
  else s.items[key] = { state, until, at: new Date().toISOString() };
  writeJson(STATE_FILE, s);
  return s.items[key] ?? null;
}

export function markRefresh(projectIds: string[]): string {
  const s = readState();
  const at = new Date().toISOString();
  for (const projectId of projectIds) s.refreshes![projectId] = at;
  writeJson(STATE_FILE, s);
  return at;
}

export function saveItemOrder(key: string, priority: Priority, family: "items" | "backlog", order: string[]): void {
  const s = readState();
  s.priorities ??= {};
  s.priorities[key] = priority;
  s.order ??= {};
  s.order[family] = order;
  writeJson(STATE_FILE, s);
}

export function clearRefresh(projectIds: string[], at: string): void {
  const s = readState();
  for (const projectId of projectIds) {
    if (s.refreshes?.[projectId] === at) delete s.refreshes[projectId];
  }
  writeJson(STATE_FILE, s);
}

export class RefreshSettingsError extends Error {}

export function readRefreshSettings(defaultPlaybook = ""): RefreshSettings {
  const defaults: RefreshSettings = {
    enabled: false, cron: "0 9 * * 1-5", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    instructions: "", refreshFile: defaultPlaybook, historyDir: DATA_DIR,
  };
  if (!existsSync(REFRESH_SETTINGS_FILE)) return defaults;
  return validateRefreshSettings(JSON.parse(readFileSync(REFRESH_SETTINGS_FILE, "utf8")));
}

export function validateRefreshSettings(value: unknown): RefreshSettings {
  if (!value || typeof value !== "object") throw new RefreshSettingsError("Refresh settings must be an object.");
  const settings = value as Record<string, unknown>;
  if (typeof settings.enabled !== "boolean" ||
      ["cron", "timezone", "instructions", "refreshFile", "historyDir"].some((key) => typeof settings[key] !== "string")) {
    throw new RefreshSettingsError("Refresh settings require enabled, cron, timezone, instructions, refreshFile, and historyDir.");
  }
  const result: RefreshSettings = {
    enabled: settings.enabled, cron: String(settings.cron).trim(), timezone: String(settings.timezone).trim(),
    instructions: String(settings.instructions), refreshFile: String(settings.refreshFile).trim(),
    historyDir: String(settings.historyDir).trim(),
  };
  try {
    if (result.cron.split(/\s+/).length !== 5) throw new Error("Use five cron fields (minute hour day month weekday).");
    if (!result.timezone) throw new Error("Timezone is required.");
    new Intl.DateTimeFormat("en", { timeZone: result.timezone });
    CronExpressionParser.parse(result.cron, { tz: result.timezone }).next();
  } catch (err) {
    throw new RefreshSettingsError(`Invalid cron schedule or timezone: ${(err as Error).message}`);
  }
  if (!path.isAbsolute(result.refreshFile) || !path.isAbsolute(result.historyDir)) {
    throw new RefreshSettingsError("Playbook and history paths must be absolute paths on the server host.");
  }
  return result;
}

export function writeRefreshSettings(value: unknown): RefreshSettings {
  const settings = validateRefreshSettings(value);
  // Read before saving so a missing or unreadable playbook cannot be enabled.
  readFileSync(settings.refreshFile, "utf8");
  mkdirSync(path.join(settings.historyDir, "snapshots"), { recursive: true });
  mkdirSync(path.join(settings.historyDir, "digests"), { recursive: true });
  mkdirSync(path.join(settings.historyDir, "runs"), { recursive: true });
  writeJson(REFRESH_SETTINGS_FILE, settings);
  return settings;
}

export function verifyConfiguredPlaybook(settings: RefreshSettings): void {
  if (existsSync(REFRESH_SETTINGS_FILE)) readFileSync(settings.refreshFile, "utf8");
}

export function nextRefreshRun(settings: RefreshSettings, currentDate = new Date()): string | null {
  return settings.enabled
    ? CronExpressionParser.parse(settings.cron, { tz: settings.timezone, currentDate }).next().toISOString()
    : null;
}

export function writeRefreshRun(run: RefreshRun): void {
  writeJson(path.join(run.historyDir, "runs", `${run.id}.json`), run);
}

export function readRefreshRuns(historyDir: string): RefreshRun[] {
  const dir = path.join(historyDir, "runs");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((file) => /^[\da-f-]+\.json$/i.test(file))
    .map((file) => JSON.parse(readFileSync(path.join(dir, file), "utf8")) as RefreshRun)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 50);
}
