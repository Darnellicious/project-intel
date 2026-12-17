// Optional sources beyond Microsoft 365 and Azure DevOps. All are off unless a project configures them.
import type { Project } from "./types.ts";

// Owners: 1-39 letters, digits, or single hyphens between them (no leading, trailing or double hyphen).
const GITHUB_REPO = /^(?=[A-Za-z0-9-]{1,39}\/)[A-Za-z0-9](?:-?[A-Za-z0-9])*\/[A-Za-z0-9._-]{1,100}$/;
// First path segments of github.com pages that are not repositories, such as /orgs/acme or /settings/profile.
const RESERVED_OWNERS = new Set([
  "about", "apps", "codespaces", "collections", "contact", "customer-stories", "dashboard", "enterprise",
  "enterprises", "events", "explore", "features", "gist", "issues", "join", "login", "marketplace", "new",
  "notifications", "organizations", "orgs", "pricing", "pulls", "search", "security", "settings", "site",
  "sponsors", "stars", "topics", "trending", "users",
]);

/** Accepts `owner/name` or a github.com repository URL and returns `owner/name`, or null. */
export function normalizeGithubRepo(value: string): string | null {
  let text = value.trim();
  const url = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#]+\/[^/?#]+)/i.exec(text);
  if (url) text = url[1];
  // Strip trailing slashes and a clone suffix after the path is extracted, so `.git/` and `.git?ref=` URLs work.
  text = text.replace(/\/+$/, "").replace(/\.git$/i, "");
  const owner = text.split("/")[0].toLowerCase();
  return GITHUB_REPO.test(text) && !RESERVED_OWNERS.has(owner) && !text.endsWith("/.") && !text.endsWith("/..") ? text : null;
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
