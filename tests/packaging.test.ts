import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "vitest";
import { fileURLToPath } from "node:url";
import { packagePlugin, validatePlugin } from "../scripts/package-plugin.mjs";
import { verifyPackage } from "../scripts/verify-package.mjs";
import { syncMarketplace } from "../scripts/sync-marketplace.mjs";

const sourceRoot = fileURLToPath(new URL("..", import.meta.url));
const runtime = "extensions/project-intel";
const refresh = "skills/project-intel-refresh-v2";
const resources = [
  "plugin/.claude-plugin/plugin.json", ".mcp.json", "plugin/agency.json", "README.md", "LICENSE", "REFRESH.md",
  `${refresh}/SKILL.md`, `${refresh}/references/refresh-checkpoints.md`,
  `${refresh}/scripts/artifacts.py`, `${refresh}/scripts/validate_snapshot.py`,
  "skills/ado-auth-readiness/SKILL.md", "skills/ado-auth-readiness/references/identity-boundaries.md",
];
let root: string;

function packagedPath(file: string): string {
  if (file.startsWith("plugin/")) return file.slice("plugin/".length);
  return file === "REFRESH.md" || file === "extension.mjs" || file.startsWith("dist/") ? `${runtime}/${file}` : file;
}

function write(relative: string, content = relative): void {
  const target = path.join(root, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "project-intel-package-test-"));
  for (const file of resources) write(file, readFileSync(path.join(sourceRoot, file), "utf8"));
  write("extension.mjs", 'import { joinSession } from "@microsoft/copilot-sdk/extension";');
  write("dist/index.html", '<script type="module" src="/assets/app-12345678.js"></script><link href="/assets/app-12345678.css">');
  write("dist/assets/app-12345678.js");
  write("dist/assets/app-12345678.css");
  write("dist/.vite/manifest.json", JSON.stringify({
    "index.html": { file: "assets/app-12345678.js", isEntry: true, css: ["assets/app-12345678.css"] },
  }));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("packages both complete skills and built runtime without arbitrary development or user files", () => {
  const excluded = [
    "server/extension.ts", "node_modules/private/index.js", "snapshots/private.json", ".env",
    `${refresh}/tests/test_validate.py`, `${refresh}/scripts/__pycache__/validate.pyc`,
    `${refresh}/scripts/.env`, `${refresh}/references/private.json`, "skills/private/SKILL.md",
  ];
  for (const file of excluded) write(file);
  const output = packagePlugin(root);
  for (const file of resources) {
    const destination = packagedPath(file);
    assert.equal(readFileSync(path.join(output, destination), "utf8"), readFileSync(path.join(root, file), "utf8"));
  }
  for (const file of ["extension.mjs", "dist/index.html", "dist/assets/app-12345678.js", "dist/assets/app-12345678.css"]) {
    assert.equal(readFileSync(path.join(output, runtime, file), "utf8"), readFileSync(path.join(root, file), "utf8"));
  }
  for (const file of excluded) assert.equal(existsSync(path.join(output, file)), false, file);
  assert.equal(existsSync(path.join(output, "plugin")), false);
  assert.equal(validatePlugin(output).length, resources.length + 5);
});

test("Agency metadata is optional and its absence does not change standard resources", () => {
  rmSync(path.join(root, "plugin/agency.json"));
  const output = packagePlugin(root);
  assert.equal(existsSync(path.join(output, "agency.json")), false);
  assert.ok(validatePlugin(output).includes(`${runtime}/extension.mjs`));
  assert.doesNotThrow(() => verifyPackage(output));
});

test("missing required resources preserve the previous package", () => {
  const output = packagePlugin(root);
  for (const file of resources.filter((file) => file !== "plugin/agency.json").concat("extension.mjs", "dist/index.html")) {
    const original = readFileSync(path.join(root, file));
    rmSync(path.join(root, file));
    assert.throws(() => packagePlugin(root), /Missing plugin resource/, file);
    writeFileSync(path.join(root, file), original);
    assert.equal(readFileSync(path.join(output, runtime, "extension.mjs"), "utf8"),
      readFileSync(path.join(root, "extension.mjs"), "utf8"));
  }
});

test("empty packaged files are rejected without replacing the previous package", () => {
  const output = packagePlugin(root);
  const files = resources.concat("extension.mjs", "dist/index.html", "dist/.vite/manifest.json",
    "dist/assets/app-12345678.js", "dist/assets/app-12345678.css");
  for (const file of files) {
    const destination = packagedPath(file);
    const source = path.join(root, file);
    const packaged = path.join(output, destination);
    const original = readFileSync(source);
    writeFileSync(source, "");
    assert.throws(() => packagePlugin(root), /Empty plugin resource/, file);
    assert.deepEqual(readFileSync(packaged), original, file);
    writeFileSync(source, original);
    writeFileSync(packaged, "");
    assert.throws(() => validatePlugin(output), /Empty plugin resource/, file);
    writeFileSync(packaged, original);
  }
});

test("invalid staged metadata does not replace the previous package or leave a staging directory", () => {
  const output = packagePlugin(root);
  const manifest = readFileSync(path.join(output, ".claude-plugin/plugin.json"), "utf8");
  write("plugin/.claude-plugin/plugin.json", '{"name":"different-plugin","version":"0.1.0"}');
  assert.throws(() => packagePlugin(root), /Invalid Project Intel/);
  assert.equal(readFileSync(path.join(output, ".claude-plugin/plugin.json"), "utf8"), manifest);
  assert.deepEqual(readdirSync(path.join(root, ".output")), ["project-intel"]);
});

test("unexpected client resources and missing HTML dependencies fail packaging", () => {
  packagePlugin(root);
  for (const file of [".env", "private.json", "assets/.env", "assets/private.js", "assets/app-12345678.js.map"]) {
    write(`dist/${file}`, "not distributable");
    assert.throws(() => packagePlugin(root), /Unexpected client build resource/, file);
    rmSync(path.join(root, "dist", file));
  }
  write("dist/index.html", '<script src="/assets/missing-12345678.js"></script>');
  assert.throws(() => packagePlugin(root), /Missing referenced client asset/);
});

test("missing manifest chunk dependencies fail packaging and extracted validation", () => {
  write("dist/assets/app-12345678.js", 'import("./settings-12345678.js")');
  write("dist/assets/settings-12345678.js", 'import "./shared-12345678.js"');
  write("dist/assets/shared-12345678.js", "export const shared = true;");
  const manifest: Record<string, { file: string; isEntry?: boolean; dynamicImports?: string[]; imports?: string[] }> = {
    "index.html": { file: "assets/app-12345678.js", isEntry: true, dynamicImports: ["settings.tsx"] },
    "settings.tsx": { file: "assets/settings-12345678.js", imports: ["shared.ts"] },
    "shared.ts": { file: "assets/shared-12345678.js" },
  };
  write("dist/.vite/manifest.json", JSON.stringify(manifest));
  const output = packagePlugin(root);
  for (const file of ["settings-12345678.js", "shared-12345678.js"]) {
    const source = path.join(root, "dist/assets", file);
    const packaged = path.join(output, runtime, "dist/assets", file);
    const original = readFileSync(source);
    rmSync(source);
    assert.throws(() => packagePlugin(root), /Missing referenced client asset/, file);
    assert.deepEqual(readFileSync(packaged), original, file);
    writeFileSync(source, original);
    rmSync(packaged);
    assert.throws(() => validatePlugin(output), /Missing referenced client asset/, file);
    writeFileSync(packaged, original);
  }
  delete manifest["shared.ts"];
  write("dist/.vite/manifest.json", JSON.stringify(manifest));
  assert.throws(() => packagePlugin(root), /Missing client chunk in build manifest/);
  writeFileSync(path.join(output, runtime, "dist/.vite/manifest.json"), JSON.stringify(manifest));
  assert.throws(() => validatePlugin(output), /Missing client chunk in build manifest/);
});

test("missing manifest or unlisted JavaScript fails packaging and extracted validation", () => {
  const output = packagePlugin(root);
  const sourceManifest = path.join(root, "dist/.vite/manifest.json");
  const packagedManifest = path.join(output, runtime, "dist/.vite/manifest.json");
  const original = readFileSync(sourceManifest);
  rmSync(sourceManifest);
  assert.throws(() => packagePlugin(root), /Missing plugin resource/);
  assert.deepEqual(readFileSync(packagedManifest), original);
  writeFileSync(sourceManifest, original);
  rmSync(packagedManifest);
  assert.throws(() => validatePlugin(output), /Missing plugin resource/);
  writeFileSync(packagedManifest, original);
  write("dist/assets/unlisted-12345678.js", "export {};");
  assert.throws(() => packagePlugin(root), /Missing client asset in build manifest/);
  write(".output/project-intel/extensions/project-intel/dist/assets/unlisted-12345678.js", "export {};");
  assert.throws(() => validatePlugin(output), /Missing client asset in build manifest/);
});

test("linked resource directories cannot import files from outside the package", () => {
  packagePlugin(root);
  rmSync(path.join(root, refresh, "scripts"), { recursive: true });
  write("private/artifacts.py");
  write("private/validate_snapshot.py");
  symlinkSync(path.join(root, "private"), path.join(root, refresh, "scripts"), process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => packagePlugin(root), /Symbolic links are not allowed/);
});

test("validating an extracted package rejects injected files and modified MCP permissions", () => {
  const output = packagePlugin(root);
  write(".output/project-intel/credentials.json", "not distributable");
  assert.throws(() => validatePlugin(output), /Unexpected packaged resource: credentials\.json/);
  rmSync(path.join(output, "credentials.json"));
  const config = JSON.parse(readFileSync(path.join(output, ".mcp.json"), "utf8"));
  config.mcpServers.ado.headers["X-MCP-Readonly"] = "invalid";
  writeFileSync(path.join(output, ".mcp.json"), JSON.stringify(config));
  assert.throws(() => validatePlugin(output), /Invalid hosted WorkIQ or ADO/);
});

test("packaging rejects credential-bearing MCP settings and unsupported SDK imports", () => {
  const config = JSON.parse(readFileSync(path.join(root, ".mcp.json"), "utf8"));
  config.mcpServers.ado.headers.Authorization = "Bearer synthetic-test-value";
  write(".mcp.json", JSON.stringify(config));
  assert.throws(() => packagePlugin(root), /Invalid hosted WorkIQ or ADO/);
  delete config.mcpServers.ado.headers.Authorization;
  write(".mcp.json", JSON.stringify(config));
  write("extension.mjs", 'import { joinSession } from "@github/copilot-sdk/extension";');
  assert.throws(() => packagePlugin(root), /host-provided @microsoft\/copilot-sdk/);
});

test("packaging rejects a configured OAuth client ID in the distributable", () => {
  const config = JSON.parse(readFileSync(path.join(root, ".mcp.json"), "utf8"));
  config.mcpServers.workiq.oauthClientId = "00000000-0000-4000-8000-000000000001";
  write(".mcp.json", JSON.stringify(config));
  assert.throws(() => packagePlugin(root), /Invalid hosted WorkIQ or ADO/);
});

test("repackaging removes obsolete files and copies the new build", () => {
  const output = packagePlugin(root);
  write(".output/project-intel/extensions/project-intel/dist/assets/obsolete-12345678.js");
  write("dist/assets/app-12345678.js", "new build");
  assert.equal(packagePlugin(root), output);
  assert.equal(readFileSync(path.join(output, runtime, "dist/assets/app-12345678.js"), "utf8"), "new build");
  assert.equal(existsSync(path.join(output, runtime, "dist/assets/obsolete-12345678.js")), false);
});

test("installed Python helpers retain resources, validate synthetic candidates, and fail without changing published data", () => {
  const output = packagePlugin(root);
  const scripts = path.join(output, refresh, "scripts");
  const python = process.platform === "win32" ? "python" : "python3";
  const snapshot = {
    projectId: "p", generatedAt: "2026-12-07T12:00:00Z", windowDays: 14, summary: "Synthetic evidence",
    health: "yellow", healthReason: "Synthetic coverage only", changes: [], items: [], backlog: [],
    stakeholders: [], workItems: [], sources: [{ id: "s", type: "other", title: "Synthetic", url: "https://example.org/source" }],
    artifacts: [{ title: "Plan", url: "https://example.org/plan", sourceIds: ["s"] }],
  };
  write("published.json", JSON.stringify(snapshot));
  write("candidate.json", JSON.stringify({ ...snapshot, artifacts: [] }));
  const previous = path.join(root, "published.json");
  const candidate = path.join(root, "candidate.json");
  const run = (script: string, ...args: string[]) =>
    spawnSync(python, [path.join(scripts, script), ...args], { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  const first = run("artifacts.py", previous);
  assert.equal(first.status, 0, first.stderr);
  const published = readFileSync(previous, "utf8");
  const merge = run("artifacts.py", candidate, "--previous", previous);
  assert.equal(merge.status, 0, merge.stderr || String(merge.error));
  assert.equal(JSON.parse(readFileSync(candidate, "utf8")).artifacts.length, 1);
  const valid = run("validate_snapshot.py", candidate, "--project", "p", "--previous", previous);
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  write("candidate.json", JSON.stringify({ projectId: "p" }));
  assert.equal(run("validate_snapshot.py", candidate, "--project", "p").status, 1);
  assert.equal(run("validate_snapshot.py", path.join(root, "missing.json"), "--project", "p").status, 2);
  assert.equal(run("artifacts.py", candidate, "--previous", path.join(root, "missing.json")).status, 1);
  assert.equal(readFileSync(previous, "utf8"), published);
});

test("verifies the generated distributable", () => {
  assert.doesNotThrow(() => verifyPackage(packagePlugin(root)));
});

function marketplace(): void {
  write(".github/plugin/marketplace.json",
    readFileSync(path.join(sourceRoot, ".github/plugin/marketplace.json"), "utf8"));
}

test("marketplace points to a complete, self-contained plugin and detects stale resources", () => {
  marketplace();
  write("plugin/.gitattributes", "* -text -filter -ident\n");
  assert.throws(() => syncMarketplace(root, { check: true }), /out of date/);
  syncMarketplace(root);
  assert.doesNotThrow(() => verifyPackageAfterMetadata());
  assert.doesNotThrow(() => syncMarketplace(root, { check: true }));
  write("plugin/extensions/project-intel/dist/assets/obsolete-12345678.js", "old chunk");
  assert.throws(() => syncMarketplace(root, { check: true }), /out of date/);
  write("dist/assets/app-12345678.js", "new chunk");
  syncMarketplace(root);
  assert.equal(existsSync(path.join(root, "plugin/extensions/project-intel/dist/assets/obsolete-12345678.js")), false);
  assert.equal(readFileSync(path.join(root, "plugin/extensions/project-intel/dist/assets/app-12345678.js"), "utf8"), "new chunk");
  assert.equal(readFileSync(path.join(root, "plugin/.gitattributes"), "utf8"), "* -text -filter -ident\n");
  write("plugin/.mcp.json", "{}");
  assert.throws(() => syncMarketplace(root, { check: true }), /out of date/);
  syncMarketplace(root);
  assert.doesNotThrow(() => syncMarketplace(root, { check: true }));
});

function verifyPackageAfterMetadata(): void {
  rmSync(path.join(root, "plugin/.gitattributes"));
  try {
    validatePlugin(path.join(root, "plugin"));
    verifyPackage(path.join(root, "plugin"));
  } finally {
    write("plugin/.gitattributes", "* -text -filter -ident\n");
  }
}

test("marketplace sync rejects invalid catalogs, unexpected files, and linked destinations", () => {
  marketplace();
  write(".github/plugin/marketplace.json", '{"name":"project-intel","owner":{"name":"Test"},"plugins":[{"name":"project-intel","source":"../elsewhere"}]}');
  assert.throws(() => syncMarketplace(root), /Invalid Project Intel marketplace/);
  marketplace();
  write("plugin/private.json", "do not remove");
  assert.throws(() => syncMarketplace(root), /Unexpected marketplace resource/);
  assert.equal(readFileSync(path.join(root, "plugin/private.json"), "utf8"), "do not remove");
  rmSync(path.join(root, "plugin/private.json"));
  mkdirSync(path.join(root, "private"));
  symlinkSync(path.join(root, "private"), path.join(root, "plugin/extensions"), process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => syncMarketplace(root), /Linked marketplace resource/);
});

test("archives and verifies a generated package with the Vite manifest", () => {
  for (const file of ["package.json", "package-lock.json"]) {
    write(file, readFileSync(path.join(sourceRoot, file), "utf8"));
  }
  const output = packagePlugin(root);
  const version = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version;
  const python = process.platform === "win32" ? "python" : "python3";
  const script = path.join(sourceRoot, "scripts/release-plugin.py");
  const directory = path.join(root, "releases");
  for (const command of ["archive", "verify"]) {
    const result = spawnSync(python, [script, command, "--root", root, "--directory", directory, "--tag", `v${version}`],
      { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    assert.equal(result.status, 0, result.stdout + result.stderr || String(result.error));
  }
  assert.ok(existsSync(path.join(output, runtime, "dist/.vite/manifest.json")));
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
  const output = packagePlugin(root);
  write(".output/project-intel/extensions/project-intel/extension.mjs", "");

  assert.throws(() => verifyPackage(output), /Missing or empty packaged file/);
});

test("rejects missing built JavaScript assets", () => {
  const output = packagePlugin(root);
  rmSync(path.join(output, "extensions/project-intel/dist/assets/app-12345678.js"));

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
