import assert from "node:assert/strict";
import { afterAll, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Project } from "../shared/types.ts";

const dir = mkdtempSync(path.join(tmpdir(), "project-intel-sources-test-"));
process.env.PROJECT_INTEL_DATA = dir;
const { githubScope, normalizeGithubRepo, slackChannels } = await import("../shared/sources.ts");
const { readConfig, writeConfig } = await import("../server/store.ts");
const { refreshPrompt, followUpPrompt } = await import("../server/prompts.ts");
const { sourceToolArgs, copilotArgs, sourceProjects, createStandaloneAgent } = await import("../server/standalone-agent.ts");

afterAll(() => rmSync(dir, { recursive: true, force: true }));

const base: Project = { id: "p", name: "Project", keywords: [], channels: [], active: true };

test("GitHub repositories accept owner/name or a github.com URL", () => {
  assert.equal(normalizeGithubRepo("octo-org/hello.world"), "octo-org/hello.world");
  assert.equal(normalizeGithubRepo(" https://github.com/octo-org/hello/issues/4 "), "octo-org/hello");
  assert.equal(normalizeGithubRepo("github.com/octo-org/hello.git"), "octo-org/hello");
  assert.equal(normalizeGithubRepo("https://github.com/octo/app.git/"), "octo/app");
  assert.equal(normalizeGithubRepo("https://github.com/octo/app.git?ref=main"), "octo/app");
  assert.equal(normalizeGithubRepo("octo/app.git/"), "octo/app");
  assert.equal(normalizeGithubRepo("a-b-c/repo"), "a-b-c/repo");
  assert.equal(normalizeGithubRepo(`${"a".repeat(39)}/repo`), `${"a".repeat(39)}/repo`);
  for (const invalid of [
    "octo-org", "octo/../etc", "https://example.com/a/b", "-bad/name", "a/b/c", "",
    "bad-/repo", "bad--owner/repo", `${"a".repeat(40)}/repo`,
    "https://github.com/orgs/acme/discussions", "https://github.com/settings/profile", "Marketplace/actions",
  ]) {
    assert.equal(normalizeGithubRepo(invalid), null, invalid);
  }
});

test("GitHub is read only with a valid repository and an enabled content type", () => {
  assert.equal(githubScope(base), null);
  assert.equal(githubScope({ ...base, githubRepos: ["octo/app"] }), null);
  assert.equal(githubScope({ ...base, githubIssues: true }), null);
  assert.equal(githubScope({ ...base, githubRepos: ["not a repo"], githubIssues: true }), null);
  assert.deepEqual(githubScope({ ...base, githubRepos: ["octo/app", "https://github.com/octo/app"], githubDiscussions: true }),
    { repos: ["octo/app"], issues: false, discussions: true });
});

test("Slack channels are trimmed and deduplicated", () => {
  assert.deepEqual(slackChannels(base), []);
  assert.deepEqual(slackChannels({ ...base, slackChannels: [" #launch", "#launch", " "] }), ["#launch"]);
});

test("the store defaults optional sources to off and normalizes their values", () => {
  writeConfig({ me: { name: "", aliases: [] }, projects: [
    { ...base },
    { ...base, id: "q", name: "Q", slackChannels: [" #a ", "#a", ""], githubRepos: ["https://github.com/octo/app", "octo/app"], githubIssues: true },
  ] });
  const [plain, configured] = readConfig().projects;
  assert.deepEqual(
    [plain.slackChannels, plain.githubRepos, plain.githubIssues, plain.githubDiscussions],
    [[], [], false, false],
  );
  assert.deepEqual(configured.slackChannels, ["#a"]);
  assert.deepEqual(configured.githubRepos, ["octo/app"]);
  assert.equal(configured.githubIssues, true);
  assert.equal(configured.githubDiscussions, false);
});

test("refresh prompt lists optional sources only for projects that turn them on", () => {
  const plain = refreshPrompt([base], "playbook");
  assert.doesNotMatch(plain, /GitHub|Slack/);

  const prompt = refreshPrompt([{ ...base, githubRepos: ["octo/app"], githubIssues: true, githubDiscussions: true, slackChannels: ["#launch"] }], "playbook");
  assert.match(prompt, /- GitHub issues and discussions: octo\/app/);
  assert.match(prompt, /- Slack channels: #launch/);
  assert.match(prompt, /GitHub issues, GitHub discussions, and Slack threads/);
  assert.match(prompt, /Read-only: do not send messages or modify external systems/);
});

test("follow-up drafts may check GitHub and Slack sources without sending anything", () => {
  const prompt = followUpPrompt({
    ...base, key: "p:i", projectId: "p", projectName: "Project", projectColor: "#000", score: 0, reasons: [], isNew: false,
    hidden: false, sources: [{ id: "s", type: "issue", title: "Bug", url: "https://github.com/octo/app/issues/1" }],
    kind: "action", title: "Fix it",
  } as never);
  assert.match(prompt, /GitHub for issues and discussions, Slack for Slack threads/);
  assert.match(prompt, /do not send anything/);
});

test("standalone CLI arguments are unchanged unless a project turns on GitHub or Slack", () => {
  assert.deepEqual(sourceToolArgs([base]), { allow: [], args: [] });
  const plain = copilotArgs("prompt", [base], ["/data"]);
  assert.ok(plain.includes("--allow-tool=read,write,workiq(retrieve),workiq(ask),workiq(list_agents),ado(wit_work_item),ado(search_workitem),ado(wit_query)"));
  assert.ok(!plain.includes("--add-github-mcp-toolset"));
  assert.ok(plain.includes("--add-dir=/data"));

  const issues = sourceToolArgs([{ ...base, githubRepos: ["octo/app"], githubIssues: true }]);
  assert.deepEqual(issues.args, []);
  assert.deepEqual(issues.allow, [
    "project-intel-github(issue_read)", "project-intel-github(list_issues)", "project-intel-github(search_issues)",
    "github-mcp-server(issue_read)", "github-mcp-server(list_issues)", "github-mcp-server(search_issues)",
  ]);

  const all = sourceToolArgs([{ ...base, githubRepos: ["octo/app"], githubDiscussions: true, slackChannels: ["#launch"] }]);
  assert.deepEqual(all.args, ["--add-github-mcp-toolset", "discussions"]);
  assert.ok(all.allow.includes("project-intel-github(get_discussion_comments)"));
  assert.ok(all.allow.includes("github-mcp-server(get_discussion_comments)"));
  assert.ok(all.allow.includes("slack(slack_read_thread)"));
  assert.ok(!all.allow.some((tool) => /send|write|update|create|delete|add_/.test(tool)), "only read tools are approved");
});

test("drafts read the item's own project, even when it is inactive", async () => {
  const github = { githubRepos: ["octo/app"], githubDiscussions: true };
  writeConfig({ me: { name: "", aliases: [] }, projects: [
    { ...base, id: "on", name: "On", active: true },
    { ...base, id: "off", name: "Off", active: false, ...github },
  ] });
  assert.deepEqual(sourceProjects({ kind: "draft", projectIds: ["off"] }).map((p) => p.id), ["off"]);
  assert.deepEqual(sourceProjects({ kind: "draft" }).map((p) => p.id), []);
  assert.deepEqual(sourceProjects({ kind: "refresh" }).map((p) => p.id), ["on"]);
  assert.deepEqual(sourceProjects({ kind: "refresh", projectIds: ["on", "off"] }).map((p) => p.id), ["on"]);

  const seen: string[][] = [];
  const agent = createStandaloneAgent(dir, async (_root, _prompt, _signal, projects = []) => {
    seen.push(projects.map((p) => p.id));
    return "draft";
  });
  assert.equal(await agent.dispatch("draft", { kind: "draft", projectIds: ["off"] }), "draft");
  assert.deepEqual(seen, [["off"]]);
  assert.ok(sourceToolArgs(sourceProjects({ kind: "draft", projectIds: ["off"] })).args.includes("discussions"));
  await assert.rejects(agent.dispatch("refresh", { kind: "refresh", projectIds: ["on"] }), /Refresh did not complete/);
  assert.deepEqual(seen, [["off"], ["on"]]);
});
