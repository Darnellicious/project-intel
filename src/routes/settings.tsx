import { createFileRoute, useBlocker } from "@tanstack/react-router";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import type { Project, ProjectsConfig, RefreshSettings } from "../../shared/types.ts";
import { useConfig, usePackageRegistry, useRefresh, useRefreshSettings, useSaveConfig, useSavePackageRegistry, useSaveRefreshSettings } from "../lib/api";
import { useToast } from "../components/Toast";
import { ErrorState, LoadingState } from "../components/PageState";
import { useDocumentTitle } from "../lib/title";
import { ProjectDiscovery } from "../components/ProjectDiscovery";
import { appendDiscoveredProject } from "../../shared/discovery";
import { normalizeGithubRepo } from "../../shared/sources";

export const Route = createFileRoute("/settings")({ component: Settings });

// Inputs that keep a draft until blur report it here, so the unsaved-changes warning
// also covers text typed into a field that hasn't been left yet.
const PendingDrafts = createContext<(id: string, pending: boolean) => void>(() => {});

function usePendingDraft(pending: boolean) {
  const id = useId();
  const report = useContext(PendingDrafts);
  const latest = useRef(report);
  useEffect(() => { latest.current = report; });
  useEffect(() => { latest.current(id, pending); }, [id, pending]);
  useEffect(() => () => latest.current(id, false), [id]);
}

const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `project-${Date.now()}`;

function Settings() {
  useDocumentTitle("Settings");
  const { data, error, refetch } = useConfig();
  const save = useSaveConfig();
  const toast = useToast();
  const [cfg, setCfg] = useState<ProjectsConfig | null>(null);
  // The last configuration the server confirmed, to tell when there are unsaved edits.
  const [saved, setSaved] = useState<ProjectsConfig | null>(null);
  const [discoverySaving, setDiscoverySaving] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [drafts, setDrafts] = useState<ReadonlySet<string>>(new Set());
  const reportDraft = useCallback((id: string, pending: boolean) => {
    setDrafts((current) => {
      if (current.has(id) === pending) return current;
      const next = new Set(current);
      if (pending) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  useEffect(() => {
    if (data && !cfg) {
      const loaded = { me: data.me, projects: data.projects };
      setCfg(loaded);
      setSaved(loaded);
    }
  }, [data, cfg]);

  const dirty = drafts.size > 0 || (!!cfg && !!saved && JSON.stringify(cfg) !== JSON.stringify(saved));
  useBlocker({
    disabled: !dirty,
    enableBeforeUnload: dirty,
    shouldBlockFn: () => !window.confirm("You have unsaved project settings. Leave without saving?"),
  });

  if (error && !data) return <ErrorState title="Couldn't load your settings" error={error} onRetry={() => void refetch()} />;
  if (!cfg || !data) return <LoadingState what="settings" />;

  const update = (i: number, patch: Partial<Project>) =>
    setCfg({ ...cfg, projects: cfg.projects.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const unnamed = cfg.projects.filter((p) => !p.name.trim()).length;
  const sep = data.dataDir.includes("\\") && !data.dataDir.includes("/") ? "\\" : "/";
  const saveProjects = () => {
    if (unnamed) {
      setShowErrors(true);
      toast(`Give ${unnamed === 1 ? "the new project" : `all ${unnamed} new projects`} a name, or remove ${unnamed === 1 ? "it" : "them"}, before saving.`, "err");
      return;
    }
    const projects = cfg.projects.map((p) => ({ ...p, id: p.id || slug(p.name) }));
    save.mutate({ ...cfg, projects }, {
      onSuccess: (c) => { setCfg(c); setSaved(c); setShowErrors(false); toast("Projects saved"); },
      onError: (e) => toast(e.message, "err"),
    });
  };

  return (
    <PendingDrafts.Provider value={reportDraft}>
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-semibold">Settings</h1>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="section-title">You and your projects</h2>
        <span className="text-xs text-muted break-all">Saved in {data.dataDir}{sep}intel-config.json</span>
        {dirty && <span role="status" className="text-xs font-semibold text-amber-800 dark:text-amber-400">Unsaved changes</span>}
        <div className="ml-auto flex gap-2">
          <button
            type="button"
            className="btn"
            onClick={() =>
              setCfg({ ...cfg, projects: [...cfg.projects, { id: "", name: "", keywords: [], channels: [], active: true, lookbackDays: 14 }] })
            }
          >
            <Plus aria-hidden="true" /> Add project
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={save.isPending || discoverySaving}
            onClick={saveProjects}
          >
            <Save aria-hidden="true" /> Save projects
          </button>
        </div>
      </div>

      <div className="seg-card grid gap-3 rounded-xl p-4 md:grid-cols-2">
        <Field label="Your name (used to detect items you own)">
          <input className="field" value={cfg.me.name} onChange={(e) => setCfg({ ...cfg, me: { ...cfg.me, name: e.target.value } })} />
        </Field>
        <Field label="Aliases (comma-separated)">
          <CommaSeparatedInput value={cfg.me.aliases} onCommit={(aliases) => setCfg((current) => current ? { ...current, me: { ...current.me, aliases } } : current)} />
        </Field>
      </div>

      {cfg.projects.map((p, i) => {
        const nameMissing = showErrors && !p.name.trim();
        const label = p.name.trim() || "new project";
        return (
        <div key={i} className="seg-card grid gap-3 rounded-xl p-4 md:grid-cols-2">
          <div className="flex items-center gap-2 md:col-span-2">
            <input type="color" value={p.color || "#0f766e"} onChange={(e) => update(i, { color: e.target.value })} className="size-7 rounded"
              title="Project colour" aria-label={`Colour for ${label}`} />
            <input className="field font-semibold" placeholder="Project name" aria-label="Project name" value={p.name}
              aria-invalid={nameMissing || undefined} aria-describedby={nameMissing ? `name-error-${i}` : undefined}
              onChange={(e) => update(i, { name: e.target.value })} />
            <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted">
              <input type="checkbox" checked={p.active} onChange={(e) => update(i, { active: e.target.checked })} /> Active
            </label>
            <button type="button" className="icon-btn" title={`Remove ${label}`} aria-label={`Remove ${label}`}
              onClick={() => {
                const removed = p;
                setCfg({ ...cfg, projects: cfg.projects.filter((_, j) => j !== i) });
                toast(`Removed ${label}. Save projects to make it permanent.`, "ok", {
                  label: "Undo",
                  run: () => setCfg((current) => current && {
                    ...current,
                    projects: [...current.projects.slice(0, i), removed, ...current.projects.slice(i)],
                  }),
                });
              }}>
              <Trash2 aria-hidden="true" />
            </button>
          </div>
          {nameMissing && <p id={`name-error-${i}`} className="text-xs text-red-700 dark:text-red-400 md:col-span-2">Name required.</p>}
          <Field label="Description" wide>
            <textarea className="field" rows={2} value={p.description ?? ""} onChange={(e) => update(i, { description: e.target.value })} />
          </Field>
          <Field label="Keywords (comma-separated)">
            <CommaSeparatedInput value={p.keywords} onCommit={(keywords) => update(i, { keywords })} />
          </Field>
          <Field label="Teams channels (comma-separated)">
            <CommaSeparatedInput value={p.channels} onCommit={(channels) => update(i, { channels })} />
          </Field>
          <Field label="Key people (comma-separated)">
            <CommaSeparatedInput value={p.people ?? []} onCommit={(people) => update(i, { people })} />
          </Field>
          <Field label="Lookback days (1 to 90)">
            <LookbackInput value={p.lookbackDays ?? 14} onCommit={(lookbackDays) => update(i, { lookbackDays })} />
          </Field>
          <Field label="ADO hints (org/project/area path/tags/query)" wide>
            <input className="field" value={p.adoHints ?? ""} onChange={(e) => update(i, { adoHints: e.target.value })} />
          </Field>
          <Field label="Slack channels (comma-separated; optional, needs a Slack connection)">
            <CommaSeparatedInput value={p.slackChannels ?? []} onCommit={(slackChannels) => update(i, { slackChannels })} />
          </Field>
          <Field label="GitHub repositories (owner/name, comma-separated; optional)">
            <CommaSeparatedInput
              value={p.githubRepos ?? []}
              onCommit={(githubRepos) => update(i, { githubRepos: githubRepos.map((repo) => normalizeGithubRepo(repo) ?? repo) })}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-4 text-xs text-muted md:col-span-2">
            <span>Look through GitHub:</span>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={p.githubIssues === true} onChange={(e) => update(i, { githubIssues: e.target.checked })} /> Issues
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={p.githubDiscussions === true} onChange={(e) => update(i, { githubDiscussions: e.target.checked })} /> Discussions
            </label>
            {githubWarning(p) && <span className="text-amber-800 dark:text-amber-400">{githubWarning(p)}</span>}
          </div>
          {p.id && <div className="text-xs text-muted md:col-span-2">ID: {p.id}</div>}
        </div>
        );
      })}

      <ProjectDiscovery configSaving={save.isPending} onSavingChange={setDiscoverySaving} onSaved={(project) => {
        // Discovery saves on the server itself, so it counts as saved here too.
        setCfg((current) => current ? appendDiscoveredProject(current, project) : current);
        setSaved((current) => current ? appendDiscoveredProject(current, project) : current);
        toast("Project saved");
      }} />

      <RefreshAutomationSettings />
      <PackageRegistrySettings />
    </div>
    </PendingDrafts.Provider>
  );
}

// Keeps what you type, then clamps to 1 to 90 when you leave the field.
function LookbackInput({ value, onCommit }: { value: number; onCommit: (days: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  usePendingDraft(text !== String(value));
  return (
    <input
      className="field"
      type="number"
      inputMode="numeric"
      min={1}
      max={90}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const n = Math.round(Number(text));
        const days = Number.isFinite(n) && text.trim() !== "" ? Math.min(90, Math.max(1, n)) : value;
        setText(String(days));
        if (days !== value) onCommit(days);
      }}
    />
  );
}

function PackageRegistrySettings() {
  const { data, error, refetch } = usePackageRegistry();
  const save = useSavePackageRegistry();
  const toast = useToast();
  const [provider, setProvider] = useState<"npm" | "azure-artifacts" | null>(null);
  const [feed, setFeed] = useState("");

  if (error) return <ErrorState title="Couldn't load the package registry setting" error={error} onRetry={() => void refetch()} />;
  if (!data) return <LoadingState what="package registry" />;
  if (!data.available) return (
    <div className="seg-card rounded-xl p-4">
      <h2 className="section-title">Package registry (optional)</h2>
      <p className="mt-2 text-xs text-muted">
        Available only when running from a Project Intel source checkout. Prebuilt plugins do not install npm dependencies.
      </p>
    </div>
  );
  const selected = provider ?? (data.registry === null ? "" : data.registry === "https://registry.npmjs.org/" ? "npm" : "azure-artifacts");
  const feedUrl = provider === null ? (selected === "azure-artifacts" ? data.registry ?? "" : "") : feed;
  return (
    <div className="seg-card grid gap-3 rounded-xl p-4 md:grid-cols-2">
      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        <h2 className="section-title">Package registry (optional)</h2>
        <button type="button" className="btn btn-primary ml-auto" disabled={save.isPending || !selected || (selected === "azure-artifacts" && !feedUrl.trim())}
          onClick={() => save.mutate(selected === "npm" ? "https://registry.npmjs.org/" : feedUrl, {
            onSuccess: () => { setProvider(null); toast("Source checkout package registry saved"); },
            onError: (e) => toast(e.message, "err"),
          })}><Save /> Save package registry</button>
      </div>
      <p className="text-xs text-muted md:col-span-2">
        npm remains the package manager. Azure Artifacts can proxy public npm packages when your feed has npmjs.com configured as an upstream source.
        Saving changes only this source checkout's .npmrc for future npm commands; it does not install packages or change global npm settings.
        Scoped registry settings are preserved and may route scoped packages separately.
      </p>
      <Field label="Package source">
        <select className="field" disabled={save.isPending} value={selected} onChange={(e) => {
          if (selected === "azure-artifacts") setFeed(feedUrl);
          setProvider(e.target.value === "npm" ? "npm" : "azure-artifacts");
        }}>
          {data.registry === null && <option value="" disabled>Other registry configured: select a replacement</option>}
          <option value="npm">Public npm (default)</option>
          <option value="azure-artifacts">Azure DevOps Artifacts</option>
        </select>
      </Field>
      {selected === "azure-artifacts" && <Field label="Azure Artifacts npm registry URL">
        <input className="field" type="url" disabled={save.isPending} value={feedUrl}
          placeholder="https://pkgs.dev.azure.com/org/project/_packaging/feed/npm/registry/"
          onChange={(e) => { setProvider("azure-artifacts"); setFeed(e.target.value); }} />
      </Field>}
      <p className="text-xs text-muted break-all md:col-span-2">Configuration file: {data.file}</p>
      <details className="text-xs text-muted md:col-span-2">
        <summary className="cursor-pointer font-medium text-fg">Azure Artifacts setup details</summary>
        <p className="mt-2">
        Use the registry URL from Azure Artifacts' Connect to feed instructions. The plugin bundles Microsoft's
        {" "}<code>artifacts-npm-credprovider</code> and a target-specific runtime (Windows x64 or glibc Linux x64/ARM64).
        Windows setup:
        {" "}<code>skills\ado-auth-readiness\scripts\Setup-AzureArtifactsNpm.ps1</code>.
        Run it explicitly with -ProjectRoot, or add -CheckOnly for an offline bundle check.
        Linux setup: <code>node skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs --project-root &lt;checkout&gt;</code>
        {" "}(add --check-only for a bundle check). Use the matching bundle; Linux requires MSAL libraries and a working keyring
        to avoid unencrypted token caches. Alpine/musl requires Microsoft's separate portable provider and .NET 8.
        No provider download or global installation is needed. Credentials stay in user-level npm configuration; do not enter them here or commit them.
        {" "}<a className="underline" href="https://learn.microsoft.com/en-us/azure/devops/artifacts/npm/npmrc?view=azure-devops" target="_blank" rel="noreferrer">Authentication setup</a>.
        This setting does not configure Copilot CLI or MCP authentication.
        </p>
      </details>
    </div>
  );
}

function RefreshAutomationSettings() {
  const { data, error, refetch } = useRefreshSettings();
  const save = useSaveRefreshSettings();
  const refresh = useRefresh();
  const toast = useToast();
  const [settings, setSettings] = useState<RefreshSettings | null>(null);
  useEffect(() => {
    if (data && !settings) setSettings(data.settings);
  }, [data, settings]);

  if (error) return <ErrorState title="Couldn't load refresh settings" error={error} onRetry={() => void refetch()} />;
  if (!settings || !data) return <LoadingState what="refresh settings" />;
  const update = (patch: Partial<RefreshSettings>) => setSettings({ ...settings, ...patch });

  return (
    <div className="seg-card grid gap-3 rounded-xl p-4 md:grid-cols-2">
      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        <h2 className="section-title">Refresh automation</h2>
        <div className="ml-auto flex gap-2">
          <button type="button" className="btn" disabled={refresh.isPending} onClick={() => refresh.mutate(undefined, {
            onSuccess: () => toast("Refreshing with your saved settings"),
            onError: (e) => toast(e.message, "err"),
          })}>Refresh now</button>
          <button type="button" className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate(settings, {
            onSuccess: (result) => { setSettings(result.settings); toast("Refresh settings saved"); },
            onError: (e) => toast(e.message, "err"),
          })}><Save /> Save refresh settings</button>
        </div>
      </div>
      <p className="text-xs text-muted md:col-span-2">
        Project Intel schedules Copilot refreshes only while its server or extension is running.
        This does not create a Copilot desktop automation or import its history. Refresh now uses saved settings.
      </p>
      <label className="flex items-center gap-2 text-xs text-muted md:col-span-2">
        <input type="checkbox" checked={settings.enabled} onChange={(e) => update({ enabled: e.target.checked })} />
        Enable scheduled refreshes
      </label>
      <Field label="Cron schedule (minute hour day month weekday)">
        <input className="field" value={settings.cron} onChange={(e) => update({ cron: e.target.value })} placeholder="0 9 * * 1-5" />
      </Field>
      <Field label="Timezone (IANA name)">
        <input className="field" value={settings.timezone} onChange={(e) => update({ timezone: e.target.value })} placeholder="America/New_York" />
      </Field>
      <Field label="Refresh playbook file (absolute server-host path)" wide>
        <input className="field" value={settings.refreshFile} onChange={(e) => update({ refreshFile: e.target.value })} />
      </Field>
      <Field label="History directory (absolute server-host path)" wide>
        <input className="field" value={settings.historyDir} onChange={(e) => update({ historyDir: e.target.value })} />
      </Field>
      <p className="text-xs text-muted md:col-span-2">
        Stores snapshots/, digests/, and runs/. Changing this path switches the history being read; existing files are not moved.
        Project configuration, notes, and triage remain in the original data directory.
      </p>
      <Field label="Additional automation instructions" wide>
        <textarea className="field" rows={5} value={settings.instructions} onChange={(e) => update({ instructions: e.target.value })} />
      </Field>
      <div className="text-xs text-muted md:col-span-2">
        Next scheduled run: {data.nextRun ? new Date(data.nextRun).toLocaleString() : "Disabled"} (saved schedule).
        Missed runs are not replayed.
      </div>
      <div id="refresh-runs" className="flex flex-col gap-2 md:col-span-2">
        <h3 className="section-title">Recent refreshes</h3>
        <p className="text-xs text-muted">
          Dispatched means sent to the host conversation, not verified completion. Completed means the standalone agent validated its snapshots.
          A running record can remain after a server interruption; inspect the owning session before retrying.
        </p>
        {!data.runs.length && <div className="text-xs text-muted">No runs in this history directory.</div>}
        {data.runs.map((run) => (
          <div key={run.id} className="rounded border border-line p-2 text-xs">
            <div>{new Date(run.startedAt).toLocaleString()} · {run.trigger} · <strong>{run.status}</strong> · {run.projectIds.join(", ") || "All active projects"}</div>
            {run.finishedAt && <div className="text-muted">Finished: {new Date(run.finishedAt).toLocaleString()}</div>}
            {run.error && <div className="whitespace-pre-wrap text-red-700 dark:text-red-400">{run.error}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

function CommaSeparatedInput({ value, onCommit }: { value: string[]; onCommit: (values: string[]) => void }) {
  // Sync on the joined text, not the array: callers pass a fresh [] fallback on each
  // render, and resetting on identity would erase what the user is typing.
  const joined = value.join(", ");
  const [text, setText] = useState(joined);

  useEffect(() => setText(joined), [joined]);
  usePendingDraft(list(text).join(", ") !== joined);

  return (
    <input
      className="field"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const values = list(text);
        setText(values.join(", "));
        onCommit(values);
      }}
    />
  );
}

function githubWarning(p: Project): string | null {
  const repos = p.githubRepos ?? [];
  const invalid = repos.filter((repo) => normalizeGithubRepo(repo) === null);
  if (invalid.length) return `Not a GitHub repository (use owner/name): ${invalid.join(", ")}`;
  if ((p.githubIssues || p.githubDiscussions) && !repos.length) return "Add at least one repository to look through.";
  if (repos.length && !p.githubIssues && !p.githubDiscussions) return "Tick Issues or Discussions to use these repositories.";
  return null;
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className={`flex flex-col gap-1 text-xs text-muted ${wide ? "md:col-span-2" : ""}`}>
      {label}
      {children}
    </label>
  );
}
