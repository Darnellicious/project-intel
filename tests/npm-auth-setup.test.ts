import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, test } from "vitest";

const root = mkdtempSync(path.join(tmpdir(), "project-intel-npm-auth-test-"));
const script = fileURLToPath(new URL("../skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.ps1", import.meta.url));
const project = path.join(root, "source checkout");
mkdirSync(project);
writeFileSync(path.join(project, "package.json"), JSON.stringify({ name: "project-intel", private: true }));
const config = path.join(project, ".npmrc");
const feed = "https://pkgs.dev.azure.com/example/project/_packaging/feed/npm/registry/";
const run = (...args: string[]) => spawnSync("powershell.exe", ["-NoProfile", "-File", script, ...args], { encoding: "utf8" });
afterAll(() => rmSync(root, { recursive: true, force: true }));

test.skipIf(process.platform !== "win32")("provider check requires no installation or authentication and leaves the checkout unchanged", () => {
  const contents = `# source-only configuration\nregistry=${feed}\n`;
  writeFileSync(config, contents);
  const result = run("-ProjectRoot", project, "-CheckOnly");
  assert.equal(result.status, 0, result.stderr);
  const status = JSON.parse(result.stdout);
  assert.equal(status.provider, "@microsoft/artifacts-npm-credprovider");
  assert.equal(typeof status.installed, "boolean");
  assert.equal(status.authenticated, "not-checked");
  assert.equal(readFileSync(config, "utf8"), contents);
  assert.deepEqual(readdirSync(project).sort(), [".npmrc", "package.json"]);
});

test.skipIf(process.platform !== "win32")("setup rejects unsafe or non-Azure registries before any install or authentication", () => {
  for (const registry of [
    "https://registry.npmjs.org/", "http://pkgs.dev.azure.com/org/_packaging/feed/npm/registry/",
    feed + "?token=bad", feed.replace("https://", "https://user:pass@"),
    feed.replace("/project/", "/%2e%2e/"), "https://evil.example/",
  ]) {
    writeFileSync(config, `registry=${registry}\n`);
    const result = run("-ProjectRoot", project, "-CheckOnly");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /registry URL|Invalid Azure Artifacts/);
    assert.equal(readFileSync(config, "utf8"), `registry=${registry}\n`);
  }
});

test.skipIf(process.platform !== "win32")("setup never offers a download and rejects relative checkout paths", () => {
  writeFileSync(config, `registry=${feed}\n`);
  const flags = run("-ProjectRoot", project, "-Install", "-CheckOnly");
  assert.notEqual(flags.status, 0);
  assert.match(flags.stderr, /parameter.*Install/i);
  const relative = run("-ProjectRoot", "relative", "-CheckOnly");
  assert.notEqual(relative.status, 0);
  assert.match(relative.stderr, /absolute source checkout path/);
});
