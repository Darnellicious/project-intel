import type { Project, ProjectsConfig } from "./types.ts";

export const setupFields = ["name", "description", "keywords", "channels", "people", "adoHints", "lookbackDays"] as const;
export type SetupField = typeof setupFields[number];
export interface SetupDetails {
  name: string | null;
  description: string | null;
  keywords: string[] | null;
  channels: string[] | null;
  people: string[] | null;
  adoHints: string | null;
  lookbackDays: number | null;
}
export interface SetupDraft {
  details: SetupDetails;
  evidence: Record<SetupField, { title: string; url?: string }[]>;
  warnings: string[];
}
export interface Discovery {
  id: string;
  sessionId: string;
  prompt: string;
  state: "running" | "ready" | "failed" | "cancelled" | "saved";
  progress: string;
  draft?: SetupDraft;
  project?: Project;
}

export function appendDiscoveredProject(config: ProjectsConfig, project: Project): ProjectsConfig {
  return config.projects.some((entry) => entry.id === project.id)
    ? config : { ...config, projects: [...config.projects, project] };
}

export class DiscoveryError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new DiscoveryError("Expected a setup object.");
  return value as Record<string, unknown>;
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 10_000;
}

export function parseSetupDetails(value: unknown): SetupDetails {
  const details = object(value);
  if (Object.keys(details).some((key) => !setupFields.some((field) => field === key))) {
    throw new DiscoveryError("Unexpected setup field.");
  }
  const nullableText = (field: SetupField): string | null => {
    const entry = details[field];
    if (entry === null || text(entry)) return entry;
    throw new DiscoveryError(`${field} must be null or nonempty text.`);
  };
  const nullableList = (field: SetupField): string[] | null => {
    const entry = details[field];
    if (entry === null || (Array.isArray(entry) && entry.length <= 100 && entry.every(text))) return entry;
    throw new DiscoveryError(`${field} must be null or a list of nonempty strings.`);
  };
  const lookback = details.lookbackDays;
  if (lookback !== null && (typeof lookback !== "number" || !Number.isInteger(lookback) || lookback < 1 || lookback > 90)) {
    throw new DiscoveryError("Lookback must be null or a whole number from 1 to 90.");
  }
  return {
    name: nullableText("name"), description: nullableText("description"),
    keywords: nullableList("keywords"), channels: nullableList("channels"), people: nullableList("people"),
    adoHints: nullableText("adoHints"), lookbackDays: lookback,
  };
}

export function parseSetupDraft(value: unknown): SetupDraft {
  const draft = object(value);
  const details = parseSetupDetails(draft.details);
  const inputEvidence = object(draft.evidence);
  const evidence: SetupDraft["evidence"] = {
    name: [], description: [], keywords: [], channels: [], people: [], adoHints: [], lookbackDays: [],
  };
  for (const field of setupFields) {
    const sources = inputEvidence[field];
    if (!Array.isArray(sources) || sources.length > 100) throw new DiscoveryError(`Missing evidence list for ${field}.`);
    for (const source of sources) {
      const citation = object(source);
      if (!text(citation.title)) throw new DiscoveryError(`Invalid evidence title for ${field}.`);
      if (citation.url !== undefined) {
        if (typeof citation.url !== "string" || !/^https?:\/\//i.test(citation.url) || !URL.canParse(citation.url)) {
          throw new DiscoveryError(`Invalid evidence URL for ${field}.`);
        }
      }
      evidence[field].push({ title: citation.title, ...(typeof citation.url === "string" ? { url: citation.url } : {}) });
    }
    const entry = details[field];
    if (entry !== null && !sources.length) {
      throw new DiscoveryError(`Populated field ${field} requires provenance.`);
    }
  }
  if (!Array.isArray(draft.warnings) || draft.warnings.length > 100 || !draft.warnings.every(text)) {
    throw new DiscoveryError("warnings must be a list of nonempty strings.");
  }
  return { details, evidence, warnings: draft.warnings };
}
