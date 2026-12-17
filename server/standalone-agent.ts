import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DATA_DIR, readConfig, readRefreshSettings, snapshotDates, snapshotPath, today } from "./store.ts";
import type { ApiContext } from "./api.ts";
import { githubScope, slackChannels } from "../shared/sources.ts";
import type { Project } from "../shared/types.ts";

const SUCCESS = "PROJECT_INTEL_REFRESH_OK";

const BASE_TOOLS = ["read", "write", "workiq(retrieve)", "workiq(ask)", "workiq(list_agents)", "ado(wit_work_item)", "ado(search_workitem)", "ado(wit_query)"];
/**
 * Read tools of the GitHub MCP server: the plugin's own `project-intel-github` server from .mcp.json (read-only endpoint,
 * token from GITHUB_PERSONAL_ACCESS_TOKEN), with the server built into Copilot CLI as a fallback.
 */
const GITHUB_SERVERS = ["project-intel-github", "github-mcp-server"];
export const GITHUB_ISSUE_TOOLS = ["issue_read", "list_issues", "search_issues"];
export const GITHUB_DISCUSSION_TOOLS = ["list_discussions", "get_discussion", "get_discussion_comments", "list_discussion_categories"];
/** Read tools of Slack's MCP server, which the user adds to Copilot CLI under the name `slack`. */
export const SLACK_READ_TOOLS = [
  "slack_search_public", "slack_search_public_and_private", "slack_search_channels", "slack_search_users",
  "slack_read_channel", "slack_read_thread", "slack_read_user_profile",
];

/**
 * Extra Copilot CLI arguments for the optional GitHub and Slack sources. Nothing is added unless one of
 * the given projects turns a source on, so existing Microsoft 365 and Azure DevOps setups run unchanged.
 * Only read tools are approved; write tools on these servers stay unapproved.
 */
export function sourceToolArgs(projects: Project[]): { allow: string[]; args: string[] } {
  const scopes = projects.map(githubScope);
  const issues = scopes.some((scope) => scope?.issues);
  const discussions = scopes.some((scope) => scope?.discussions);
  const slack = projects.some((project) => slackChannels(project).length > 0);
  return {
    allow: [
      ...GITHUB_SERVERS.flatMap((server) => [
        ...(issues ? GITHUB_ISSUE_TOOLS : []),
        ...(discussions ? GITHUB_DISCUSSION_TOOLS : []),
      ].map((tool) => `${server}(${tool})`)),
      ...(slack ? SLACK_READ_TOOLS : []).map((tool) => `slack(${tool})`),
    ],
    args: discussions ? ["--add-github-mcp-toolset", "discussions"] : [],
  };
}

export function copilotArgs(prompt: string, projects: Project[], dirs: string[]): string[] {
  const sources = sourceToolArgs(projects);
  return [
    "-p", prompt, "-s", "--no-ask-user",
    `--allow-tool=${[...BASE_TOOLS, ...sources.allow].join(",")}`,
    ...sources.args,
    ...dirs.map((dir) => `--add-dir=${dir}`),
  ];
}

/**
 * Projects whose optional sources a dispatch may read. A refresh covers its requested active projects
 * (all active ones when none are named); a draft covers its item's project, even if that project is inactive.
 */
export function sourceProjects(action: { kind: "refresh" | "draft"; projectIds?: string[] }): Project[] {
  const projects = readConfig().projects;
  const ids = action.projectIds ?? [];
  if (action.kind === "draft") return projects.filter((project) => ids.includes(project.id));
  const active = projects.filter((project) => project.active);
  return ids.length ? active.filter((project) => ids.includes(project.id)) : active;
}

export function copilotCommand(): { executable: string; args: string[] } {
  if (process.platform !== "win32") return { executable: "copilot", args: [] };
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (existsSync(path.join(dir, "copilot.exe"))) return { executable: path.join(dir, "copilot.exe"), args: [] };
    if (existsSync(path.join(dir, "copilot.cmd"))) {
      const loaders = [
        path.join(dir, "node_modules", "@github", "copilot", "npm-loader.js"),
        path.join(dir, "..", "@github", "copilot", "npm-loader.js"),
      ];
      const loader = loaders.find(existsSync);
      if (loader) return { executable: process.execPath, args: [loader] };
      throw new Error("Cannot resolve the Copilot CLI Windows shim. Install the official @github/copilot npm package or native CLI.");
    }
  }
  throw new Error("Copilot CLI not found. Install and sign in to Copilot CLI.");
}

function runCopilot(root: string, prompt: string, signal: AbortSignal, projects: Project[] = []): Promise<string> {
  return new Promise((resolve, reject) => {
    const command = copilotCommand();
    const settings = readRefreshSettings(path.join(root, "REFRESH.md"));
    execFile(command.executable, [
      ...command.args,
      ...copilotArgs(prompt, projects, [DATA_DIR, settings.historyDir, path.dirname(settings.refreshFile)]),
    ], { cwd: root, signal, timeout: 30 * 60_000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(`Copilot CLI agent failed. Install and sign in to Copilot CLI, then check its WorkIQ/ADO (and any configured GitHub/Slack) MCP authentication and permissions. ${stderr.trim() || err.message}`));
      } else resolve(stdout.trim());
    });
  });
}

function validateSnapshot(root: string, file: string, id: string, previous: string | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const validator = path.join(root, "skills", "project-intel-refresh-v2", "scripts", "validate_snapshot.py");
    const args = [validator, file, "--project", id];
    if (previous) args.push("--previous", previous);
    execFile(process.platform === "win32" ? "python" : "python3", args, { timeout: 30_000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`Snapshot validation failed for ${id}. Install Python 3 and check the agent output: ${stdout.trim() || stderr.trim() || err.message}`));
      else resolve();
    });
  });
}

export function createStandaloneAgent(root: string, run = runCopilot) {
  const controllers = new Set<AbortController>();
  const refreshing = new Set<string>();

  const dispatch: ApiContext["dispatch"] = async (message, action) => {
    const started = Date.now();
    const ids = action.kind === "refresh" ? action.projectIds ?? [] : [];
    if (ids.some((id) => refreshing.has(id))) throw new Error("Already refreshing: wait for the standalone agent to finish.");
    const date = action.date ?? today();
    const snapshots = ids.map((id) => {
      const file = snapshotPath(id, date);
      const previousDate = snapshotDates(id)[0];
      return {
        id,
        file,
        candidate: `${file}.${randomUUID()}.candidate`,
        previous: previousDate ? snapshotPath(id, previousDate) : null,
        original: existsSync(file) ? readFileSync(file) : null,
      };
    });
    for (const id of ids) refreshing.add(id);
    const controller = new AbortController();
    controllers.add(controller);
    let prompt = message;
    if (action.kind === "refresh") {
      for (const { file, candidate } of snapshots) {
        prompt = prompt.replace(`write: \`${file}\``, `write: \`${candidate}\``);
      }
      prompt += `\n\nStandalone mode: write each requested snapshot only to its candidate path below; do not modify any published snapshot. Use the configured read-only MCP connections. If a required source, authentication, or MCP connection is unavailable, do not write a success snapshot; explain the failure. Only after every requested candidate has been written successfully, end your response with the exact line ${SUCCESS}.\n`;
      prompt += snapshots.map(({ id, candidate }) => `Candidate snapshot for ${id}: \`${candidate}\``).join("\n");
    }
    try {
      for (const { file } of snapshots) mkdirSync(path.dirname(file), { recursive: true });
      const projects = sourceProjects(action);
      const output = await run(root, prompt, controller.signal, projects);
      if (!output) throw new Error("Copilot CLI returned no response. Check its authentication and MCP connections.");
      if (action.kind === "refresh") {
        if (!output.split(/\r?\n/).some((line) => line.trim() === SUCCESS)) {
          throw new Error(`Refresh did not complete. Check Copilot CLI authentication and WorkIQ/ADO MCP connections. Agent response: ${output}`);
        }
        for (const { id, candidate, previous } of snapshots) {
          let updated = false;
          try {
            const snapshot = JSON.parse(readFileSync(candidate, "utf8")) as { projectId?: string; generatedAt?: string };
            updated = statSync(candidate).mtimeMs >= started - 1000 && snapshot.projectId === id &&
              typeof snapshot.generatedAt === "string" && Date.parse(snapshot.generatedAt) >= started - 1000;
          } catch { /* Missing snapshot is a failed refresh. */ }
          if (!updated) throw new Error(`Refresh did not produce a valid new snapshot for ${id}. Check the agent and MCP connections.`);
          await validateSnapshot(root, candidate, id, previous);
        }
        for (const { candidate, file } of snapshots) renameSync(candidate, file);
      }
      return output;
    } catch (err) {
      let restoreError: unknown;
      for (const { file, original } of snapshots) {
        try {
          if (original) {
            const restoreFile = `${file}.${randomUUID()}.restore`;
            writeFileSync(restoreFile, original);
            renameSync(restoreFile, file);
          } else {
            rmSync(file, { force: true });
          }
        } catch (error) {
          restoreError ??= error;
        }
      }
      if (restoreError) throw new Error(`${(err as Error).message} Snapshot rollback failed: ${(restoreError as Error).message}`, { cause: err });
      throw err;
    } finally {
      for (const { candidate } of snapshots) rmSync(candidate, { force: true });
      controllers.delete(controller);
      for (const id of ids) refreshing.delete(id);
    }
  };

  return { dispatch, stop: () => { for (const controller of controllers) controller.abort(); } };
}
