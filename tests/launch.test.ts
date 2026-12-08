import assert from "node:assert/strict";
import { afterAll, test } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = mkdtempSync(path.join(tmpdir(), "project-intel-launch-"));
const root = fileURLToPath(new URL("..", import.meta.url));
process.env.PROJECT_INTEL_DATA = dir;
const { ensureDataDir, readState, snapshotPath, today, writeConfig } = await import("../server/store.ts");
const { startServer, stopInstance } = await import("../server/server.ts");
const { createStandaloneAgent } = await import("../server/standalone-agent.ts");
ensureDataDir();
writeConfig({ me: { name: "", aliases: [] }, projects: [{ id: "p", name: "Project", keywords: [], channels: [], active: true }] });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function candidatePath(prompt: string, id = "p"): string {
  const line = prompt.split(/\r?\n/).find((entry) => entry.startsWith(`Candidate snapshot for ${id}: `));
  const file = line?.match(/`([^`]+)`/)?.[1];
  assert.ok(file, `missing staged candidate path for ${id}`);
  return file;
}

function validSnapshot(projectId: string, generatedAt = new Date().toISOString()) {
  return {
    projectId, generatedAt, windowDays: 14, summary: "Project summary", health: "green",
    healthReason: "On track", changes: [], items: [], backlog: [], stakeholders: [], sources: [], workItems: [],
  };
}

async function withServer(dispatch: import("../server/api.ts").ApiContext["dispatch"], fn: (url: string) => Promise<void>) {
  const instance = { instanceId: `test-${Math.random()}`, server: null, url: null };
  await startServer(instance, { distDir: dir, playbook: "playbook", dispatch });
  try { await fn(instance.url!); } finally { await stopInstance(instance); }
}

async function refresh(url: string) {
  return fetch(`${url}api/refresh`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: new URL(url).origin },
    body: JSON.stringify({ projectIds: ["p"] }),
  });
}

test("canvas-style dispatch sends the shared refresh prompt and retains the marker", async () => {
  let prompt = "";
  await withServer(async (message) => { prompt = message; }, async (url) => {
    const res = await refresh(url);
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).projectIds, ["p"]);
    assert.match(prompt, /playbook/);
    assert.ok(readState().refreshes?.p);
  });
  const { clearRefresh } = await import("../server/store.ts");
  clearRefresh(["p"], readState().refreshes!.p);
});

test("failed agent dispatch returns an actionable error and clears refresh state", async () => {
  await withServer(async () => { throw new Error("Sign in and configure WorkIQ MCP"); }, async (url) => {
    const res = await refresh(url);
    assert.equal(res.status, 500);
    assert.match((await res.json()).error, /sign in.*WorkIQ MCP/i);
    assert.equal(readState().refreshes?.p, undefined);
  });
});

test("standalone requires agent success and a newly written snapshot", async () => {
  const missing = createStandaloneAgent(root, async () => "PROJECT_INTEL_REFRESH_OK");
  await withServer(missing.dispatch, async (url) => {
    const res = await refresh(url);
    assert.equal(res.status, 500);
    assert.match((await res.json()).error, /snapshot/);
    assert.equal(readState().refreshes?.p, undefined);
  });

  const agent = createStandaloneAgent(root, async (_root, prompt) => {
    assert.match(prompt, /authentication.*MCP/);
    const file = candidatePath(prompt);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(validSnapshot("p")));
    return "Complete\nPROJECT_INTEL_REFRESH_OK";
  });
  await withServer(agent.dispatch, async (url) => {
    const res = await refresh(url);
    assert.equal(res.status, 200);
    assert.equal(readState().refreshes?.p, undefined);
  });
});

test("invalid snapshot restores the previous file", async () => {
  const file = snapshotPath("p", today());
  mkdirSync(path.dirname(file), { recursive: true });
  const previous = JSON.stringify({ projectId: "p", items: [] });
  writeFileSync(file, previous);
  const agent = createStandaloneAgent(root, async (_root, prompt) => {
    writeFileSync(candidatePath(prompt), JSON.stringify({ projectId: "p", generatedAt: new Date().toISOString() }));
    return "PROJECT_INTEL_REFRESH_OK";
  });
  await assert.rejects(agent.dispatch("refresh", { kind: "refresh", projectIds: ["p"] }), /Snapshot validation failed/);
  assert.equal(readFileSync(file, "utf8"), previous);
});

test("refresh validates candidates against the previous snapshot and retains unresolved items", async () => {
  const file = snapshotPath("p", today());
  mkdirSync(path.dirname(file), { recursive: true });
  const previous = JSON.stringify({ projectId: "p", items: [{ id: "still-open", status: "open" }] });
  writeFileSync(file, previous);
  const agent = createStandaloneAgent(root, async (_root, prompt) => {
    writeFileSync(candidatePath(prompt), JSON.stringify(validSnapshot("p")));
    return "PROJECT_INTEL_REFRESH_OK";
  });
  await assert.rejects(agent.dispatch("refresh", { kind: "refresh", projectIds: ["p"] }), /Previously tracked item missing/);
  assert.equal(readFileSync(file, "utf8"), previous);
});

test("all requested candidates validate before any snapshot is published", async () => {
  const pFile = snapshotPath("p", today());
  const original = JSON.stringify({ projectId: "p", items: [] });
  mkdirSync(path.dirname(pFile), { recursive: true });
  writeFileSync(pFile, original);
  const agent = createStandaloneAgent(root, async (_root, prompt) => {
    writeFileSync(candidatePath(prompt, "p"), JSON.stringify(validSnapshot("p")));
    writeFileSync(candidatePath(prompt, "q"), JSON.stringify({ ...validSnapshot("q"), unexpected: true }));
    return "PROJECT_INTEL_REFRESH_OK";
  });
  await assert.rejects(agent.dispatch("refresh", { kind: "refresh", projectIds: ["p", "q"] }), /Snapshot validation failed/);
  assert.equal(readFileSync(pFile, "utf8"), original);
  assert.equal(existsSync(snapshotPath("q", today())), false);
});

test("standalone rejects overlapping refreshes until the first agent settles", async () => {
  let release!: () => void;
  const agent = createStandaloneAgent(root, () => new Promise((resolve) => {
    release = () => resolve("source unavailable");
  }));
  const first = agent.dispatch("refresh", { kind: "refresh", projectIds: ["p"] });
  await assert.rejects(agent.dispatch("refresh", { kind: "refresh", projectIds: ["p"] }), /Already refreshing/);
  release();
  await assert.rejects(first, /source unavailable/);
});

test("standalone validates the date captured when the refresh was dispatched", async () => {
  const date = "2020-01-01";
  const agent = createStandaloneAgent(root, async (_root, prompt) => {
    const file = candidatePath(prompt);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(validSnapshot("p")));
    return "PROJECT_INTEL_REFRESH_OK";
  });
  assert.match((await agent.dispatch("refresh", { kind: "refresh", projectIds: ["p"], date }))!, /PROJECT_INTEL_REFRESH_OK/);
});

test("standalone rejects agent-reported source failures and returns draft output", async () => {
  const agent = createStandaloneAgent(dir, async () => "WorkIQ authentication failed");
  await assert.rejects(agent.dispatch("refresh", { kind: "refresh", projectIds: ["p"] }), /WorkIQ authentication failed/);
  assert.equal(await agent.dispatch("draft", { kind: "draft" }), "WorkIQ authentication failed");
});

test("missing Copilot CLI reports how to install and authenticate it", async () => {
  const oldPath = process.env.PATH;
  process.env.PATH = dir;
  try {
    const agent = createStandaloneAgent(dir);
    await assert.rejects(agent.dispatch("refresh", { kind: "refresh", projectIds: ["p"] }), /Install and sign in to Copilot CLI/);
  } finally { process.env.PATH = oldPath; }
});
