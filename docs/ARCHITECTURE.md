# Technical architecture

[Documentation index](README.md) | [Data](DATA.md) | [API](API.md)

## System shape

Project Intel is a local file-backed application with two adapters around the same
HTTP server. It is not a hosted aggregation service and does not embed an M365 or
ADO collector SDK in its web server.

```mermaid
flowchart LR
  UI[React SPA] --> HTTP[Loopback Node HTTP server]
  HTTP --> Store[Local file store]
  HTTP --> Score[Scoring and view models]
  Score --> Store
  HTTP --> Adapter{Execution adapter}
  Adapter --> Canvas[Host conversation]
  Adapter --> CLI[Standalone Copilot CLI]
  Canvas --> Tools[Authorized source tools]
  CLI --> Tools
  Tools --> Evidence[M365, ADO, and optional GitHub/Slack evidence]
  Canvas --> Candidate[Staged snapshots and digests]
  CLI --> Candidate
  Candidate --> Validate[Artifact merge and Python validation]
  Validate --> Store
```

The diagram shows the intended workflow, not an assertion that every host enforces
the playbook automatically. The standalone adapter adds code-level candidate checks
and rollback; canvas collection relies on the host agent following the skill.

## Code map

| Area | Responsibility |
| --- | --- |
| [`src/routes`](../src/routes) | Focus, backlog, project detail, settings, and shared layout |
| [`src/lib/api.ts`](../src/lib/api.ts) | React Query reads, mutations, draft display state |
| [`src/components`](../src/components) | Triage, ordering, notes, Markdown, citations |
| [`server/extension.ts`](../server/extension.ts) | Host SDK session, canvas lifecycle/actions, conversation dispatch |
| [`server/standalone.ts`](../server/standalone.ts) | Source-mode entry point and process shutdown |
| [`server/standalone-agent.ts`](../server/standalone-agent.ts) | CLI process execution, staged validation, refresh rollback |
| [`server/discovery.ts`](../server/discovery.ts) | Isolated read-only setup sessions, strict draft validation, confirmation and cancellation |
| [`server/server.ts`](../server/server.ts) | Loopback listener and instance lifecycle |
| [`server/api.ts`](../server/api.ts) | JSON routes, request checks, refresh reservations |
| [`server/store.ts`](../server/store.ts) | Configuration, snapshots, notes, local state |
| [`server/score.ts`](../server/score.ts) | Ranking, project cards, item/backlog view models |
| [`server/reorder.ts`](../server/reorder.ts) | Reorder validation and persistence |
| [`server/prompts.ts`](../server/prompts.ts) | Refresh, follow-up, and backlog prompt construction |
| [`shared`](../shared) | Types and saved-order helpers |
| [`skills`](../skills) and [`REFRESH.md`](../REFRESH.md) | Collection contract, auth diagnosis, merge/validation helpers |
| [`scripts`](../scripts) | Explicit plugin packaging and verified release publication |

## Runtime modes

### Canvas

The bundled extension joins a host session and registers the `project-intel` canvas.
An instance gets its own loopback server and URL. An optional `projectId` input opens
the project route directly. Closing an instance stops its server.

Refresh and draft requests call the host session's send operation. A successful send
acknowledges dispatch, not completed collection. Files are later reread by the dashboard.
The host provides `@microsoft/copilot-sdk/extension`; it is external to the runtime bundle.

### Standalone

`npm start` executes the TypeScript source entry point using Node's supported runtime
behavior. It serves the built `dist` directory and creates a CLI adapter.
Each action launches a separate Copilot CLI process from the checkout.

The command allows local read/write tools, selected WorkIQ reads, and the named ADO
read tools. When a selected project turns on GitHub issues or discussions, or lists Slack
channels, it also approves those servers' read tools (for GitHub on both the bundled `project-intel-github`
server and the built-in `github-mcp-server`, adding the built-in server's `discussions`
toolset when needed); otherwise the arguments are unchanged. It has a 30-minute timeout and a bounded output buffer. This is not a sandbox:
the CLI's existing saved permissions, workspace trust, and account configuration still
matter. Stopping the standalone process aborts outstanding CLI actions.

### Project setup discovery (both modes)

Prompt-driven setup uses the same discovery service in canvas and standalone,
separate from refresh/draft dispatch. Each request gets a server-generated CLI
session UUID. The runner exposes only the selected WorkIQ/ADO retrieval tools,
disables built-in MCP tools, blocks shell/file writes, and times out after ten
minutes. It uses the CLI's authorized connections, not the canvas host's session.

The service validates structured field values and provenance before exposing an
editable draft. Jobs remain in process memory; configuration is appended through
`writeConfig` only when the user confirms. Request IDs make start/confirmation
idempotent, UUID-based project IDs avoid name collisions, and cancellation aborts
execution and discards late results. The client merges the saved project into its
current local form without replacing unrelated unsaved edits.

## Request and rendering lifecycle

The browser uses React Query. Overview, project, and backlog reads poll every
12 seconds; settings and notes are separate queries. Mutations invalidate relevant
queries, while draft results are stored only in the browser query cache.

The server reads configuration and file-backed state when building responses. It
does not maintain a database or persistent materialized search index.
The Vite build produces a plain SPA, code-split routes, and a build manifest used
by package validation. Static route misses fall back to `index.html`.

Each instance prefers a deterministic port in the 50400-51399 range. If the initial
listen attempt fails, it attempts an ephemeral loopback port. Consumers should use
the returned URL, not depend on the preferred number.

## Refresh lifecycle and guarantees

1. `requestRefresh` selects matching active projects. An absent or empty requested
   ID list selects all active projects; unknown IDs are not independently refreshed.
2. It rejects overlap detected in the process's reservations or visible refresh state.
3. It records per-project refresh timestamps and dispatches a prompt containing the
   selected date, destination paths, previous snapshot, and playbook.
4. A canvas dispatch returns without an output string, leaving completion to the
   host workflow. Standalone dispatch returns text after its checks.
5. Failures clear only the matching run's refresh markers. The reservation is released
   when dispatch settles.

Standalone adds a second per-project overlap guard. It substitutes unique candidate
paths beside the intended snapshots and requires the exact success marker
`PROJECT_INTEL_REFRESH_OK`. Each candidate must be newly written, have the selected
project ID and a fresh generation time, and pass the bundled validator against the
previous snapshot.

All requested candidates are checked before any rename. Successful candidates then
replace published snapshots using same-filesystem renames. On failure, the adapter
restores original same-day bytes or removes newly created output; restoration failures
are surfaced. Candidate files are cleaned up.

These are not a database transaction: publication uses multiple renames, rollback
can itself fail, digests are not part of this server transaction, and another process
can race these operations. Refresh reservations are process-local.

The skill separately requires the agent to merge artifacts before validation and
stage digest references. The validator cannot establish source truth, access,
equivalent-item identity, or freshness of an external service response.

## Ranking and manual order

The implementation reference is [`scoreItem`](../server/score.ts).

| Signal | Score adjustment |
| --- | --- |
| Priority | P0: 60; P1: 35; P2: 15; absent/unrecognized: 20 |
| Kind | Action +10; risk +8; question +6; milestone +4; decision +0; update -6 |
| Overdue | +30 plus overdue days capped at 10 |
| Due today / within 2 days / within 7 days / within 14 days | +26 / +22 / +12 / +5 |
| Owned open action/question | +15 |
| Other owned open kind | +6 |
| High / medium risk | +15 / +6 |
| Blocked | +12 |
| Item date within 2 days / within 7 days | +8 / +4 |
| Item date older than 21 days | -8 |
| New ID relative to previous dated snapshot | +6 |
| Source status done | -50 |
| Pinned override | +1000 and a final pinned-first ordering pass |

Here, "open" means any status other than `done`, including `in-progress` and `blocked`.
Due-date urgency applies only to those actions, milestones, and questions.
Date comparisons use local-day boundaries; the most recent item-date band also
includes future dates. Ownership uses `ownerIsMe` or a
case-insensitive substring match against configured nonempty name/aliases.
This is a convenience heuristic, not verified account identity.

Local priority overrides replace the snapshot priority before scoring.
Saved order then restores relative positions of known rows while retaining new rows
in their ranked slots. Item and backlog orders use separate namespaces. Backlog
default ranking uses P0/P1/P2 rather than the item urgency formula.

Hidden state is separate from score: local done/dismissed, unexpired or undated
snooze, and source-completed items are hidden. The API can return hidden rows for
the UI to filter.

## State and consistency boundaries

Configuration, triage/order, notes, and generated snapshots are distinct.
The refresh agent must not edit `state.json` or copy user priorities into generated
source evidence. Stable IDs are the join between these layers.

JSON writes and notes writes use temporary files followed by rename. Notes are named
by a hash of the project ID. There is no ETag, revision check, cross-process lock, or
automatic conflict-free merge. The browser's notes conflict handling protects a local
draft but cannot turn file writes into a multi-user protocol.

The reader is intentionally more tolerant of older snapshots than the publication
validator. Successful rendering therefore does not certify publication validity.

## Security and privacy boundaries

- The listener binds to `127.0.0.1`; there is no application login or remote API token.
- API requests require an allowed loopback Host. Non-GET/HEAD API requests also require
  the exact same-origin HTTP Origin.
- Those checks are browser/request safeguards, not authentication against arbitrary
  local processes.
- Never expose this service through an untrusted reverse proxy or port forward.
- Provider identity belongs to the actual host/CLI connection. Copilot sign-in,
  M365 consent, and ADO access are separate.
- WorkIQ's client ID is blank in the distributed configuration.
- ADO read-only filtering is disabled; refresh policy and explicit tool approvals
  must still prohibit external mutations during collection.
- Local files are not encrypted by application code. OS access controls, disk
  protection, backup policy, and source permissions are operator responsibilities.
- The explicit package inventory excludes collected data; Git ignores are an
  additional precaution, not a secret scanner.

## Extension points

For a new UI feature, start at a route and its query hook. For a new persisted field,
coordinate shared types, readers, validator, artifact merge behavior, playbook, and
focused tests. For a new endpoint, preserve the common request checks and explicit
error behavior. Do not add a second credential cache or collector merely to work
around a missing host capability.

See [Development and releases](DEVELOPMENT.md) for the corresponding change checklist.
