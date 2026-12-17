import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "vitest";
import { fileURLToPath } from "node:url";
import { packagePlugin as buildPlugin, validatePlugin } from "../scripts/package-plugin.mjs";
import { verifyPackage } from "../scripts/verify-package.mjs";

const sourceRoot = fileURLToPath(new URL("..", import.meta.url));
const runtime = "extensions/project-intel";
const refresh = "skills/project-intel-refresh-v2";
const resources = [
  "plugin/.claude-plugin/plugin.json", ".mcp.json", "plugin/agency.json", "README.md", "LICENSE", "REFRESH.md",
  `${refresh}/SKILL.md`, `${refresh}/references/refresh-checkpoints.md`,
  `${refresh}/scripts/artifacts.py`, `${refresh}/scripts/validate_snapshot.py`,
  "skills/ado-auth-readiness/SKILL.md", "skills/ado-auth-readiness/references/identity-boundaries.md",
  "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.ps1",
  "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs",
];
let root: string;
const packagePlugin = (directory: string) => buildPlugin(directory, path.join(directory, "provider-input"), "win32-x64");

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
  write("scripts/artifacts-npm-credprovider.cmd", readFileSync(path.join(sourceRoot, "scripts/artifacts-npm-credprovider.cmd"), "utf8"));
  for (const file of ["artifacts-npm-credprovider", "artifacts-npm-credprovider.mjs"]) {
    write(`scripts/${file}`, readFileSync(path.join(sourceRoot, "scripts", file), "utf8"));
  }
  write("provider-input/package.json", JSON.stringify({
    name: "@microsoft/artifacts-npm-credprovider", version: "1.2.1", license: "MIT", type: "module",
  }));
  for (const file of ["LICENSE.txt", "README.md", "dist/resources/resources.json"]) write(`provider-input/${file}`);
  write("provider-input/bin/index.js", 'console.log("Synthetic provider --help");');
  write("provider-input/dist/artifacts-npm-credprovider.cjs", 'console.log("Synthetic provider");');
  const native = "provider-input/node_modules/@microsoft/artifacts-credprovider-win-x64";
  write(`${native}/package.json`, JSON.stringify({
    name: "@microsoft/artifacts-credprovider-win-x64", version: "2.0.5", license: "MIT",
  }));
  for (const file of [
    "LICENSE.txt", "README.md", "index.js", "bin/CredentialProvider.Microsoft.exe", "bin/CredentialProvider.Microsoft.dll",
    "bin/CredentialProvider.Microsoft.deps.json", "bin/CredentialProvider.Microsoft.runtimeconfig.json",
    "bin/hostfxr.dll", "bin/hostpolicy.dll", "bin/coreclr.dll", "bin/System.Private.CoreLib.dll",
    "bin/msalruntime.dll", "bin/LICENSE", "bin/ThirdPartyNotices.txt",
  ]) write(`${native}/${file}`);
  write("extension.mjs", 'import { joinSession } from "@microsoft/copilot-sdk/extension";');
  write("dist/index.html", '<script type="module" src="/assets/app-12345678.js"></script><link href="/assets/app-12345678.css">');
  write("dist/assets/app-12345678.js");
  write("dist/assets/app-12345678.css");
  write("dist/.vite/manifest.json", JSON.stringify({
    "index.html": { file: "assets/app-12345678.js", isEntry: true, css: ["assets/app-12345678.css"] },
  }));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

for (const platform of ["linux-x64", "linux-arm64"]) {
  test(`packages and validates the ${platform} provider without Windows binaries`, () => {
    const native = `provider-input/node_modules/@microsoft/artifacts-credprovider-${platform}`;
    write(`${native}/package.json`, JSON.stringify({
      name: `@microsoft/artifacts-credprovider-${platform}`, version: "2.0.5", license: "MIT",
    }));
    for (const file of [
      "LICENSE.txt", "README.md", "index.js", "bin/CredentialProvider.Microsoft", "bin/CredentialProvider.Microsoft.dll",
      "bin/CredentialProvider.Microsoft.deps.json", "bin/CredentialProvider.Microsoft.runtimeconfig.json",
      "bin/libhostfxr.so", "bin/libhostpolicy.so", "bin/libcoreclr.so", "bin/libmsalruntime.so", "bin/createdump",
      "bin/System.Private.CoreLib.dll", "bin/LICENSE", "bin/ThirdPartyNotices.txt",
    ]) write(`${native}/${file}`);
    write("provider-input/bin/index.js", `
      import { readFileSync, writeFileSync } from "node:fs";
      if (process.argv.includes("--help")) console.log("Synthetic provider --help");
      else {
        const config = process.argv[process.argv.indexOf("--config-file") + 1];
        if (!readFileSync(config, "utf8").startsWith("registry=https://pkgs.dev.azure.com/")) process.exit(2);
        if (!process.env.ARTIFACTS_NPM_CREDENTIAL_PROVIDER_PACKAGE_OVERRIDE.endsWith("runtime")) process.exit(3);
        writeFileSync(process.env.NPM_CONFIG_USERCONFIG, "synthetic-auth\\n");
      }
    `);
    const output = buildPlugin(root, path.join(root, "provider-input"), platform);
    const files = validatePlugin(output);
    assert.ok(files.includes("providers/azure-artifacts/runtime/bin/libcoreclr.so"));
    assert.ok(files.includes("providers/azure-artifacts/artifacts-npm-credprovider"));
    assert.equal(files.some((file) => file.endsWith(".exe")), false);
    assert.doesNotThrow(() => verifyPackage(output));
    const manifest = JSON.parse(readFileSync(path.join(output, "providers/azure-artifacts/manifest.json"), "utf8"));
    assert.equal(manifest.platform, platform);
    write("source checkout/package.json", JSON.stringify({ name: "project-intel", private: true }));
    const registry = "registry=https://pkgs.dev.azure.com/example/project/_packaging/feed@Release/npm/registry/\n";
    write("source checkout/.npmrc", registry);
    const setup = path.join(output, "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs");
    const check = spawnSync(process.execPath, [
      setup, "--project-root", path.join(root, "source checkout"), "--check-only",
    ], { encoding: "utf8" });
    assert.equal(check.status, 0, check.stderr);
    const report = process.report.getReport() as { header: { glibcVersionRuntime?: string } };
    assert.deepEqual(JSON.parse(check.stdout), {
      provider: "@microsoft/artifacts-npm-credprovider", version: "1.2.1",
      installed: true, supported: platform === `${process.platform}-${process.arch}`
        && !!report.header.glibcVersionRuntime,
      authenticated: "not-checked",
    });
    const feed = registry.trim().slice("registry=".length);
    for (const value of [`"${feed}"`, `'${feed}'`, `${feed} # local feed`, `${feed} ; local feed`]) {
      write("source checkout/.npmrc", `registry=${value}\n`);
      const quoted = spawnSync(process.execPath, [
        setup, "--project-root", path.join(root, "source checkout"), "--check-only",
      ], { encoding: "utf8" });
      assert.equal(quoted.status, 0, quoted.stderr);
      assert.deepEqual(JSON.parse(quoted.stdout), JSON.parse(check.stdout));
    }
    write("source checkout/.npmrc", registry);
    assert.equal(readFileSync(path.join(root, "source checkout/.npmrc"), "utf8"), registry);
    const linkedPlugin = path.join(root, "linked-plugin");
    symlinkSync(output, linkedPlugin, process.platform === "win32" ? "junction" : "dir");
    const linkedCheck = spawnSync(process.execPath, [
      path.join(linkedPlugin, "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs"),
      "--project-root", path.join(root, "source checkout"), "--check-only",
    ], { encoding: "utf8" });
    assert.equal(linkedCheck.status, 0, linkedCheck.stderr);
    assert.deepEqual(JSON.parse(linkedCheck.stdout), JSON.parse(check.stdout));
    const launch = spawnSync(process.execPath, [
      path.join(output, "providers/azure-artifacts/artifacts-npm-credprovider.mjs"), "--help",
    ], { encoding: "utf8" });
    if (JSON.parse(check.stdout).supported) {
      assert.equal(launch.status, 0, launch.stderr);
      assert.match(launch.stdout, /Synthetic provider --help/);
      const linkedLaunch = spawnSync(process.execPath, [
        path.join(linkedPlugin, "providers/azure-artifacts/artifacts-npm-credprovider.mjs"), "--help",
      ], { encoding: "utf8" });
      assert.equal(linkedLaunch.status, 0, linkedLaunch.stderr);
      assert.match(linkedLaunch.stdout, /Synthetic provider --help/);
      const shell = spawnSync("sh", [path.join(output, "providers/azure-artifacts/artifacts-npm-credprovider"), "--help"], { encoding: "utf8" });
      assert.equal(shell.status, 0, shell.stderr);
      for (const file of ["artifacts-npm-credprovider", "runtime/bin/CredentialProvider.Microsoft", "runtime/bin/createdump"]) {
        assert.equal(statSync(path.join(output, "providers/azure-artifacts", file)).mode & 0o777, 0o755);
      }
      const userConfig = path.join(root, "user .npmrc");
      const args = [setup, "--project-root", path.join(root, "source checkout")];
      const authenticate = spawnSync(process.execPath, args, {
        encoding: "utf8", env: { ...process.env, NPM_CONFIG_USERCONFIG: userConfig },
      });
      assert.equal(authenticate.status, 0, authenticate.stderr);
      assert.match(authenticate.stderr, /unencrypted/);
      assert.equal(readFileSync(userConfig, "utf8"), "synthetic-auth\n");
      assert.equal(statSync(userConfig).mode & 0o777, 0o600);
      assert.equal(readFileSync(path.join(root, "source checkout/.npmrc"), "utf8"), registry);
      for (const target of [path.join(root, "source checkout/.npmrc"), path.join(output, "credentials")]) {
        const unsafe = spawnSync(process.execPath, args, {
          encoding: "utf8", env: { ...process.env, NPM_CONFIG_USERCONFIG: target },
        });
        assert.notEqual(unsafe.status, 0);
        assert.match(unsafe.stderr, /outside the source checkout/);
      }
      const dangling = path.join(root, "dangling-userconfig");
      const destination = path.join(root, "source checkout", "new-credentials");
      symlinkSync(destination, dangling);
      const danglingResult = spawnSync(process.execPath, args, {
        encoding: "utf8", env: { ...process.env, NPM_CONFIG_USERCONFIG: dangling },
      });
      assert.notEqual(danglingResult.status, 0);
      assert.match(danglingResult.stderr, /regular file/);
      assert.equal(existsSync(destination), false);
      const missingDirectory = path.join(root, "source checkout", "missing-directory");
      const danglingDirectory = path.join(root, "dangling-directory");
      symlinkSync(missingDirectory, danglingDirectory, "dir");
      const danglingAncestor = spawnSync(process.execPath, args, {
        encoding: "utf8", env: { ...process.env, NPM_CONFIG_USERCONFIG: path.join(danglingDirectory, ".npmrc") },
      });
      assert.notEqual(danglingAncestor.status, 0);
      assert.equal(existsSync(missingDirectory), false);
      const link = path.join(root, "linked-source");
      symlinkSync(path.join(root, "source checkout"), link, "dir");
      const unsafe = spawnSync(process.execPath, args, {
        encoding: "utf8", env: { ...process.env, NPM_CONFIG_USERCONFIG: path.join(link, "credentials") },
      });
      assert.notEqual(unsafe.status, 0);
      assert.match(unsafe.stderr, /outside the source checkout/);
    } else {
      assert.notEqual(launch.status, 0);
      assert.match(launch.stderr, /does not match/);
    }
    const launcherFile = path.join(output, "providers/azure-artifacts/artifacts-npm-credprovider.mjs");
    const launcherSource = readFileSync(launcherFile, "utf8");
    const marker = path.join(root, "executed-tampered-launcher");
    writeFileSync(launcherFile, `${launcherSource}\nimport { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "executed");\n`);
    const tampered = spawnSync(process.execPath, [setup, "--project-root", path.join(root, "source checkout"), "--check-only"], { encoding: "utf8" });
    assert.notEqual(tampered.status, 0);
    assert.match(tampered.stderr, /launcher is modified/);
    assert.equal(existsSync(marker), false);
    writeFileSync(launcherFile, launcherSource);
    writeFileSync(path.join(output, "providers/azure-artifacts/runtime/bin/libcoreclr.so"), "tampered");
    assert.throws(() => validatePlugin(output), /provider resource/);
    rmSync(path.join(root, native, "bin/libhostpolicy.so"));
    assert.throws(() => buildPlugin(root, path.join(root, "provider-input"), platform), /provider resource/);
  });
}

test("unsupported provider targets do not publish a bundle", () => {
  assert.throws(() => buildPlugin(root, path.join(root, "provider-input"), "linux-musl-x64"), /Unsupported provider platform/);
});

test("packages both complete skills and built runtime without arbitrary development or user files", () => {
  const excluded = [
    "server/extension.ts", "node_modules/private/index.js", "snapshots/private.json", ".env",
    `${refresh}/tests/test_validate.py`, `${refresh}/scripts/__pycache__/validate.pyc`,
    `${refresh}/scripts/.env`, `${refresh}/references/private.json`, "skills/private/SKILL.md",
    "skills/ado-auth-readiness/scripts/vsts-npm-auth.exe",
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
  assert.ok(validatePlugin(output).includes("providers/azure-artifacts/runtime/bin/CredentialProvider.Microsoft.exe"));
  assert.equal(readFileSync(path.join(output, "providers/azure-artifacts/npm/LICENSE.txt"), "utf8"),
    readFileSync(path.join(root, "provider-input/LICENSE.txt"), "utf8"));
});

test("packaging requires an explicit pinned provider input and rejects missing native runtime files", () => {
  assert.throws(() => buildPlugin(root, "", "win32-x64"), /PROJECT_INTEL_NPM_PROVIDER_ROOT/);
  const output = packagePlugin(root);
  const runtime = path.join(root, "provider-input/node_modules/@microsoft/artifacts-credprovider-win-x64");
  rmSync(path.join(runtime, "bin/hostpolicy.dll"));
  assert.throws(() => packagePlugin(root), /provider resource/);
  assert.ok(validatePlugin(output).includes("providers/azure-artifacts/manifest.json"));
});

test("packaging rejects an unapproved provider version instead of using a global installation", () => {
  write("provider-input/package.json", JSON.stringify({
    name: "@microsoft/artifacts-npm-credprovider", version: "0.0.0", license: "MIT",
  }));
  assert.throws(() => packagePlugin(root), /Expected MIT-licensed/);
});

test("bundled provider integrity, notices, and file inventory are validated", () => {
  const output = packagePlugin(root);
  const file = path.join(output, "providers/azure-artifacts/runtime/bin/coreclr.dll");
  const original = readFileSync(file);
  writeFileSync(file, "modified");
  assert.throws(() => validatePlugin(output), /provider resource/);
  assert.throws(() => verifyPackage(output), /provider resource/);
  writeFileSync(file, original);
  write(".output/project-intel/providers/azure-artifacts/.npmrc", "not distributable");
  assert.throws(() => validatePlugin(output), /provider files/);
});

test("Agency metadata is optional and its absence does not change standard resources", () => {
  rmSync(path.join(root, "plugin/agency.json"));
  const output = packagePlugin(root);
  assert.equal(existsSync(path.join(output, "agency.json")), false);
  assert.ok(validatePlugin(output).includes(`${runtime}/extension.mjs`));
  assert.doesNotThrow(() => verifyPackage(output));
});

test.skipIf(process.platform !== "win32")("the installed npm setup script runs checks without downloading a provider or changing project files", () => {
  const project = path.join(root, "source checkout");
  write("source checkout/package.json", JSON.stringify({ name: "project-intel", private: true }));
  const registry = "registry=https://pkgs.dev.azure.com/example/project/_packaging/feed@Release/npm/registry/\n";
  write("source checkout/.npmrc", registry);
  const output = packagePlugin(root);
  const result = spawnSync("powershell.exe", [
    "-NoProfile", "-File", path.join(output, "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.ps1"),
    "-ProjectRoot", project, "-CheckOnly",
  ], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const check = JSON.parse(result.stdout);
  assert.equal(check.authenticated, "not-checked");
  assert.equal(check.installed, true);
  assert.equal(readFileSync(path.join(project, ".npmrc"), "utf8"), registry);
  assert.equal(existsSync(path.join(output, "node_modules")), false);
  assert.equal(existsSync(path.join(output, ".npmrc")), false);
  const feed = registry.trim().slice("registry=".length);
  for (const value of [`"${feed}"`, `'${feed}'`, `${feed} # local feed`, `${feed} ; local feed`]) {
    write("source checkout/.npmrc", `registry=${value}\n`);
    const quoted = spawnSync("powershell.exe", [
      "-NoProfile", "-File", path.join(output, "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.ps1"),
      "-ProjectRoot", project, "-CheckOnly",
    ], { encoding: "utf8" });
    assert.equal(quoted.status, 0, quoted.stderr);
    assert.deepEqual(JSON.parse(quoted.stdout), check);
  }
  write("source checkout/.npmrc", registry);
  const launcher = path.join(output, "providers/azure-artifacts/artifacts-npm-credprovider.cmd");
  const help = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "-"], {
    encoding: "utf8", input: `& '${launcher.replaceAll("'", "''")}' --help\n`,
  });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Synthetic provider --help/);
});

test.skipIf(process.platform !== "win32")("Windows setup uses checkout userconfig and rejects junction ancestors", () => {
  const userConfig = path.join(root, "user .npmrc");
  write("provider-input/bin/index.js", `
    import { writeFileSync } from "node:fs";
    if (process.env.NPM_CONFIG_USERCONFIG !== ${JSON.stringify(userConfig)}) {
      console.error("Unexpected credential destination");
      process.exit(2);
    }
    writeFileSync(process.env.NPM_CONFIG_USERCONFIG, "synthetic-auth\\n");
  `);
  const output = packagePlugin(root);
  const project = path.join(root, "source checkout");
  write("source checkout/package.json", JSON.stringify({ name: "project-intel", private: true }));
  const registry = "registry=https://pkgs.dev.azure.com/example/_packaging/feed/npm/registry/\n";
  const configure = (target: string) => write("source checkout/.npmrc",
    `${registry}userconfig=${target.replaceAll("\\", "/")}\n`);
  configure(userConfig);
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => key.toLowerCase() !== "npm_config_userconfig"));
  const authenticate = (checkout = project) => spawnSync("powershell.exe", [
    "-NoProfile", "-File", path.join(output, "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.ps1"),
    "-ProjectRoot", checkout,
  ], { cwd: output, encoding: "utf8", env });
  const result = authenticate();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(userConfig, "utf8"), "synthetic-auth\n");
  assert.match(readFileSync(path.join(project, ".npmrc"), "utf8"), /userconfig=/);
  for (const [index, target] of [project, output, path.join(output, "providers/azure-artifacts")].entries()) {
    const junction = path.join(root, `linked-protected-${index}`);
    symlinkSync(target, junction, "junction");
    configure(path.join(junction, "new-credentials"));
    const unsafe = authenticate();
    assert.notEqual(unsafe.status, 0);
    assert.match(unsafe.stderr, /junction ancestors/);
    assert.equal(existsSync(path.join(target, "new-credentials")), false);
  }
  configure(userConfig);
  const linkedProject = path.join(root, "linked-checkout");
  symlinkSync(project, linkedProject, "junction");
  const linked = authenticate(linkedProject);
  assert.notEqual(linked.status, 0);
  assert.match(linked.stderr, /junction ancestors/);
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
  assert.throws(() => validatePlugin(output), /Invalid hosted WorkIQ, ADO, or GitHub/);
});

test("packaging rejects credential-bearing MCP settings and unsupported SDK imports", () => {
  const config = JSON.parse(readFileSync(path.join(root, ".mcp.json"), "utf8"));
  config.mcpServers.ado.headers.Authorization = "Bearer synthetic-test-value";
  write(".mcp.json", JSON.stringify(config));
  assert.throws(() => packagePlugin(root), /Invalid hosted WorkIQ, ADO, or GitHub/);
  delete config.mcpServers.ado.headers.Authorization;
  write(".mcp.json", JSON.stringify(config));
  write("extension.mjs", 'import { joinSession } from "@github/copilot-sdk/extension";');
  assert.throws(() => packagePlugin(root), /host-provided @microsoft\/copilot-sdk/);
});

test("packaging keeps the GitHub MCP token in the user's environment and read-only", () => {
  const config = JSON.parse(readFileSync(path.join(root, ".mcp.json"), "utf8"));
  const original = structuredClone(config.mcpServers["project-intel-github"]);
  config.mcpServers["project-intel-github"].headers.Authorization = "Bearer synthetic-test-value";
  write(".mcp.json", JSON.stringify(config));
  assert.throws(() => packagePlugin(root), /Invalid hosted WorkIQ, ADO, or GitHub/);
  config.mcpServers["project-intel-github"] = { ...original, url: "https://api.githubcopilot.com/mcp/" };
  write(".mcp.json", JSON.stringify(config));
  assert.throws(() => packagePlugin(root), /Invalid hosted WorkIQ, ADO, or GitHub/);
  config.mcpServers["project-intel-github"] = original;
  write(".mcp.json", JSON.stringify(config));
});

test("packaging rejects a configured OAuth client ID in the distributable", () => {
  const config = JSON.parse(readFileSync(path.join(root, ".mcp.json"), "utf8"));
  config.mcpServers.workiq.oauthClientId = "00000000-0000-4000-8000-000000000001";
  write(".mcp.json", JSON.stringify(config));
  assert.throws(() => packagePlugin(root), /Invalid hosted WorkIQ, ADO, or GitHub/);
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
    const result = spawnSync(python, [script, command, "--root", root, "--directory", directory, "--tag", `v${version}`, "--platform", "win32-x64"],
      { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    assert.equal(result.status, 0, result.stdout + result.stderr || String(result.error));
  }
  assert.ok(existsSync(path.join(output, runtime, "dist/.vite/manifest.json")));
});

for (const missing of [
  ".mcp.json",
  "skills/ado-auth-readiness/SKILL.md",
  "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.ps1",
  "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs",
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
