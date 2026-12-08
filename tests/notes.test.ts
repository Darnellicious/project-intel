import assert from "node:assert/strict";
import { afterAll, test, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { isCancelledError, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MarkdownPreview } from "../src/components/MarkdownPreview.ts";
import { useSaveProjectNotes } from "../src/lib/api.ts";
import type { ProjectNotes } from "../shared/types.ts";

const dir = mkdtempSync(path.join(tmpdir(), "project-intel-notes-test-"));
process.env.PROJECT_INTEL_DATA = dir;
const { readProjectNotes, writeConfig } = await import("../server/store.ts");
const { handleApi, requestRefresh } = await import("../server/api.ts");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("saving notes prevents an older in-flight query from overwriting the saved text", async () => {
  const client = new QueryClient();
  const queryKey = ["project-notes", "p"];
  client.setQueryData(queryKey, { text: "previous notes" });
  const staleResponse = Promise.withResolvers<ProjectNotes>();
  const inFlight = client.fetchQuery({ queryKey, queryFn: () => staleResponse.promise })
    .catch((error: unknown) => {
      assert.ok(isCancelledError(error));
    });
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ text: "saved notes" }));

  let saveNotes!: ReturnType<typeof useSaveProjectNotes>["mutateAsync"];
  function CaptureMutation() {
    saveNotes = useSaveProjectNotes("p").mutateAsync;
    return null;
  }
  renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(CaptureMutation)));
  try {
    await saveNotes("saved notes");
    staleResponse.resolve({ text: "previous notes" });
    await inFlight;
    assert.deepEqual(client.getQueryData(queryKey), { text: "saved notes" });
  } finally {
    staleResponse.resolve({ text: "previous notes" });
    client.clear();
  }
});

test("notes API isolates projects, preserves exact text through refresh and rename, and reports failures", async () => {
  const config = {
    me: { name: "", aliases: [] },
    projects: [
      { id: "p", name: "One", keywords: [], channels: [], active: true },
      { id: "../outside", name: "Two", keywords: [], channels: [], active: true },
    ],
  };
  writeConfig(config);
  const server = createServer((req, res) => void handleApi(req, res, { dispatch: async () => {}, playbook: "" }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const notesUrl = (id: string) => `${origin}/api/project/${encodeURIComponent(id)}/notes`;
  const put = (id: string, text: unknown, headers: Record<string, string> = {}) => fetch(notesUrl(id), {
    method: "PUT", headers: { "Content-Type": "application/json", Origin: origin, ...headers }, body: JSON.stringify({ text }),
  });
  try {
    assert.deepEqual(await (await fetch(notesUrl("p"))).json(), { text: "" });
    assert.equal((await fetch(notesUrl("unknown"))).status, 404);
    assert.equal((await put("unknown", "bad")).status, 404);
    assert.equal((await put("p", 123)).status, 400);
    assert.equal((await put("p", "bad", { Origin: "http://evil.example" })).status, 403);
    const text = "# Heading\r\n\r\n- item\n\n```js\nx < 2\n```\n \n";
    assert.equal((await put("p", text)).status, 200);
    assert.equal((await put("../outside", "other")).status, 200);
    assert.equal(readProjectNotes("p"), text);
    assert.equal(readProjectNotes("../outside"), "other");
    const filename = `${createHash("sha256").update("../outside").digest("hex")}.md`;
    assert.equal(readFileSync(path.join(dir, "notes", filename), "utf8"), "other");
    assert.equal((await fetch(notesUrl("p")).then((r) => r.json())).text, text);

    await requestRefresh({ dispatch: async () => {}, playbook: "" }, ["p"]);
    config.projects[0].name = "Renamed";
    writeConfig(config);
    mkdirSync(path.join(dir, "snapshots", "p"), { recursive: true });
    writeFileSync(path.join(dir, "snapshots", "p", "2026-01-01.json"), "{}");
    assert.equal(readProjectNotes("p"), text);
    assert.equal((await put("p", "")).status, 200);
    assert.equal(readProjectNotes("p"), "");
    assert.equal(readProjectNotes("../outside"), "other");

    const failingFile = path.join(dir, "notes", `${createHash("sha256").update("p").digest("hex")}.md`);
    rmSync(failingFile);
    mkdirSync(failingFile);
    const failed = await put("p", "retain this draft");
    assert.equal(failed.status, 500);
    assert.ok((await failed.json()).error);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});

test("Markdown preview renders common syntax without executing HTML or unsafe links", () => {
  const html = renderToStaticMarkup(createElement(MarkdownPreview, { text: [
    "# Heading", "", "- one", "- two", "", "[safe](https://example.com)",
    "[unsafe](javascript:alert%281%29)", "", "```js", "<script>alert(1)</script>", "```",
    "", "<script>alert(2)</script>", "![tracking](https://example.com/pixel)",
  ].join("\n") }));
  assert.match(html, /<h1>Heading<\/h1>/);
  assert.match(html, /<ul>/);
  assert.match(html, /href="https:\/\/example.com"/);
  assert.match(html, /<pre><code class="language-js">/);
  assert.doesNotMatch(html, /<script|javascript:|<img/);
});
