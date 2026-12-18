// Project Intel HTTP API: JSON reads over the data dir, triage writes, and prompt dispatch.
import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { sendJson } from "./respond.ts";
import { buildBacklog, buildOverview, buildProjectDetail, findItem } from "./score.ts";
import { DATA_DIR, clearRefresh, markRefresh, nextRefreshRun, readConfig, readProjectNotes, readRefreshRuns, readRefreshSettings, RefreshSettingsError, setItemState, today, validateRefreshSettings, verifyConfiguredPlaybook, writeConfig, writeProjectNotes, writeRefreshRun, writeRefreshSettings } from "./store.ts";
import { backlogDraftPrompt, followUpPrompt, refreshPrompt } from "./prompts.ts";
import type { BacklogRow, ProjectsConfig, RefreshRun, ScoredItem, UserState } from "../shared/types.ts";
import { reorderItem, ReorderError, parseReorderRequest } from "./reorder.ts";
import { DiscoveryError } from "../shared/discovery.ts";
import type { DiscoveryService } from "./discovery.ts";
import { PackageRegistryError, readPackageRegistry, writePackageRegistry } from "./package-registry.ts";

export interface ApiContext {
  dispatch: (message: string, action: { kind: "refresh" | "draft"; projectIds?: string[]; date?: string }) => Promise<string | void>;
  playbook: string;
  discovery?: DiscoveryService;
  sourceRoot?: string;
}

const USER_STATES = new Set<UserState>(["pinned", "snoozed", "done", "dismissed"]);
const refreshReservations = new Set<string>();

async function readBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return (text ? JSON.parse(text) : {}) as T;
}

export async function requestRefresh(ctx: ApiContext, projectIds?: string[], trigger: RefreshRun["trigger"] = "manual"): Promise<string[]> {
  const settings = readRefreshSettings(ctx.playbook);
  const run: RefreshRun = {
    id: randomUUID(), trigger, projectIds: projectIds ?? [], startedAt: new Date().toISOString(),
    status: "running", refreshFile: settings.refreshFile, historyDir: settings.historyDir,
  };
  writeRefreshRun(run);
  try {
    verifyConfiguredPlaybook(settings);
    const ids = await dispatchRefresh(ctx, projectIds, run, settings);
    run.finishedAt = new Date().toISOString();
    writeRefreshRun(run);
    return ids;
  } catch (err) {
    run.status = "failed";
    run.error = (err as Error).message;
    run.finishedAt = new Date().toISOString();
    writeRefreshRun(run);
    throw err;
  }
}

async function dispatchRefresh(ctx: ApiContext, projectIds: string[] | undefined, run: RefreshRun, settings: ReturnType<typeof readRefreshSettings>): Promise<string[]> {
  const active = readConfig().projects.filter((p) => p.active);
  const targets = projectIds?.length ? active.filter((p) => projectIds.includes(p.id)) : active;
  if (!targets.length) throw new Error("No matching active projects to refresh.");
  const refreshing = new Set(buildOverview().projects.filter((p) => p.refreshing).map((p) => p.id));
  const conflicts = targets.filter((p) => refreshing.has(p.id) || refreshReservations.has(p.id)).map((p) => p.name);
  if (conflicts.length) throw new Error(`Already refreshing: ${conflicts.join(", ")}`);

  const ids = targets.map((p) => p.id);
  run.projectIds = ids;
  writeRefreshRun(run);
  for (const id of ids) refreshReservations.add(id);
  const date = today();
  let at: string | undefined;
  try {
    at = markRefresh(ids);
    const result = await ctx.dispatch(refreshPrompt(targets, ctx.playbook, date, settings), { kind: "refresh", projectIds: ids, date });
    run.status = result === undefined ? "dispatched" : "completed";
    if (result !== undefined) clearRefresh(ids, at);
  } catch (err) {
    if (at) clearRefresh(ids, at);
    throw err;
  } finally {
    for (const id of ids) refreshReservations.delete(id);
  }
  return targets.map((p) => p.id);
}

function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  const match = host.match(/^(127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/i);
  return !!match && (match[2] === undefined || Number(match[2]) <= 65535);
}

function isSameOrigin(req: IncomingMessage): boolean {
  const host = req.headers.host;
  const origin = req.headers.origin;
  if (!isLoopbackHost(host) || !origin) return false;
  try {
    const parsed = new URL(origin);
    const expectedOrigin = new URL(`http://${host}`).origin;
    return parsed.protocol === "http:" && parsed.origin === origin && parsed.origin === expectedOrigin;
  } catch {
    return false;
  }
}

export async function handleApi(req: IncomingMessage, res: ServerResponse, ctx: ApiContext): Promise<boolean> {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const p = url.pathname;
  if (!p.startsWith("/api/")) return false;

  if (!isLoopbackHost(req.headers.host)) {
    sendJson(res, 403, { error: "loopback Host required" });
    return true;
  }
  if (req.method !== "GET" && req.method !== "HEAD" && !isSameOrigin(req)) {
    sendJson(res, 403, { error: "same-origin request required" });
    return true;
  }

  try {
    if (req.method === "GET" && p === "/api/overview") return sendJson(res, 200, buildOverview()), true;
    if (req.method === "GET" && p === "/api/backlog") return sendJson(res, 200, buildBacklog()), true;
    if (req.method === "GET" && p === "/api/projects") return sendJson(res, 200, { ...readConfig(), dataDir: DATA_DIR }), true;
    if (req.method === "GET" && p === "/api/package-registry") {
      return sendJson(res, 200, readPackageRegistry(ctx.sourceRoot)), true;
    }
    if (req.method === "PUT" && p === "/api/package-registry") {
      let body: unknown;
      try { body = await readBody<unknown>(req); }
      catch { return sendJson(res, 400, { error: "invalid JSON" }), true; }
      return sendJson(res, 200, writePackageRegistry(ctx.sourceRoot, body)), true;
    }
    if (req.method === "GET" && p === "/api/refresh-settings") {
      const settings = readRefreshSettings(ctx.playbook);
      return sendJson(res, 200, { settings, nextRun: nextRefreshRun(settings), runs: readRefreshRuns(settings.historyDir) }), true;
    }
    if (req.method === "PUT" && p === "/api/refresh-settings") {
      let body: unknown;
      try { body = await readBody<unknown>(req); }
      catch { return sendJson(res, 400, { error: "invalid JSON" }), true; }
      const next = validateRefreshSettings(body);
      const previous = readRefreshSettings(ctx.playbook);
      if ((next.historyDir !== previous.historyDir || next.refreshFile !== previous.refreshFile) &&
          (refreshReservations.size || buildOverview().projects.some((project) => project.refreshing))) {
        return sendJson(res, 409, { error: "Wait for active refreshes to finish before changing paths." }), true;
      }
      const settings = writeRefreshSettings(next);
      return sendJson(res, 200, { settings, nextRun: nextRefreshRun(settings), runs: readRefreshRuns(settings.historyDir) }), true;
    }

    const discoveryMatch = p.match(/^\/api\/discovery(?:\/([0-9a-f-]+)(?:\/(cancel|confirm))?)?$/i);
    if (discoveryMatch) {
      if (!ctx.discovery) return sendJson(res, 503, { error: "Project discovery is unavailable in this runtime." }), true;
      const [, id, action] = discoveryMatch;
      const body = async () => {
        try { return await readBody<unknown>(req); }
        catch { throw new DiscoveryError("Invalid discovery JSON."); }
      };
      if (req.method === "POST" && !id) {
        const input = await body();
        if (!input || typeof input !== "object" || !("requestId" in input) || !("prompt" in input)) throw new DiscoveryError("requestId and prompt are required.");
        return sendJson(res, 202, ctx.discovery.start(input.requestId, input.prompt)), true;
      }
      if (req.method === "GET" && id && !action) return sendJson(res, 200, ctx.discovery.get(id)), true;
      if (req.method === "POST" && id && action === "cancel") return sendJson(res, 200, ctx.discovery.cancel(id)), true;
      if (req.method === "POST" && id && action === "confirm") return sendJson(res, 200, ctx.discovery.confirm(id, await body())), true;
    }

    const notesMatch = p.match(/^\/api\/project\/([^/]+)\/notes$/);
    if (notesMatch && (req.method === "GET" || req.method === "PUT")) {
      let id: string;
      try {
        id = decodeURIComponent(notesMatch[1]);
      } catch {
        return sendJson(res, 400, { error: "invalid project id" }), true;
      }
      if (!readConfig().projects.some((project) => project.id === id)) {
        return sendJson(res, 404, { error: "project not found" }), true;
      }
      if (req.method === "GET") return sendJson(res, 200, { text: readProjectNotes(id) }), true;
      let body: unknown;
      try {
        body = await readBody<unknown>(req);
      } catch {
        return sendJson(res, 400, { error: "invalid JSON" }), true;
      }
      if (!body || typeof body !== "object" || !("text" in body) || typeof body.text !== "string") {
        return sendJson(res, 400, { error: "text must be a string" }), true;
      }
      writeProjectNotes(id, body.text);
      return sendJson(res, 200, { text: body.text }), true;
    }

    const m = p.match(/^\/api\/project\/([^/]+)$/);
    if (req.method === "GET" && m) {
      const detail = buildProjectDetail(decodeURIComponent(m[1]));
      return sendJson(res, detail ? 200 : 404, detail ?? { error: "not found" }), true;
    }

    if (req.method === "PUT" && p === "/api/projects") {
      const body = await readBody<ProjectsConfig>(req);
      if (!Array.isArray(body.projects)) return sendJson(res, 400, { error: "projects[] required" }), true;
      return sendJson(res, 200, writeConfig(body)), true;
    }

    if (req.method === "POST" && p === "/api/item-state") {
      const { key, state, until } = await readBody<{ key: string; state: UserState | null; until?: string }>(req);
      if (!key || (state !== null && !USER_STATES.has(state))) return sendJson(res, 400, { error: "bad key/state" }), true;
      return sendJson(res, 200, { key, override: setItemState(key, state, until) }), true;
    }

    if (req.method === "POST" && p === "/api/item-order") {
      return sendJson(res, 200, reorderItem(parseReorderRequest(await readBody<unknown>(req)))), true;
    }

    if (req.method === "POST" && p === "/api/refresh") {
      const { projectIds } = await readBody<{ projectIds?: string[] }>(req);
      return sendJson(res, 200, { dispatched: true, projectIds: await requestRefresh(ctx, projectIds) }), true;
    }

    if (req.method === "POST" && (p === "/api/follow-up" || p === "/api/backlog-draft")) {
      const { key } = await readBody<{ key: string }>(req);
      const found = key ? findItem(key) : null;
      if (!found) return sendJson(res, 404, { error: "item not found" }), true;
      const output = await ctx.dispatch(p === "/api/follow-up" ? followUpPrompt(found as ScoredItem) : backlogDraftPrompt(found as BacklogRow), { kind: "draft", projectIds: [found.projectId] });
      return sendJson(res, 200, { dispatched: true, output }), true;
    }

    sendJson(res, 404, { error: "unknown endpoint" });
  } catch (err) {
    sendJson(res, err instanceof DiscoveryError ? err.status : err instanceof ReorderError || err instanceof RefreshSettingsError || err instanceof PackageRegistryError ? 400 : 500, { error: (err as Error).message });
  }
  return true;
}
