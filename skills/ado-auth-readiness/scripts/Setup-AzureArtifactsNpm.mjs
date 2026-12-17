import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export async function setup(args) {
  const checkOnly = args.includes("--check-only");
  const projectIndex = args.indexOf("--project-root");
  if (projectIndex < 0 || !args[projectIndex + 1] || !path.isAbsolute(args[projectIndex + 1])
    || args.length !== (checkOnly ? 3 : 2) || projectIndex !== 0
    || (checkOnly && args[2] !== "--check-only")) {
    throw new Error("Usage: node Setup-AzureArtifactsNpm.mjs --project-root <absolute-checkout> [--check-only]");
  }
  const project = realpathSync(args[1]);
  const metadata = JSON.parse(readFileSync(path.join(project, "package.json"), "utf8"));
  if (metadata.name !== "project-intel" || metadata.private !== true) throw new Error("Expected a Project Intel source checkout.");
  const config = path.join(project, ".npmrc");
  if (lstatSync(config).isSymbolicLink()) throw new Error("The source .npmrc must not be a symbolic link.");
  let registry = [...readFileSync(config, "utf8").matchAll(/^\s*registry\s*=\s*(.*?)\s*$/gm)].at(-1)?.[1];
  if (registry?.startsWith('"') && registry.endsWith('"')) registry = JSON.parse(registry);
  else if (registry?.startsWith("'") && registry.endsWith("'")) registry = registry.slice(1, -1);
  else registry = registry?.replace(/(?<!\\)[;#].*$/, "").trim();
  if (!registry || !/^https:\/\/pkgs\.dev\.azure\.com\/[^/?#@\s\\]+\/(?:[^/?#@\s\\]+\/)?_packaging\/[^/?#@\s\\]+(?:@[^/?#@\s\\]+)?\/npm\/registry\/?$/.test(registry)
    || registry.split("/").some((part) => [".", ".."].includes(decodeURIComponent(part)))) {
    throw new Error("Save a credential-free HTTPS pkgs.dev.azure.com npm registry URL in the source .npmrc first.");
  }
  const plugin = fileURLToPath(new URL("../../../", import.meta.url));
  let provider = path.join(plugin, "providers", "azure-artifacts");
  if (!existsSync(path.join(provider, "manifest.json")) && existsSync(path.join(plugin, "package.json"))) {
    provider = path.join(plugin, ".output", "project-intel", "providers", "azure-artifacts");
  }
  const installed = existsSync(path.join(provider, "manifest.json"));
  const launcher = path.join(provider, "artifacts-npm-credprovider.mjs");
  if (installed) {
    const inventory = JSON.parse(readFileSync(path.join(provider, "manifest.json"), "utf8"));
    const hash = inventory.files?.["artifacts-npm-credprovider.mjs"];
    const stat = lstatSync(launcher);
    if (!stat.isFile() || stat.isSymbolicLink() || !/^[0-9a-f]{64}$/.test(hash ?? "")
      || createHash("sha256").update(readFileSync(launcher)).digest("hex") !== hash) {
      throw new Error("Bundled provider launcher is modified. Reinstall a verified plugin package.");
    }
  }
  const runtime = installed ? await import(pathToFileURL(launcher)) : null;
  const checked = runtime?.checkProvider(provider);
  const supported = checked?.supported === true && process.platform === "linux";
  if (checkOnly) {
    console.log(JSON.stringify({ provider: "@microsoft/artifacts-npm-credprovider", version: "1.2.1",
      installed, supported, authenticated: "not-checked" }));
    return;
  }
  if (!installed) throw new Error("Bundled provider is missing. Build or reinstall a complete plugin package; no provider will be downloaded.");
  if (!supported) throw new Error("Use a matching glibc Linux x64/ARM64 bundle. Alpine/musl requires Microsoft's portable provider and .NET 8. On Windows use Setup-AzureArtifactsNpm.ps1.");
  const result = spawnSync("npm", ["config", "get", "userconfig"], { cwd: project, encoding: "utf8" });
  if (result.error) throw result.error;
  const userConfig = result.stdout.trim();
  if (result.status !== 0 || !path.isAbsolute(userConfig) || /[\r\n]/.test(userConfig)) {
    throw new Error("Cannot resolve the npm user configuration path.");
  }
  function resolved(target) {
    return lstatSync(target, { throwIfNoEntry: false }) ? realpathSync(target)
      : path.join(resolved(path.dirname(target)), path.basename(target));
  }
  function outside(target) {
    for (const directory of [project, plugin, provider]) {
      const relative = path.relative(resolved(directory), resolved(target));
      if (!relative || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))) {
        throw new Error("Credentials and temporary configuration must stay outside the source checkout, plugin, and provider.");
      }
    }
  }
  const userStat = lstatSync(userConfig, { throwIfNoEntry: false });
  if (userStat && (!userStat.isFile() || userStat.isSymbolicLink())) {
    throw new Error("The npm user configuration must be a regular file, not a symbolic link.");
  }
  outside(userConfig);
  outside(tmpdir());
  console.error("Linux sign-in requires the distro's MSAL libraries and a working Secret Service keyring. Without them token caches may be unencrypted; see the bundled provider README before continuing.");
  const temporary = mkdtempSync(path.join(tmpdir(), "project-intel-npm-"));
  const previousMask = process.umask(0o077);
  try {
    if (existsSync(userConfig)) chmodSync(userConfig, 0o600);
    const temporaryConfig = path.join(temporary, ".npmrc");
    writeFileSync(temporaryConfig, `registry=${registry}\n`, { mode: 0o600 });
    runtime.runProvider(provider, ["--config-file", temporaryConfig, "--verbosity", "error"],
      { ...process.env, NPM_CONFIG_USERCONFIG: userConfig });
    if (existsSync(userConfig)) chmodSync(userConfig, 0o600);
    console.log("Authentication helper completed. Credentials were written only to the npm user configuration. Feed access has not been independently verified.");
  } finally {
    process.umask(previousMask);
    rmSync(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  await setup(process.argv.slice(2));
}
