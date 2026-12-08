import assert from "node:assert/strict";
import { afterAll, beforeEach, test } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "project-intel-store-test-"));
process.env.PROJECT_INTEL_DATA = dir;
const { ensureDataDir, readConfig, readSnapshot, snapshotPath } = await import("../server/store.ts");
const configPath = path.join(dir, "intel-config.json");
const legacyPath = path.join(dir, "projects.json");

beforeEach(() => {
  for (const file of [configPath, legacyPath, path.join(dir, "state.json")]) {
    rmSync(file, { force: true });
  }
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("initializes a blank, user-configurable workspace", () => {
  ensureDataDir();
  assert.deepEqual(readConfig(), { me: { name: "", aliases: [] }, projects: [] });
  assert.deepEqual(JSON.parse(readFileSync(configPath, "utf8")), readConfig());
});

test("imports legacy projects without inventing personal defaults or changing the legacy file", () => {
  const legacy = JSON.stringify([
    { name: "Example project", shortName: "example", context: "Description", channels: ["Updates"] },
    { name: "Second project" },
  ]);
  writeFileSync(legacyPath, legacy);

  ensureDataDir();

  const cfg = readConfig();
  assert.deepEqual(cfg.me, { name: "", aliases: [] });
  assert.equal(cfg.projects[0].id, "example");
  assert.equal(cfg.projects[0].name, "Example project");
  assert.equal(cfg.projects[0].description, "Description");
  assert.deepEqual(cfg.projects[0].keywords, []);
  assert.deepEqual(cfg.projects[0].channels, ["Updates"]);
  assert.equal(cfg.projects[1].id, "second-project");
  assert.equal(cfg.projects[1].name, "Second project");
  assert.equal(readFileSync(legacyPath, "utf8"), legacy);
});

test("preserves an existing configuration when initialized again", () => {
  const existing = JSON.stringify({
    me: { name: "Example User", aliases: ["example"] },
    projects: [{ id: "existing", name: "Existing", keywords: [], channels: [], active: true }],
  });
  writeFileSync(configPath, existing);

  ensureDataDir();

  assert.equal(readFileSync(configPath, "utf8"), existing);
  assert.equal(readConfig().me.name, "Example User");
});

test("reads retained artifact citations and older snapshots across store reloads", () => {
  const file = snapshotPath("resources", "2026-12-03");
  mkdirSync(path.dirname(file), { recursive: true });
  const artifact = {
    title: "Plan", url: "https://example.org/plan", type: "document",
    discoveries: [{ source: { id: "s1", type: "chat", title: "Thread", url: "https://example.org/thread" }, discoveredAt: "2026-12-03T00:00:00Z" }],
  };
  writeFileSync(file, JSON.stringify({ artifacts: [artifact] }));
  assert.deepEqual(readSnapshot("resources", "2026-12-03")?.artifacts, [artifact]);
  writeFileSync(file, "{}");
  assert.deepEqual(readSnapshot("resources", "2026-12-03")?.artifacts, []);
  rmSync(path.dirname(file), { recursive: true, force: true });
});
