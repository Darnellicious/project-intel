import assert from "node:assert/strict";
import { afterAll, beforeEach, test } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import type { RefreshSettings } from "../shared/types.ts";

const dir = mkdtempSync(path.join(tmpdir(), "project-intel-refresh-test-"));
process.env.PROJECT_INTEL_DATA = dir;
const store = await import("../server/store.ts");
const { handleApi, requestRefresh } = await import("../server/api.ts");
const { startRefreshScheduler } = await import("../server/scheduler.ts");
const playbook = path.join(dir, "custom refresh.md");
const settings: RefreshSettings = {
  enabled: true, cron: "0 9 * * 1-5", timezone: "America/New_York",
  instructions: "Include release risks.", refreshFile: playbook, historyDir: path.join(dir, "history"),
};

beforeEach(() => {
  for (const name of ["refresh-settings.json", "state.json", "history", "runs"]) {
    rmSync(path.join(dir, name), { recursive: true, force: true });
  }
  writeFileSync(playbook, "# Refresh");
  store.writeConfig({ me: { name: "", aliases: [] }, projects: [
    { id: "p", name: "Project", keywords: [], channels: [], active: true },
  ] });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("settings persist, validate paths and schedules, and use the timezone", () => {
  assert.equal(store.readRefreshSettings(playbook).enabled, false);
  assert.equal(store.snapshotPath("p", "2026-12-11"), path.join(dir, "snapshots", "p", "2026-12-11.json"));
  store.writeRefreshSettings(settings);
  assert.deepEqual(store.readRefreshSettings(), settings);
  assert.equal(store.nextRefreshRun(settings, new Date("2026-12-11T13:00:00Z")), "2026-12-11T14:00:00.000Z");
  assert.equal(store.nextRefreshRun({ ...settings, enabled: false }), null);
  for (const patch of [
    { cron: "bad" }, { cron: "0 0 9 * * *" }, { timezone: "Invalid/Zone" },
    { refreshFile: "relative.md" }, { historyDir: "relative" }, { instructions: 12 }, { enabled: "yes" },
  ]) assert.throws(() => store.writeRefreshSettings({ ...settings, ...patch }));
  assert.throws(() => store.writeRefreshSettings({ ...settings, refreshFile: path.join(dir, "missing.md") }), /ENOENT/);
  assert.deepEqual(store.readRefreshSettings(), settings);
  writeFileSync(path.join(dir, "refresh-settings.json"), "{broken");
  assert.throws(() => store.readRefreshSettings(), SyntaxError);
});

test("refresh dynamically includes saved instructions and paths and records real dispatch outcomes", async () => {
  store.writeRefreshSettings(settings);
  const previous = store.snapshotPath("p", store.today());
  mkdirSync(path.dirname(previous), { recursive: true });
  writeFileSync(previous, "{}");
  let prompt = "";
  await requestRefresh({ playbook: "ignored", dispatch: async (message) => { prompt = message; return "validated"; } });
  assert.ok(prompt.includes(`playbook at \`${playbook}\``));
  assert.ok(prompt.includes(settings.instructions));
  assert.ok(prompt.includes(`previous snapshot: \`${previous}\``));
  assert.ok(prompt.includes(path.join(settings.historyDir, "digests")));
  assert.ok(prompt.includes(`data dir \`${dir}\``));
  let runs = store.readRefreshRuns(settings.historyDir);
  assert.equal(runs[0].status, "completed");
  assert.deepEqual(runs[0].projectIds, ["p"]);
  assert.ok(runs[0].finishedAt);
  await assert.rejects(requestRefresh({ playbook, dispatch: async () => { throw new Error("MCP unavailable"); } }), /MCP unavailable/);
  runs = store.readRefreshRuns(settings.historyDir);
  assert.ok(runs.some((run) => run.status === "failed" && run.error === "MCP unavailable"));
  await requestRefresh({ playbook, dispatch: async () => undefined });
  assert.ok(store.readRefreshRuns(settings.historyDir).some((run) => run.status === "dispatched"));
  assert.ok(existsSync(path.join(settings.historyDir, "runs")));
  assert.equal(JSON.parse(readFileSync(path.join(dir, "state.json"), "utf8")).refreshes.p !== undefined, true);
});

test("scheduler applies edits, skips overlap, and does not replay missed runs", async () => {
  store.writeRefreshSettings({ ...settings, cron: "* * * * *", timezone: "UTC" });
  let current = new Date("2026-12-11T09:00:30Z");
  let count = 0;
  const pending = Promise.withResolvers<string>();
  const scheduler = startRefreshScheduler({
    playbook, dispatch: async () => { count++; return pending.promise; },
  }, () => current);
  try {
    await scheduler.tick();
    assert.equal(count, 0);
    current = new Date("2026-12-11T09:01:00Z");
    const running = scheduler.tick();
    assert.equal(count, 1);
    current = new Date("2026-12-11T09:05:00Z");
    await scheduler.tick();
    assert.equal(count, 1);
    pending.resolve("validated");
    await running;
    await scheduler.tick();
    assert.equal(count, 1);
    store.writeRefreshSettings({ ...settings, enabled: false });
    current = new Date("2026-12-11T10:00:00Z");
    await scheduler.tick();
    assert.equal(count, 1);
    assert.equal(store.readRefreshRuns(settings.historyDir)[0].trigger, "scheduled");
  } finally {
    pending.resolve("validated");
    scheduler.stop();
  }
});

test("scheduler skips expired slots and uses changed schedules on the next tick", async () => {
  store.writeRefreshSettings({ ...settings, cron: "* * * * *", timezone: "UTC" });
  let current = new Date("2026-12-11T09:00:30Z");
  let count = 0;
  const scheduler = startRefreshScheduler({ playbook, dispatch: async () => { count++; return "validated"; } }, () => current);
  try {
    current = new Date("2026-12-11T09:05:00Z");
    await scheduler.tick();
    assert.equal(count, 0);
    store.writeRefreshSettings({ ...settings, cron: "10 * * * *", timezone: "UTC" });
    await scheduler.tick();
    current = new Date("2026-12-11T09:06:00Z");
    await scheduler.tick();
    assert.equal(count, 0);
    current = new Date("2026-12-11T09:10:00Z");
    await scheduler.tick();
    assert.equal(count, 1);
  } finally { scheduler.stop(); }
});

test("a removed configured playbook records a failure without dispatching", async () => {
  store.writeRefreshSettings(settings);
  rmSync(playbook);
  let dispatched = false;
  await assert.rejects(requestRefresh({ playbook, dispatch: async () => { dispatched = true; } }), /ENOENT/);
  assert.equal(dispatched, false);
  assert.equal(store.readRefreshRuns(settings.historyDir)[0].status, "failed");
});

test("settings API rejects invalid requests and path changes during refresh, and returns persisted history", async () => {
  const pending = Promise.withResolvers<string>();
  const ctx = { playbook, dispatch: async () => pending.promise };
  const server = createServer((req, res) => void handleApi(req, res, ctx));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const put = (body: unknown, requestOrigin = origin) => fetch(`${origin}/api/refresh-settings`, {
    method: "PUT", headers: { Origin: requestOrigin, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  let running: Promise<string[]> | undefined;
  try {
    assert.equal((await put(settings, "http://evil.example")).status, 403);
    assert.equal((await put({ ...settings, cron: "invalid" })).status, 400);
    assert.equal((await put(settings)).status, 200);
    running = requestRefresh(ctx);
    assert.equal((await put({ ...settings, historyDir: path.join(dir, "other") })).status, 409);
    pending.resolve("validated");
    await running;
    const data = await (await fetch(`${origin}/api/refresh-settings`)).json();
    assert.deepEqual(data.settings, settings);
    assert.equal(data.runs[0].status, "completed");
    assert.ok(data.nextRun);
  } finally {
    pending.resolve("validated");
    await running;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
