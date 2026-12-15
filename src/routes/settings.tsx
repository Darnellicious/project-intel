import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import type { Project, ProjectsConfig, RefreshSettings } from "../../shared/types.ts";
import { useConfig, useRefresh, useRefreshSettings, useSaveConfig, useSaveRefreshSettings } from "../lib/api";
import { useToast } from "../components/Toast";
import { ProjectDiscovery } from "../components/ProjectDiscovery";
import { appendDiscoveredProject } from "../../shared/discovery";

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
          {p.id && <div className="text-[11px] text-muted md:col-span-2">id: {p.id}</div>}
        </div>
      ))}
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

function Field({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className={`flex flex-col gap-1 text-xs text-muted ${wide ? "md:col-span-2" : ""}`}>
      {label}
      {children}
    </label>
  );
}
