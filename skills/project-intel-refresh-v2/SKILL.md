---
name: project-intel-refresh-v2
description: Orchestrate reliable Project Intel refreshes using the installed plugin's current playbook, with source readiness, bounded fallback, stable IDs, snapshot validation, and honest partial coverage. Use for Project Intel refresh v2, interrupted or incomplete collection, invalid snapshots, or preserving user triage across refreshes. Do not create a second dashboard or alter the plugin during a refresh.
---

# Project Intel refresh v2

## Composition and authority

Locate the installed/development Project Intel extension using available catalog metadata or the user's selected folder. Read its current `REFRESH.md` and configuration contract before executing. Do not hardcode plugin installation paths, copy the playbook, or recursively invoke this wrapper.

Use `workiq` for the playbook's M365 fallback and read-only ADO tools for work-item context. Use `ado-auth-readiness` when authentication blocks those paths. If the original playbook or data location is unavailable, report that dependency blocked; do not fabricate a plugin schema.

This is a companion workflow, not an implementation of a new refresh engine. Do not edit plugin code during a refresh request.

## Establish the run

Read [Refresh checkpoints](references/refresh-checkpoints.md). Resolve selected project IDs, data directory, current config, previous snapshots, lookback window, intended output paths, and existing user-state location. Never edit legacy query/config/scripts or `state.json` as a side effect.

Check whether the preferred script supports each exact project ID. An ID in the canvas configuration need not be a legacy script shortName. Use the documented fallback for unsupported projects rather than rerunning an invalid command.

## Collect with bounded recovery

Run the current playbook's preferred collector once for supported projects. Wait for its completion within documented limits; do not dispatch duplicate long-running collectors. Record source family, query/window, completion, errors, and output freshness in conversation/session context.

Use authorized read-only fallbacks for missing coverage. After one narrower retry for a failing source, preserve explicit partial coverage and proceed with the evidence available. Never send messages, create/update work items, or broaden cloud permissions during collection.

Independently of discovery and its lookback, follow the playbook's reconciliation step for previous
items: recheck linked Teams threads, PRs, and ADO work items, including done actions that may reopen.
Use configured identity and aliases for Teams replies; distinguish a fulfilled request from an
acknowledgement or partial answer, a merge from unmerged closure, and a process-aware terminal
work-item outcome from cancellation or partial work. Retain the prior status when evidence is
unavailable or ambiguous, and report the gap rather than inferring completion.

When resuming, reuse completed evidence only if project, time window, query, and source freshness still match. Do not label yesterday's output as a successful current query.

## Build and validate before publication

Use the current plugin schema and real source links. Preserve IDs and source lineage for the same underlying items, retain done actions for future reopening checks, and leave user's manual priority/order/pin/snooze/done overrides untouched. Cite each status transition in a dated change with its `itemId` and supporting sources. Distinguish observed resolution from source unavailability.

Write a candidate to a separate staging file, then run from this skill's directory:

```powershell
python scripts\artifacts.py "$candidatePath" --previous "$previousPath"
if ($LASTEXITCODE -ne 0) { throw "Artifact merge failed; do not publish" }
python scripts\validate_snapshot.py "$candidatePath" --project "$projectId" --previous "$previousPath"
```

Omit `--previous` from both commands on a true first run. The merge must succeed before validation; it retains resources from the previous snapshot, including a same-day snapshot. Never publish on merge failure. Validator exit `0` means structural checks passed, including any reported warnings; `1` means invalid/inconsistent candidate; `2` means unreadable input. Inspect every warning. The helpers do not verify source truth, URL reachability, equivalent-item identity, or schema changes in a newer plugin.

Check the current playbook/schema against the helper before use. For a changed schema, stop incompatible publication and update the validator only when requested; do not force the data into an obsolete shape.

Publish only a valid candidate using a same-filesystem atomic replace or the plugin's supported transactional writer. Preserve the last good snapshot on failure. Stage and validate digest references too; report incomplete multi-file publication rather than claiming a transaction that did not occur.

## Report and preserve state

Include project counts, material changes, source coverage gaps in `healthReason`, and actual snapshot/digest locations using the playbook's concise output. Do not add unsupported schema fields for coverage. Retain source-derived priority in snapshots rather than copying user overrides into generated data.

Verify the published file parses and user state remains unchanged. Do not open/reload Canvas merely to refresh data, create automations, or overwrite unavailable-source findings with success-shaped empty results.
