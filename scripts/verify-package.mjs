import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateProvider } from "./provider-package.mjs";

export function verifyPackage(root) {
  validateProvider(root);
  const required = [
    ".claude-plugin/plugin.json",
    ".mcp.json",
    "README.md",
    "LICENSE",
    "skills/project-intel-refresh-v2/SKILL.md",
    "skills/project-intel-refresh-v2/scripts/validate_snapshot.py",
    "skills/ado-auth-readiness/SKILL.md",
    "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.ps1",
    "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs",
    "extensions/project-intel/extension.mjs",
    "extensions/project-intel/dist/index.html",
    "extensions/project-intel/REFRESH.md",
  ];
  for (const relative of required) {
    const entry = statSync(path.join(root, relative), { throwIfNoEntry: false });
    assert.ok(entry?.isFile() && entry.size > 0, `Missing or empty packaged file: ${relative}`);
  }

  const assets = path.join(root, "extensions/project-intel/dist/assets");
  assert.ok(statSync(assets, { throwIfNoEntry: false })?.isDirectory(), "Missing packaged dist/assets directory");
  assert.ok(
    readdirSync(assets).some((name) => {
      const entry = statSync(path.join(assets, name));
      return name.endsWith(".js") && entry.isFile() && entry.size > 0;
    }),
    "Missing nonempty packaged JavaScript asset",
  );

  const allowedRoot = new Set([
    ".claude-plugin", ".mcp.json", "agency.json", "README.md", "LICENSE", "skills", "extensions", "providers",
  ]);
  for (const name of readdirSync(root)) {
    assert.ok(allowedRoot.has(name), `Unexpected package root entry: ${name}`);
  }

  function checkContents(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      assert.ok(
        !["tests", "__pycache__", "node_modules", ".git", "snapshots", "digests"].includes(entry.name)
          && !entry.name.endsWith(".pyc")
          && entry.name !== ".env"
          && !entry.name.startsWith(".env."),
        `Forbidden packaged content: ${path.relative(root, target)}`,
      );
      assert.ok(!entry.isSymbolicLink(), `Unexpected packaged symlink: ${path.relative(root, target)}`);
      if (entry.isDirectory()) checkContents(target);
    }
  }
  checkContents(root);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const output = fileURLToPath(new URL("../.output/project-intel", import.meta.url));
  verifyPackage(output);
  console.log(`Verified plugin layout: ${output}`);
}
