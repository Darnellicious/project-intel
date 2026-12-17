import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import type { Project, ProjectsConfig, RefreshSettings } from "../../shared/types.ts";
import { useConfig, usePackageRegistry, useRefresh, useRefreshSettings, useSaveConfig, useSavePackageRegistry, useSaveRefreshSettings } from "../lib/api";
import { useToast } from "../components/Toast";
import { ProjectDiscovery } from "../components/ProjectDiscovery";
import { appendDiscoveredProject } from "../../shared/discovery";
import { normalizeGithubRepo } from "../../shared/sources";

export const Route = createFileRoute("/settings")({ component: Settings });

const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `project-${Date.now()}`;

function Settings() {
  const { data } = useConfig();
  const save = useSaveConfig();
  const toast = useToast();
  const [cfg, setCfg] = useState<ProjectsConfig | null>(null);
  const [discoverySaving, setDiscoverySaving] = useState(false);

  useEffect(() => {
    if (data && !cfg) setCfg({ me: data.me, projects: data.projects });
  }, [data, cfg]);

  if (!cfg || !data) return <div className="p-8 text-muted">Loading…</div>;

  const update = (i: number, patch: Partial<Project>) =>
    setCfg({ ...cfg, projects: cfg.projects.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  return (
    <div className="flex flex-col gap-4">
      <RefreshAutomationSettings />
      <PackageRegistrySettings />
      <div className="flex items-center gap-2">
        <div className="section-title">Tracked projects</div>
        <span className="text-xs text-muted">{data.dataDir}\intel-config.json</span>
        <div className="ml-auto flex gap-2">
          <button
            type="button"
            className="btn"
            onClick={() =>
              setCfg({ ...cfg, projects: [...cfg.projects, { id: "", name: "", keywords: [], channels: [], active: true, lookbackDays: 14 }] })
            }
          >
            <Plus /> Add project
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={save.isPending || discoverySaving}
            onClick={() => {
              const projects = cfg.projects.filter((p) => p.name.trim()).map((p) => ({ ...p, id: p.id || slug(p.name) }));
              save.mutate({ ...cfg, projects }, { onSuccess: (c) => { setCfg(c); toast("Saved"); }, onError: (e) => toast(e.message, "err") });
            }}
          >
            <Save /> Save
          </button>
        </div>
      </div>

      <ProjectDiscovery configSaving={save.isPending} onSavingChange={setDiscoverySaving} onSaved={(project) => {
        setCfg((current) => current ? appendDiscoveredProject(current, project) : current);
        toast("Project saved");
      }} />

      <div className="seg-card grid gap-3 rounded-xl p-4 md:grid-cols-2">
        <Field label="Your name (used to detect items you own)">
          <input className="field" value={cfg.me.name} onChange={(e) => setCfg({ ...cfg, me: { ...cfg.me, name: e.target.value } })} />
        </Field>
        <Field label="Aliases (comma-separated)">
          <CommaSeparatedInput value={cfg.me.aliases} onCommit={(aliases) => setCfg((current) => current ? { ...current, me: { ...current.me, aliases } } : current)} />
        </Field>
      </div>

      {cfg.projects.map((p, i) => (
        <div key={i} className="seg-card grid gap-3 rounded-xl p-4 md:grid-cols-2">
          <div className="flex items-center gap-2 md:col-span-2">
            <input type="color" value={p.color || "#0f766e"} onChange={(e) => update(i, { color: e.target.value })} className="size-7 rounded" title="Color" />
            <input className="field font-semibold" placeholder="Project name" value={p.name} onChange={(e) => update(i, { name: e.target.value })} />
            <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted">
              <input type="checkbox" checked={p.active} onChange={(e) => update(i, { active: e.target.checked })} /> Active
            </label>
            <button type="button" className="icon-btn" title="Remove" onClick={() => setCfg({ ...cfg, projects: cfg.projects.filter((_, j) => j !== i) })}>
              <Trash2 />
            </button>
          </div>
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
          <Field label="Lookback days">
            <input className="field" type="number" min={1} max={90} value={p.lookbackDays ?? 14} onChange={(e) => update(i, { lookbackDays: Number(e.target.value) || 14 })} />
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
            {githubWarning(p) && <span className="text-amber-600">{githubWarning(p)}</span>}
          </div>
          {p.id && <div className="text-[11px] text-muted md:col-span-2">id: {p.id}</div>}
        </div>
      ))}
    </div>
  );
}

function PackageRegistrySettings() {
  const { data, error } = usePackageRegistry();
  const save = useSavePackageRegistry();
  const toast = useToast();
  const [provider, setProvider] = useState<"npm" | "azure-artifacts" | null>(null);
  const [feed, setFeed] = useState("");

  if (error) return <div className="seg-card rounded-xl p-4 text-red-500">Package registry: {error.message}</div>;
  if (!data) return <div className="text-muted">Loading package registry...</div>;
  if (!data.available) return (
    <div className="seg-card rounded-xl p-4">
      <div className="section-title">Package registry (optional)</div>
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
        <div className="section-title">Package registry (optional)</div>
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
      <p className="text-xs text-muted md:col-span-2">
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
    </div>
  );
}

function RefreshAutomationSettings() {
  const { data, error } = useRefreshSettings();
  const save = useSaveRefreshSettings();
  const refresh = useRefresh();
  const toast = useToast();
  const [settings, setSettings] = useState<RefreshSettings | null>(null);
  useEffect(() => {
    if (data && !settings) setSettings(data.settings);
  }, [data, settings]);

  if (error) return <div className="seg-card rounded-xl p-4 text-red-500">Refresh settings: {error.message}</div>;
  if (!settings || !data) return <div className="text-muted">Loading refresh settings...</div>;
  const update = (patch: Partial<RefreshSettings>) => setSettings({ ...settings, ...patch });

  return (
    <div className="seg-card grid gap-3 rounded-xl p-4 md:grid-cols-2">
      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        <div className="section-title">Refresh automation</div>
        <div className="ml-auto flex gap-2">
          <button type="button" className="btn" disabled={refresh.isPending} onClick={() => refresh.mutate(undefined, {
            onSuccess: () => toast("Refresh dispatched using saved settings"),
            onError: (e) => toast(e.message, "err"),
          })}>Run now</button>
          <button type="button" className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate(settings, {
            onSuccess: (result) => { setSettings(result.settings); toast("Refresh settings saved"); },
            onError: (e) => toast(e.message, "err"),
          })}><Save /> Save refresh settings</button>
        </div>
      </div>
      <p className="text-xs text-muted md:col-span-2">
        Project Intel schedules Copilot refreshes only while its server or extension is running.
        This does not create a Copilot desktop automation or import its history. Run now uses saved settings.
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
      <div className="flex flex-col gap-2 md:col-span-2">
        <div className="section-title">Recent refresh runs</div>
        <p className="text-xs text-muted">
          Dispatched means sent to the host conversation, not verified completion. Completed means the standalone agent validated its snapshots.
          A running record can remain after a server interruption; inspect the owning session before retrying.
        </p>
        {!data.runs.length && <div className="text-xs text-muted">No runs in this history directory.</div>}
        {data.runs.map((run) => (
          <div key={run.id} className="rounded border border-line p-2 text-xs">
            <div>{new Date(run.startedAt).toLocaleString()} · {run.trigger} · <strong>{run.status}</strong> · {run.projectIds.join(", ") || "All active projects"}</div>
            {run.finishedAt && <div className="text-muted">Finished: {new Date(run.finishedAt).toLocaleString()}</div>}
            {run.error && <div className="whitespace-pre-wrap text-red-500">{run.error}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

function CommaSeparatedInput({ value, onCommit }: { value: string[]; onCommit: (values: string[]) => void }) {
  const [text, setText] = useState(value.join(", "));

  useEffect(() => setText(value.join(", ")), [value]);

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
