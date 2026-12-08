import assert from "node:assert/strict";
import { afterAll, test } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "project-intel-prompts-test-"));
process.env.PROJECT_INTEL_DATA = dir;
const { snapshotPath, today } = await import("../server/store.ts");
const { refreshPrompt } = await import("../server/prompts.ts");

afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("refresh reconciliation uses today's snapshot when one already exists", () => {
  const date = today();
  const olderDate = new Date(`${date}T00:00:00`);
  olderDate.setDate(olderDate.getDate() - 1);
  const older = `${olderDate.getFullYear()}-${String(olderDate.getMonth() + 1).padStart(2, "0")}-${String(olderDate.getDate()).padStart(2, "0")}`;
  const latestPath = snapshotPath("p", date);
  const olderPath = snapshotPath("p", older);
  mkdirSync(path.dirname(latestPath), { recursive: true });
  writeFileSync(latestPath, "{}");
  writeFileSync(olderPath, "{}");

  const prompt = refreshPrompt([{ id: "p", name: "Project", keywords: [], channels: [], active: true }], "playbook");

  assert.ok(prompt.includes(`previous snapshot: \`${latestPath}\``));
  assert.ok(!prompt.includes(olderPath));
  assert.match(prompt, /linked Teams threads, PRs, and ADO work items beyond the discovery lookback/);
  assert.match(prompt, /me\.name and me\.aliases/);
  assert.match(prompt, /do not send messages or modify external systems or state\.json/);
});
