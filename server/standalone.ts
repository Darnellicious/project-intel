import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer, stopInstance, type Instance } from "./server.ts";
import { createStandaloneAgent } from "./standalone-agent.ts";
import { ensureDataDir, DATA_DIR } from "./store.ts";
import { playbookPath } from "./prompts.ts";
import { startRefreshScheduler } from "./scheduler.ts";
import { createDiscoveryRunner, createDiscoveryService } from "./discovery.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
ensureDataDir();
const agent = createStandaloneAgent(root);
const discovery = createDiscoveryService(createDiscoveryRunner(root));
const instance: Instance = { instanceId: "standalone", server: null, url: null };
const context = {
  sourceRoot: root,
  distDir: path.join(root, "dist"),
  playbook: playbookPath(root),
  dispatch: agent.dispatch,
  discovery,
};
await startServer(instance, context);
const scheduler = startRefreshScheduler(context);
console.log(`Project Intel: ${instance.url}\nData: ${DATA_DIR}\nOpen the URL in your browser. Press Ctrl+C to stop.`);

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  scheduler.stop();
  agent.stop();
  discovery.stop();
  await stopInstance(instance);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
