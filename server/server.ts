import { createServer, type Server } from "node:http";
import { handleApi, type ApiContext } from "./api.ts";
import { serveStatic } from "./static.ts";
import { log } from "./log.ts";

// Clear of Argus (48200-49199) and Clio (49300-50299).
const STABLE_PORT_BASE = 50400;
const STABLE_PORT_SPAN = 1000;

export interface Instance {
  instanceId: string;
  server: Server | null;
  url: string | null;
}

export interface ServerContext extends ApiContext {
  distDir: string;
}

// Stable port per instance id so the canvas URL survives provider restarts.
function stablePort(instanceId: string): number {
  let hash = 0;
  for (const ch of instanceId) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return STABLE_PORT_BASE + (Math.abs(hash) % STABLE_PORT_SPAN);
}

export async function startServer(instance: Instance, ctx: ServerContext): Promise<void> {
  const server = createServer(async (req, res) => {
    try {
      if (await handleApi(req, res, ctx)) return;
      if (req.method === "GET") {
        const route = new URL(req.url || "/", "http://127.0.0.1").pathname;
        return await serveStatic(res, ctx.distDir, route);
      }
      res.statusCode = 404;
      res.end();
    } catch (err) {
      log(`project-intel http error: ${(err as Error).message}`, "error");
      res.statusCode = 500;
      res.end();
    }
  });

  const port = stablePort(instance.instanceId);
  await new Promise<void>((resolve) => {
    server.once("error", () => server.listen(0, "127.0.0.1", resolve));
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  const boundPort = typeof address === "object" && address ? address.port : port;
  instance.server = server;
  instance.url = `http://127.0.0.1:${boundPort}/`;
}

export async function stopInstance(instance: Instance): Promise<void> {
  if (!instance.server) return;
  await new Promise<void>((resolve) => instance.server!.close(() => resolve()));
  instance.server = null;
}
