# Local API reference

[Documentation index](README.md) | [Data models](DATA.md)

## Scope and request contract

The API is an internal interface for the local dashboard, not a versioned public
service contract. Use the actual instance URL printed by standalone or returned by
the canvas. Shapes are defined in [`shared/types.ts`](../shared/types.ts) and routing
in [`server/api.ts`](../server/api.ts).

- Successful responses and route errors use JSON.
- Mutation bodies use `Content-Type: application/json`.
- All `/api/` requests require a loopback Host: `127.0.0.1`, `localhost`, or `[::1]`,
  optionally with a valid port.
- Every non-GET/HEAD API request requires an exact same-origin HTTP `Origin`.
- There is no bearer-token authentication, CORS integration API, pagination contract,
  revision precondition, or cross-process transaction.

The listener itself binds to `127.0.0.1`. Host/Origin checks do not authenticate local
processes, which can construct these headers. Do not expose this API remotely.
HEAD bypasses the mutation-origin check but has no separately implemented API routes.

## Endpoint inventory

| Method | Path | Success body |
| --- | --- | --- |
| GET | `/api/overview` | `Overview` |
| GET | `/api/backlog` | `BacklogRow[]` |
| GET | `/api/projects` | `ProjectsConfig` plus `dataDir` |
| PUT | `/api/projects` | Saved normalized `ProjectsConfig` |
| GET | `/api/package-registry` | `{ available: boolean, file: string \| null, registry: string \| null }` |
| PUT | `/api/package-registry` | Same shape after saving the source checkout's `.npmrc` |
| GET | `/api/project/{id}` | `ProjectDetail` |
| GET | `/api/project/{id}/notes` | `{ "text": string }` |
| PUT | `/api/project/{id}/notes` | `{ "text": string }` |
| POST | `/api/item-state` | `{ "key": string, "override": ItemOverride \| null }` |
| POST | `/api/item-order` | `{ "key": string, "priority": Priority, "order": string[] }` |
| POST | `/api/refresh` | `{ "dispatched": true, "projectIds": string[] }` |
| GET | `/api/refresh-settings` | `{ settings: RefreshSettings, nextRun: string \| null, runs: RefreshRun[] }` |
| PUT | `/api/refresh-settings` | Same shape with saved settings and latest 50 runs |
| POST | `/api/follow-up` | `{ "dispatched": true, "output"?: string }` |
| POST | `/api/backlog-draft` | `{ "dispatched": true, "output"?: string }` |
| POST | `/api/discovery` | `Discovery` (202) |
| GET | `/api/discovery/{requestId}` | `Discovery` |
| POST | `/api/discovery/{requestId}/cancel` | `Discovery` |
| POST | `/api/discovery/{requestId}/confirm` | Saved `Discovery` including `project` |

Encode a project ID as a single URL path component. Do not send an entire URL or a
filesystem path as an ID.

## Read models

### Overview

Returns identity preferences, data directory, active-project cards, scored items,
summary counts, and the compatibility `refresh` field. Hidden items can be present
in `items`; clients decide whether to display them. Non-new updates are normally
excluded. Counters derive from nonhidden items.

`ScoredItem` extends source item fields with a stable key, project labels/color,
score/reasons, novelty, local override, hidden flag, and resolved source objects.

### Backlog

Returns candidates from active projects, with stable keys, project metadata,
resolved sources, local overrides, and effective manual priorities/order.
Done/dismissed candidates are included in this response; the backlog page filters
them by default.

### Project detail

Returns configured project data, its card, latest snapshot or `null`, previous date,
available snapshot dates, scored items, and backlog. Inactive projects can still be
read directly if they remain configured. An unknown ID returns 404.

## Configuration writes

`PUT /api/package-registry` accepts only `{ "registry": "<URL>" }`. The URL must be
the public npm registry or a credential-free HTTPS `pkgs.dev.azure.com` npm registry
endpoint. It replaces only unscoped `registry=` entries, preserving other `.npmrc`
settings. No packages are installed and no credentials are accepted. The path is
fixed by the server's runtime location, not supplied by the request. GET returns
`available: false` with null fields outside a source checkout; PUT then returns 400.
Malformed JSON and invalid registry settings also return 400; filesystem failures
are surfaced as errors.

`PUT /api/projects` accepts the full configuration:

```json
{
  "me": { "name": "", "aliases": [] },
  "projects": [
    {
      "id": "sample-project",
      "name": "Sample Project",
      "keywords": ["sample"],
      "channels": [],
      "active": true
    }
  ]
}
```

This replaces the list, not just the supplied fields of one project. Read the
existing configuration first and preserve intended entries. The route checks for
a `projects` array and the store normalizes defaults and duplicate IDs; it is not a
complete untrusted-input schema validator. Use the [configuration model](DATA.md#project-configuration).

Removing a project here does not delete files.

### Prompt-driven project setup

Start with `{ "requestId": "<new UUID v4>", "prompt": "<project description>" }`.
Repeated starts with the same request ID and prompt return the same job; a
different prompt with that ID returns 409. Each new job receives a separate,
server-generated CLI `sessionId`. Poll the GET endpoint while `state` is
`running`; terminal states are `ready`, `failed`, `cancelled`, and `saved`.
`progress` explains the current state or failure. No host-conversation dispatch
is used in either runtime.

A ready job includes `draft`: `details`, per-field `evidence` arrays of
`{ "title": string, "url"?: string }`, and `warnings`. The detail fields are
`name`, `description`, `keywords`, `channels`, `people`, `adoHints`, and
`lookbackDays`. All fields are required; unknowns are `null`. Text fields must be
nonempty when supplied, lists contain nonempty strings, and lookback is an integer
1-90. Populated agent-derived fields require provenance. URLs must be HTTP(S).

Confirm by posting the reviewed `details` object, not the whole job. A nonempty
name is required. The server appends to the latest config through `writeConfig`,
never upserts by name, and reserves `project-{requestId}` as the stable ID.
Confirmation is idempotent in the running process; starting a persisted saved
request ID again is rejected even after restart. Disk-write failures leave the
draft ready for a safe retry. Cancellation discards late results and forbids
confirmation. Repeated start/confirm calls should reuse their original request ID
when a network response is uncertain.

Invalid input returns 400, an unknown/expired session 404, invalid lifecycle
transitions 409, a full in-memory registry (100 jobs) 429, and an unavailable
discovery runtime 503. Sessions/drafts live in process memory; configuration is
written only on confirmation. The shared CLI runner has a ten-minute timeout.

## Notes

`PUT /api/project/{id}/notes` requires:

```json
{ "text": "# Sample notes\n\nA synthetic evaluation note.\n" }
```

Empty text is valid. The project must exist. Notes are written independently of
refresh-owned data; no If-Match/ETag precondition is implemented.
The notes route explicitly returns 400 for malformed JSON, invalid ID encoding, or
a non-string/missing `text`.

## Item state

`POST /api/item-state` accepts:

```json
{
  "key": "sample-project:confirm-review",
  "state": "snoozed",
  "until": "2026-12-09T15:00:00Z"
}
```

State is `pinned`, `snoozed`, `done`, `dismissed`, or `null`.
`until` is optional and intended for snooze deadlines. The route validates the key's
presence and state enum, not the existence of the referenced item or a strict
deadline format.

With `"state": null`, the result's `override` is null. Manual priorities and order
are not reset by this operation.

## Reordering

`POST /api/item-order` accepts:

```json
{
  "key": "sample-project:confirm-review",
  "targetKey": "sample-project:another-action",
  "position": "before"
}
```

The rows must currently exist, be distinct, belong to the same item/backlog family,
and have the same pinned/unpinned status. Position must be `before` or `after`.
Inactive-project and update rows can participate in the server's item ordering.

The moved row adopts the target's priority, defaulting to P2, and the server persists
the resulting family order. The returned order is not limited to the currently
visible/filter-matched browser rows. Invalid reorder requests return 400.

## Refresh dispatch

`PUT /api/refresh-settings` accepts `enabled` (boolean), `cron` (five-field expression),
`timezone` (IANA name), `instructions` (string), `refreshFile` (absolute readable file
path), and `historyDir` (absolute directory path), all required. Invalid fields or
schedules return 400; path changes during active refreshes return 409; filesystem
failures return 500. Settings are stored in `DATA_DIR/refresh-settings.json`.
History reads and writes use `historyDir/snapshots`, `historyDir/digests`, and
`historyDir/runs`. No migration is performed. `nextRun` is the next future occurrence
of the saved schedule, or null when disabled, not a guarantee of process uptime.

Manual and scheduled refreshes record running, dispatched (host handoff only),
completed (standalone validation), or failed status. These are local records, not
Copilot desktop automation records.

`POST /api/refresh` accepts an optional project-ID array:

```json
{ "projectIds": ["sample-project"] }
```

An absent or empty list selects all active projects. With a nonempty list, only
matching active projects are targeted. No matching target or an overlap raises an
error; these currently return 500, not dedicated 404/409 status codes.

The result reports selected IDs, not generated snapshot contents. In canvas mode
it acknowledges conversation dispatch. In standalone mode it follows the CLI action
and candidate validation, so it can be long-running. Avoid automatically retrying a
request whose completion is unknown; inspect the current run first.

## Draft dispatch

Both draft endpoints accept:

```json
{ "key": "sample-project:confirm-review" }
```

Use an item key for `/api/follow-up` and a backlog key such as
`sample-project:backlog:prepare-review-checklist` for `/api/backlog-draft`.
The shared lookup resolves known keys; callers should supply the correct family
for the requested prompt. Unknown keys return 404.

Canvas dispatch usually omits `output` because it returns `undefined`; JSON does
not preserve an undefined property. The draft is returned in the host conversation.
Standalone returns CLI text as `output`. Neither endpoint itself sends a message
or creates an ADO work item.

## PowerShell request example

Set `$base` to the actual printed loopback URL:

```powershell
$base = 'http://127.0.0.1:50400'
$overview = Invoke-RestMethod "$base/api/overview"
$body = @{ projectIds = @('sample-project') } | ConvertTo-Json
Invoke-RestMethod "$base/api/refresh" -Method Post `
  -Headers @{ Origin = $base } -ContentType 'application/json' -Body $body
```

The example port is illustrative, not a guaranteed default. The `Origin` must omit
a trailing slash and match the actual request origin exactly. A same-origin browser
normally supplies it automatically.

## Errors and compatibility

Errors use `{ "error": "<message>" }`.

| Status | Examples |
| --- | --- |
| 400 | Notes input errors, missing project array, invalid triage state, reorder validation |
| 403 | Invalid/nonloopback Host or missing/mismatched mutation Origin |
| 404 | Unknown route/project/item; notes project not configured |
| 500 | Dispatch/source/CLI/filesystem failures and other uncaught route errors |

Malformed JSON outside the notes-specific handler currently follows the generic
500 path. Do not assume every client input error produces 400.
There is no guarantee that error text is safe to publish without review; redact
account, path, source, and provider details before sharing diagnostics.

## Canvas actions

The extension registers these actions separately from the HTTP routes:

| Action | Input | Result/behavior |
| --- | --- | --- |
| `refresh` | Optional `projectIds` | Dispatch refresh for matching active projects |
| `get_focus` | Optional `limit`, default 15, schema range 1-100 | Top visible focus rows and project/stat context |
| `get_project` | `projectId` | Project detail; unknown project raises a canvas error |
| `get_backlog` | None | Backlog read model |
| `set_item_state` | `key`, `state`, optional `until` | Local triage write |
| `reorder_item` | `key`, `targetKey`, `position` | Same reorder implementation as HTTP |
| `upsert_project` | Required `name`, optional project fields | Add/update by supplied or derived ID |

Discover the actual canvas capability schemas in the running host before invoking
actions. These are not provider MCP tool names and do not grant M365/ADO access.
