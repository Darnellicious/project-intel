import assert from "node:assert/strict";
import { afterAll, beforeEach, test } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer, request as httpRequest } from "node:http";
import { applySavedOrder, moveRelative } from "../shared/ordering.ts";

const dir = mkdtempSync(path.join(tmpdir(), "project-intel-test-"));
process.env.PROJECT_INTEL_DATA = dir;
const { readState, setItemState, markRefresh, snapshotPath: getSnapshotPath, today } = await import("../server/store.ts");
const { buildOverview, buildProjectDetail, buildBacklog, findItem } = await import("../server/score.ts");
const { reorderItem, ReorderError } = await import("../server/reorder.ts");
const { handleApi, requestRefresh } = await import("../server/api.ts");

const statePath = path.join(dir, "state.json");
const snapshotPath = path.join(dir, "snapshots", "p", "2026-10-02.json");
const snapshot = {
  projectId: "p", generatedAt: "2026-10-02T00:00:00Z", summary: "", health: "green",
  changes: [], sources: [], stakeholders: [], workItems: [],
  items: [
    { id: "a", title: "A", kind: "action", priority: "P0" },
    { id: "b", title: "B", kind: "action", priority: "P1" },
    { id: "c", title: "C", kind: "action", priority: "P2" },
    { id: "update", title: "Update", kind: "update", priority: "P2" },
  ],
  backlog: [
    { id: "a", title: "A", type: "Task", description: "", priority: "P0" },
    { id: "b", title: "B", type: "Task", description: "", priority: "P2" },
  ],
};
const keys = (rows: { key: string }[]) => rows.map((r) => r.key);
beforeEach(() => {
  writeFileSync(path.join(dir, "intel-config.json"), JSON.stringify({
    me: { name: "Me", aliases: [] }, projects: [{ id: "p", name: "Project", active: true }],
  }));
  mkdirSync(path.dirname(snapshotPath), { recursive: true });
  writeFileSync(snapshotPath, JSON.stringify(snapshot));
  writeFileSync(statePath, JSON.stringify({ items: {}, refresh: null }));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("moves in either direction and rejects missing or identical targets", () => {
  assert.deepEqual(moveRelative(["a", "b", "c"], "c", "a", "before"), ["c", "a", "b"]);
  assert.deepEqual(moveRelative(["a", "b", "c"], "a", "c", "after"), ["b", "c", "a"]);
  assert.throws(() => moveRelative(["a"], "a", "a", "before"));
  assert.throws(() => moveRelative(["a"], "a", "missing", "after"));
});

test("restores existing rows without losing new ones or repeating stale/duplicate keys", () => {
  const rows = ["a", "new", "b", "c"].map((key) => ({ key }));
  assert.deepEqual(keys(applySavedOrder(rows, ["gone", "c", "c", "b", "a"])), ["c", "new", "b", "a"]);
});

test("reordering adopts target priority, preserves triage/refresh, and persists across reads", () => {
  setItemState("p:c", "snoozed", "2099-01-01");
  markRefresh(["p"]);
  const triage = readState().items["p:c"];
  const refresh = readState().refresh;
  reorderItem({ key: "p:c", targetKey: "p:a", position: "before" });
  assert.deepEqual(keys(buildOverview().items), ["p:c", "p:a", "p:b"]);
  assert.deepEqual(keys(buildProjectDetail("p")!.items), ["p:c", "p:a", "p:b", "p:update"]);
  assert.equal(buildOverview().items[0].priority, "P0");
  assert.ok(buildOverview().items[0].reasons.includes("P0"));
  assert.deepEqual(readState().items["p:c"], triage);
  assert.deepEqual(readState().refresh, refresh);
  assert.equal(JSON.parse(readFileSync(statePath, "utf8")).priorities["p:c"], "P0");
  reorderItem({ key: "p:c", targetKey: "p:b", position: "after" });
  assert.deepEqual(keys(buildOverview().items), ["p:a", "p:b", "p:c"]);
  assert.equal(buildOverview().items[2].priority, "P1");
});

test("manual order and priority survive a refreshed snapshot and new items", () => {
  reorderItem({ key: "p:c", targetKey: "p:a", position: "before" });
  writeFileSync(snapshotPath, JSON.stringify({
    ...snapshot, items: [
      ...snapshot.items.map((i) => ({ ...i, priority: "P2" })),
      { id: "new", title: "New", kind: "risk", priority: "P0" },
    ],
  }));
  const rows = buildOverview().items;
  assert.deepEqual(keys(rows).filter((k) => k !== "p:new"), ["p:c", "p:a", "p:b"]);
  assert.equal(rows.find((r) => r.key === "p:c")!.priority, "P0");
  assert.ok(rows.some((r) => r.key === "p:new"));
});

test("resolved and reopened items retain overrides and ordering without changing user state", () => {
  reorderItem({ key: "p:c", targetKey: "p:a", position: "before" });
  setItemState("p:c", "pinned");
  setItemState("p:b", "dismissed");
  const before = readFileSync(statePath, "utf8");
  const writeStatus = (status: "done" | "open") => writeFileSync(snapshotPath, JSON.stringify({
    ...snapshot, items: snapshot.items.map((item) => item.id === "c" ? { ...item, status } : item),
  }));
  writeStatus("done");
  let overview = buildOverview();
  assert.equal(overview.items.find((item) => item.key === "p:c")?.hidden, true);
  assert.equal(overview.projects[0].counts.actions, 1);
  assert.equal(buildProjectDetail("p")!.items.find((item) => item.key === "p:c")?.hidden, true);
  writeStatus("open");
  overview = buildOverview();
  assert.equal(overview.items[0].key, "p:c");
  assert.equal(overview.items[0].hidden, false);
  assert.equal(overview.items[0].priority, "P0");
  assert.equal(overview.items.find((item) => item.key === "p:b")?.hidden, true);
  assert.equal(overview.projects[0].counts.actions, 2);
  assert.equal(readFileSync(statePath, "utf8"), before);
});

test("a filtered move only moves the selected item; non-visible items retain their order", () => {
  reorderItem({ key: "p:c", targetKey: "p:a", position: "before" });
  assert.deepEqual(keys(buildOverview(true).items), ["p:c", "p:a", "p:b", "p:update"]);
});

test("backlog order/priority are shared with project details and independent of items", () => {
  reorderItem({ key: "p:backlog:b", targetKey: "p:backlog:a", position: "before" });
  assert.deepEqual(keys(buildBacklog()), ["p:backlog:b", "p:backlog:a"]);
  assert.equal(buildBacklog()[0].priority, "P0");
  assert.deepEqual(buildProjectDetail("p")!.backlog, buildBacklog());
  assert.deepEqual(keys(buildOverview().items), ["p:a", "p:b", "p:c"]);
});

test("pins stay on top and cross-pin moves are rejected without mutation", () => {
  reorderItem({ key: "p:c", targetKey: "p:a", position: "before" });
  setItemState("p:b", "pinned");
  assert.equal(buildOverview().items[0].key, "p:b");
  const before = readFileSync(statePath, "utf8");
  assert.throws(() => reorderItem({ key: "p:c", targetKey: "p:b", position: "before" }), ReorderError);
  assert.equal(readFileSync(statePath, "utf8"), before);
});

test("invalid targets and mixed item/backlog moves are rejected", () => {
  assert.throws(() => reorderItem({ key: "missing", targetKey: "p:a", position: "after" }), ReorderError);
  assert.throws(() => reorderItem({ key: "p:c", targetKey: "p:backlog:a", position: "before" }), ReorderError);
});

test("project updates and inactive project items can be reordered", () => {
  const cfgPath = path.join(dir, "intel-config.json");
  const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
  cfg.projects[0].active = false;
  writeFileSync(cfgPath, JSON.stringify(cfg));
  reorderItem({ key: "p:update", targetKey: "p:a", position: "before" });
  assert.equal(buildProjectDetail("p")!.items[0].key, "p:update");
  assert.equal(buildProjectDetail("p")!.items[0].priority, "P0");
});

test("refresh requests track projects independently and reject overlapping work", async () => {
  const cfgPath = path.join(dir, "intel-config.json");
  writeFileSync(cfgPath, JSON.stringify({
    me: { name: "Me", aliases: [] },
    projects: [
      { id: "p", name: "Project", active: true },
      { id: "q", name: "Second project", active: true },
    ],
  }));
  let releaseFirst!: () => void;
  let dispatches = 0;
  const ctx = {
    playbook: "",
    dispatch: async () => {
      dispatches++;
      if (dispatches === 1) await new Promise<void>((resolve) => { releaseFirst = resolve; });
    },
  };

  const first = requestRefresh(ctx, ["p"]);
  await assert.rejects(requestRefresh(ctx, ["p"]), /Already refreshing/);
  assert.deepEqual(await requestRefresh(ctx, ["q"]), ["q"]);
  assert.deepEqual(Object.keys(readState().refreshes ?? {}).sort(), ["p", "q"]);
  assert.equal(buildOverview().projects.find((project) => project.id === "p")?.refreshing, true);
  assert.equal(buildOverview().projects.find((project) => project.id === "q")?.refreshing, true);
  releaseFirst();
  assert.deepEqual(await first, ["p"]);
});

test("refresh reservations reject overlap even after a new snapshot clears the visible marker", async () => {
  const file = getSnapshotPath("p", today());
  let release!: () => void;
  const first = requestRefresh({
    playbook: "",
    dispatch: async () => {
      writeFileSync(file, JSON.stringify({ ...snapshot, generatedAt: new Date().toISOString() }));
      await new Promise<void>((resolve) => { release = resolve; });
    },
  }, ["p"]);
  try {
    assert.equal(buildOverview().projects.find((project) => project.id === "p")?.refreshing, false);
    await assert.rejects(requestRefresh({ playbook: "", dispatch: async () => undefined }, ["p"]), /Already refreshing/);
    release();
    await first;
  } finally {
    release();
    rmSync(file, { force: true });
  }
});

test("failed refresh dispatch rolls back only its own markers", async () => {
  const cfgPath = path.join(dir, "intel-config.json");
  writeFileSync(cfgPath, JSON.stringify({
    me: { name: "Me", aliases: [] },
    projects: [
      { id: "p", name: "Project", active: true },
      { id: "q", name: "Second project", active: true },
    ],
  }));
  markRefresh(["p"]);

  await assert.rejects(requestRefresh({
    playbook: "",
    dispatch: async () => { throw new Error("dispatch failed"); },
  }, ["q"]), /dispatch failed/);
  assert.deepEqual(Object.keys(readState().refreshes ?? {}), ["p"]);
});

test("backlog candidates on inactive projects can be resolved for drafting", () => {
  const cfgPath = path.join(dir, "intel-config.json");
  const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
  cfg.projects[0].active = false;
  writeFileSync(cfgPath, JSON.stringify(cfg));

  assert.equal(findItem("p:backlog:a")?.key, "p:backlog:a");
});

test("HTTP endpoint validates requests and persists a valid move", async () => {
  const server = createServer((req, res) => {
    void handleApi(req, res, { dispatch: async () => {}, playbook: "" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/item-order`;
  const origin = new URL(url).origin;
  const post = (body: unknown, headers: Record<string, string> = {}) => fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origin, ...headers }, body: JSON.stringify(body),
  });
  try {
    assert.equal((await post({ key: "p:c", targetKey: "p:a", position: "before" }, { Origin: "http://evil.example" })).status, 403);
    assert.equal((await post({ key: "p:c", targetKey: "p:a", position: "before" }, { Origin: "" })).status, 403);
    const wrongHostStatus = await new Promise<number>((resolve, reject) => {
      const req = httpRequest({
        hostname: "127.0.0.1", port: address.port, path: "/api/item-order", method: "POST",
        headers: { Host: "evil.example", Origin: "http://evil.example", "Content-Type": "application/json" },
      }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on("error", reject);
      req.end(JSON.stringify({ key: "p:c", targetKey: "p:a", position: "before" }));
    });
    assert.equal(wrongHostStatus, 403);
    assert.equal((await post({ key: 4, targetKey: "p:a", position: "before" })).status, 400);
    assert.equal((await post({ key: "p:c", targetKey: "p:a", position: "sideways" })).status, 400);
    assert.equal((await post({ key: "p:c", targetKey: "gone", position: "after" })).status, 400);
    const response = await post({ key: "p:c", targetKey: "p:a", position: "before" });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).priority, "P0");
    assert.equal(buildOverview().items[0].key, "p:c");
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});
