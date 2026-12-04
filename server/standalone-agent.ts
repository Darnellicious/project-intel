import { execFile } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { DATA_DIR, snapshotPath, today } from "./store.ts";
import type { ApiContext } from "./api.ts";

const SUCCESS = "PROJECT_INTEL_REFRESH_OK";

function runCopilot(root: string, prompt: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("copilot", [
      "-p", prompt, "-s", "--no-ask-user",
      "--allow-tool=read,write,workiq(retrieve),workiq(ask),workiq(list_agents),ado(wit_work_item),ado(search_workitem),ado(wit_query)", `--add-dir=${DATA_DIR}`,
    ], { cwd: root, signal, timeout: 30 * 60_000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(`Copilot CLI agent failed. Install and sign in to Copilot CLI, then check its WorkIQ/ADO MCP authentication and permissions. ${stderr.trim() || err.message}`));
      } else resolve(stdout.trim());
    });
  });
}

export function createStandaloneAgent(root: string, run = runCopilot) {
  const controllers = new Set<AbortController>();

  const dispatch: ApiContext["dispatch"] = async (message, action) => {
    const started = Date.now();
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
        for (const id of action.projectIds ?? []) {
          let updated = false;
          try {
            const file = snapshotPath(id, today());
            const snapshot = JSON.parse(readFileSync(file, "utf8")) as { projectId?: string; generatedAt?: string };
            updated = statSync(file).mtimeMs >= started - 1000 && snapshot.projectId === id &&
              typeof snapshot.generatedAt === "string" && Date.parse(snapshot.generatedAt) >= started - 1000;
          } catch { /* Missing snapshot is a failed refresh. */ }
          if (!updated) throw new Error(`Refresh did not produce a valid new snapshot for ${id}. Check the agent and MCP connections.`);
        }
      }
      return output;
    } finally {
      controllers.delete(controller);
    }
  };

  return { dispatch, stop: () => { for (const controller of controllers) controller.abort(); } };
}
