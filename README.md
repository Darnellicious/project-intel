# Project Intel

Project Intel is a plugin for gathering project activity and prioritizing actions, risks, decisions, and backlog candidates across Microsoft 365 and Azure DevOps.

## Components and engine support

| Component | GitHub Copilot | Claude Code |
| --- | --- | --- |
| `project-intel-refresh-v2` skill | Included | Included |
| `ado-auth-readiness` skill | Included | Included |
| Interactive Project Intel canvas | Requires a canvas-capable Copilot host | Not supported |

The same interactive UI can also run as a **standalone local browser app** backed by Copilot CLI; it does not require an open Copilot app conversation.

Both engines are declared in `agency.json`; that declaration is not evidence of runtime compatibility. The companion skills use the host's available tools and fail explicitly when a dependency is unavailable. Runtime availability, invocation, and behavior must be checked separately in each engine. Cross-platform runtime behavior is also not yet verified.

The plugin includes connection definitions for the hosted WorkIQ and Azure DevOps MCP servers. The general-purpose `workiq`, `ado`, and `az` skills remain external prerequisites. No credentials, user data, or server implementations are bundled.

## MCP connections

The root `.mcp.json` is included in the distributable plugin. WorkIQ uses Microsoft's hosted endpoint; Azure DevOps uses the organization-independent remote endpoint with the `wit` and `repos` toolsets and read-only filtering. Specify the organization in each Azure DevOps tool call. These filters limit the Azure DevOps tools exposed by this connection; they do not grant permissions. WorkIQ can expose other operations, so the refresh's read-only rule still applies.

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

## Versioned GitHub releases

The **Release plugin** workflow runs only on pushed `v*` tags, not PR events. It uses Node.js 24 LTS and Python 3.13 to run `npm ci`, `npm run typecheck`, `npm test`, and `npm run package`. Only its publication job has `contents: write`; it does not install dependencies or rebuild. npm remains private; no npm or marketplace publication is performed.

`package.json` is the version authority. Before tagging, update its `version`, both the top-level and `packages[""]` versions in `package-lock.json`, and `.claude-plugin/plugin.json` to the same value. Preserve the existing `agency.json` plugin identity. Supported tags are exactly `vX.Y.Z` for stable releases or `vX.Y.Z-rc.N` for release candidates, with no leading zeroes in numeric components. For example, metadata version `0.2.0-rc.1` requires tag `v0.2.0-rc.1`; it becomes a GitHub prerelease.

Merge the version change and workflow into the default branch through the repository's normal review process **before** tagging that exact commit:

```powershell
git fetch origin
git tag -a v0.2.0-rc.1 <merged-commit-sha> -m "Project Intel 0.2.0-rc.1"
git push origin refs/tags/v0.2.0-rc.1
```

Replace the example version and commit placeholder. The workflow checks out the exact tagged commit, checks metadata agreement, and rejects tags outside the current default branch's history. Lightweight and annotated tags are supported. Reachability is not proof of review: maintainers must configure default-branch protection to enforce the required approvals/checks. The workflow rechecks tag identity and default-branch ancestry immediately before publication.

Each release contains `project-intel-v<version>.tar.gz` and `project-intel-v<version>.tar.gz.sha256`. The archive contains a single `project-intel/` plugin root, including its hidden manifest/MCP files, Agency metadata, companion skills, built canvas/runtime, refresh playbook, README, and license. Release validation rejects missing, unexpected, unsafe, or excluded contents, including links, app sources, tests, caches, dependencies, and local data; intentional skill Python scripts remain included. It verifies staged file bytes and the archive checksum before upload, then downloads and compares both uploaded assets before making the draft public.

Download a release's two assets and verify them before extracting. For the example RC:

```powershell
gh release download v0.2.0-rc.1 --repo Darnellicious/project-intel --pattern 'project-intel-v0.2.0-rc.1.tar.gz*'
$archive = 'project-intel-v0.2.0-rc.1.tar.gz'
$expected = (Get-Content "$archive.sha256").Split(' ')[0]
if ((Get-FileHash $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) {
    throw 'Release checksum mismatch'
}
tar -tzf $archive
New-Item -ItemType Directory -Path extracted
tar -xzf $archive -C extracted
agency plugin check .\extracted\project-intel
copilot --plugin-dir .\extracted\project-intel
```

Use an empty extraction directory. The extracted `project-intel` directory, not the archive or source checkout, is the plugin directory. Use the same supported host loading flow and authentication prerequisites described below; packaging and checksum verification do not prove live runtime/MCP compatibility.

### Reruns, failures, and release verification

Publication starts as a draft with generated GitHub release notes. Upload or verification failures leave it unpublished. Runs for the same tag are serialized without cancelling publication. Rerunning the workflow can resume a draft only if its target commit, prerelease status, and existing asset bytes match; it uploads only missing assets and never uses an overwrite option. Retrying only a failed publication job reuses the successful build's artifact ID (retained for seven days); after artifact expiry, rerun all jobs to rebuild. A complete matching published release is verified and left unchanged. Incomplete, conflicting, or unexpectedly modified published releases fail instead of being repaired silently.

Archive timestamps, ownership, and permissions are normalized to reduce rebuild differences, but changed toolchains/dependency resolution can still change binaries. If a draft contains different or unexpected assets, inspect the failed run and draft first. A maintainer may explicitly delete that **unpublished draft** in GitHub and rerun the original tag's workflow after resolving the cause. Never move an existing release tag or replace published binaries; publish a new version for corrections. A failed build before draft creation creates no release. API/authentication failures are errors, not evidence that a release is absent.

**Required post-merge gate:** publish an RC before the first stable release. Inspect the successful Actions run, download both assets from that GitHub prerelease, verify the checksum, inspect/extract its contents, and check/load the extracted plugin using the commands above. Keep the stable release blocked until that rehearsal succeeds. Local tests do not exercise real GitHub publication, hosted-runner behavior, host invocation, or live MCP access.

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

## Standalone browser app

From a source checkout, install Node.js 22.18 or later and npm, then build the client and start the service:

```sh
npm ci
npm run build:client
npm start
```

Open the printed `http://127.0.0.1:.../` URL in a local browser. The service binds to loopback only; its preferred port is stable and it chooses a free port if that port is occupied. Press **Ctrl+C** in the terminal to stop it. Restart after changing server code; `npm run dev` only watches client builds. Standalone runs from the source checkout, not from the packaged plugin directory.

Viewing existing snapshots, editing project settings, and local triage do not require a running agent. Refresh, follow-up, and backlog drafting **do** require the GitHub Copilot CLI executable `copilot` on `PATH`, a Copilot entitlement, and a signed-in CLI (`copilot login`). Standalone refresh additionally needs Python 3 (`python3` on macOS/Linux, `python` on Windows) for the bundled snapshot validator. A fresh non-interactive CLI session is started for each action; an existing Copilot app conversation is not used. Refresh waits for the agent to finish (up to 30 minutes), validates each requested snapshot, restores any previous snapshot for that date on failure, and reports errors in the UI. Draft responses appear on the corresponding card; they are not sent or filed. Review all agent output and source coverage before relying on it.

Standalone collection is **not offline**. Before refreshing, configure and authenticate WorkIQ and, for projects using ADO, Azure DevOps in the CLI session. Install the external `workiq` skill in the CLI, and review and trust this checkout in an interactive CLI session so its `.mcp.json` can be loaded. Use `/mcp` there to verify and sign in to the `workiq` and `ado` connections, and check that the account has the needed tenant consent, licensing, organization access, and source permissions. See [CLI MCP setup](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers) and the provider documentation above. The standalone agent uses the server names `workiq` and `ado`; its non-interactive tool approvals cover file reads/writes, WorkIQ `retrieve`, `ask`, and `list_agents`, and ADO `wit_work_item`, `search_workitem`, and `wit_query`. The ADO connection must retain the read-only `wit` settings in `.mcp.json`. Server tool names and OAuth support depend on the installed CLI and provider; verify them in that session. The refresh falls back to WorkIQ directly rather than running the legacy PowerShell script in standalone mode.

Standalone actions grant the agent permission to write local files in its allowed directories and to use those listed MCP tools without interactive approval. Review the CLI's own saved permissions and workspace configuration before use. The playbook instructs the agent not to send messages or modify ADO; MCP connections and permissions must enforce the intended access, too. Do not expose the loopback service through a proxy or port forwarding to untrusted users.

### Mode comparison

| Capability | Copilot canvas | Standalone |
| --- | --- | --- |
| Project settings, snapshots, scoring, triage | Local UI and shared data files | Same UI and data files |
| Refresh | Sent to the host conversation asynchronously | Separate CLI agent; waits for completion |
| Follow-up and backlog drafts | Returned in the host conversation | Returned on the item card |
| Authentication and MCP | Host session's setup | Separately configured CLI session |

Both modes use `PROJECT_INTEL_DATA` when set, or the default directory described below. Set it to the same **absolute** path before starting each host to reuse existing configuration, snapshots, and triage without conversion. Avoid editing or refreshing the same data simultaneously from both processes; file writes are not coordinated across processes.

## Validation and runtime checks

### Pull-request CI

The **Pull request CI** GitHub Actions workflow runs the **Validate** check when a
pull request targeting `main` is opened, updated, or reopened, including fork PRs.
It uses Ubuntu, Node.js 22.x, and Python 3.13 with read-only repository permissions
and no secrets. Superseded runs are canceled; each job has a 15-minute timeout.

The check runs `npm ci`, `npm run typecheck`, `npm test` (including packaging and
Python snapshot-validator tests), `npm run package` (including the client/server
build), and `node scripts/verify-package.mjs`. Each step must succeed. The last
step checks the actual generated plugin for required metadata, skills, runtime
files and built assets, and rejects development sources, dependencies, tests,
caches, and known local-data paths.

To reproduce the checks locally with Node.js 22.18 or later and Python 3:

```powershell
npm ci
npm run typecheck
npm test
npm run package
node scripts/verify-package.mjs
```

After the workflow has run, maintainers can select **Validate** from
**Pull request CI** as a required status check in branch protection or a ruleset.
This workflow does not configure branch protection, publish releases, access live
M365/ADO services, or prove host loading, skill triggering, OAuth, or MCP
compatibility. Those require separate runtime checks.

### Host and runtime validation

`agency plugin check .\.output\project-intel` checks Agency metadata. The Agency Plugin Manager's bundled validator can also validate the generated directory by passing its absolute path as `-Plugin`. This standalone repository is not a playground `plugins/<name>` directory, so the bundled checker reports a nonstandard-location warning. Neither checker proves marketplace CI parity or live skill behavior.

`npm run typecheck` checks the canvas types. `npm test` runs the Node canvas and packaging tests plus Python snapshot-validator and release tests. Release tests use temporary Git repositories and simulated GitHub responses, not real publication; these checks do not test live M365/ADO access or host skill triggering. No Pester harness or help navigator is configured.

After loading in each intended host, confirm both skills appear, explicitly invoke one, and compare its output and side effects with expected results. Use a disposable data directory via `PROJECT_INTEL_DATA`, synthetic snapshots, and no live APIs for the initial check. For the validator, check a valid candidate and a missing or invalid candidate; the latter must exit nonzero without replacing a published snapshot. Availability alone is not invocation, and invocation alone is not correct behavior.

For an interactive smoke check, set `PROJECT_INTEL_DATA` to a disposable absolute directory and:

1. Run `npm run package`, load the generated plugin in a canvas-capable Copilot host as above, open Project Intel, add a project, and verify settings and triage persist after closing and reopening the canvas.
2. With the same data directory, run `npm run build:client` and `npm start`, open the printed URL, and verify the same project and saved triage are visible. Add a synthetic snapshot if needed to exercise viewing and triage. Stop with Ctrl+C and confirm the URL is no longer reachable.
3. With the CLI unavailable or not signed in, request a refresh for an active project: the UI must show an error, not success, and a retry must not remain blocked as refreshing. Repeat after authenticating the CLI and its MCP servers with a real, authorized project; check that a new snapshot appears and inspect source coverage. For the canvas, request a refresh and inspect the host conversation and resulting snapshot separately.
4. With a sourced item and backlog candidate, request each draft. Confirm the canvas reports it in chat and standalone displays it on the card, and that no message or work item is sent or created.

## Data

By default, the canvas keeps configuration, snapshots, digests, triage state, and project notes under `Documents\CopilotAutomations\project-intel` in the user's home directory. Set `PROJECT_INTEL_DATA` to use another directory. Existing data is not included in this repository.

Project notes are saved as Markdown files in `notes/`, named by the SHA-256 hash of the stable project ID. They are separate from refresh-owned `snapshots/` and `digests/` and remain associated with the project when it is renamed.

New configurations start without a name or projects; add them in the canvas settings. If a legacy `projects.json` exists in the data directory, its projects are imported on first initialization without modifying that file.

Refreshes own the cumulative project resources in each snapshot's `artifacts` array. The refresh
merges staged discoveries with the latest snapshot before publication, retaining source citations
without downloading resources or changing their permissions. Older snapshots without this field
remain readable; collection failures leave the last published snapshot intact.

## Ownership

Primary: Darnell McMurrian. Secondary: Dade Cook. Confirmed work contacts are recorded in the plugin metadata. Preserve the existing `pluginId` through releases and marketplace copies.
