import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { packagePlugin } from "../scripts/package-plugin.mjs";
import { verifyPackage } from "../scripts/verify-package.mjs";

let root: string;

test("declares hosted WorkIQ and read-only Azure DevOps refresh connections", () => {
  const config = JSON.parse(readFileSync(fileURLToPath(new URL("../.mcp.json", import.meta.url)), "utf8"));
  assert.equal(config.mcpServers.workiq.type, "http");
  assert.equal(new URL(config.mcpServers.workiq.url).protocol, "https:");
  assert.equal(config.mcpServers.ado.type, "http");
  assert.equal(new URL(config.mcpServers.ado.url).protocol, "https:");
  assert.equal(config.mcpServers.ado.headers["X-MCP-Toolsets"], "wit,repos");
  assert.equal(config.mcpServers.ado.headers["X-MCP-Readonly"], "true");
});

function write(relative: string, content = relative): void {
  const target = path.join(root, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "project-intel-package-test-"));
  for (const file of [
    ".claude-plugin/plugin.json",
    "agency.json",
    ".mcp.json",
    "README.md",
    "LICENSE",
    "extension.mjs",
    "dist/index.html",
    "dist/assets/app.js",
    "REFRESH.md",
    "skills/refresh/SKILL.md",
    "skills/refresh/references/checkpoints.md",
    "skills/refresh/scripts/validate.py",
    "skills/project-intel-refresh-v2/SKILL.md",
    "skills/project-intel-refresh-v2/scripts/validate_snapshot.py",
    "skills/ado-auth-readiness/SKILL.md",
  ]) {
    write(file);
  }
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("packages root build artifacts beside the playbook without development or user data", () => {
  for (const file of [
    "server/extension.ts",
    "node_modules/private/index.js",
    "snapshots/private.json",
    ".env",
    "skills/refresh/tests/test_validate.py",
    "skills/refresh/scripts/__pycache__/validate.pyc",
  ]) {
    write(file);
  }

  const output = packagePlugin(root);
  for (const file of [
    ".claude-plugin/plugin.json",
    "agency.json",
    ".mcp.json",
    "skills/refresh/SKILL.md",
    "skills/refresh/references/checkpoints.md",
    "skills/refresh/scripts/validate.py",
  ]) {
    assert.equal(readFileSync(path.join(output, file), "utf8"), file);
  }
  for (const file of ["extension.mjs", "dist/index.html", "dist/assets/app.js", "REFRESH.md"]) {
    assert.equal(readFileSync(path.join(output, "extensions/project-intel", file), "utf8"), file);
  }
  for (const file of [
    "server", "node_modules", "snapshots", ".env",
    "skills/refresh/tests", "skills/refresh/scripts/__pycache__",
  ]) {
    assert.equal(existsSync(path.join(output, file)), false, file);
  }
});

test("a missing build artifact preserves the previous package", () => {
  const output = packagePlugin(root);
  rmSync(path.join(root, "dist/index.html"));

  assert.throws(() => packagePlugin(root), /Missing build artifact: dist\/index.html/);
  assert.equal(readFileSync(path.join(output, "extensions/project-intel/dist/index.html"), "utf8"), "dist/index.html");
});

test("a missing MCP configuration preserves the previous package", () => {
  const output = packagePlugin(root);
  rmSync(path.join(root, ".mcp.json"));

  assert.throws(() => packagePlugin(root), /Missing plugin configuration: \.mcp\.json/);
  assert.equal(readFileSync(path.join(output, ".mcp.json"), "utf8"), ".mcp.json");
});

test("repackaging removes obsolete files and copies the new build", () => {
  const output = packagePlugin(root);
  write(".output/project-intel/extensions/project-intel/dist/assets/obsolete.js");
  write("dist/assets/app.js", "new build");

  assert.equal(packagePlugin(root), output);
  assert.equal(readFileSync(path.join(output, "extensions/project-intel/dist/assets/app.js"), "utf8"), "new build");
  assert.equal(existsSync(path.join(output, "extensions/project-intel/dist/assets/obsolete.js")), false);
});

test("verifies the generated distributable", () => {
  assert.doesNotThrow(() => verifyPackage(packagePlugin(root)));
});

for (const missing of [
  ".mcp.json",
  "skills/ado-auth-readiness/SKILL.md",
  "extensions/project-intel/extension.mjs",
  "extensions/project-intel/dist/index.html",
]) {
  test(`rejects a distributable missing ${missing}`, () => {
    const output = packagePlugin(root);
    rmSync(path.join(output, missing));

    assert.throws(() => verifyPackage(output), /Missing or empty packaged file/);
  });
}

test("rejects a directory in place of a required file", () => {
  const output = packagePlugin(root);
  const manifest = path.join(output, ".claude-plugin/plugin.json");
  rmSync(manifest);
  mkdirSync(manifest);

  assert.throws(() => verifyPackage(output), /Missing or empty packaged file/);
});

test("rejects an empty runtime bundle", () => {
  write("extension.mjs", "");

  assert.throws(() => verifyPackage(packagePlugin(root)), /Missing or empty packaged file/);
});

test("rejects missing built JavaScript assets", () => {
  const output = packagePlugin(root);
  rmSync(path.join(output, "extensions/project-intel/dist/assets/app.js"));

  assert.throws(() => verifyPackage(output), /Missing nonempty packaged JavaScript asset/);
});

for (const forbidden of [
  "server/extension.ts",
  "node_modules/private/index.js",
  "snapshots/private.json",
  "skills/refresh/tests/test_validate.py",
  "skills/refresh/scripts/__pycache__/validate.pyc",
  "extensions/project-intel/.env.local",
]) {
  test(`rejects unwanted packaged content: ${forbidden}`, () => {
    packagePlugin(root);
    write(`.output/project-intel/${forbidden}`);

    assert.throws(() => verifyPackage(path.join(root, ".output/project-intel")), /Unexpected package root entry|Forbidden packaged content/);
  });
}
