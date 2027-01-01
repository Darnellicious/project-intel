import { createFileRoute, useBlocker } from "@tanstack/react-router";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { Plus, Save, Trash2, X } from "lucide-react";
import type { Project, ProjectsConfig, RefreshSettings } from "../../shared/types.ts";
import { useConfig, usePackageRegistry, useRefresh, useRefreshSettings, useSaveConfig, useSavePackageRegistry, useSaveRefreshSettings } from "../lib/api";
import { useToast } from "../components/Toast";
import { ErrorState, LoadingState } from "../components/PageState";
import { useDocumentTitle } from "../lib/title";
import { formatDate } from "../lib/format";
import { previewSchedule, timezoneNames } from "../lib/schedule";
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
        <TokenInput label="Aliases" value={cfg.me.aliases} onCommit={(aliases) => setCfg((current) => current ? { ...current, me: { ...current.me, aliases } } : current)} />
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
          <TokenInput label="Keywords" value={p.keywords} onCommit={(keywords) => update(i, { keywords })} />
          <TokenInput label="Teams channels" value={p.channels} onCommit={(channels) => update(i, { channels })} />
          <TokenInput label="Key people" value={p.people ?? []} onCommit={(people) => update(i, { people })} />
          <Field label="Lookback days (1 to 90)">
            <LookbackInput value={p.lookbackDays ?? 14} onCommit={(lookbackDays) => update(i, { lookbackDays })} />
          </Field>
          <Field label="ADO hints (org/project/area path/tags/query)" wide>
            <input className="field" value={p.adoHints ?? ""} onChange={(e) => update(i, { adoHints: e.target.value })} />
          </Field>
          <TokenInput label="Slack channels (optional, needs a Slack connection)" value={p.slackChannels ?? []}
            onCommit={(slackChannels) => update(i, { slackChannels })} />
          <TokenInput
            label="GitHub repositories (owner/name, optional)"
            value={p.githubRepos ?? []}
            onCommit={(githubRepos) => update(i, {
              // A URL and an owner/name for the same repository become one entry.
              githubRepos: [...new Set(githubRepos.map((repo) => normalizeGithubRepo(repo) ?? repo))],
            })}
          />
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
  usePendingDraft(provider !== null);

  if (error) return <ErrorState title="Couldn't load the package registry setting" error={error} onRetry={() => void refetch()} />;
  if (!data) return <LoadingState what="package registry" rows={1} />;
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
      <p className="text-xs text-muted md:col-span-2">
        Signing npm in to the feed is a separate step, run from a terminal. The
        {" "}<a className="underline" href="https://github.com/darnellicious/project-intel/blob/main/docs/USER-GUIDE.md#configure-a-package-registry-source-checkout-only" target="_blank" rel="noreferrer">
          package registry setup guide<span className="sr-only"> (opens in a new tab)</span>
        </a>{" "}
        has the commands for Windows and Linux. Keep credentials in your user-level npm configuration, never here.
      </p>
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
  // Unsaved refresh settings count toward the page's leave warning too.
  usePendingDraft(!!settings && !!data && JSON.stringify(settings) !== JSON.stringify(data.settings));
  const zones = useMemo(() => timezoneNames(), []);

  if (error) return <ErrorState title="Couldn't load refresh settings" error={error} onRetry={() => void refetch()} />;
  if (!settings || !data) return <LoadingState what="refresh settings" rows={1} />;
  const preview = previewSchedule(settings.cron, settings.timezone);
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
          <button type="button" className="btn btn-primary" disabled={save.isPending || !preview.ok} onClick={() => save.mutate(settings, {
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
      <Field label="Schedule (cron: minute hour day month weekday)">
        <input className="field" value={settings.cron} onChange={(e) => update({ cron: e.target.value })} placeholder="0 9 * * 1-5"
          aria-invalid={!preview.ok || undefined} aria-describedby="schedule-preview" />
      </Field>
      <Field label="Timezone">
        <input className="field" list="timezone-names" value={settings.timezone} onChange={(e) => update({ timezone: e.target.value })}
          placeholder="Start typing, e.g. America/New_York" aria-invalid={!preview.ok || undefined} aria-describedby="schedule-preview" />
        <datalist id="timezone-names">
          {zones.map((z) => <option key={z} value={z} />)}
        </datalist>
      </Field>
      <div id="schedule-preview" role="status" className="text-xs md:col-span-2">
        {preview.ok
          ? <span className="text-muted">This schedule runs next on {preview.runs.map((r) => formatDate(r, new Date(), settings.timezone.trim())).join(", then ")}.</span>
          : <span className="text-red-700 dark:text-red-400">{preview.error}</span>}
      </div>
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
        {data.settings.enabled
          ? <>With the saved settings, the next refresh is {data.nextRun ? formatDate(data.nextRun) : "not scheduled"}.</>
          : <>Scheduled refreshes are off in the saved settings.</>}
        {" "}Missed runs are not replayed.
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
            <div>{formatDate(run.startedAt)} · {run.trigger} · <strong>{run.status}</strong> · {run.projectIds.join(", ") || "All active projects"}</div>
            {run.finishedAt && <div className="text-muted">Finished: {formatDate(run.finishedAt)}</div>}
            {run.error && <div className="whitespace-pre-wrap text-red-700 dark:text-red-400">{run.error}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

// A list field shown as removable chips. Type and press Enter or a comma to add;
// pasting "a, b, c" adds all three; Backspace in the empty box removes the last chip.
function TokenInput({ label, value, onCommit, wide }: {
  label: string;
  value: string[];
  onCommit: (values: string[]) => void;
  wide?: boolean;
}) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const labelId = useId();
  const hintId = useId();
  usePendingDraft(text.trim() !== "");

  const add = (raw: string) => {
    const extra = [...new Set(list(raw))].filter((v) => !value.includes(v));
    if (extra.length) onCommit([...value, ...extra]);
  };
  const remove = (v: string) => {
    onCommit(value.filter((x) => x !== v));
    input.current?.focus();
  };

  return (
    <div className={`flex flex-col gap-1 text-xs text-muted ${wide ? "md:col-span-2" : ""}`}>
      <span id={labelId}>{label}</span>
      <div className="field token-field" onClick={(e) => { if (e.target === e.currentTarget) input.current?.focus(); }}>
        {value.length > 0 && (
          <ul className="contents" aria-labelledby={labelId}>
            {value.map((v) => (
              <li key={v} className="token">
                {v}
                <button type="button" aria-label={`Remove ${v}`} onClick={() => remove(v)}>
                  <X aria-hidden="true" className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <input
          ref={input}
          aria-labelledby={labelId}
          aria-describedby={hintId}
          value={text}
          onChange={(e) => {
            const next = e.target.value;
            if (next.includes(",")) {
              const parts = next.split(",");
              add(parts.slice(0, -1).join(","));
              setText(parts.at(-1) ?? "");
            } else {
              setText(next);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(text);
              setText("");
            } else if (e.key === "Backspace" && !text && value.length) {
              onCommit(value.slice(0, -1));
            }
          }}
          onBlur={() => {
            if (text.trim()) add(text);
            setText("");
          }}
        />
      </div>
      <span id={hintId} className="sr-only">Press Enter or type a comma to add. Backspace removes the last one.</span>
    </div>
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
