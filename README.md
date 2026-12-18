# Project Intel

Project Intel is a plugin for gathering project activity and prioritizing actions, risks, decisions, and backlog candidates across Microsoft 365 and Azure DevOps, with optional GitHub issues, GitHub discussions, and Slack channels.

## Documentation

Detailed guides are maintained in the repository (not bundled in plugin archives):

| Product documentation | Technical documentation |
| --- | --- |
| [Installation and setup](https://github.com/Darnellicious/project-intel/blob/main/docs/INSTALL.md) | [Architecture](https://github.com/Darnellicious/project-intel/blob/main/docs/ARCHITECTURE.md) |
| [Product guide](https://github.com/Darnellicious/project-intel/blob/main/docs/USER-GUIDE.md) | [Data and persistence](https://github.com/Darnellicious/project-intel/blob/main/docs/DATA.md) |
| [Documentation index](https://github.com/Darnellicious/project-intel/blob/main/docs/README.md) | [Local API](https://github.com/Darnellicious/project-intel/blob/main/docs/API.md) and [development/releases](https://github.com/Darnellicious/project-intel/blob/main/docs/DEVELOPMENT.md) |

## Install without Agency

Use a standard GitHub Copilot CLI with plugin support and a Copilot entitlement. Agency,
an Agency account, internal infrastructure, and a source checkout are not required.
Python 3 is required for refresh validation. For the interactive dashboard, the host
must support experimental canvas extensions and the host-provided
`@microsoft/copilot-sdk/extension` API, and be able to launch Node.js extensions.

### Install from this repository's marketplace

```powershell
copilot plugin marketplace add "Darnellicious/project-intel#plugin"
copilot plugin install project-intel@project-intel
copilot plugin list --json
copilot skill list --json
copilot
```

The dedicated `plugin` branch contains the installable payload from the latest stable
release, with `.github\plugin\marketplace.json` pointing to `"."`. Compiled code is
published there, not committed alongside source on `main`. Installation does not run
npm or require a local build. These commands work after a stable release and the
marketplace publishing workflow have completed. A canvas-capable host is still required
for the dashboard; installation does not establish source authentication.

### Install a release archive

Alternatively, download a **prebuilt plugin archive** from [GitHub Releases](https://github.com/Darnellicious/project-intel/releases)
when available, verify its published checksum, and extract it to a permanent local
directory. The release workflow publishes versioned archives and checksums; the local
packaging command only generates `.output\project-intel`. Do not treat the repository's
automatic **Source code** archives as built plugins.
No npm install or build step is required on the recipient's machine.

The extracted plugin directory must contain `.claude-plugin\plugin.json`, `.mcp.json`,
`skills\`, and `extensions\project-intel\extension.mjs` with its adjacent `dist\` and
`REFRESH.md`. The hidden manifest directory must survive extraction.

For Windows PowerShell, replacing the example path with the extracted directory:

```powershell
copilot plugin install 'C:\Plugins\project-intel'
copilot plugin list --json
copilot skill list --json
copilot
```

Local-directory installation was verified with GitHub Copilot CLI **1.0.117** on Windows,
even though newer CLI help may omit that form. Direct installs currently emit a
deprecation warning; GitHub documents marketplace installation as the longer-term
discovery mechanism. Prefer the repository marketplace above. Check
your host's supported flows against the [Copilot plugin reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference).
Do not install the source checkout or its metadata-only `plugin\` directory as a
runtime. Use the `#plugin` marketplace above or an extracted release archive.

Alternatively, load an extracted directory for one CLI invocation without installing:

```powershell
copilot --plugin-dir 'C:\Plugins\project-intel' plugin list --json
copilot --plugin-dir 'C:\Plugins\project-intel'
```

Choose installation **or** `--plugin-dir`, not both for the same plugin. An absolute
plugin path does not change your task working directory. These commands start a
separate CLI session; they do not import a plugin into an existing desktop conversation.
On macOS/Linux, use the same commands with your absolute extracted directory and `/`
separators; runtime behavior on those platforms is not yet verified.

### Update and remove

For marketplace installations:

```powershell
copilot plugin marketplace update project-intel
copilot plugin update project-intel@project-intel
```

For archive-based installations:

Close sessions using the old package before replacing its files. Keep the extracted
directory if you installed from it. After replacing it with a verified newer prebuilt
release, run `copilot plugin update project-intel` and check `copilot plugin list --json`
in a new session. The local-source update command was smoke-tested at the same version;
a cross-version release upgrade is not yet verified. If moving to a different directory,
uninstall the old plugin and install from the new extracted path.

Remove an installed copy with `copilot plugin uninstall project-intel`; for temporary
loading, stop passing `--plugin-dir`. Uninstall does not request deletion of Project
Intel's separately stored data. Back up that data independently before any upgrade.

## Components and engine support

| Component | GitHub Copilot | Claude Code |
| --- | --- | --- |
| `project-intel-refresh-v2` skill | Included | Included |
| `ado-auth-readiness` skill | Included | Included |
| Microsoft npm credential provider and setup script | Platform-specific Windows x64 / glibc Linux x64 or ARM64 bundle; explicit sign-in | Platform-specific Windows x64 / glibc Linux x64 or ARM64 bundle; explicit sign-in |
| Interactive Project Intel canvas | Requires a canvas-capable Copilot host | Not supported |

The same interactive UI can also run as a **standalone local browser app** backed by Copilot CLI; it does not require an open Copilot app conversation.

Both engines are declared in optional `agency.json`; that declaration is not evidence of runtime compatibility. Standard Copilot reads the shared legacy `.claude-plugin/plugin.json` manifest without Agency metadata. The companion skills use the host's available tools and fail explicitly when a dependency is unavailable. Runtime availability, invocation, and behavior must be checked separately in each engine. Cross-platform runtime behavior is also not yet verified.

The plugin includes connection definitions for the hosted WorkIQ, Azure DevOps, and GitHub (read-only) MCP servers. The general-purpose `workiq`, `ado`, and `az` skills are optional external helpers, not prerequisites. A legacy collector or another desktop client is not required. No credentials, user data, or server implementations are bundled.

## MCP connections

The root `.mcp.json` is included in the distributable plugin. WorkIQ uses Microsoft's hosted endpoint; Azure DevOps uses the organization-independent remote endpoint with the `wit` and `repos` toolsets and `X-MCP-Readonly` set to `"false"`. This disables read-only tool filtering and may expose write-capable tools, subject to the signed-in account's permissions and host approvals. Specify the organization in each Azure DevOps tool call. Refresh collection remains read-only; exposing write-capable tools does not authorize their use during a refresh. GitHub uses GitHub's hosted MCP server at its read-only endpoint with the `issues` and `discussions` toolsets; it reads a token from the `GITHUB_PERSONAL_ACCESS_TOKEN` environment variable, so no token is stored in the repository.

Sign in to Copilot using `copilot login`, then use `/mcp` in the loaded interactive
session to inspect and authenticate `workiq` and `ado` through the host's normal consent
flow. The host must support their HTTP MCP and OAuth settings. WorkIQ requires an
eligible Microsoft 365 work account, applicable licensing, and tenant-approved consent;
Azure DevOps remote MCP requires an Entra-backed organization, project membership, and
permission to read the requested resources. Your tenant's policy may require administrator
consent. No Agency account is involved. WorkIQ's `oauthClientId` is intentionally blank
in the distributable. Configure the appropriate OAuth client registration through your
host's supported MCP settings before signing in; the bundled definition alone does not
provide a configured OAuth client. Never add tokens, client secrets, or PATs to the
distributable.

WorkIQ's OAuth fields are host-specific; Claude Code and other hosts require separate
verification. If the host already supplies either server, avoid duplicate connections.
Installing this plugin or discovering a server does not prove authentication or source
access. An SDK-owned session may have a different plugin and MCP configuration; verify
its connections separately.

GitHub issues and discussions use the bundled read-only `project-intel-github` connection once
`GITHUB_PERSONAL_ACCESS_TOKEN` is set, and fall back to Copilot CLI's built-in GitHub MCP server. Slack is optional and not bundled: it needs your own Slack app and an MCP
server named `slack` in your Copilot configuration. Both are off until a project turns them on;
see [optional sources](https://github.com/Darnellicious/project-intel/blob/main/docs/INSTALL.md#optional-github-issues-and-discussions).

Provider documentation: [WorkIQ hosted MCP](https://github.com/microsoft/work-iq/tree/main/plugins/workiq#hosted-mcp-configuration) and [Azure DevOps remote MCP](https://learn.microsoft.com/en-us/azure/devops/mcp-server/remote-mcp-server).

## Repository layout

Plugin metadata is separated from app source and build tooling:

```text
plugin/.claude-plugin/plugin.json  Shared plugin manifest for both engines
plugin/agency.json             Optional Agency identity, engines, and owners
plugin/.github/plugin/marketplace.json  Distribution-branch catalog (source: .)
.mcp.json                      Hosted WorkIQ, ADO, and GitHub connections
package.json                   Root build, test, and packaging commands
skills/                        Companion skills and snapshot validator
src/                           React canvas UI
server/                        Canvas extension and local HTTP server
shared/                        Shared types and ordering
tests/                         Canvas and packaging tests
eslint.config.js               TypeScript, React Hooks, and client/server boundary rules
vite.config.ts                 Client build and route generation
vitest.config.ts               Isolated Node-environment tests and watch triggers
REFRESH.md                     Refresh playbook
```

The app source and tooling live directly at the repository root. `.mcp.json` stays at
the root for standalone CLI sessions and is also copied into the package. `plugin/`
contains source manifests and the marketplace catalog, not a loadable runtime.
The canvas source is `server/extension.ts`. Packaging generates
`extensions/project-intel/extension.mjs`, with `dist/` and `REFRESH.md` beside it.
The separate `plugin` Git branch carries the released package and marketplace catalog
at its root.

## Build and package

Install Node.js 22.18 or later and npm. Python 3 is needed for snapshot validation and the skill tests.
Git and Bash on `PATH` are required for release workflow regression tests (on Windows,
install Git for Windows and add `C:\Program Files\Git\bin` to `PATH`). From the repository root:

```powershell
npm ci
npm run build
npm run typecheck
npm run lint
npm test
```

Dependencies resolve through the public npm registry configured in `.npmrc`. The
lockfile uses public registry URLs and does not require a company package feed.
For an optional Azure Artifacts proxy, use the source app's **Settings > Package
registry (optional)** section after initial setup; see the
[configuration guide](docs/USER-GUIDE.md#configure-a-package-registry-source-checkout-only).
The `ado-auth-readiness` skill includes
`skills\ado-auth-readiness\scripts\Setup-AzureArtifactsNpm.ps1` in every plugin
package. It uses the bundled Microsoft `artifacts-npm-credprovider` **1.2.1** and self-contained
target-specific native provider **2.0.5**. Windows uses the PowerShell helper; Linux
uses `skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs` with
`--project-root` and optional `--check-only`. Separate bundles support Windows x64
and glibc Linux x64/ARM64. Linux requires native MSAL libraries and a working keyring;
Alpine/musl needs Microsoft's separately managed portable provider and .NET 8.
Provider licenses and third-party notices are
preserved. Credentials are never bundled, and plugin installation never starts sign-in.

The build produces `extension.mjs` and `dist/` at the repository root; both are generated locally and excluded from Git. `npm run dev` watches and rebuilds the client; it is not an HTTP dev server. Rebuild the server with `npm run build` after server changes.

Create a distributable plugin directory with:

```powershell
$env:PROJECT_INTEL_NPM_PROVIDER_ROOT = 'C:\Tools\node_modules\@microsoft\artifacts-npm-credprovider'
$env:PROJECT_INTEL_NPM_PROVIDER_PLATFORM = 'win32-x64'
npm run package
```

The explicit build input must be an approved installed copy of the versions above
with its matching native dependency resolvable. The target defaults to the build
host's Node.js platform/architecture; supported values are `win32-x64`, `linux-x64`,
and `linux-arm64`. Packaging
never downloads a provider or falls back to another global installation. Hosted CI
explicitly stages the pinned npm/native packages from Microsoft's public Azure
Artifacts feed into a temporary build-input directory with install scripts disabled.
Missing input fails packaging rather than publishing an incomplete plugin.

This rebuilds the canvas and creates `.output\project-intel`, replacing the previous generated package. The output contains the plugin manifest, metadata, skills, bundled provider, built canvas, playbook, README, and license:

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
  providers/azure-artifacts/
    artifacts-npm-credprovider.cmd
    manifest.json
    npm/
    runtime/
```

Do not commit generated runtime files to the source branch. After a stable release,
the release workflow calls **Publish marketplace plugin**, which downloads the latest
stable archive and checksum, validates them, and publishes those exact bytes plus the
catalog to the `plugin` branch. It does not rebuild the release. A manual run of
`plugin.yml` can retry marketplace publication independently of release creation.

The package uses an explicit inventory for skills/resources and accepts only hashed
client assets of supported types. Unexpected client files, symbolic links, missing
resources, invalid metadata, unsupported SDK imports, or altered MCP connection settings
fail packaging without replacing the last good package. Extra source skill files such
as local data, tests, and caches are not copied. `plugin/agency.json` is copied unchanged when
present but may be absent.

Validate the generated directory without Agency:

```powershell
npm run validate:package
# Or validate an extracted directory:
node scripts\package-plugin.mjs --validate 'C:\Plugins\project-intel'
```

This checks the required inventory and known manifest/MCP/runtime contract; it is not
a general-purpose secret scanner or proof of service authentication. Maintainers must
still review the bundled source and built assets for embedded secrets. Package validation
is used by release publishing and PR CI. Packaging does not install globally, publish, or modify an existing
Copilot installation.

For local development, load `.output\project-intel`, not the source checkout.
Git-based marketplace installation uses the released runtime on the `plugin` branch
and never builds artifacts.

## Editor, lint, and test configuration

`.gitattributes` normalizes source files to LF and marks media/archives as binary.
`plugin/.gitattributes` disables text conversion, filters, and keyword expansion for
plugin metadata so packaging preserves the committed bytes. `.editorconfig` uses
two-space indentation (four for Python), UTF-8, and LF without trimming Markdown's
significant trailing spaces.

`npm run lint` checks TypeScript/JavaScript, React Hooks, and client/server import
boundaries; generated bundles, package output, coverage, dependencies, and the generated
route tree are excluded. TypeScript correctness is checked separately by
`npm run typecheck`. Both checks run in PR CI and before release packaging.

`npm run test:unit` runs the existing canvas, server, and packaging suites in Vitest
with isolated Node fork workers. `npm run test:watch` watches those suites, including
source and resource changes read by subprocesses or directly from disk.
`npm run test:python` runs the snapshot-validator and release suites.
`npm test` runs both groups. Vite's production manifest remains enabled because package
validation uses it to verify all client chunks.

## Versioned GitHub releases

The **Release plugin** workflow releases every push to `main`. The daily run at 22:00 UTC
and manual **Run workflow** runs plan the latest `main` the same way, so they retry a
release that failed. Manual runs must target the default branch. Pushed `v*` tags remain
supported for explicit releases, including release candidates. PR events never publish.

It uses Node.js 24 LTS and Python 3.13 to run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`,
and `npm run package`. Only its publication job has `contents: write`; that job does not
install dependencies or rebuild. npm remains private; no npm or marketplace publication
is performed.

Every merge to `main` publishes a release; nobody needs to bump a version or install a
hook. `package.json` sets the release line. When its version has no published release yet
(for example after a manual bump to `0.3.0`), that exact version is released. Otherwise the
workflow takes the next patch after the highest published tag on that line (`0.2.1`,
`0.2.2`, ...) and writes it into `package.json`, both `package-lock.json` versions, and
`plugin/.claude-plugin/plugin.json` inside the CI checkout only, so the released archive
always names its own version. Nothing is committed back to `main`, so the repository's
`package.json` shows the release line rather than the latest patch; the latest release
on GitHub is the live version.

To start a new minor or major line, set the same value in `package.json`, both the
top-level and `packages[""]` versions in `package-lock.json`, and
`plugin/.claude-plugin/plugin.json`. Preserve the existing `plugin/agency.json` identity.
Supported tags are exactly `vX.Y.Z` or `vX.Y.Z-rc.N`, without leading zeroes. RCs become
GitHub prereleases and are never bumped automatically. Merge through the normal review
process; automatic publication creates the tag at the verified commit only after the
build succeeds. Existing complete releases are verified and skipped; incomplete published
releases fail, while matching drafts can resume. When merges land faster than a release
finishes, GitHub may drop a queued run; the next release then includes those changes
instead of each merge getting its own. A rerun of an older commit never ships as a newer
patch than code already released. The nightly run retries the latest merge if its
release failed.

To retry the release of the latest `main` right away, use:

```powershell
gh workflow run release.yml --repo Darnellicious/project-intel --ref main
```

Alternatively, explicitly tag a merged commit:

```powershell
git fetch origin
git tag -a v0.2.0-rc.1 <merged-commit-sha> -m "Project Intel 0.2.0-rc.1"
git push origin refs/tags/v0.2.0-rc.1
```

Replace the example version and commit placeholder. The workflow checks out the exact tagged commit, checks metadata agreement, and rejects tags outside the current default branch's history. Lightweight and annotated tags are supported. Reachability is not proof of review: maintainers must configure default-branch protection to enforce the required approvals/checks. The workflow rechecks tag identity and default-branch ancestry immediately before publication.

Each release contains `project-intel-v<version>-<platform>.tar.gz` and its `.sha256` for `win32-x64`, `linux-x64`, and `linux-arm64`. Choose the bundle matching Node.js; Linux requires glibc. Each archive contains one `project-intel/` plugin root, including manifests, skills, built runtime, provider, licenses, and notices. Release validation rejects missing, unexpected, unsafe, or excluded contents and preserves Linux executable permissions. All six uploaded assets are verified before publication. The existing marketplace branch uses the Windows x64 payload; Linux users install the matching archive.

Download a release's two assets and verify them before extracting. For the example RC:

```powershell
gh release download v0.2.0-rc.1 --repo Darnellicious/project-intel --pattern 'project-intel-v0.2.0-rc.1-win32-x64.tar.gz*'
$archive = 'project-intel-v0.2.0-rc.1-win32-x64.tar.gz'
$expected = (Get-Content "$archive.sha256").Split(' ')[0]
if ((Get-FileHash $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) {
    throw 'Release checksum mismatch'
}
tar -tzf $archive
New-Item -ItemType Directory -Path extracted
tar -xzf $archive -C extracted
copilot --plugin-dir .\extracted\project-intel
```

Use an empty extraction directory. The extracted `project-intel` directory, not the archive or source checkout, is the plugin directory. Use the supported host loading flow and authentication prerequisites described above; packaging and checksum verification do not prove live runtime/MCP compatibility. Agency users may optionally run `agency plugin check .\extracted\project-intel`.

### Reruns, failures, and release verification

Publication starts as a draft with generated GitHub release notes. Upload or verification failures leave it unpublished. Runs for the same tag are serialized without cancelling publication. Rerunning the workflow can resume a draft only if its target commit, prerelease status, and existing asset bytes match; it uploads only missing assets and never uses an overwrite option. Retrying only a failed publication job reuses the successful build's artifact ID (retained for seven days); after artifact expiry, rerun all jobs to rebuild. A complete matching published release is verified and left unchanged. Incomplete, conflicting, or unexpectedly modified published releases fail instead of being repaired silently.

Archive timestamps, ownership, and permissions are normalized to reduce rebuild differences, but changed toolchains/dependency resolution can still change binaries. If a draft contains different or unexpected assets, inspect the failed run and draft first. A maintainer may explicitly delete that **unpublished draft** in GitHub and rerun the original tag's workflow after resolving the cause. Never move an existing release tag or replace published binaries; publish a new version for corrections. A failed build before draft creation creates no release. API/authentication failures are errors, not evidence that a release is absent.

After the first publication, inspect the successful Actions run, download the matching platform archive and checksum,
verify the checksum, and check/load the extracted plugin using the commands above.
An RC can be used to rehearse publication. Local tests do not exercise real GitHub
publication, hosted-runner behavior, host invocation, or live MCP access.

## Use the skills and dashboard

In a new session with the plugin loaded, explicitly request:

> Use project-intel-refresh-v2 to refresh my configured projects.

> Use ado-auth-readiness to diagnose this Copilot ADO MCP read failure: [target and sanitized error].

The refresh skill resolves its bundled playbook and Python helpers relative to its
loaded directory; no Agency catalog lookup is required. With no source tools or usable
evidence it reports a blocked dependency and must not publish snapshots/digests. Partial
coverage retains previous evidence and is explicitly reported. Invalid snapshots fail
validation before publication.

For a canvas-capable Copilot host, enable experimental extensions if required by that
host, approve the plugin extension through its normal interactive approval UI, ask to
open Project Intel, and add projects in Settings. Do not bypass an extension-launch
denial. A terminal-only host must not be assumed to render canvases. Claude Code uses
the companion skills and file-based output, not the canvas. No desktop UI import flow
or Claude Code loading command is verified here.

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

Standalone collection is **not offline**. Before refreshing, configure and authenticate WorkIQ and, for projects using ADO, Azure DevOps in the CLI session. The external `workiq` skill is optional. Review and trust this checkout in an interactive CLI session so its `.mcp.json` can be loaded. Use `/mcp` there to verify and sign in to the `workiq` and `ado` connections, and check that the account has the needed tenant consent, licensing, organization access, and source permissions. See [CLI MCP setup](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers) and the provider documentation above. The standalone agent uses the server names `workiq` and `ado`; its non-interactive tool approvals cover file reads/writes, WorkIQ `retrieve`, `ask`, and `list_agents`, and ADO `wit_work_item`, `search_workitem`, and `wit_query`. Those ADO approvals remain limited to the read tools even though `.mcp.json` disables read-only tool filtering. Server tool names and OAuth support depend on the installed CLI and provider; verify them in that session. The refresh falls back to WorkIQ directly rather than running the legacy PowerShell script in standalone mode.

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

`npm run typecheck` checks the canvas types. `npm test` runs Node canvas/packaging tests
and Python tests, including synthetic execution of the packaged merge/validator helpers.
`npm run package` builds and validates the distributable; `npm run validate:package`
rechecks the generated directory. No Agency tool is required for these checks.

### Pull-request CI

The **Pull request CI** GitHub Actions workflow runs the **Validate** check when a
pull request targeting `main` is opened, updated, or reopened, including fork PRs.
It uses Ubuntu, Node.js 22.x, and Python 3.13 with read-only repository permissions
and no secrets. Superseded runs are canceled; each job has a 15-minute timeout.

The check runs `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` (including packaging and
Python snapshot-validator tests), `npm run package` (including the client/server
build), and `node scripts/verify-package.mjs`. Each step must succeed. The last
step checks the actual generated plugin for required metadata, skills, runtime
files and built assets, and rejects development sources, dependencies, tests,
caches, and known local-data paths.

To reproduce the checks locally with Node.js 22.18 or later and Python 3:

```powershell
npm ci
npm run typecheck
npm run lint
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

Optional Agency consumers can still run `agency plugin check .\.output\project-intel`
against a package containing the preserved `agency.json`. That check only validates
Agency metadata; it is not a prerequisite or proof of standard runtime compatibility.

`npm run typecheck` checks the canvas and build/test configuration types. `npm test` runs the Vitest canvas and packaging tests plus Python snapshot-validator and release tests. Release tests use temporary Git repositories and simulated GitHub responses, not real publication; these checks do not test live M365/ADO access or host skill triggering. No Pester harness or help navigator is configured.

### Recorded non-Agency smoke results

Windows smoke checks used a disposable `COPILOT_HOME`, `COPILOT_CACHE_HOME`, and
`PROJECT_INTEL_DATA`, with auto-update disabled and **no `agency.json` in the installed
package**. The launcher initially reported 1.0.120, but the isolated no-auto-update
runtime reported **GitHub Copilot CLI 1.0.117**; the results below apply to 1.0.117.
No live M365/ADO reads or interactive authentication were performed.

| Host/platform and check | Result |
| --- | --- |
| CLI 1.0.117 / Windows: extracted-directory install and plugin listing | Passed; installed `project-intel` 0.1.0 |
| Same host: skill discovery | Both bundled skills listed as enabled plugin skills |
| Same host: explicit invocation with WorkIQ/ADO disabled | Both skills invoked; refresh reported blocked with no publication; auth readiness reported blocked/not run |
| Same host: local-source update | Passed at the same version; two skills updated |
| Same host: uninstall | Passed; plugin removed from the isolated installation |
| Same host: `--plugin-dir` discovery | Passed; do not combine with an installed copy |
| Packaged Python helpers / Windows Python 3.13 | Synthetic merge/retention and valid, invalid, missing-input cases passed; published input unchanged |
| Canvas-style HTTP refresh dispatch | Automated local tests pass, including failure reporting and marker rollback; not a live-host canvas test |
| Standard-host dashboard opening and refresh dispatch | Not verified: noninteractive extension launch required approval and was denied because no approver was available; no bypass attempted |
| Live WorkIQ/ADO authentication, positive collection, cross-version upgrade | Not verified |
| macOS/Linux, Claude Code, other Copilot versions/canvas hosts | Not verified |

Discovery, invocation, synthetic correctness, and live service behavior are different
claims. A successful package check cannot establish all of them.

### Troubleshooting

| Symptom | Action |
| --- | --- |
| Plugin or skills missing | Check the extracted root/hidden manifest, run the list commands, start a new session, and use only one loading route. Confirm the host permits plugins. |
| Missing canvas, SDK import error, or extension approval failure | Verify experimental extension and canvas support, host SDK compatibility, and interactive launch approval. Use skills only if the host cannot render canvases; do not claim the dashboard opened. |
| Missing built assets or validator/playbook | Obtain the prebuilt release, not a Git source archive. Maintainers should run package validation. Do not publish without the helpers. |
| Missing WorkIQ/ADO tools or 401/403 | Inspect `/mcp`, sign in to the intended service/tenant, and verify consent, licensing, organization membership and source access. Use `ado-auth-readiness` with a sanitized error; do not paste tokens or substitute PATs. |
| Python unavailable or invalid snapshot | Install Python 3, use `python` on Windows or `python3` on macOS/Linux, inspect the helper's nonzero exit/report, and retain the last good snapshot. |
| Download/update unavailable | Keep the original extracted local source for updates, or uninstall/reinstall from a verified newer directory. |

After loading in each intended host, confirm both skills appear, explicitly invoke one, and compare its output and side effects with expected results. Use a disposable data directory via `PROJECT_INTEL_DATA`, synthetic snapshots, and no live APIs for the initial check. For the validator, check a valid candidate and a missing or invalid candidate; the latter must exit nonzero without replacing a published snapshot. Availability alone is not invocation, and invocation alone is not correct behavior.

For an interactive smoke check, set `PROJECT_INTEL_DATA` to a disposable absolute directory and:

1. Run `npm run package`, load the generated plugin in a canvas-capable Copilot host as above, open Project Intel, add a project, and verify settings and triage persist after closing and reopening the canvas.
2. With the same data directory, run `npm run build:client` and `npm start`, open the printed URL, and verify the same project and saved triage are visible. Add a synthetic snapshot if needed to exercise viewing and triage. Stop with Ctrl+C and confirm the URL is no longer reachable.
3. With the CLI unavailable or not signed in, request a refresh for an active project: the UI must show an error, not success, and a retry must not remain blocked as refreshing. Repeat after authenticating the CLI and its MCP servers with a real, authorized project; check that a new snapshot appears and inspect source coverage. For the canvas, request a refresh and inspect the host conversation and resulting snapshot separately.
4. With a sourced item and backlog candidate, request each draft. Confirm the canvas reports it in chat and standalone displays it on the card, and that no message or work item is sent or created.

## Data

By default, the canvas keeps configuration, snapshots, digests, triage state, and project notes under `Documents\CopilotAutomations\project-intel` in the user's home directory. Set `PROJECT_INTEL_DATA` to use another directory. Existing data is not included in this repository.

Prefer a data directory outside the checkout. If local development requires one
inside it, use the ignored `.project-intel-data` directory:

```powershell
$env:PROJECT_INTEL_DATA = Join-Path (Get-Location) '.project-intel-data'
npm start
```

`.gitignore` also excludes runtime configuration and `snapshots/`, `digests/`, and
`notes/` at the repository root as a precaution. Arbitrary custom data paths are not
automatically ignored; check `git status` before committing and never commit collected
project data, credentials, tenant-specific configuration, or private source links.
The plugin package uses an explicit resource allowlist rather than copying local data.

Project notes are saved as Markdown files in `notes/`, named by the SHA-256 hash of the stable project ID. They are separate from refresh-owned `snapshots/` and `digests/` and remain associated with the project when it is renamed.

New configurations start without a name or projects; add them in the canvas settings. If a legacy `projects.json` exists in the data directory, its projects are imported on first initialization without modifying that file.

Refreshes own the cumulative project resources in each snapshot's `artifacts` array. The refresh
merges staged discoveries with the latest snapshot before publication, retaining source citations
without downloading resources or changing their permissions. Older snapshots without this field
remain readable; collection failures leave the last published snapshot intact.

## Ownership

Maintained by the Project Intel contributors through this repository. Preserve the
existing `pluginId` through releases and marketplace copies.
