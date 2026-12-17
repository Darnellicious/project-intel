import assert from "node:assert/strict";
import { afterAll, beforeEach, test } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { readPackageRegistry, writePackageRegistry } from "../server/package-registry.ts";

const root = mkdtempSync(path.join(tmpdir(), "project-intel-registry-test-"));
const file = path.join(root, ".npmrc");
const publicRegistry = "https://registry.npmjs.org/";
const feed = "https://pkgs.dev.azure.com/example/project/_packaging/packages/npm/registry/";

beforeEach(() => {
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "project-intel", private: true }));
  writeFileSync(file, `registry=${publicRegistry}\n`);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("registry changes persist only in the source npmrc and can restore public npm", () => {
  const unrelated = "# keep local settings\r\n@other:registry=https://packages.example/\r\nstrict-ssl=true\r\n";
  writeFileSync(file, `${unrelated}registry=${publicRegistry}\r\nregistry=${publicRegistry}\r\n`);
  assert.equal(readPackageRegistry(root).registry, publicRegistry);
  assert.equal(writePackageRegistry(root, { registry: feed.slice(0, -1) }).registry, feed);
  assert.equal(readFileSync(file, "utf8"), `${unrelated}registry=${feed}\r\n`);
  assert.deepEqual(readPackageRegistry(root), { available: true, file, registry: feed });
  writePackageRegistry(root, { registry: publicRegistry });
  assert.equal(readFileSync(file, "utf8"), `${unrelated}registry=${publicRegistry}\r\n`);
  const orgFeed = "https://pkgs.dev.azure.com/example/_packaging/packages/npm/registry/";
  assert.equal(writePackageRegistry(root, { registry: orgFeed }).registry, orgFeed);
});

test.skipIf(!process.env.npm_execpath)("npm uses the saved source registry with the existing lockfile host replacement policy", () => {
  const npm = process.env.npm_execpath!;
  writePackageRegistry(root, { registry: feed });
  const config = (key: string) => execFileSync(process.execPath, [npm, "config", "get", key], {
    cwd: root, encoding: "utf8",
  }).trim();
  assert.equal(config("registry"), feed);
  assert.equal(config("replace-registry-host"), "npmjs");
  writePackageRegistry(root, { registry: publicRegistry });
  assert.equal(config("registry"), publicRegistry);
});

test("unsafe URLs and credential fields are rejected without changing npm configuration", () => {
  const original = readFileSync(file, "utf8");
  for (const registry of [
    "", null, 123, "http://pkgs.dev.azure.com/org/_packaging/feed/npm/registry/",
    "https://evil.example/org/_packaging/feed/npm/registry/",
    "https://pkgs.dev.azure.com.evil.example/org/_packaging/feed/npm/registry/",
    feed + "?token=secret", feed + "#fragment",
    feed.replace("https://", "https://user:secret@"),
    feed + "\n//pkgs.dev.azure.com/:_authToken=secret",
    feed.replace("/project/", "/../"), feed.replace("/project/", "/%2e%2e/"),
    feed.replace("/project/", "/%ZZ/"),
    feed.replace("/packages/", "/packages@/"), feed.replace("/packages/", "/packages@Release@Other/"),
    feed.replace("/example/", "/example@Release/"),
  ]) {
    assert.throws(() => writePackageRegistry(root, { registry }));
    assert.equal(readFileSync(file, "utf8"), original);
  }
  assert.throws(() => writePackageRegistry(root, { registry: feed, token: "secret" }), /authentication outside/);
});

test("feed views are accepted while unknown current registries stay private and replaceable", () => {
  for (const view of ["Release", "Prerelease", "Local"]) {
    const registry = feed.replace("/packages/", `/packages@${view}/`);
    assert.equal(writePackageRegistry(root, { registry }).registry, registry);
    assert.equal(readPackageRegistry(root).registry, registry);
  }
  writeFileSync(file, "registry=https://user:secret@custom.example/npm/\n");
  assert.deepEqual(readPackageRegistry(root), { available: true, file, registry: null });
  assert.equal(writePackageRegistry(root, { registry: feed }).registry, feed);
});

test("quoted registry values and inline comments are read using npmrc syntax", () => {
  for (const value of [`"${feed}"`, `'${feed}'`, `${feed} # local feed`, `${feed} ; local feed`]) {
    writeFileSync(file, `registry=${value}\n`);
    assert.equal(readPackageRegistry(root).registry, feed);
  }
  writeFileSync(file, `registry="${feed}#private"\n`);
  assert.equal(readPackageRegistry(root).registry, null);
});

test.skipIf(process.platform !== "win32")("Windows refuses to copy credential settings into a replacement npmrc", () => {
  for (const key of ["//pkgs.dev.azure.com/:_authToken", '"//pkgs.dev.azure.com/:_authToken"', "_auth", "_password", "username", "keyfile", "cert"]) {
    const original = `registry=${publicRegistry}\n${key}=private-value\n`;
    writeFileSync(file, original);
    assert.throws(() => writePackageRegistry(root, { registry: feed }), /credential-bearing/);
    assert.equal(readFileSync(file, "utf8"), original);
    assert.equal(readdirSync(root).some((name) => name.endsWith(".tmp")), false);
  }
});

test("a valid checkout without npmrc remains configurable and creates a local override", () => {
  rmSync(file);
  assert.deepEqual(readPackageRegistry(root), { available: true, file, registry: publicRegistry });
  assert.equal(writePackageRegistry(root, { registry: feed }).registry, feed);
  assert.equal(readFileSync(file, "utf8"), `registry=${feed}\n`);
  assert.equal(readPackageRegistry(root).registry, feed);
});

test("prebuilt plugins cannot write npm configuration and missing registry uses public npm", () => {
  assert.deepEqual(readPackageRegistry(), { available: false, file: null, registry: null });
  const plugin = path.join(root, "prebuilt");
  mkdirSync(plugin, { recursive: true });
  assert.equal(readPackageRegistry(plugin).available, false);
  assert.throws(() => writePackageRegistry(plugin, { registry: feed }), /source checkout/);
  writeFileSync(file, "# no registry override\n");
  assert.equal(readPackageRegistry(root).registry, publicRegistry);
  writePackageRegistry(root, { registry: feed });
  assert.equal(readFileSync(file, "utf8"), `# no registry override\nregistry=${feed}\n`);
});

test("registry API enforces same-origin writes, validates JSON, and returns persisted settings", async () => {
  process.env.PROJECT_INTEL_DATA = path.join(root, "data");
  const { handleApi } = await import("../server/api.ts");
  const ctx = { sourceRoot: root, playbook: "", dispatch: async () => undefined };
  const server = createServer((req, res) => void handleApi(req, res, ctx));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const put = (body: string, requestOrigin = origin) => fetch(`${origin}/api/package-registry`, {
    method: "PUT", headers: { Origin: requestOrigin, "Content-Type": "application/json" }, body,
  });
  try {
    assert.equal((await put(JSON.stringify({ registry: feed }), "http://evil.example")).status, 403);
    assert.equal((await put("{broken")).status, 400);
    assert.equal((await put(JSON.stringify({ registry: "https://evil.example/" }))).status, 400);
    const saved = await put(JSON.stringify({ registry: feed }));
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).registry, feed);
    const read = await fetch(`${origin}/api/package-registry`);
    assert.equal((await read.json()).registry, feed);
    assert.equal(readFileSync(file, "utf8"), `registry=${feed}\n`);
    ctx.sourceRoot = path.join(root, "missing");
    assert.equal((await (await fetch(`${origin}/api/package-registry`)).json()).available, false);
    assert.equal((await put(JSON.stringify({ registry: feed }))).status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
