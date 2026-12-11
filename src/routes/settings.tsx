import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import type { Project, ProjectsConfig } from "../../shared/types.ts";
import { useConfig, useSaveConfig } from "../lib/api";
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
