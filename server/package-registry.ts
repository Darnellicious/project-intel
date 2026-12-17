import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { PackageRegistryConfiguration } from "../shared/types.ts";

const PUBLIC_REGISTRY = "https://registry.npmjs.org/";

export class PackageRegistryError extends Error {}

function npmrcValue(value: string): string {
  const text = value.trim();
  if (text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1);
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(text);
      return typeof parsed === "string" ? parsed : text;
    } catch { return text; }
  }
  return text.replace(/(?<!\\)[;#].*$/, "").trim();
}

function sourceText(file: string): string {
  try { return readFileSync(file, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

function registryUrl(value: unknown): string {
  if (typeof value !== "string") throw new PackageRegistryError("A registry URL is required.");
  const registry = value.trim();
  if (registry === PUBLIC_REGISTRY || registry === PUBLIC_REGISTRY.slice(0, -1)) return PUBLIC_REGISTRY;
  if (!/^https:\/\/pkgs\.dev\.azure\.com\/[^/?#@\s\\]+\/(?:[^/?#@\s\\]+\/)?_packaging\/[^/?#@\s\\]+(?:@[^/?#@\s\\]+)?\/npm\/registry\/?$/.test(registry)) {
    throw new PackageRegistryError("Use the public npm registry or an HTTPS Azure Artifacts npm feed URL without credentials, query parameters, or fragments.");
  }
  if (registry.split("/").some((part) => {
    try { return [".", ".."].includes(decodeURIComponent(part)); }
    catch { return true; }
  })) throw new PackageRegistryError("Invalid Azure Artifacts feed URL.");
  return registry.endsWith("/") ? registry : `${registry}/`;
}

function sourceFile(root?: string): string | null {
  if (!root) return null;
  try {
    const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { name?: string; private?: boolean };
    if (manifest.name !== "project-intel" || manifest.private !== true) return null;
    const file = path.join(root, ".npmrc");
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (stat && !stat.isFile()) throw new PackageRegistryError("The source .npmrc must be a regular file, not a symbolic link.");
    return file;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export function readPackageRegistry(root?: string): PackageRegistryConfiguration {
  const file = sourceFile(root);
  if (!file) return { available: false, file: null, registry: null };
  const text = sourceText(file);
  const matches = [...text.matchAll(/^[ \t]*registry[ \t]*=[ \t]*(.*?)[ \t]*\r?$/gm)];
  let registry: string | null;
  try {
    registry = registryUrl(npmrcValue(matches.at(-1)?.[1] ?? PUBLIC_REGISTRY));
  } catch (error) {
    if (!(error instanceof PackageRegistryError)) throw error;
    registry = null;
  }
  return { available: true, file, registry };
}

export function writePackageRegistry(root: string | undefined, input: unknown): PackageRegistryConfiguration {
  if (!input || typeof input !== "object" || !("registry" in input) || Object.keys(input).some((key) => key !== "registry")) {
    throw new PackageRegistryError("Only a registry URL is accepted; configure authentication outside Project Intel.");
  }
  const registry = registryUrl(input.registry);
  const file = sourceFile(root);
  if (!file) throw new PackageRegistryError("Package registry configuration is available only in a Project Intel source checkout.");
  const original = sourceText(file);
  if (process.platform === "win32" && original.split(/\r?\n/).some((line) => {
    const raw = /^[ \t]*([^#;\s][^=]*?)\s*=/.exec(line)?.[1];
    const key = raw === undefined ? undefined : npmrcValue(raw).split(":").at(-1)?.trim();
    return key !== undefined && /^(?:_auth(?:token)?|_password|username|password|key(?:file)?|cert(?:file)?)$/i.test(key);
  })) {
    throw new PackageRegistryError("Cannot safely rewrite a credential-bearing .npmrc on Windows. Move authentication settings to user-level npm configuration first.");
  }
  const newline = original.includes("\r\n") ? "\r\n" : "\n";
  const lines = original.split(/\r?\n/).filter((line) => !/^[ \t]*registry[ \t]*=/.test(line));
  if (lines.at(-1) === "") lines.pop();
  const text = [...lines, `registry=${registry}`, ""].join(newline);
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, text, { encoding: "utf8", flag: "wx", mode: lstatSync(file, { throwIfNoEntry: false })?.mode ?? 0o600 });
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
  return { available: true, file, registry };
}
