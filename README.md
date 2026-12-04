# Project Intel

Project Intel is a plugin for gathering project activity and prioritizing actions, risks, decisions, and backlog candidates across Microsoft 365 and Azure DevOps.

## Components and engine support

| Component | GitHub Copilot | Claude Code |
| --- | --- | --- |
| `project-intel-refresh-v2` skill | Included | Included |
| `ado-auth-readiness` skill | Included | Included |
| Interactive Project Intel canvas | Requires a canvas-capable Copilot host | Not supported |

Both engines are declared in `agency.json`; that declaration is not evidence of runtime compatibility. The companion skills use the host's available tools and fail explicitly when a dependency is unavailable. Runtime availability, invocation, and behavior must be checked separately in each engine. Cross-platform runtime behavior is also not yet verified.

The plugin includes connection definitions for the hosted WorkIQ and Azure DevOps MCP servers. The general-purpose `workiq`, `ado`, and `az` skills remain external prerequisites. No credentials, user data, or server implementations are bundled.

## MCP connections

The root `.mcp.json` is included in the distributable plugin. WorkIQ uses Microsoft's hosted endpoint; Azure DevOps uses the organization-independent remote endpoint with the `wit` toolset and read-only filtering. Specify the organization in each Azure DevOps tool call. These filters limit the Azure DevOps tools exposed by this connection; they do not grant permissions. WorkIQ can expose other operations, so the refresh's read-only rule still applies.

The host must support the relevant HTTP MCP and OAuth settings, and each user must sign in and have the required service permissions, licensing, and tenant consent. WorkIQ's OAuth fields are host-specific; Claude Code and other hosts require separate verification. If the host already supplies either server, avoid duplicate connections. Installing this plugin or discovering a server does not prove authentication or source access. An SDK-owned session may have a different plugin and MCP configuration; verify its connections separately.

Provider documentation: [WorkIQ hosted MCP](https://github.com/microsoft/work-iq/tree/main/plugins/workiq#hosted-mcp-configuration) and [Azure DevOps remote MCP](https://learn.microsoft.com/en-us/azure/devops/mcp-server/remote-mcp-server).

## Repository layout

The repository root is the plugin root:

```text
.claude-plugin/plugin.json     Shared plugin manifest for both engines
.mcp.json                      Hosted WorkIQ and read-only ADO connections
agency.json                    Agency identity, engines, and owners
package.json                   Root build, test, and packaging commands
skills/                        Companion skills and snapshot validator
src/                           React canvas UI
server/                        Canvas extension and local HTTP server
shared/                        Shared types and ordering
tests/                         Canvas and packaging tests
REFRESH.md                     Refresh playbook
```

The app source and tooling live directly at the repository root. There is no source `extensions/` wrapper. Copilot manages its own installed extension location; packaging generates the conventional `extensions/<name>/extension.mjs` layout only inside the distribution, keeping its `dist/` and `REFRESH.md` beside the entry point.

## Build and package

Install Node.js 22.18 or later and npm. Python 3 is needed for snapshot validation and the skill tests. From the repository root:

```powershell
npm ci
npm run build
npm run typecheck
npm test
```

The build produces `extension.mjs` and `dist/` at the repository root; both are generated locally and excluded from Git. `npm run dev` watches and rebuilds the client; it is not an HTTP dev server. Rebuild the server with `npm run build` after server changes.

Create a distributable plugin directory with:

```powershell
npm run package
```

This rebuilds the canvas and creates `.output\project-intel`, replacing the previous generated package. The output contains the plugin manifest, metadata, skills, built canvas, playbook, README, and license:

```text
.output/project-intel/
  .claude-plugin/plugin.json
  agency.json
  .mcp.json
  skills/
  extensions/project-intel/
    extension.mjs
    dist/
    REFRESH.md
```

The package excludes app development sources, tests, dependencies, caches, and local data. Use `.output\project-intel` as the plugin directory with the host's supported local-loading flow. Packaging does not install globally, publish, or modify an existing Copilot installation.

Do not load the source checkout expecting a canvas: only the generated package has the runtime discovery layout. Do not assume a Git-based plugin install runs npm or produces the ignored artifacts. Distribute the generated plugin directory instead.

## Load and use locally

For a separate Windows PowerShell Copilot CLI session, the following forms were checked against GitHub Copilot CLI 1.0.117 and Agency 2026.12.2.2:

```powershell
agency plugin check .\.output\project-intel
copilot --plugin-dir .\.output\project-intel plugin list --json
copilot --plugin-dir .\.output\project-intel
```

Run these from the source repository root after `npm run package`. The task working directory remains the repository, not the generated package. To work elsewhere, pass the absolute generated plugin directory instead; that does not change the task working directory. These commands do not import the plugin into an already-running Copilot app conversation. No app UI import flow or Claude Code loading command has been verified here.

In a canvas-capable Copilot host with the plugin loaded, ask to open Project Intel, then add projects in Settings. For refreshes, explicitly request the bundled `project-intel-refresh-v2` skill. For an ADO access failure, request `ado-auth-readiness` with the failing client, target, and sanitized error. Claude Code uses the companion skills and file-based output, not the canvas.

Refresh collection is read-only against M365 and ADO. The canvas can save local triage changes and prepare follow-up or backlog drafts; sending messages or creating work items is not part of a refresh.

## Validation and runtime checks

`agency plugin check .\.output\project-intel` checks Agency metadata. The Agency Plugin Manager's bundled validator can also validate the generated directory by passing its absolute path as `-Plugin`. This standalone repository is not a playground `plugins/<name>` directory, so the bundled checker reports a nonstandard-location warning. Neither checker proves marketplace CI parity or live skill behavior.

`npm run typecheck` checks the canvas types. `npm test` runs the Node canvas and packaging tests plus Python snapshot-validator tests; these do not test live M365/ADO access or host skill triggering. No Pester harness or help navigator is configured.

After loading in each intended host, confirm both skills appear, explicitly invoke one, and compare its output and side effects with expected results. Use a disposable data directory via `PROJECT_INTEL_DATA`, synthetic snapshots, and no live APIs for the initial check. For the validator, check a valid candidate and a missing or invalid candidate; the latter must exit nonzero without replacing a published snapshot. Availability alone is not invocation, and invocation alone is not correct behavior.

## Data

By default, the canvas keeps configuration, snapshots, digests, and triage state under `Documents\CopilotAutomations\project-intel` in the user's home directory. Set `PROJECT_INTEL_DATA` to use another directory. Existing data is not included in this repository.

New configurations start without a name or projects; add them in the canvas settings. If a legacy `projects.json` exists in the data directory, its projects are imported on first initialization without modifying that file.

Refreshes own the cumulative project resources in each snapshot's `artifacts` array. The refresh
merges staged discoveries with the latest snapshot before publication, retaining source citations
without downloading resources or changing their permissions. Older snapshots without this field
remain readable; collection failures leave the last published snapshot intact.

## Ownership

Primary: Darnell McMurrian. Secondary: Dade Cook. Confirmed work contacts are recorded in the plugin metadata. Preserve the existing `pluginId` through releases and marketplace copies.
