import { requestRefresh, type ApiContext } from "./api.ts";
import { nextRefreshRun, readRefreshSettings } from "./store.ts";

// One scheduler per process, not per canvas instance. Missed runs are not replayed.
export function startRefreshScheduler(ctx: ApiContext, now = () => new Date()) {
  let signature = "";
  let next: string | null = null;
  let busy = false;
  let stopped = false;

  async function tick(): Promise<void> {
    if (stopped) return;
    try {
      const settings = readRefreshSettings(ctx.playbook);
      const currentSignature = JSON.stringify([settings.enabled, settings.cron, settings.timezone]);
      const current = now();
      if (currentSignature !== signature) {
        signature = currentSignature;
        next = nextRefreshRun(settings, current);
      }
      if (!next || current.getTime() < Date.parse(next)) return;
      const missed = current.getTime() - Date.parse(next) >= 60_000;
      next = nextRefreshRun(settings, current);
      if (busy || missed) return;
      busy = true;
      try {
        await requestRefresh(ctx, undefined, "scheduled");
      } finally {
        busy = false;
      }
    } catch (err) {
      console.error(`Project Intel scheduled refresh failed: ${(err as Error).message}`);
    }
  }

  const timer = setInterval(() => void tick(), 1000);
  timer.unref();
  void tick();
  return { tick, stop: () => { stopped = true; clearInterval(timer); } };
}
