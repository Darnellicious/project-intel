# Data and persistence reference

[Documentation index](README.md) | [Architecture](ARCHITECTURE.md)

## Location and ownership

`PROJECT_INTEL_DATA` selects the data directory. Without it, the application uses
`Documents\CopilotAutomations\project-intel` under the current user's home directory.
Use an absolute override and set it before starting the process.

```text
<data directory>/
  intel-config.json
  refresh-settings.json
  state.json
  projects.json                         optional legacy input
  snapshots/<projectId>/<YYYY-MM-DD>.json
  digests/<projectId>-digest-<YYYY-MM-DD>.md
  digests/project-intel-summary-<YYYY-MM-DD>.md
  notes/<sha256-project-id>.md
  runs/<uuid>.json
```

The default history directory is the data directory. **Settings > Refresh automation**
can select another absolute history directory; `snapshots/`, `digests/`, and `runs/`
then live there. Configuration, refresh settings, notes, and state remain under
`PROJECT_INTEL_DATA`. Changing the history path does not move existing files.

| Data | Owner | Rules |
| --- | --- | --- |
| `intel-config.json` | User/settings | Stable project identity and collection context |
| `refresh-settings.json` | User/settings | Cron, timezone, enabled flag, extra instructions, playbook path, history directory |
| `state.json` | Local UI/server | Triage, priority overrides, saved order, refresh markers |
| Snapshots | Refresh workflow | Source-derived project evidence; preserve stable IDs |
| Digests | Refresh workflow | Human-readable output; not directly served as a dashboard page |
| Notes | User | Independent Markdown; never regenerated during collection |
| Run records | Server | Trigger, selected projects, timestamps, status, paths, and failures; never edited by the collector |
| Legacy files | User's existing tooling | Read for supported compatibility; do not edit during refresh |

There is no automatic retention/pruning job. Removing a project from configuration
does not delete its snapshots, notes, digests, or state keys.

JSON reads can fall back to empty/default data when configuration, state, or snapshot
files are malformed or unreadable. This is not a repair mechanism. If data disappears
unexpectedly, inspect the files and backups before saving over an apparently empty
configuration. Notes use separate error handling described below.
Refresh settings and run records report malformed or unreadable files as errors
rather than silently resetting settings or hiding history. The UI displays the
latest 50 run records; older files are retained.

## Project configuration

The complete TypeScript model is in [`shared/types.ts`](../shared/types.ts).
This example is synthetic:

```json
{
  "me": {
    "name": "Sample User",
    "aliases": ["Sample"]
  },
  "projects": [
    {
      "id": "sample-project",
      "name": "Sample Project",
      "description": "Synthetic evaluation project.",
      "keywords": ["sample-project"],
      "channels": ["Sample updates"],
      "people": ["Sample User"],
      "adoHints": "",
      "slackChannels": [],
      "githubRepos": ["sample-org/sample-repo"],
      "githubIssues": true,
      "githubDiscussions": false,
      "lookbackDays": 14,
      "color": "#2563eb",
      "active": true
    }
  ]
}
```

`id`, `name`, `keywords`, `channels`, and `active` form the basic project shape.
Description, people, ADO hints, lookback, and color are optional in the shared model;
the store fills common defaults. The optional sources default to off: `slackChannels` and
`githubRepos` become empty lists and `githubIssues`/`githubDiscussions` become `false`.
GitHub is read only when a project has at least one valid `owner/name` repository and one
of the two flags is `true`; Slack is read only when `slackChannels` is nonempty. The store
shortens github.com repository URLs to `owner/name` and drops blank or duplicate entries. Duplicate IDs submitted in one configuration write
are suffixed with `-x` until unique.

Use stable, simple, URL/path-safe IDs without separators or colons. The current
configuration API is not a strict schema-validation boundary for arbitrary untrusted
input. Item keys embed the project ID, and snapshot paths use it as a directory name.
Do not hand-edit IDs to filesystem paths or reinterpret their display names as IDs.

The settings write replaces the project list; it is not a per-field PATCH.
On first initialization only, a legacy `projects.json` array can seed missing
configuration. The legacy file remains unchanged.

## Published snapshot

Snapshots are UTF-8 JSON. Date filenames are local calendar dates; `generatedAt`
must contain a timezone for newly validated snapshots. Only filenames matching
`YYYY-MM-DD.json` participate in history and latest-snapshot selection.

The following is a structurally valid synthetic published example, not real project
evidence or a template for claiming that a source query succeeded:

```json
{
  "projectId": "sample-project",
  "generatedAt": "2026-12-08T15:00:00Z",
  "windowDays": 14,
  "summary": "Synthetic review preparation is in progress.",
  "health": "yellow",
  "healthReason": "Synthetic review confirmation remains open.",
  "changes": [
    {
      "text": "Synthetic review preparation was requested.",
      "date": "2026-12-08",
      "itemId": "confirm-review",
      "sourceIds": ["source-1"]
    }
  ],
  "items": [
    {
      "id": "confirm-review",
      "kind": "action",
      "title": "Confirm the sample review",
      "detail": "Synthetic evaluation only.",
      "owner": "Sample User",
      "ownerIsMe": true,
      "due": "2026-12-10",
      "date": "2026-12-08",
      "priority": "P1",
      "status": "open",
      "sourceIds": ["source-1"]
    }
  ],
  "backlog": [
    {
      "id": "prepare-review-checklist",
      "title": "Prepare a sample review checklist",
      "description": "Synthetic proposal for evaluation.",
      "type": "Task",
      "priority": "P2",
      "acceptanceCriteria": ["A sample checklist is available for review."],
      "sourceIds": ["source-1"]
    }
  ],
  "stakeholders": [
    { "name": "Sample User", "role": "Reviewer" }
  ],
  "sources": [
    {
      "id": "source-1",
      "type": "other",
      "title": "Synthetic review request",
      "url": "https://example.org/review",
      "date": "2026-12-08"
    }
  ],
  "workItems": [],
  "artifacts": [
    {
      "title": "Sample review plan",
      "url": "https://example.org/review-plan",
      "type": "document",
      "discoveries": [
        {
          "source": {
            "id": "source-1",
            "type": "other",
            "title": "Synthetic review request",
            "url": "https://example.org/review",
            "date": "2026-12-08"
          },
          "discoveredAt": "2026-12-08T15:00:00Z"
        }
      ]
    }
  ]
}
```

### Publication requirements

The bundled validator is deliberately stricter than the display reader and some
optional TypeScript properties:

| Field group | New-candidate requirement |
| --- | --- |
| Root | Known fields only; all standard root fields present except optional `artifacts` |
| Project/summary | Matching nonempty `projectId`, nonempty summary and health reason |
| Health | `red`, `yellow`, or `green`; `unknown` is a reader/UI fallback, not valid new output |
| Time/window | Timezone-bearing `generatedAt`; positive integer `windowDays` |
| Arrays | `changes`, `items`, `backlog`, `stakeholders`, `sources`, `workItems` are arrays of objects |
| Item IDs | Nonempty, unique strings within each source/item/backlog collection |
| Items | Valid kind, status, priority, title, and cited source IDs |
| Changes | Nonempty text, date, and cited source IDs; `itemId`, when present, references an item |
| Backlog | Title, valid type/priority, and cited source IDs; valid criteria when present |
| Stakeholders | Nonempty name and role |
| Work-item references | Positive integer ID, title, and state |
| Sources | Known source type/title; safe URL when available; missing URL produces a warning |

Item kinds: `action`, `decision`, `risk`, `question`, `milestone`, `update`.
Statuses: `open`, `in-progress`, `blocked`, `done`.
Priorities: `P0`, `P1`, `P2`.
Source types: `email`, `chat`, `channel`, `meeting`, `document`, `workitem`, `issue`, `discussion`, `other`.
GitHub issues use `issue`, GitHub discussions use `discussion`, and Slack messages use `channel`.
Backlog types: `Epic`, `Feature`, `User Story`, `Task`, `Bug`.

Do not add unsupported fields for coverage. Describe missing coverage in health reason
and digests. A missing source URL warning must be inspected; it is not permission to
invent a URL.

## Resource discovery versus persisted artifacts

The agent's pre-merge candidate contains this discovery-only shape:

```json
{
  "artifacts": [
    {
      "title": "Sample review plan",
      "url": "https://example.org/review-plan",
      "type": "document",
      "sourceIds": ["source-1"]
    }
  ]
}
```

This block is only a fragment of a candidate, not a complete snapshot.
[`artifacts.py`](../skills/project-intel-refresh-v2/scripts/artifacts.py) resolves
`sourceIds` to full source records, adds discovery time, merges previous resources,
and writes the canonical `discoveries` representation shown above.

URL identity normalizes scheme/host and default ports while retaining meaningful
path, query, and fragment distinctions. Do not assume it collapses all equivalent
URLs. Unsafe URLs, credential-like parameters, unknown source IDs, invalid previous
resource records, or cross-project merges fail rather than silently dropping lineage.
This is not a general-purpose secret scanner or a URL reachability check.

## Stable identity and reconciliation

Item keys are `<projectId>:<itemId>`. Backlog keys are
`<projectId>:backlog:<candidateId>`. These keys connect generated evidence to local
state. Renaming a title should not allocate a new ID for the same underlying work.

When validating against a previous snapshot:

- Previously unresolved items must remain represented.
- Retained done actions remain available for reopening checks.
- A changed status requires a new dated, cited change referencing that item's ID.
- Previous resource discoveries must not disappear during a merge.

The previous snapshot can be the existing same-day file during collection.
The dashboard's previous comparison, however, uses the second distinct dated filename.
There is no built-in per-run revision history within one day.

## Local state

A synthetic `state.json` example:

```json
{
  "items": {
    "sample-project:confirm-review": {
      "state": "pinned",
      "at": "2026-12-08T15:05:00Z"
    }
  },
  "priorities": {
    "sample-project:confirm-review": "P0"
  },
  "order": {
    "items": ["sample-project:confirm-review"],
    "backlog": ["sample-project:backlog:prepare-review-checklist"]
  },
  "refreshes": {}
}
```

User states are `pinned`, `snoozed`, `done`, and `dismissed`. A snooze can have an
`until` timestamp; an absent deadline hides indefinitely. API callers should submit
a valid ISO timestamp rather than depend on permissive parsing.
Setting state to `null` removes only the `items` override.

`priorities` and `order` preserve manual ranking separately. `refreshes` maps project
IDs to request timestamps. The reader also accepts the older singular `refresh`
shape and converts it into the per-project representation in memory.
The collector must not edit this file.

## Notes, backups, and deletion

Notes are exact UTF-8 Markdown at `notes/<SHA-256(projectId)>.md`; the hash is for a
stable safe filename, not encryption. A missing note file reads as empty text.
Other read errors propagate. Notes writes use a unique temporary file and rename.

For backup, stop writers and copy the entire data directory, including configuration,
state, snapshots, digests, and notes. There is no built-in backup or export command.
To restore, stop writers, restore a consistent directory, set `PROJECT_INTEL_DATA`,
and inspect it before running a new refresh.

Delete data only through a deliberate filesystem operation after backup. Removing a
project or uninstalling the plugin does not erase it. Do not commit project data,
tenant-specific configuration, private citations, or credentials into the source tree.

## Validate a staged candidate

From the repository root in PowerShell:

```powershell
$candidate = 'C:\ProjectIntelData\sample.candidate.json'
$previous = 'C:\ProjectIntelData\snapshots\sample-project\2026-12-07.json'
python skills\project-intel-refresh-v2\scripts\artifacts.py $candidate --previous $previous
if ($LASTEXITCODE -ne 0) { throw 'Artifact merge failed' }
python skills\project-intel-refresh-v2\scripts\validate_snapshot.py $candidate --project sample-project --previous $previous
if ($LASTEXITCODE -ne 0) { throw 'Snapshot validation failed' }
```

These commands expect a pre-merge discovery candidate. Omit `--previous` on a true
first run. Do not run the merge helper again on a canonical published artifact block
as if it were discovery input.

Validator exit codes are 0 for structural success (possibly with warnings), 1 for
invalid/inconsistent content, and 2 for unreadable input. Publish only after inspecting
the result and evidence. Use same-filesystem replacement and preserve previous data;
the helpers themselves do not provide a transaction across snapshots and digests.
