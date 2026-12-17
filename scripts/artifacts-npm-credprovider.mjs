import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export function checkProvider(root) {
  const manifest = JSON.parse(readFileSync(path.join(root, "manifest.json"), "utf8"));
  if (manifest.schemaVersion !== 1 || !["win32-x64", "linux-x64", "linux-arm64"].includes(manifest.platform)
    || manifest.npmVersion !== "1.2.1" || manifest.nativeVersion !== "2.0.5"
    || !manifest.files || typeof manifest.files !== "object" || Array.isArray(manifest.files)) {
    throw new Error("Invalid bundled npm credential provider manifest.");
  }
  for (const [file, hash] of Object.entries(manifest.files)) {
    if (!/^[a-zA-Z0-9 ._/-]+$/.test(file) || file.split("/").some((part) => !part || part === "." || part === "..")
      || !/^[0-9a-f]{64}$/.test(hash)) throw new Error("Invalid provider inventory.");
    const parts = file.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const stat = lstatSync(path.join(root, ...parts.slice(0, i)));
      if (stat.isSymbolicLink() || (i === parts.length ? !stat.isFile() : !stat.isDirectory())) {
        throw new Error("Linked or invalid provider resource.");
      }
    }
    if (createHash("sha256").update(readFileSync(path.join(root, file))).digest("hex") !== hash) {
      throw new Error("Bundled provider is modified. Reinstall a verified plugin package.");
    }
  }
  const executable = manifest.platform === "win32-x64" ? "CredentialProvider.Microsoft.exe" : "CredentialProvider.Microsoft";
  for (const file of ["npm/bin/index.js", "runtime/index.js", `runtime/bin/${executable}`]) {
    if (!Object.hasOwn(manifest.files, file)) throw new Error("Incomplete bundled provider inventory.");
  }
  const supported = manifest.platform === `${process.platform}-${process.arch}`
    && (process.platform !== "linux" || !!process.report.getReport().header.glibcVersionRuntime);
  return { manifest, supported };
}

export function runProvider(root, args, environment = process.env) {
  if (!checkProvider(root).supported) {
    throw new Error("The bundled provider does not match this Node.js platform. Use the matching Windows x64 or glibc Linux x64/ARM64 package; Alpine/musl requires Microsoft's portable provider and .NET 8.");
  }
  const result = spawnSync(process.execPath, [path.join(root, "npm", "bin", "index.js"), ...args], {
    stdio: "inherit",
    env: { ...environment, ARTIFACTS_NPM_CREDENTIAL_PROVIDER_PACKAGE_OVERRIDE: path.join(root, "runtime") },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Azure Artifacts npm credential provider failed (${result.signal ?? result.status}).`);
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  runProvider(fileURLToPath(new URL(".", import.meta.url)), process.argv.slice(2));
}
