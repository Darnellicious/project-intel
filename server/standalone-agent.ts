import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DATA_DIR, snapshotPath, today } from "./store.ts";
import type { ApiContext } from "./api.ts";

const SUCCESS = "PROJECT_INTEL_REFRESH_OK";

function copilotCommand(): { executable: string; args: string[] } {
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

function runCopilot(root: string, prompt: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const command = copilotCommand();
    execFile(command.executable, [
      ...command.args,
      "-p", prompt, "-s", "--no-ask-user",
      "--allow-tool=read,write,workiq(retrieve),workiq(ask),workiq(list_agents),ado(wit_work_item),ado(search_workitem),ado(wit_query)", `--add-dir=${DATA_DIR}`,
    ], { cwd: root, signal, timeout: 30 * 60_000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(`Copilot CLI agent failed. Install and sign in to Copilot CLI, then check its WorkIQ/ADO MCP authentication and permissions. ${stderr.trim() || err.message}`));
      } else resolve(stdout.trim());
    });
  });
}

function validateSnapshot(root: string, file: string, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const validator = path.join(root, "skills", "project-intel-refresh-v2", "scripts", "validate_snapshot.py");
    execFile(process.platform === "win32" ? "python" : "python3", [validator, file, "--project", id], { timeout: 30_000 }, (err, stdout, stderr) => {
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
      return { id, file, original: existsSync(file) ? readFileSync(file) : null };
    });
    for (const id of ids) refreshing.add(id);
    const controller = new AbortController();
    controllers.add(controller);
    const prompt = action.kind === "refresh"
      ? `${message}\n\nDo not use the legacy script. Use the configured read-only MCP connections. If a required source, authentication, or MCP connection is unavailable, do not write a success snapshot; explain the failure. Only after every requested snapshot has been written successfully, end your response with the exact line ${SUCCESS}.`
      : message;
    try {
      const output = await run(root, prompt, controller.signal);
      if (!output) throw new Error("Copilot CLI returned no response. Check its authentication and MCP connections.");
      if (action.kind === "refresh") {
        if (!output.split(/\r?\n/).some((line) => line.trim() === SUCCESS)) {
          throw new Error(`Refresh did not complete. Check Copilot CLI authentication and WorkIQ/ADO MCP connections. Agent response: ${output}`);
        }
        for (const { id, file } of snapshots) {
          let updated = false;
          try {
            const snapshot = JSON.parse(readFileSync(file, "utf8")) as { projectId?: string; generatedAt?: string };
            updated = statSync(file).mtimeMs >= started - 1000 && snapshot.projectId === id &&
              typeof snapshot.generatedAt === "string" && Date.parse(snapshot.generatedAt) >= started - 1000;
          } catch { /* Missing snapshot is a failed refresh. */ }
          if (!updated) throw new Error(`Refresh did not produce a valid new snapshot for ${id}. Check the agent and MCP connections.`);
          await validateSnapshot(root, file, id);
        }
      }
      return output;
    } catch (err) {
      for (const { file, original } of snapshots) {
        if (original) {
          mkdirSync(path.dirname(file), { recursive: true });
          writeFileSync(file, original);
        } else {
          rmSync(file, { force: true });
        }
      }
      throw err;
    } finally {
      controllers.delete(controller);
      for (const id of ids) refreshing.delete(id);
    }
  };

  return { dispatch, stop: () => { for (const controller of controllers) controller.abort(); } };
}
