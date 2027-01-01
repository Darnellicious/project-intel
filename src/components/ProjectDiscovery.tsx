import { useEffect, useRef, useState } from "react";
import { setupFields, type Discovery, type SetupDetails } from "../../shared/discovery.ts";
import type { Project } from "../../shared/types.ts";
import { useDiscovery, useDiscoveryActions } from "../lib/api.ts";

const labels = {
  name: "Project name", description: "Description", keywords: "Keywords",
  channels: "Teams channels", people: "Key people", adoHints: "ADO hints", lookbackDays: "Lookback days",
};


// Plain words for each discovery state; the session ID stays behind "Session details".
const DISCOVERY_STATE: Record<Discovery["state"], string> = {
  running: "Copilot is gathering details about your project…",
  ready: "Your draft is ready to review below.",
  failed: "Discovery didn't finish. You can retry it.",
  cancelled: "Discovery was cancelled.",
  saved: "The project is saved.",
};
export function ProjectDiscovery({ onSaved, configSaving, onSavingChange }: {
  onSaved: (project: Project) => void;
  configSaving: boolean;
  onSavingChange: (saving: boolean) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [request, setRequest] = useState<{ requestId: string; prompt: string }>();
  const [edits, setEdits] = useState<Partial<Record<keyof SetupDetails, string>>>({});
  const { start, cancel, confirm } = useDiscoveryActions();
  const discovery = useDiscovery(start.isPending ? undefined : request?.requestId);
  const job = discovery.data;
  const integratedProject = useRef<string>();
  useEffect(() => {
    if (job?.state === "saved" && job.project && integratedProject.current !== job.project.id) {
      integratedProject.current = job.project.id;
      onSaved(job.project);
    }
  }, [job, onSaved]);
  const saveUncertain = confirm.isError && discovery.isError;
  useEffect(() => {
    onSavingChange(confirm.isPending || saveUncertain);
  }, [confirm.isPending, saveUncertain, onSavingChange]);
  const busy = start.isPending || cancel.isPending || confirm.isPending;
  const terminal = job?.state === "failed" || job?.state === "cancelled";
  const canStart = !request || terminal;
  const draft = job?.draft;
  const error = discovery.error ?? (job?.state !== "saved" ? confirm.error : null)
    ?? (job?.state !== "cancelled" ? cancel.error : null) ?? (!job ? start.error : null);

  const confirmDraft = () => {
    if (!job || !draft) return;
    const details = { ...draft.details };
    for (const field of setupFields) {
      const value = edits[field];
      if (value === undefined) continue;
      if (field === "keywords" || field === "channels" || field === "people") {
        details[field] = value.trim() ? value.split(",").map((part) => part.trim()).filter(Boolean) : null;
      } else if (field === "lookbackDays") {
        details[field] = value.trim() ? Number(value) : null;
      } else {
        details[field] = value.trim() || null;
      }
    }
    onSavingChange(true);
    confirm.mutate({ id: job.id, details });
  };

  return (
    <section className="seg-card flex flex-col gap-3 rounded-xl p-4" aria-label="Create project from prompt">
      <h2 className="font-semibold">Create a project from a prompt</h2>
      <p className="text-xs text-muted">
        Describe your project. A separate read-only Copilot CLI session gathers authorized context;
        nothing is saved until you review and confirm. Requires CLI sign-in and source connections.
      </p>
      <label className="flex flex-col gap-1 text-xs text-muted">
        Project setup prompt
        <textarea className="field" rows={3} maxLength={10000} value={prompt} disabled={!canStart || busy}
          onChange={(event) => setPrompt(event.target.value)} />
      </label>
      <div className="flex gap-2">
        {canStart && <button type="button" className="btn btn-primary" disabled={busy || !prompt.trim()}
          onClick={() => {
            const input = { requestId: crypto.randomUUID(), prompt };
            setRequest(input);
            setEdits({});
            cancel.reset();
            confirm.reset();
            start.mutate(input);
          }}>{terminal ? "Retry discovery" : "Create from prompt"}</button>}
        {request && !job && !start.isPending && <button type="button" className="btn" onClick={() => start.mutate(request)}>
          Check / retry start
        </button>}
        {(job?.state === "running" || job?.state === "ready") && <button type="button" className="btn"
          disabled={busy} onClick={() => cancel.mutate(job.id)}>Cancel discovery</button>}
        {job?.state === "saved" && <button type="button" className="btn" onClick={() => {
          setRequest(undefined); setPrompt(""); setEdits({}); start.reset(); cancel.reset(); confirm.reset();
        }}>Set up another project</button>}
      </div>
      <div role="status" aria-live="polite" className="text-xs text-muted">
        {start.isPending ? "Starting a new discovery session..." : job?.progress}
        {job && <div className="font-medium text-fg">{DISCOVERY_STATE[job.state]}</div>}
        {job && (
          <details className="mt-1">
            <summary className="cursor-pointer">Session details</summary>
            <div className="mt-1 break-all">Copilot session ID: {job.sessionId}</div>
          </details>
        )}
      </div>
      {error && <div role="alert" className="text-sm">
        {error.message}
        {saveUncertain && <p>Save outcome is unknown. Check the session before saving other project changes.</p>}
        {discovery.error && <button type="button" className="btn" onClick={() => void discovery.refetch()}>Check session</button>}
      </div>}
      {draft && job?.state === "ready" && <>
        <p className="text-xs text-muted">Review draft (editable). Missing values remain blank.
          If left blank, lists save as empty and lookback defaults to 14 days. Source claims are not independently verified.</p>
        {draft.warnings.map((warning, index) => <p role="note" key={index} className="text-xs">{warning}</p>)}
        <div className="grid gap-3 md:grid-cols-2">
          {setupFields.map((field) => {
            const original = draft.details[field];
            const value = edits[field] ?? (Array.isArray(original) ? original.join(", ") : original === null ? "" : String(original));
            return <div key={field} className="flex flex-col gap-1 text-xs text-muted">
              <label className="flex flex-col gap-1">
                {labels[field]}{Array.isArray(original) || field === "keywords" || field === "channels" || field === "people" ? " (comma-separated)" : ""}
                <input className="field" type={field === "lookbackDays" ? "number" : "text"}
                  min={field === "lookbackDays" ? 1 : undefined} max={field === "lookbackDays" ? 90 : undefined}
                  step={field === "lookbackDays" ? 1 : undefined} value={value}
                  disabled={confirm.isPending} placeholder="Missing / uncertain"
                  onChange={(event) => setEdits((current) => ({ ...current, [field]: event.target.value }))} />
              </label>
              {original === null && <span>Missing / uncertain in discovery</span>}
              {draft.evidence[field].map((source, index) => <span key={index}>
                Source: {source.url ? <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a> : source.title}
              </span>)}
            </div>;
          })}
        </div>
        <button type="button" className="btn btn-primary self-start" disabled={busy || configSaving || !(edits.name ?? draft.details.name)?.trim()}
          onClick={confirmDraft}>Confirm and save project</button>
      </>}
    </section>
  );
}
