// Project Intel HTTP API: JSON reads over the data dir, triage writes, and prompt dispatch.
import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "./respond.ts";
import { buildBacklog, buildOverview, buildProjectDetail, findItem } from "./score.ts";
import { DATA_DIR, markRefresh, readConfig, setItemState, writeConfig } from "./store.ts";
import { backlogDraftPrompt, followUpPrompt, refreshPrompt } from "./prompts.ts";
import type { BacklogRow, ProjectsConfig, ScoredItem, UserState } from "../shared/types.ts";
import { reorderItem, ReorderError, parseReorderRequest } from "./reorder.ts";

export interface ApiContext {
  dispatch: (message: string) => Promise<void>;
  playbook: string;
}

const USER_STATES = new Set<UserState>(["pinned", "snoozed", "done", "dismissed"]);

async function readBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return (text ? JSON.parse(text) : {}) as T;
}

export async function requestRefresh(ctx: ApiContext, projectIds?: string[]): Promise<string[]> {
  const active = readConfig().projects.filter((p) => p.active);
  const targets = projectIds?.length ? active.filter((p) => projectIds.includes(p.id)) : active;
  if (!targets.length) throw new Error("No matching active projects to refresh.");
  markRefresh(targets.map((p) => p.id));
  await ctx.dispatch(refreshPrompt(targets, ctx.playbook));
  return targets.map((p) => p.id);
}

export async function handleApi(req: IncomingMessage, res: ServerResponse, ctx: ApiContext): Promise<boolean> {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const p = url.pathname;
  if (!p.startsWith("/api/")) return false;

  try {
    if (req.method === "GET" && p === "/api/overview") return sendJson(res, 200, buildOverview()), true;
    if (req.method === "GET" && p === "/api/backlog") return sendJson(res, 200, buildBacklog()), true;
    if (req.method === "GET" && p === "/api/projects") return sendJson(res, 200, { ...readConfig(), dataDir: DATA_DIR }), true;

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
      await ctx.dispatch(p === "/api/follow-up" ? followUpPrompt(found as ScoredItem) : backlogDraftPrompt(found as BacklogRow));
      return sendJson(res, 200, { dispatched: true }), true;
    }

    sendJson(res, 404, { error: "unknown endpoint" });
  } catch (err) {
    sendJson(res, err instanceof ReorderError ? 400 : 500, { error: (err as Error).message });
  }
  return true;
}
