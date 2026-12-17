// Optional sources beyond Microsoft 365 and Azure DevOps. All are off unless a project configures them.
import type { Project } from "./types.ts";

const GITHUB_REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

/** Accepts `owner/name` or a github.com repository URL and returns `owner/name`, or null. */
export function normalizeGithubRepo(value: string): string | null {
  let text = value.trim();
  const url = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#]+\/[^/?#]+)/i.exec(text);
  if (url) text = url[1];
  // Strip trailing slashes and a clone suffix after the path is extracted, so `.git/` and `.git?ref=` URLs work.
  text = text.replace(/\/+$/, "").replace(/\.git$/i, "");
  return GITHUB_REPO.test(text) && !text.endsWith("/.") && !text.endsWith("/..") ? text : null;
}

/** The GitHub repositories and content types a project asks the refresh to read, or null when GitHub is off. */
export function githubScope(project: Project): { repos: string[]; issues: boolean; discussions: boolean } | null {
  const repos = [...new Set((project.githubRepos ?? []).map(normalizeGithubRepo).filter((repo): repo is string => repo !== null))];
  const issues = project.githubIssues === true;
  const discussions = project.githubDiscussions === true;
  return repos.length && (issues || discussions) ? { repos, issues, discussions } : null;
}

/** Slack channels a project asks the refresh to read; empty when Slack is off. */
export function slackChannels(project: Project): string[] {
  return [...new Set((project.slackChannels ?? []).map((channel) => channel.trim()).filter(Boolean))];
}
