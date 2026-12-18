import path from "node:path";
import { fileURLToPath } from "node:url";
import { joinSession, createCanvas, CanvasError } from "@microsoft/copilot-sdk/extension";
import { startServer, stopInstance, type Instance, type ServerContext } from "./server.ts";
import { requestRefresh } from "./api.ts";
import { buildBacklog, buildOverview, buildProjectDetail } from "./score.ts";
import { DATA_DIR, ensureDataDir, setItemState, upsertProject } from "./store.ts";
import { playbookPath } from "./prompts.ts";
import { setSession, log } from "./log.ts";
import type { UserState } from "../shared/types.ts";
import { reorderItem, parseReorderRequest } from "./reorder.ts";
import { startRefreshScheduler } from "./scheduler.ts";
import { createDiscoveryRunner, createDiscoveryService } from "./discovery.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, "dist");

ensureDataDir();
const discovery = createDiscoveryService(createDiscoveryRunner(__dirname));

const serverCtx = (): ServerContext => ({
  sourceRoot: __dirname,
  distDir: DIST_DIR,
  playbook: playbookPath(__dirname),
  dispatch: (message: string) => session.send(message),
  discovery,
});

const instances = new Map<string, Instance>();

const session = await joinSession({
  canvases: [
    createCanvas({
      id: "project-intel",
      displayName: "Project Intel",
      description:
        "Prioritized dashboard of your projects and discussions (M365 + ADO): urgent actions, risks, decisions, what changed, and ADO backlog candidates.",
      inputSchema: {
        type: "object",
        properties: { projectId: { type: "string", description: "Optional project id to focus on open." } },
        additionalProperties: false,
      },
      actions: [
        {
          name: "refresh",
          description: "Dispatch an agent refresh (WorkIQ + ADO read-only) for all active projects or the given project ids.",
          inputSchema: {
            type: "object",
            properties: { projectIds: { type: "array", items: { type: "string" } } },
            additionalProperties: false,
          },
          handler: async (ctx) => {
            const ids = (ctx.input as { projectIds?: string[] } | undefined)?.projectIds;
            return { dispatched: true, projectIds: await requestRefresh(serverCtx(), ids) };
          },
        },
        {
          name: "get_focus",
          description: "Return the top prioritized open items across projects, plus project health and stats.",
          inputSchema: {
            type: "object",
            properties: { limit: { type: "number", minimum: 1, maximum: 100 } },
            additionalProperties: false,
          },
          handler: async (ctx) => {
            const limit = (ctx.input as { limit?: number } | undefined)?.limit ?? 15;
            const o = buildOverview();
            return {
              dataDir: o.dataDir,
              stats: o.stats,
              projects: o.projects.map(({ id, name, health, healthReason, lastRefreshed, staleDays, counts }) => ({
                id, name, health, healthReason, lastRefreshed, staleDays, counts,
              })),
              items: o.items
                .filter((i) => !i.hidden)
                .slice(0, limit)
                .map(({ key, projectName, kind, title, owner, due, priority, status, score, reasons, sources }) => ({
                  key, projectName, kind, title, owner, due, priority, status, score, reasons,
                  sources: sources.map((s) => s.url ?? s.title),
                })),
            };
          },
        },
        {
          name: "get_project",
          description: "Return the latest snapshot and scored items for one project.",
          inputSchema: {
            type: "object",
            properties: { projectId: { type: "string" } },
            required: ["projectId"],
            additionalProperties: false,
          },
          handler: async (ctx) => {
            const id = (ctx.input as { projectId: string }).projectId;
            const d = buildProjectDetail(id);
            if (!d) throw new CanvasError("not_found", `Unknown project '${id}'.`);
            return d;
          },
        },
        {
          name: "get_backlog",
          description: "Return Azure DevOps backlog candidates across projects, P0 first.",
          handler: async () => buildBacklog(),
        },
        {
          name: "set_item_state",
          description: "Pin, snooze (until ISO date), mark done, dismiss, or clear (state=null) an item by key.",
          inputSchema: {
            type: "object",
            properties: {
              key: { type: "string" },
              state: { type: ["string", "null"], enum: ["pinned", "snoozed", "done", "dismissed", null] },
              until: { type: "string" },
            },
            required: ["key", "state"],
            additionalProperties: false,
          },
          handler: async (ctx) => {
            const { key, state, until } = ctx.input as { key: string; state: UserState | null; until?: string };
            return { key, override: setItemState(key, state, until) };
          },
        },
        {
          name: "reorder_item",
          description: "Move an item before/after another item, adopt its priority, and persist the new order.",
          inputSchema: {
            type: "object",
            properties: {
              key: { type: "string" },
              targetKey: { type: "string" },
              position: { type: "string", enum: ["before", "after"] },
            },
            required: ["key", "targetKey", "position"],
            additionalProperties: false,
          },
          handler: async (ctx) => reorderItem(parseReorderRequest(ctx.input)),
        },
        {
          name: "upsert_project",
          description: "Add or update a tracked project (name required; id derived from name if omitted).",
          inputSchema: {
            type: "object",
            properties: {
              id: { type: "string" },
              name: { type: "string" },
              description: { type: "string" },
              keywords: { type: "array", items: { type: "string" } },
              channels: { type: "array", items: { type: "string" } },
              people: { type: "array", items: { type: "string" } },
              adoHints: { type: "string" },
              slackChannels: { type: "array", items: { type: "string" } },
              githubRepos: { type: "array", items: { type: "string" } },
              githubIssues: { type: "boolean" },
              githubDiscussions: { type: "boolean" },
              lookbackDays: { type: "number" },
              active: { type: "boolean" },
            },
            required: ["name"],
            additionalProperties: false,
          },
          handler: async (ctx) => upsertProject(ctx.input as { name: string }),
        },
      ],
      open: async (ctx) => {
        let instance = instances.get(ctx.instanceId);
        if (!instance) {
          instance = { instanceId: ctx.instanceId, server: null, url: null };
          instances.set(ctx.instanceId, instance);
          await startServer(instance, serverCtx());
        }
        const projectId = (ctx.input as { projectId?: string } | undefined)?.projectId;
        const url = projectId ? `${instance.url}project/${encodeURIComponent(projectId)}` : instance.url!;
        return { title: "Project Intel", url };
      },
      onClose: async (ctx) => {
        const instance = instances.get(ctx.instanceId);
        if (!instance) return;
        instances.delete(ctx.instanceId);
        await stopInstance(instance);
      },
    }),
  ],
});

setSession(session);
const scheduler = startRefreshScheduler(serverCtx());
log(`project-intel loaded (data: ${DATA_DIR})`);

let shuttingDown = false;
async function gracefulShutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  scheduler.stop();
  discovery.stop();
  await Promise.race([
    Promise.all([...instances.values()].map(stopInstance)),
    new Promise((resolve) => setTimeout(resolve, 1000)),
  ]);
  process.exit(0);
}
process.on("SIGTERM", () => void gracefulShutdown());
process.on("SIGINT", () => void gracefulShutdown());
