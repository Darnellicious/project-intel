# Product guide

[Documentation index](README.md) | [Installation](INSTALL.md)

## What Project Intel is for

Use Project Intel to answer:

- What needs my attention across projects?
- Which actions are overdue, blocked, or assigned to me?
- What changed, what was decided, and which questions remain open?
- Which requests should become backlog work?
- Where are the supporting conversations and project resources?

The dashboard is a local decision aid, not an authoritative task system. Generated
summaries can be incomplete or wrong. Open citations before making consequential
decisions, and treat missing access as missing evidence rather than completion.

## Configure tracked projects

Open **Settings** in the top navigation. Changes are local until you click **Save projects**; Settings shows "Unsaved changes" and asks before you leave with edits unsaved.
List fields (aliases, keywords, channels, people, repositories) show each entry as a
chip: type and press Enter or a comma to add one, and use a chip's remove button or
Backspace in the empty box to take one off.

| Field | Purpose |
| --- | --- |
| Your name / aliases | Ownership matching and refresh reconciliation context |
| Project name | Display label and collection context |
| Description | Human-readable project context |
| Keywords | Discovery terms for the collector |
| Teams channels | Channel names/context for authorized searches, not access grants |
| Key people | People to include in collection context |
| Lookback days | Normal discovery window; defaults to 14, with a UI range of 1-90 |
| ADO hints | Organization/project/area/tags/query context for related work items |
| Slack channels | Optional. Slack channels read like Teams channels; needs a Slack MCP connection (see [Installation](INSTALL.md#optional-slack)) |
| GitHub repositories | Optional. `owner/name` repositories (a github.com URL is accepted and shortened) |
| Look through GitHub: Issues / Discussions | Optional, off by default. Reads issues and/or discussions in the listed repositories |
| Color | Visual project identification |
| Active | Inclusion in the main dashboard, global backlog, and refresh target selection |

GitHub and Slack are optional extra sources beside Microsoft 365 and Azure DevOps. A project
that leaves them empty refreshes exactly as before. GitHub sources need both a repository and at
least one of **Issues** or **Discussions** ticked; the settings page warns when one is missing.
Refresh only reads from GitHub and Slack: it never comments, replies, labels, or reacts. If a
configured source is not connected, the refresh reports the gap and keeps the other evidence.
Snapshot citations show GitHub issues and discussions with their own icons; Slack messages
appear as channel sources.

A manually entered project receives an ID derived from its name when saved. Existing IDs persist
through normal renames. Keep them stable: snapshots, notes, and triage use IDs rather
than display labels. Deactivating is preferable to removing a project when you want
to pause tracking. Removing it from configuration does not purge its files.

Use only authorized project details. There are no built-in company-specific projects
or personal defaults. A legacy `projects.json` can seed the first configuration;
subsequent runs preserve the current `intel-config.json`.

### Create from a prompt

Use **Create from prompt** to describe a project instead of entering every field.
Both canvas and standalone start a distinct, named Copilot CLI discovery session,
not a message in the current conversation. The session ID and lifecycle progress
appear on the setup page. Install and sign in to Copilot CLI and configure its
authorized WorkIQ/ADO connections first; the canvas host's connections are not
automatically shared with the CLI.

Discovery exposes only selected read-only retrieval tools, with shell and file
writes blocked. Review the editable draft, field-level source citations, missing
values, and connector warnings. Source claims are not independently verified.
Unknown values remain blank; on confirmation, blank lists become empty lists and
a blank lookback uses the normal 14-day default. A project name is required.

**Confirm and save project** appends just that project through the normal config
store, assigns a stable UUID-based ID, and leaves unrelated unsaved manual edits
intact. **Save projects** still saves those manual edits separately.
Repeated confirmation of the same discovery does not create another project.

Use **Cancel discovery** to stop collection or discard a ready draft.
**Retry discovery** retains the original prompt but starts a fresh session.
Invalid output or CLI/authentication failures save nothing and show an error.
Missing connectors can yield a partial draft with explicit warnings instead.
If starting a session loses its response, **Check / retry start** reuses the same
request ID instead of launching another session. Discovery has a ten-minute
timeout. A lost save response triggers a status check; if the outcome cannot be
verified, **Save projects** stays disabled until you check or resolve the discovery.
Keep the setup page open while reviewing: draft state is in memory, and
server restarts lose unsaved discovery sessions. Check the project list before
restarting a request whose save result is unknown.

## Configure a package registry (source checkout only)

In **Settings > Package registry (optional)**, select **Azure DevOps Artifacts** and
paste the HTTPS npm registry URL from your feed's **Connect to feed** page. Both
organization-scoped and project-scoped `pkgs.dev.azure.com` feed URLs are supported,
including views such as `feed@Release`. An existing unsupported registry is shown
without exposing its URL; select a replacement to save a supported registry.
Configure **npmjs.com as an upstream source** in that feed to proxy public packages.
Click **Save package registry** separately from saving tracked projects.

npm remains the package manager. Saving atomically updates only the source checkout's
`.npmrc`; it does not install dependencies, change the lockfile, modify user/global npm
settings, or configure Copilot/MCP authentication. Existing comments, authentication
entries, and scoped registry overrides are preserved. On Windows, saving refuses
credential-bearing files rather than replacing their ACLs: move authentication
settings to user-level npm configuration first. Scoped overrides can send scoped
packages elsewhere. Environment variables and command-line flags can also override
the registry. With npm's default `replace-registry-host=npmjs`, public npm URLs in the
lockfile resolve through the selected feed during subsequent installs.
If the checkout's `.npmrc` is missing, saving creates a local registry override.
Existing quoted registry values and unquoted inline comments are recognized by
the reader and authentication helpers.

Authenticate separately using the feed's
[npm authentication instructions](https://learn.microsoft.com/en-us/azure/devops/artifacts/npm/npmrc?view=azure-devops).
Each platform-specific plugin includes Microsoft's MIT-licensed
`@microsoft/artifacts-npm-credprovider` **1.2.1**, its self-contained native provider
**2.0.5**, and license/third-party notices under `providers\azure-artifacts`.
Windows x64 and glibc Linux x64/ARM64 bundles use the matching native runtime.
This is the newer `artifacts-npm-credprovider` (`.cmd` on Windows), not `vsts-npm-auth`.
No global provider installation, runtime provider download, or separate .NET runtime
is needed. Invoke setup explicitly:

```powershell
# Run from the repository root or the extracted plugin root.
powershell -NoProfile -File .\skills\ado-auth-readiness\scripts\Setup-AzureArtifactsNpm.ps1 -ProjectRoot 'C:\Source\project-intel'
```

On Linux:

```bash
node skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs --project-root "$HOME/source/project-intel"
```

Add `--check-only` for an offline bundle check. Install the distro-specific
[MSAL prerequisites](https://learn.microsoft.com/entra/msal/dotnet/acquiring-tokens/desktop-mobile/linux-dotnet-sdk)
and configure a working Secret Service keyring first; without them token caches
may be **unencrypted** and sign-in can fail. The helper does not install system
libraries or configure secure storage. Alpine/musl requires Microsoft's separately
managed portable `@microsoft/artifacts-credprovider` and .NET 8, not these native bundles.

This verifies the bundled file hashes, then invokes its sign-in flow. It does not
change the project's selected registry or write credentials into the plugin.
Windows setup resolves npm's user configuration from the checkout, even when invoked
from an extracted plugin, and refuses symbolic links or junction ancestors in the
credential destination or protected roots. Use ordinary directories for those paths.
Add `-CheckOnly` to check provider presence/integrity and platform support without
signing in. The script never downloads packages and fails if the bundle is incomplete.
From source, package the plugin with the explicit provider input first; the setup
script uses that generated package. The app itself remains usable without signing in.
The plugin never runs setup automatically. See the bundled
[authentication skill](../skills/ado-auth-readiness/SKILL.md#azure-artifacts-npm-setup-explicit-opt-in)
for reuse and platform limitations.

Keep credentials in user-level configuration, not in this form or version control.
Do not commit a private feed URL unless that is intended for all contributors.
Select **Public npm (default)** and save to restore the public registry.

Prebuilt plugins do not install npm packages and show this section as unavailable.
The source checkout must already be installed and running to use these settings;
this is not a bootstrap mechanism for the first `npm ci`.

## Refresh a project

### Configure refresh automation

In **Settings**, the **Refresh automation** settings let you save additional instructions,
a five-field cron schedule, an IANA timezone, the absolute path to the refresh playbook
(`REFRESH.md` by default), and an absolute history directory on the server host.
Click **Save refresh settings** separately from saving tracked projects. The playbook must
already exist and be readable. **Refresh now** uses the saved settings.
As you type, the page checks the schedule and timezone and shows the next three run
times; the timezone box suggests names as you type. Unsaved refresh settings count
toward the page's unsaved-changes warning.

Scheduling is disabled by default. When enabled, Project Intel dispatches refreshes for
all active projects through Copilot while its standalone server or extension process is
running. Keep that process running; this is not an OS service. Missed runs are not replayed,
and overlapping refreshes are not started. Disable the old Copilot desktop automation
when switching to this scheduler to avoid duplicate runs.

The history directory contains `snapshots/`, `digests/`, and `runs/`. It defaults to the
existing data directory, preserving current snapshot history. Changing it switches both
reads and writes; it does not migrate existing data. Copy existing snapshots and digests
to the new location first if you want to retain that history. Configuration, notes, and
triage stay in the original data directory. Paths cannot change during an active refresh.
The chosen instructions and paths are included dynamically in every new refresh prompt.

The settings show the latest 50 local run records, including trigger, projects, timestamps,
status, and failures. **Dispatched** only confirms host-conversation handoff; check that
conversation for results. **Completed** means standalone snapshot validation succeeded.
A **running** record can remain after interruption, so inspect the owning session before
retrying. These records are not Copilot desktop automation history: the extension API
does not document an integration for managing those automations or reading their history.

Use a project's refresh button for one project or **Refresh all** for active projects.
If a refresh fails, its project card on Focus says so and links to the error under
**Recent refreshes** in Settings.
If source tools or OAuth setup are missing, resolve that dependency first.

During collection, the agent:

1. Reads the current playbook, project settings, and previous snapshot.
2. Discovers current evidence within the normal lookback.
3. Rechecks older unresolved work and retained completed actions using linked sources.
4. Preserves stable IDs and citations; records material status transitions.
5. Merges cumulative resource discoveries and validates a staged snapshot.
6. Publishes valid output and reports actual coverage gaps.

Collection must not send messages or modify ADO. Read-only refresh instructions still
apply even though the bundled ADO connection can expose write tools.

| Mode | What the refresh response means |
| --- | --- |
| Canvas | The request was dispatched to the host conversation; inspect that conversation for collection results |
| Standalone | The server waits for the CLI action, success marker, and candidate validation before reporting success |

The dashboard polls its main data every 12 seconds. A request acknowledgment alone
is not evidence that a new snapshot was published. Inspect timestamps, health reason,
citations, and any reported warnings.

### Coverage and completion

The normal lookback is not a cutoff for unresolved work. A request can stay open
because an older linked thread still matters. An acknowledgment is not necessarily
an answer; an unmerged PR closure is not a merge; a terminal work-item state does not
always mean the original request was fulfilled.

When a source becomes unavailable, previous evidence should be retained and the gap
reported in `healthReason` and the digest. If no source yields usable evidence, the
agent must not replace the previous snapshot with a success-shaped empty result.
The validator checks structure and retention rules, not whether source claims are true.

Overlapping refreshes for the same project are rejected in the running process.
Standalone CLI actions have a 30-minute timeout. A persisted refreshing indicator
stops displaying after an hour; that is not proof that an external agent stopped.
Inspect the owning host before retrying or changing state.

## Work from Focus

**Focus** combines active projects and a priority queue.

| Tile | Meaning |
| --- | --- |
| Overdue | Visible items with an applicable overdue due-date signal |
| Due this week | Visible items due today or within seven days |
| Blocked | Visible items whose source status is blocked |
| High risks | Visible high-severity risks |
| New | IDs absent from the previous dated snapshot |
| Mine | Visible items matched to your configured name/aliases or marked `ownerIsMe` |

Click a tile to filter the queue. Use kind chips, a project's **Filter queue** button,
and **Clear filters** to narrow or reset the view. Initially 40 matching rows are shown;
**Show more** expands the list.

Project cards are ordered by health: red, yellow, unknown, then green, with overdue
counts breaking ties. A card is marked stale after at least three elapsed days since
generation. Health is agent-reported context, not a live service-health monitor.

Items begin with the agent's P0/P1/P2 priority, then receive deterministic urgency
signals for dates, ownership, risk, blocked status, recency, and novelty. Pinning and
manual order can override the default score order. See [ranking details](ARCHITECTURE.md#ranking-and-manual-order).

Updates are normally omitted from Focus unless their ID is new relative to the
previous dated snapshot. The first snapshot establishes a baseline: without a previous
snapshot, items are not marked new. The project detail view shows all item kinds.

## Triage without changing the source

Each row shows **Mark done**, a **Snooze** menu and a **More actions** menu.

| Control | Where | Local result |
| --- | --- | --- |
| Mark done | Row | Hides it using a user override, without resolving the external request |
| Snooze 1 day / 3 days / 1 week | Snooze menu | Hides it until the selected local deadline |
| Pin / Unpin | More actions | Keeps an item at the top of the queue, or clears that |
| Dismiss | More actions | Hides it as not relevant |
| Ask Copilot to draft a follow-up | More actions | Sends a follow-up request to the chat |
| Reset triage | More actions | Removes the local state override |

Every triage confirmation offers **Undo**. On Focus, tick rows to **Mark done**,
**Snooze 1 day** or **Dismiss** several at once, also with Undo.

Keyboard shortcuts work only while an item, or one of its buttons, has focus, so they
never fire elsewhere on the page: `j` / `k` move to the next or previous item, `d` done,
`s` snooze 1 day, `w` snooze 1 week, `p` pin or unpin, `x` dismiss, and `Space` selects
the focused item for bulk actions. The **Keyboard shortcuts** link above the queue
lists them.

Use **Show done/snoozed** on Focus to include hidden rows, including dismissed items
and source-completed items. A source `status: "done"` remains hidden even after
resetting a local override; only later source evidence can change that status.

Triage is stored separately from generated snapshots. Resetting triage does not
remove a saved manual priority or order. The current UI does not provide a dedicated
reset-all-manual-order button.

### Reorder items

Drag the grip or use the up/down buttons. A move adopts the destination row's priority
(P2 if unset) and saves relative order. While you drag, the drop line shows the
priority the item will take, and the up/down buttons say so when a move would change it. It works in Focus, project item groups, and
backlog lists, including filtered views.

Item and backlog orders are separate. New rows retain slots from their default
ranking rather than being dropped from an old saved list. Pinned items stay above
unpinned items; unpin before crossing that boundary. Manual preferences persist
across refreshes when stable IDs are preserved.

## Read a project detail page

Click a project name to open:

- Summary, health reason, generation timestamp, and discovery window.
- **Project notes**, which you own independently of collection.
- **What changed since last run**, with dated evidence.
- Action items, risks, questions, decisions, milestones, and updates.
- Proposed backlog work.
- Stakeholders, referenced work items, recent snapshot dates, and source links.
- **Project resources**, with links and discovery provenance.

The history section lists recent snapshot dates; it is not an interactive historical
snapshot browser. The previous date refers to the previous distinct dated file.
Repeated same-day refreshes replace that day's file.

Resource collection records links and where they were discovered. It does not download
all linked documents, grant access, or prove that a resource remains reachable.
Never embed credential-bearing or signed-access URLs in saved evidence.

## Keep project notes

Use **Edit** for Markdown, **Preview** to inspect rendering, then **Save notes**.
Saving is explicit, not automatic. Navigation prompts protect unsaved edits.
HTML is not executed and remote images are not rendered by the preview.

If refreshed note data conflicts with your draft, choose **Use latest notes** or
**Keep my draft**, then save intentionally. This protects the browser draft, but it
is not a multi-user merge protocol or a cross-process file lock.

Notes survive generated refreshes and normal project renames because their filename
is derived from the stable project ID. Back them up with the rest of the data directory.

## Prepare follow-ups

Use **Ask Copilot to draft a follow-up** on an item. The agent is instructed to inspect
available current evidence, propose wording, and suggest a recipient/channel.
It must not send the message.

In canvas mode, the draft arrives in the host conversation. In standalone mode,
the returned text appears on the card. **Close draft** clears the in-memory display;
it does not delete a saved source or change item triage. Draft displays are not a
durable draft archive.

## Review backlog candidates

Open **Backlog** to see proposals from active projects. Each candidate can contain a
type, description, parent/theme, acceptance criteria, requester, and possible existing
work-item ID.

**Draft with Copilot** asks the agent to check for duplicates and show a draft. It does
not itself create or update an ADO work item. Actual filing
requires an explicit, separate user confirmation and an authorized write capability.
Standalone actions do not add ADO write tools to their automatic approval list.

**Mark filed** and **Reject** are local tracking decisions, not remote operations.
Use **Show filed/rejected** to see those rows again. A candidate remains a proposal
unless its actual external state has been verified.

## Routine operation and recovery

Before a review session, check source readiness, refresh intended projects, inspect
gaps, then triage. Before an upgrade or manual data change, stop writers and back up
the entire data directory.

| Problem | Response |
| --- | --- |
| A refresh failed | Read the error; fix the dependency; confirm the last good snapshot remains |
| An item unexpectedly disappears | Check filters, hidden rows, source status, project activity, and ID continuity |
| Triage appears lost | Confirm the same data directory and stable project/item IDs |
| Notes fail to save | Keep the unsaved draft, inspect the reported filesystem error, and retry only after resolving it |
| The view is stale | Wait for polling, check timestamps, and inspect collection output rather than repeatedly dispatching |
| Two processes edited the data | Stop both, compare a backup, and reconcile deliberately; there is no cross-process merge |

No background collection schedule is installed by these controls. Setting up an
automation, sending a message, granting provider access, and deleting data are separate
user actions.
