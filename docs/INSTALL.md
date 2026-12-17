# Installation and setup

[Documentation index](README.md) | [Product guide](USER-GUIDE.md)

## Choose an execution mode

| Mode | Use it when | Requirements |
| --- | --- | --- |
| Copilot plugin and canvas | You want the dashboard alongside a compatible host conversation | Prebuilt plugin, Node.js-capable canvas host, compatible host SDK |
| Companion skills | You want collection/authentication workflows without the dashboard | Skill-capable host, Python 3, authorized source tools |
| Standalone browser | You want the dashboard in a local browser without an open app conversation | Source checkout, Node.js/npm, Python 3 for refresh, Copilot CLI for agent actions |

Agency is optional. A source checkout, npm, and a local build are not required to
consume a prebuilt plugin. They are required for the standalone source workflow below.
Do not treat a GitHub **Source code** archive as a prebuilt plugin.

## Prerequisites

For the source build, use Node.js **22.18 or later**, npm, and Python 3.
Release CI uses Node.js 24 and Python 3.13. On Windows the standalone validator invokes
`python`; on macOS/Linux it invokes `python3`.

Agent actions additionally require:

- A supported GitHub Copilot CLI installation, entitlement, and sign-in.
- Authorized WorkIQ tools for the M365 evidence being requested.
- Authorized ADO tools when project evidence includes Azure DevOps.
- The appropriate provider account, organization access, licensing, and consent.

The tools being visible is not proof that their account can read your sources.
Never use PATs or client secrets as an undocumented fallback.

## Install from the repository marketplace

```powershell
copilot plugin marketplace add "Darnellicious/project-intel#plugin"
copilot plugin install project-intel@project-intel
copilot plugin list --json
copilot skill list --json
copilot
```

The dedicated `plugin` branch carries the latest stable release payload, including
prebuilt canvas assets. Its `.github\plugin\marketplace.json` catalogs `"."`.
No npm install or build is needed. A stable release and successful **Publish marketplace
plugin** workflow are required before that branch is available. The `plugin\` directory
on `main` contains source metadata only; do not install it as a runtime.

Update a marketplace installation with:

```powershell
copilot plugin marketplace update project-intel
copilot plugin update project-intel@project-intel
```

Marketplace discovery and installation do not prove canvas support or provider access.
Use a canvas-capable host and complete the authentication steps below.

## Install a prebuilt plugin archive

Download the archive and checksum from
[GitHub Releases](https://github.com/Darnellicious/project-intel/releases).
The assets are named `project-intel-v<version>-<platform>.tar.gz` and
`project-intel-v<version>-<platform>.tar.gz.sha256`, where platform is `win32-x64`,
`linux-x64`, or `linux-arm64`. Match the Node.js runtime's platform/architecture.
Linux bundles require glibc; Alpine/musl is not supported. The existing marketplace
branch carries the Windows x64 payload; use a release archive on Linux.

The following PowerShell example uses a sample version. Substitute a version that
actually exists:

```powershell
$tag = 'v0.1.0'
gh release download $tag --repo Darnellicious/project-intel --pattern "project-intel-$tag-win32-x64.tar.gz*"
$archive = "project-intel-$tag-win32-x64.tar.gz"
$expected = (Get-Content "$archive.sha256" -Raw).Trim().Split(' ')[0]
$actual = (Get-FileHash $archive -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actual -ne $expected) { throw 'Release checksum mismatch' }
tar -tzf $archive
New-Item -ItemType Directory -Path extracted -ErrorAction Stop | Out-Null
tar -xzf $archive -C extracted
```

Use an empty extraction directory. Inspect archive contents before loading anything.
Its `project-intel` directory should contain:

```text
.claude-plugin/plugin.json
.mcp.json
agency.json
skills/
extensions/project-intel/extension.mjs
extensions/project-intel/dist/
extensions/project-intel/REFRESH.md
providers/azure-artifacts/
README.md
LICENSE
```

The provider directory contains Microsoft's npm credential provider and its
self-contained target runtime, including licenses/notices and a hashed inventory.
On Linux, preserve executable permissions when extracting. Use
`node skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs --project-root <absolute-checkout>`
for explicit npm sign-in. Follow Microsoft's Linux/WSL native-library and keyring
prerequisites: missing secure storage can leave provider token caches unencrypted.
It is not a global installation and is not invoked during plugin installation.
Use the optional [package registry setup](USER-GUIDE.md#configure-a-package-registry-source-checkout-only)
only when authenticating npm for a source checkout.

Move the extracted plugin to a permanent directory before installing it. Preserve
hidden files. Choose one supported loading method:

```powershell
# Install from a permanent local directory.
copilot plugin install 'C:\Plugins\project-intel'
copilot plugin list --json
copilot skill list --json
copilot
```

```powershell
# Alternatively, load it for this invocation without installing it.
copilot --plugin-dir 'C:\Plugins\project-intel'
```

Do not use installation and `--plugin-dir` for the same copy at the same time.
Local-directory installation was checked with the CLI version recorded in the
[root README](../README.md); current hosts may warn about deprecation or support
different discovery flows. Prefer the repository marketplace above for discovery.

In a compatible canvas host, use its normal extension approval and canvas-opening
workflow. Loading a skill or starting a terminal CLI does not establish that the
host can render a canvas.

## Configure provider access

The bundled [MCP configuration](../.mcp.json) defines:

| Connection | Endpoint | Important configuration |
| --- | --- | --- |
| WorkIQ | `https://workiq.svc.cloud.microsoft/mcp` | `oauthClientId` is blank; public-client mode and a redirect port are declared |
| ADO | `https://mcp.dev.azure.com/` | `wit,repos`; `X-MCP-Readonly` is the string `"false"` |

Configure an appropriate WorkIQ OAuth client through the host's supported MCP
configuration mechanism, following provider documentation. There is no universal
host override procedure implemented by this plugin. If the host cannot supply a
supported OAuth configuration or an existing authorized WorkIQ connection, collection
is blocked. Do not invent a registration ID or assume `copilot login` configures WorkIQ.
Release packaging intentionally requires the distributed client-ID value to remain blank.

Use `copilot login` for Copilot itself and `/mcp` in an interactive CLI session to
inspect available connections and perform provider-supported sign-in. Account
selection and tenant consent are separate from Copilot entitlement.

ADO read-only filtering is disabled, so write-capable tools may be exposed.
Provider permissions and host approvals still apply. Refreshes are instructed to
read only; enabling a tool is not authorization to send messages or modify work items.
Avoid duplicate server definitions if your host already supplies a connection.

### Optional: GitHub issues and discussions

The plugin's `.mcp.json` includes a `project-intel-github` connection to GitHub's hosted MCP server at
its read-only endpoint (`https://api.githubcopilot.com/mcp/readonly`) with the `issues`
and `discussions` toolsets. It reads your token from the `GITHUB_PERSONAL_ACCESS_TOKEN`
environment variable, so no token is stored in the repository. It has its own name, so it
doesn't replace a `github` server you may already have configured.

1. Create a fine-grained personal access token with read-only **Issues**,
   **Discussions**, and **Metadata** permissions on the repositories you want to read
   (or a classic token with `repo` for private repositories).
2. Set it as `GITHUB_PERSONAL_ACCESS_TOKEN` in your shell profile or user environment,
   then restart Copilot CLI. Check the connection with `/mcp show project-intel-github`.
3. Turn the source on per project in **Settings** by listing repositories and ticking
   **Issues**, **Discussions**, or both.

Until the token is set, the `project-intel-github` connection shows as unavailable; that doesn't affect
projects that leave GitHub off. Refreshes then fall back to Copilot CLI's built-in GitHub
MCP server (`github-mcp-server`), which signs in with your Copilot account. Its default
toolsets include issues; for discussions the standalone app adds
`--add-github-mcp-toolset discussions` when a project turns discussions on.

The standalone app approves only these read tools, on either server: `issue_read`,
`list_issues`, `search_issues`, `list_discussions`, `get_discussion`,
`get_discussion_comments`, and `list_discussion_categories`.

### Optional: Slack

Slack is not bundled, because Slack's MCP server only accepts OAuth clients that you
register yourself. Projects that leave **Slack channels** empty never use it.

1. Create an internal Slack app (or have a workspace admin create one), turn on its
   **Model Context Protocol (MCP) Server** feature, add `http://localhost` and
   `http://127.0.0.1` redirect URLs, and grant read scopes such as `search:read.public`,
   `channels:history`, `groups:history`, `channels:read`, and `users:read`. A workspace
   admin must approve the app.
2. In Copilot CLI, add an HTTP MCP server named **`slack`** at `https://mcp.slack.com/mcp`
   (for example with `/mcp add`, saved to `~/.copilot/mcp-config.json`), and supply the
   app's client ID and secret through the host's supported OAuth settings. The name
   matters: the standalone app approves Slack's read tools under `slack`.
3. Sign in through `/mcp`, then list channels such as `#launch` on the project in
   **Settings**.

The standalone app approves only Slack read tools (`slack_search_public`,
`slack_search_public_and_private`, `slack_search_channels`, `slack_search_users`,
`slack_read_channel`, `slack_read_thread`, `slack_read_user_profile`). Slack's server also
offers send and edit tools; refreshes never use them. If your host cannot supply a
pre-registered OAuth client and secret, it cannot connect to Slack's server yet, and
refreshes report Slack as a coverage gap. Never commit the client secret or a token.

Provider references:

- [GitHub MCP server in Copilot CLI](https://github.com/github/github-mcp-server/blob/main/docs/installation-guides/install-copilot-cli.md)
- [Slack MCP server](https://docs.slack.dev/ai/slack-mcp-server/) and [connecting other harnesses](https://docs.slack.dev/ai/slack-mcp-server/connect-to-harnesses)
- [WorkIQ hosted MCP configuration](https://github.com/microsoft/work-iq/tree/main/plugins/workiq#hosted-mcp-configuration)
- [Azure DevOps remote MCP server](https://learn.microsoft.com/en-us/azure/devops/mcp-server/remote-mcp-server)
- [Copilot CLI MCP configuration](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers)

## Run the standalone browser app

From a source checkout:

```powershell
npm ci
npm run build:client
npm start
```

Open the printed `http://127.0.0.1:<port>/` URL. The preferred port is stable for the
standalone instance; if occupied, the server selects a free port. Do not hardcode a
port from a previous run. Stop the service with **Ctrl+C**.

Viewing existing snapshots, saving settings, and local triage do not require an
agent. Refresh and drafting start a separate non-interactive Copilot CLI process,
not the conversation open in another desktop app. Authenticate and trust the source
workspace interactively before relying on these actions.

Standalone rendering was checked in an isolated headless Edge browser against the
local server: Focus, Projects, and Backlog loaded without JavaScript exceptions or
failed network requests. This check used an empty, isolated data directory and did
not invoke collection or drafting. A browser alone is not sufficient: keep the Node
server running. Opening `dist\index.html` directly is not a supported launch method.

On Windows, the launcher supports a native `copilot.exe` or the supported npm loader
behind a `copilot.cmd` installation. An unresolved shim produces an explicit error.
Source MCP and credential configuration is still host-specific.

For client development, run `npm run dev` in another terminal. It watches Vite builds;
it does not start an HTTP development server. Restart `npm start` after server changes.

## Select and protect the data directory

The default is `Documents\CopilotAutomations\project-intel` under your home directory.
To use another location, set an absolute path before starting the host:

```powershell
$env:PROJECT_INTEL_DATA = 'C:\ProjectIntelData'
npm start
```

Use the same value in both execution modes to share data, but do not perform concurrent
writes or refreshes from separate processes. The application does not coordinate them.
Prefer a directory outside the checkout. For in-repository development, use the ignored
`.project-intel-data` directory and still inspect `git status` before committing.

## First-run check

1. Open **Settings**, enter a display name/aliases if useful, add one project, and save.
2. Verify settings remain after a page reload.
3. Check provider authentication and source permissions.
4. Request one refresh and inspect its output and citations.
5. Confirm the snapshot is new, coverage gaps are reported, and no external content
   was sent or changed.

For an offline evaluation, use explicitly synthetic fixtures as described in the
[data reference](DATA.md). Do not label synthetic data as a successful live refresh.

## Upgrade, remove, and recover

Close processes using the old installation, back up the whole data directory, and
replace the plugin with a verified newer archive. If installed from a local directory,
retain that directory and run:

```powershell
copilot plugin update project-intel
copilot plugin list --json
```

The recorded local update check was at the same version; a cross-version upgrade
still needs verification in the intended host. If moving the source directory,
uninstall the old plugin before installing the new path.

Remove an installation with `copilot plugin uninstall project-intel`; for temporary
loading, stop passing `--plugin-dir`. Neither action is a request to delete your
separate data directory.

| Symptom | Next check |
| --- | --- |
| Missing plugin or skill | Extracted directory, hidden manifest, supported loading method, fresh host session |
| Missing canvas | Experimental extension support, SDK compatibility, launch approval |
| Blank dashboard with no projects | Check the data directory and JSON first; a true first run starts without personal defaults |
| Client not built | Source mode: run `npm run build:client`; package mode: use a prebuilt release |
| WorkIQ unavailable | Configure OAuth client and provider consent; inspect the actual host's MCP status |
| ADO 401/403 | Correct account, tenant, audience, organization membership, and target access |
| Refresh fails | Read the reported dependency/source/validator error; keep the last good snapshot |
| Public npm install fails | Check registry connectivity and TLS trust; do not disable certificate verification |

See the [Product guide](USER-GUIDE.md) for normal operation and
[Development and releases](DEVELOPMENT.md) for building your own package.
