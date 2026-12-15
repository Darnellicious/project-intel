import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, test, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { isCancelledError, QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { appendDiscoveredProject, parseSetupDraft, setupFields, type Discovery, type SetupDraft } from "../shared/discovery.ts";
import type { Project, ProjectsConfig } from "../shared/types.ts";
import { useDiscoveryActions } from "../src/lib/api.ts";

const dir = mkdtempSync(path.join(tmpdir(), "project-intel-discovery-"));
process.env.PROJECT_INTEL_DATA = dir;
const { readConfig, writeConfig } = await import("../server/store.ts");
const { createDiscoveryService, discoveryArgs } = await import("../server/discovery.ts");
const { handleApi } = await import("../server/api.ts");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function draft(): SetupDraft {
  return {
    details: { name: "Sample", description: null, keywords: ["sample"], channels: null, people: null, adoHints: null, lookbackDays: null },
    evidence: { name: [{ title: "Setup prompt" }], description: [], keywords: [{ title: "Setup prompt" }],
      channels: [], people: [], adoHints: [], lookbackDays: [] },
    warnings: ["Teams connector unavailable; channels and people are unknown."],
  };
}
const project: Project = { id: "existing", name: "Existing", keywords: [], channels: [], active: true };
const config = (): ProjectsConfig => ({ me: { name: "User", aliases: [] }, projects: [{ ...project }] });
async function settled(service: ReturnType<typeof createDiscoveryService>, id: string) {
  await vi.waitFor(() => assert.notEqual(service.get(id).state, "running"));
  return service.get(id);
}

test("strict draft validation retains unknowns and provenance and rejects unsafe or fabricated shapes", () => {
  assert.deepEqual(parseSetupDraft(draft()), draft());
  for (const change of [
    { details: { ...draft().details, name: "" } },
    { details: { ...draft().details, channels: "General" } },
    { details: { ...draft().details, channels: [] } },
    { details: { ...draft().details, lookbackDays: 0 } },
    { details: { ...draft().details, lookbackDays: 91 } },
    { details: { ...draft().details, lookbackDays: 1.5 } },
    { details: { ...draft().details, id: "overwrite" } },
    { details: { name: "Missing fields" } },
    { evidence: { ...draft().evidence, name: [] } },
    { evidence: { ...draft().evidence, name: [{ title: "Bad", url: "javascript:alert(1)" }] } },
    { evidence: { ...draft().evidence, name: [{ url: "https://example.com" }] } },
    { warnings: "Unavailable" },
  ]) {
    assert.throws(() => parseSetupDraft({ ...draft(), ...change }));
  }
});

test("each request runs in a distinct session; repeated starts and confirmation are idempotent", async () => {
  writeConfig(config());
  const calls: { id: string; prompt: string }[] = [];
  const service = createDiscoveryService(async (id, prompt) => {
    calls.push({ id, prompt });
    return JSON.stringify(draft());
  });
  const id = randomUUID();
  const other = randomUUID();
  const first = service.start(id, "Discover Sample");
  assert.equal(first.state, "running");
  assert.equal(service.start(id, "Discover Sample").id, id);
  service.start(other, "Another project");
  assert.throws(() => service.start(id, "Changed prompt"), /another prompt/);
  assert.throws(() => service.confirm(id, draft().details), /completed discovery/);
  await settled(service, id);
  await settled(service, other);
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].id, calls[1].id);
  assert.notEqual(calls[0].id, id);
  assert.equal(calls[0].id, first.sessionId);
  assert.match(calls[0].prompt, /Discover Sample/);
  assert.equal(readConfig().projects.length, 1, "discovery must not save a partial project");

  writeConfig({ ...config(), projects: [project, { ...project, id: "concurrently-added", name: "New" }] });
  const confirmed = service.confirm(id, { ...draft().details, name: "Reviewed name", people: ["Confirmed person"] });
  assert.equal(confirmed.state, "saved");
  assert.equal(confirmed.project?.name, "Reviewed name");
  assert.equal(confirmed.project?.lookbackDays, 14);
  assert.deepEqual(confirmed.project?.channels, []);
  assert.deepEqual(confirmed.project?.people, ["Confirmed person"]);
  const savedId = confirmed.project!.id;
  assert.equal(service.confirm(id, { ...draft().details, name: "Do not overwrite" }).project?.id, savedId);
  assert.equal(readConfig().projects.length, 3);
  assert.equal(readConfig().projects[2].name, "Reviewed name");
  const restarted = createDiscoveryService(async () => JSON.stringify(draft()));
  assert.throws(() => restarted.start(id, "Discover Sample"), /already has a saved project/);

  const second = service.confirm(other, draft().details).project!;
  assert.notEqual(second.id, savedId, "same names must not collide");
});

test("cancellation aborts only its own session and discards late results; retry uses a fresh session", async () => {
  writeConfig(config());
  const deferred = Promise.withResolvers<string>();
  const signals: AbortSignal[] = [];
  const service = createDiscoveryService(async (_id, _prompt, signal) => {
    signals.push(signal);
    return deferred.promise;
  });
  const id = randomUUID();
  service.start(id, "Keep this prompt");
  await vi.waitFor(() => assert.equal(signals.length, 1));
  assert.equal(service.cancel(id).state, "cancelled");
  assert.equal(signals[0].aborted, true);
  assert.throws(() => service.confirm(id, draft().details), /completed discovery/);
  const retryId = randomUUID();
  const retry = service.start(retryId, "Keep this prompt");
  deferred.resolve(JSON.stringify(draft()));
  await settled(service, retryId);
  assert.equal(service.get(id).state, "cancelled");
  assert.equal(service.get(id).prompt, "Keep this prompt");
  assert.notEqual(retry.sessionId, service.get(id).sessionId);
  assert.equal(signals[1].aborted, false);
  assert.equal(readConfig().projects.length, 1);
  assert.equal(service.cancel(retryId).state, "cancelled", "a ready draft can also be discarded");
});

test("malformed agent output and connector failures are explicit failures, not projects", async () => {
  writeConfig(config());
  for (const run of [
    async () => "not JSON",
    async () => JSON.stringify({ details: { name: "Incomplete" } }),
    async () => { throw new Error("WorkIQ authentication unavailable"); },
  ]) {
    const service = createDiscoveryService(run);
    const id = randomUUID();
    service.start(id, "Original prompt");
    const result = await settled(service, id);
    assert.equal(result.state, "failed");
    assert.match(result.progress, /no project was saved/);
    assert.equal(result.prompt, "Original prompt");
    assert.throws(() => service.confirm(id, draft().details), /completed discovery/);
  }
  assert.equal(readConfig().projects.length, 1);
});

test("confirmation validates edits and a failed disk write can be retried without duplicates", async () => {
  writeConfig(config());
  const service = createDiscoveryService(async () => JSON.stringify(draft()));
  const id = randomUUID();
  service.start(id, "Sample");
  await settled(service, id);
  assert.throws(() => service.confirm(id, { ...draft().details, name: null }), /project name/);
  assert.throws(() => service.confirm(id, { ...draft().details, lookbackDays: 100 }), /Lookback/);
  const blocked = path.join(dir, `intel-config.json.${process.pid}.tmp`);
  mkdirSync(blocked);
  try {
    assert.throws(() => service.confirm(id, draft().details));
    assert.equal(service.get(id).state, "ready");
    assert.equal(readConfig().projects.length, 1);
  } finally { rmSync(blocked, { recursive: true }); }
  service.confirm(id, draft().details);
  service.confirm(id, draft().details);
  assert.equal(readConfig().projects.length, 2);
});

test("merging a saved discovery preserves unrelated unsaved fields and prevents duplicate insertion", () => {
  const local = { ...config(), me: { name: "Unsaved name", aliases: ["local"] },
    projects: [{ ...project, name: "Unsaved project edit" }, { ...project, id: "", name: "Unsaved manual project" }] };
  const discovered = { ...project, id: "discovered" };
  const merged = appendDiscoveredProject(local, discovered);
  assert.equal(merged.me, local.me);
  assert.equal(merged.projects[0], local.projects[0]);
  assert.equal(merged.projects[1], local.projects[1]);
  assert.equal(merged.projects[2], discovered);
  assert.equal(appendDiscoveredProject(merged, discovered), merged);
});

test("cancelling discovery prevents an older in-flight progress poll from restoring the running state", async () => {
  const client = new QueryClient();
  const id = randomUUID();
  const running: Discovery = { id, sessionId: randomUUID(), prompt: "Sample", state: "running", progress: "Gathering context" };
  const cancelled: Discovery = { ...running, state: "cancelled", progress: "Cancelled" };
  const queryKey = ["discovery", id];
  client.setQueryData(queryKey, running);
  const stale = Promise.withResolvers<Discovery>();
  const inFlight = client.fetchQuery({ queryKey, queryFn: () => stale.promise })
    .catch((error: unknown) => assert.ok(isCancelledError(error)));
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(cancelled));
  let cancel!: ReturnType<typeof useDiscoveryActions>["cancel"]["mutateAsync"];
  function CaptureActions() {
    cancel = useDiscoveryActions().cancel.mutateAsync;
    return null;
  }
  renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(CaptureActions)));
  try {
    await cancel(id);
    stale.resolve(running);
    await inFlight;
    assert.deepEqual(client.getQueryData(queryKey), cancelled);
  } finally {
    stale.resolve(running);
    client.clear();
  }
});

test("a lost confirmation response rechecks the server instead of leaving a stale unsaved job", async () => {
  const client = new QueryClient();
  const id = randomUUID();
  const ready: Discovery = { id, sessionId: randomUUID(), prompt: "Sample", state: "ready", progress: "Review", draft: draft() };
  const saved: Discovery = { ...ready, state: "saved", progress: "Saved", project: { ...project, id: `project-${id}` } };
  const queryKey = ["discovery", id];
  client.setQueryData(queryKey, ready);
  let server = ready;
  const observer = new QueryObserver(client, { queryKey, queryFn: async () => server, staleTime: Infinity });
  const unsubscribe = observer.subscribe(() => {});
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    server = saved;
    throw new TypeError("Lost save response");
  });
  let confirm!: ReturnType<typeof useDiscoveryActions>["confirm"]["mutateAsync"];
  function CaptureActions() {
    confirm = useDiscoveryActions().confirm.mutateAsync;
    return null;
  }
  renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(CaptureActions)));
  try {
    await assert.rejects(confirm({ id, details: draft().details }), /Lost save response/);
    assert.deepEqual(client.getQueryData(queryKey), saved);
  } finally {
    unsubscribe();
    client.clear();
  }
});

test("discovery exposes only retrieval tools and blocks shell/file writes even with inherited approvals", () => {
  const args = discoveryArgs(randomUUID(), "prompt");
  const available = args.find((arg) => arg.startsWith("--available-tools="))!.split("=")[1].split(",");
  assert.deepEqual(available, ["workiq-retrieve", "workiq-ask", "workiq-list_agents", "ado-search_workitem", "ado-wit_query", "ado-wit_work_item"]);
  assert.ok(args.includes("--deny-tool=shell,write"));
  assert.ok(args.includes("--disable-builtin-mcps"));
  assert.ok(!args.some((arg) => /--allow-all|--resume|--continue/.test(arg)));
});

test("HTTP discovery lifecycle uses shared routes without dispatching into the host conversation", async () => {
  writeConfig(config());
  const discovery = createDiscoveryService(async () => JSON.stringify(draft()));
  const dispatch = vi.fn(async () => {});
  const server = createServer((req, res) => void handleApi(req, res, { discovery, dispatch, playbook: "" }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const post = (route: string, value: unknown, from = origin) => fetch(`${origin}/api/discovery${route}`, {
    method: "POST", headers: { Origin: from, "Content-Type": "application/json" }, body: JSON.stringify(value),
  });
  try {
    const id = randomUUID();
    assert.equal((await post("", { requestId: id, prompt: "Sample" }, "http://evil.example")).status, 403);
    assert.equal((await post("", { requestId: "bad", prompt: "Sample" })).status, 400);
    assert.equal((await post("", null)).status, 400);
    assert.equal((await post("", { requestId: id, prompt: " " })).status, 400);
    assert.equal((await post("", { requestId: id, prompt: "x".repeat(10001) })).status, 400);
    const response = await post("", { requestId: id, prompt: "Sample" });
    assert.equal(response.status, 202);
    assert.equal((await response.json()).id, id);
    await settled(discovery, id);
    assert.equal((await fetch(`${origin}/api/discovery/${id}`).then((res) => res.json())).state, "ready");
    assert.equal((await post(`/${id}/confirm`, {})).status, 400);
    assert.equal((await post(`/${id}/confirm`, { ...draft().details, name: null })).status, 400);
    assert.equal((await post(`/${id}/confirm`, draft().details)).status, 200);
    assert.equal((await post(`/${id}/confirm`, draft().details)).status, 200);
    assert.equal(readConfig().projects.length, 2);
    assert.equal((await post(`/${randomUUID()}/cancel`, {})).status, 404);
    const next = randomUUID();
    await post("", { requestId: next, prompt: "Cancel me" });
    assert.equal((await post(`/${next}/cancel`, {})).status, 200);
    assert.equal((await post(`/${next}/confirm`, draft().details)).status, 409);
    assert.equal(dispatch.mock.calls.length, 0);
    assert.deepEqual(setupFields.filter((field) => discovery.get(id).draft?.details[field] === null),
      ["description", "channels", "people", "adoHints", "lookbackDays"]);
  } finally {
    discovery.stop();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
