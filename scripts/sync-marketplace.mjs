import { copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { packagePlugin, validatePlugin } from "./package-plugin.mjs";

function filesIn(root, relative = "") {
  const stat = lstatSync(path.join(root, relative));
  if (stat.isSymbolicLink()) throw new Error(`Linked marketplace resource: ${relative}`);
  if (stat.isFile()) return [relative];
  if (!stat.isDirectory()) throw new Error(`Invalid marketplace resource: ${relative}`);
  return readdirSync(path.join(root, relative)).flatMap((name) =>
    filesIn(root, relative ? `${relative}/${name}` : name));
}

export function syncMarketplace(root, { check = false } = {}) {
  const catalog = JSON.parse(readFileSync(path.join(root, ".github/plugin/marketplace.json"), "utf8"));
  if (catalog.name !== "project-intel" || !catalog.owner?.name || catalog.plugins?.length !== 1
    || catalog.plugins[0].name !== "project-intel" || catalog.plugins[0].source !== "./plugin") {
    throw new Error("Invalid Project Intel marketplace catalog.");
  }
  const output = packagePlugin(root);
  const expected = validatePlugin(output);
  const destination = path.join(root, "plugin");
  const current = filesIn(destination).filter((file) => file !== ".gitattributes");
  const stale = current.filter((file) => !expected.includes(file));
  for (const file of stale) {
    if (!/^extensions\/project-intel\/dist\/assets\/[a-zA-Z0-9][a-zA-Z0-9._-]*-[a-zA-Z0-9_-]{8,}\.(?:js|css|svg|png|jpg|jpeg|webp|woff|woff2)$/.test(file)) {
      throw new Error(`Unexpected marketplace resource: ${file}`);
    }
  }
  const changed = expected.filter((file) => !current.includes(file)
    || !readFileSync(path.join(output, file)).equals(readFileSync(path.join(destination, file))));
  if (check) {
    if (changed.length || stale.length) {
      throw new Error(`Marketplace plugin is out of date. Run npm run sync:marketplace and commit plugin/.\n${[...changed, ...stale].join("\n")}`);
    }
  } else {
    for (const file of changed) {
      const target = path.join(destination, file);
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(path.join(output, file), target);
    }
    for (const file of stale) rmSync(path.join(destination, file));
  }
  return expected.length;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.length > 3 || (process.argv[2] && process.argv[2] !== "--check")) {
    throw new Error("Usage: node scripts/sync-marketplace.mjs [--check]");
  }
  const check = process.argv[2] === "--check";
  const count = syncMarketplace(fileURLToPath(new URL("../", import.meta.url)), { check });
  console.log(`${check ? "Verified" : "Synced"} marketplace plugin: ${count} files.`);
}
