import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export function packagePlugin(root) {
  if (!statSync(path.join(root, ".mcp.json"), { throwIfNoEntry: false })?.isFile()) {
    throw new Error("Missing plugin configuration: .mcp.json.");
  }
  for (const required of ["extension.mjs", "dist/index.html"]) {
    if (!statSync(path.join(root, required), { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`Missing build artifact: ${required}. Run npm run build first.`);
    }
  }

  const outputRoot = path.join(root, ".output");
  mkdirSync(outputRoot, { recursive: true });
  const stage = mkdtempSync(path.join(outputRoot, ".project-intel-"));
  const output = path.join(outputRoot, "project-intel");
  const runtime = "extensions/project-intel";
  const entries = [
    [".claude-plugin/plugin.json", ".claude-plugin/plugin.json"],
    ["agency.json", "agency.json"],
    [".mcp.json", ".mcp.json"],
    ["README.md", "README.md"],
    ["LICENSE", "LICENSE"],
    ["skills", "skills"],
    ["extension.mjs", `${runtime}/extension.mjs`],
    ["dist", `${runtime}/dist`],
    ["REFRESH.md", `${runtime}/REFRESH.md`],
  ];

  try {
    for (const [source, destination] of entries) {
      const target = path.join(stage, destination);
      mkdirSync(path.dirname(target), { recursive: true });
      cpSync(path.join(root, source), target, {
        recursive: true,
        filter: (file) =>
          !["tests", "__pycache__"].includes(path.basename(file)) && !file.endsWith(".pyc"),
      });
    }
    rmSync(output, { recursive: true, force: true });
    renameSync(stage, output);
    return output;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  console.log(`Packaged plugin: ${packagePlugin(fileURLToPath(new URL("../", import.meta.url)))}`);
}
