import { chmodSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PROVIDER_DIRECTORY, providerCopies, providerManifest, validateProvider } from "./provider-package.mjs";

const runtime = "extensions/project-intel";
const resources = [
  ".mcp.json", "README.md", "LICENSE",
  "skills/project-intel-refresh-v2/SKILL.md",
  "skills/project-intel-refresh-v2/references/refresh-checkpoints.md",
  "skills/project-intel-refresh-v2/scripts/artifacts.py",
  "skills/project-intel-refresh-v2/scripts/validate_snapshot.py",
  "skills/ado-auth-readiness/SKILL.md",
  "skills/ado-auth-readiness/references/identity-boundaries.md",
  "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.ps1",
  "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs",
];
const entries = [
  ...resources.map((file) => [file, file]),
  ["plugin/.claude-plugin/plugin.json", ".claude-plugin/plugin.json"],
  ["extension.mjs", `${runtime}/extension.mjs`],
  ["REFRESH.md", `${runtime}/REFRESH.md`],
  ["dist/index.html", `${runtime}/dist/index.html`],
];
const assetPattern = /^assets\/[a-zA-Z0-9][a-zA-Z0-9._-]*-[a-zA-Z0-9_-]{8,}\.(?:js|css|svg|png|jpg|jpeg|webp|woff|woff2)$/;

function requireFile(root, file) {
  const parts = file.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const current = parts.slice(0, i).join("/");
    const stat = lstatSync(path.join(root, current), { throwIfNoEntry: false });
    if (!stat) throw new Error(`Missing plugin resource: ${file}. Run npm run build before packaging.`);
    if (stat.isSymbolicLink()) throw new Error(`Symbolic links are not allowed in plugin resources: ${current}`);
    if (i === parts.length ? !stat.isFile() : !stat.isDirectory()) {
      throw new Error(`Invalid plugin resource: ${current}`);
    }
    if (i === parts.length && stat.size === 0) throw new Error(`Empty plugin resource: ${current}`);
  }
}

function filesIn(root, relative = "") {
  const stat = lstatSync(path.join(root, relative));
  if (stat.isSymbolicLink()) throw new Error(`Symbolic links are not allowed in plugin resources: ${relative}`);
  if (stat.isFile()) {
    if (stat.size === 0) throw new Error(`Empty plugin resource: ${relative}`);
    return [relative];
  }
  if (!stat.isDirectory()) throw new Error(`Invalid plugin resource: ${relative}`);
  return readdirSync(path.join(root, relative)).flatMap((name) =>
    filesIn(root, relative ? `${relative}/${name}` : name));
}

function assetsIn(root, dist) {
  requireFile(root, `${dist}/index.html`);
  requireFile(root, `${dist}/.vite/manifest.json`);
  const assets = filesIn(path.join(root, dist)).filter((file) => file !== "index.html" && file !== ".vite/manifest.json");
  if (!assets.some((file) => file.endsWith(".js")) || !assets.some((file) => file.endsWith(".css"))) {
    throw new Error("Missing client JavaScript or CSS build assets.");
  }
  for (const file of assets) {
    if (!assetPattern.test(file)) throw new Error(`Unexpected client build resource: ${file}`);
  }
  const html = readFileSync(path.join(root, dist, "index.html"), "utf8");
  for (const [, file] of html.matchAll(/(?:src|href)=["']\/?(assets\/[^"']+)["']/g)) {
    if (!assets.includes(file)) throw new Error(`Missing referenced client asset: ${file}`);
  }
  const manifest = JSON.parse(readFileSync(path.join(root, dist, ".vite/manifest.json"), "utf8"));
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error("Invalid client build manifest.");
  const chunks = Object.values(manifest);
  if (!chunks.some((chunk) => chunk?.isEntry === true && typeof chunk.file === "string" && chunk.file.endsWith(".js"))) {
    throw new Error("Missing client entry in build manifest.");
  }
  for (const chunk of chunks) {
    if (!chunk || typeof chunk !== "object" || Array.isArray(chunk) || typeof chunk.file !== "string") {
      throw new Error("Invalid client build manifest.");
    }
    for (const field of ["imports", "dynamicImports", "css", "assets"]) {
      if (chunk[field] !== undefined && (!Array.isArray(chunk[field]) || chunk[field].some((item) => typeof item !== "string"))) {
        throw new Error("Invalid client build manifest.");
      }
    }
    for (const dependency of [...(chunk.imports ?? []), ...(chunk.dynamicImports ?? [])]) {
      if (!Object.hasOwn(manifest, dependency)) throw new Error(`Missing client chunk in build manifest: ${dependency}`);
    }
    for (const file of [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])]) {
      if (!assets.includes(file)) throw new Error(`Missing referenced client asset: ${file}`);
    }
  }
  for (const file of assets.filter((file) => file.endsWith(".js"))) {
    if (!chunks.some((chunk) => chunk.file === file)) throw new Error(`Missing client asset in build manifest: ${file}`);
  }
  return [...assets, ".vite/manifest.json"];
}

export function validatePlugin(root) {
  for (const [, file] of entries) requireFile(root, file);
  const manifest = JSON.parse(readFileSync(path.join(root, ".claude-plugin/plugin.json"), "utf8"));
  if (manifest.name !== "project-intel" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version ?? "")) {
    throw new Error("Invalid Project Intel plugin name or version.");
  }
  if (manifest.$schema || manifest.skills || manifest.mcpServers || manifest.extensions) {
    throw new Error("Project Intel requires the legacy manifest's conventional resource locations.");
  }
  const config = JSON.parse(readFileSync(path.join(root, ".mcp.json"), "utf8"));
  const { mcpServers } = config;
  const onlyKeys = (value, keys) => value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every((key) => keys.includes(key));
  if (mcpServers?.workiq?.type !== "http" || mcpServers.workiq.url !== "https://workiq.svc.cloud.microsoft/mcp"
    || mcpServers?.ado?.type !== "http" || mcpServers.ado.url !== "https://mcp.dev.azure.com/"
    || mcpServers.ado.headers?.["X-MCP-Toolsets"] !== "wit,repos"
    || mcpServers.ado.headers?.["X-MCP-Readonly"] !== "false"
    || mcpServers?.["project-intel-github"]?.type !== "http" || mcpServers["project-intel-github"].url !== "https://api.githubcopilot.com/mcp/readonly"
    || mcpServers["project-intel-github"].headers?.["X-MCP-Toolsets"] !== "issues,discussions"
    // The token is read from the user's environment; a literal token must never be packaged.
    || mcpServers["project-intel-github"].headers?.Authorization !== "Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}"
    || !onlyKeys(mcpServers["project-intel-github"], ["type", "url", "headers"])
    || !onlyKeys(mcpServers["project-intel-github"].headers, ["X-MCP-Toolsets", "Authorization"])
    || !onlyKeys(config, ["mcpServers"]) || !onlyKeys(mcpServers, ["workiq", "ado", "project-intel-github"])
    || !onlyKeys(mcpServers.workiq, ["type", "url", "oauthClientId", "oauthPublicClient", "auth"])
    || mcpServers.workiq.oauthClientId !== ""
    || mcpServers.workiq.oauthPublicClient !== true
    || !onlyKeys(mcpServers.workiq.auth, ["redirectPort"]) || mcpServers.workiq.auth.redirectPort !== 12798
    || !onlyKeys(mcpServers.ado, ["type", "url", "headers"])
    || !onlyKeys(mcpServers.ado.headers, ["X-MCP-Toolsets", "X-MCP-Readonly"])) {
    throw new Error("Invalid hosted WorkIQ, ADO, or GitHub MCP configuration.");
  }
  const extension = readFileSync(path.join(root, runtime, "extension.mjs"), "utf8");
  if (!/from\s+["']@microsoft\/copilot-sdk\/extension["']/.test(extension)) {
    throw new Error("The extension must use the host-provided @microsoft/copilot-sdk/extension.");
  }
  const assets = assetsIn(root, `${runtime}/dist`);
  const allowed = new Set([...entries.map(([, file]) => file), "agency.json", ...validateProvider(root),
    ...assets.map((file) => `${runtime}/dist/${file}`)]);
  const files = filesIn(root);
  for (const file of files) {
    if (!allowed.has(file)) throw new Error(`Unexpected packaged resource: ${file}`);
  }
  for (const skill of ["project-intel-refresh-v2", "ado-auth-readiness"]) {
    const text = readFileSync(path.join(root, `skills/${skill}/SKILL.md`), "utf8");
    if (!text.startsWith(`---\nname: ${skill}\n`) && !text.startsWith(`---\r\nname: ${skill}\r\n`)) {
      throw new Error(`Invalid skill metadata: ${skill}`);
    }
  }
  return files;
}

export function packagePlugin(root, npmProviderRoot = process.env.PROJECT_INTEL_NPM_PROVIDER_ROOT,
  platform = process.env.PROJECT_INTEL_NPM_PROVIDER_PLATFORM ?? `${process.platform}-${process.arch}`) {
  for (const [source] of entries) requireFile(root, source);
  const assets = assetsIn(root, "dist");
  const copies = [...entries, ...assets.map((file) => [`dist/${file}`, `${runtime}/dist/${file}`])];
  const provider = providerCopies(root, npmProviderRoot, platform);
  if (lstatSync(path.join(root, "plugin/agency.json"), { throwIfNoEntry: false })) {
    requireFile(root, "plugin/agency.json");
    copies.push(["plugin/agency.json", "agency.json"]);
  }
  const outputRoot = path.join(root, ".output");
  mkdirSync(outputRoot, { recursive: true });
  const stage = mkdtempSync(path.join(outputRoot, ".project-intel-"));
  const output = path.join(outputRoot, "project-intel");
  try {
    for (const [source, destination] of copies) {
      requireFile(root, source);
      const target = path.join(stage, destination);
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(path.join(root, source), target);
    }
    for (const [source, destination] of provider) {
      const target = path.join(stage, destination);
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(source, target);
      if (destination.endsWith("/artifacts-npm-credprovider") || destination.endsWith("/bin/CredentialProvider.Microsoft")
        || destination.endsWith("/bin/createdump")) {
        chmodSync(target, 0o755);
      }
    }
    writeFileSync(path.join(stage, PROVIDER_DIRECTORY, "manifest.json"), JSON.stringify(providerManifest(path.join(stage, PROVIDER_DIRECTORY), platform), null, 2) + "\n");
    validatePlugin(stage);
    const previous = `${stage}-previous`;
    const hadOutput = !!lstatSync(output, { throwIfNoEntry: false });
    if (hadOutput) renameSync(output, previous);
    try {
      renameSync(stage, output);
    } catch (error) {
      if (hadOutput) renameSync(previous, output);
      throw error;
    }
    if (hadOutput) rmSync(previous, { recursive: true, force: true });
    return output;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv[2] === "--validate" && process.argv.length === 4) {
    const files = validatePlugin(path.resolve(process.argv[3]));
    console.log(`Validated plugin: ${files.length} files.`);
  } else if (process.argv.length === 2) {
    console.log(`Packaged plugin: ${packagePlugin(fileURLToPath(new URL("../", import.meta.url)))}`);
  } else {
    throw new Error("Usage: node scripts/package-plugin.mjs [--validate <plugin-directory>]");
  }
}
