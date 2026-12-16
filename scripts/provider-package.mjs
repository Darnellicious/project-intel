import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export const PROVIDER_DIRECTORY = "providers/azure-artifacts";
const npmName = "@microsoft/artifacts-npm-credprovider";
export const PROVIDER_PLATFORMS = ["win32-x64", "linux-x64", "linux-arm64"];
export function providerTarget(platform) {
  if (!PROVIDER_PLATFORMS.includes(platform)) throw new Error(`Unsupported provider platform: ${platform}`);
  return platform === "win32-x64" ? "win-x64" : platform;
}
const npmVersion = "1.2.1";
const nativeVersion = "2.0.5";
const npmFiles = [
  "package.json", "LICENSE.txt", "README.md", "bin/index.js",
  "dist/artifacts-npm-credprovider.cjs", "dist/resources/resources.json",
];
const commonNativeFiles = [
  "package.json", "LICENSE.txt", "README.md", "index.js",
  "bin/CredentialProvider.Microsoft.dll",
  "bin/CredentialProvider.Microsoft.deps.json", "bin/CredentialProvider.Microsoft.runtimeconfig.json",
  "bin/System.Private.CoreLib.dll", "bin/LICENSE", "bin/ThirdPartyNotices.txt",
];
function nativeFiles(platform) {
  providerTarget(platform);
  return [...commonNativeFiles, ...(platform === "win32-x64" ? [
    "bin/CredentialProvider.Microsoft.exe",
    "bin/hostfxr.dll", "bin/hostpolicy.dll", "bin/coreclr.dll",
    "bin/msalruntime.dll",
  ] : [
    "bin/CredentialProvider.Microsoft", "bin/libhostfxr.so", "bin/libhostpolicy.so", "bin/libcoreclr.so",
  ])];
}

function filesIn(root, relative = "") {
  const stat = lstatSync(path.join(root, relative));
  if (stat.isSymbolicLink()) throw new Error(`Provider symbolic links are not allowed: ${relative}`);
  if (stat.isFile() && stat.size > 0) return [relative];
  if (!stat.isDirectory()) throw new Error(`Missing or empty provider resource: ${relative}`);
  return readdirSync(path.join(root, relative)).flatMap((name) =>
    filesIn(root, relative ? `${relative}/${name}` : name));
}

function required(root, file) {
  const parts = file.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const stat = lstatSync(path.join(root, ...parts.slice(0, i)), { throwIfNoEntry: false });
    if (!stat || stat.isSymbolicLink() || (i === parts.length ? !stat.isFile() || !stat.size : !stat.isDirectory())) {
      throw new Error(`Missing, empty, or linked provider resource: ${file}`);
    }
  }
}

function metadata(root, name, version) {
  required(root, "package.json");
  const data = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  if (data.name !== name || data.version !== version || data.license !== "MIT") {
    throw new Error(`Expected MIT-licensed ${name}@${version}.`);
  }
}

export function isProviderFile(file) {
  return file === "artifacts-npm-credprovider.cmd"
    || file === "artifacts-npm-credprovider"
    || file === "artifacts-npm-credprovider.mjs"
    || npmFiles.some((name) => file === `npm/${name}`)
    || ["package.json", "LICENSE.txt", "README.md", "index.js"].some((name) => file === `runtime/${name}`)
    || /^runtime\/bin\/[A-Za-z0-9][A-Za-z0-9 ._-]*\.(?:dll|exe|pdb|xml|txt|docx|so(?:\.\d+)*)$/.test(file)
    || ["runtime/bin/LICENSE", "runtime/bin/CredentialProvider.Microsoft", "runtime/bin/createdump", "runtime/bin/CredentialProvider.Microsoft.deps.json", "runtime/bin/CredentialProvider.Microsoft.runtimeconfig.json"].includes(file);
}

export function providerCopies(root, input, platform) {
  const nativeName = `@microsoft/artifacts-credprovider-${providerTarget(platform)}`;
  if (!input || !path.isAbsolute(input)) {
    throw new Error("Set PROJECT_INTEL_NPM_PROVIDER_ROOT to the absolute installed @microsoft/artifacts-npm-credprovider package directory. Provider downloads and global installs are never automatic.");
  }
  metadata(input, npmName, npmVersion);
  const nativeRoot = path.dirname(createRequire(path.join(input, "package.json")).resolve(`${nativeName}/package.json`));
  metadata(nativeRoot, nativeName, nativeVersion);
  for (const file of npmFiles) required(input, file);
  for (const file of nativeFiles(platform)) required(nativeRoot, file);
  const binaries = filesIn(nativeRoot, "bin");
  const entries = [
    ...npmFiles.map((file) => [path.join(input, file), `${PROVIDER_DIRECTORY}/npm/${file}`]),
    ...["package.json", "LICENSE.txt", "README.md", "index.js", ...binaries]
      .map((file) => [path.join(nativeRoot, file), `${PROVIDER_DIRECTORY}/runtime/${file}`]),
    [path.join(root, "scripts/artifacts-npm-credprovider.cmd"), `${PROVIDER_DIRECTORY}/artifacts-npm-credprovider.cmd`],
    ...["artifacts-npm-credprovider", "artifacts-npm-credprovider.mjs"]
      .map((file) => [path.join(root, "scripts", file), `${PROVIDER_DIRECTORY}/${file}`]),
  ];
  for (const [source, destination] of entries) {
    if (!isProviderFile(destination.slice(PROVIDER_DIRECTORY.length + 1))) throw new Error(`Unexpected provider resource: ${destination}`);
    if (lstatSync(source).isSymbolicLink()) throw new Error(`Provider symbolic links are not allowed: ${source}`);
  }
  return entries;
}

const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

export function providerManifest(root, platform) {
  providerTarget(platform);
  const files = Object.fromEntries(filesIn(root).sort().map((file) => [file, hash(path.join(root, file))]));
  return { schemaVersion: 1, platform, npmVersion, nativeVersion, files };
}

export function validateProvider(root) {
  const base = path.join(root, PROVIDER_DIRECTORY);
  required(base, "manifest.json");
  const manifest = JSON.parse(readFileSync(path.join(base, "manifest.json"), "utf8"));
  if (manifest.schemaVersion !== 1 || !PROVIDER_PLATFORMS.includes(manifest.platform)
    || manifest.npmVersion !== npmVersion || manifest.nativeVersion !== nativeVersion
    || !manifest.files || typeof manifest.files !== "object" || Array.isArray(manifest.files)) {
    throw new Error("Invalid bundled provider manifest.");
  }
  metadata(path.join(base, "npm"), npmName, npmVersion);
  metadata(path.join(base, "runtime"), `@microsoft/artifacts-credprovider-${providerTarget(manifest.platform)}`, nativeVersion);
  const requiredFiles = [
    "artifacts-npm-credprovider.cmd",
    "artifacts-npm-credprovider", "artifacts-npm-credprovider.mjs",
    ...npmFiles.map((file) => `npm/${file}`), ...nativeFiles(manifest.platform).map((file) => `runtime/${file}`),
  ];
  for (const file of requiredFiles) {
    if (!Object.hasOwn(manifest.files, file)) throw new Error(`Missing provider inventory entry: ${file}`);
  }
  const actual = filesIn(base).filter((file) => file !== "manifest.json");
  if (actual.length !== Object.keys(manifest.files).length) throw new Error("Unexpected or missing bundled provider files.");
  for (const file of actual) {
    if (!isProviderFile(file) || !Object.hasOwn(manifest.files, file) || hash(path.join(base, file)) !== manifest.files[file]) {
      throw new Error(`Invalid bundled provider resource: ${file}`);
    }
  }
  return [...actual, "manifest.json"].map((file) => `${PROVIDER_DIRECTORY}/${file}`);
}
