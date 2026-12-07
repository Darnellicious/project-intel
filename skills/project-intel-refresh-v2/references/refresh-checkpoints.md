# Refresh checkpoints

| Stage | Capture | Recovery rule |
| --- | --- | --- |
| Scope | Project ID, current config/playbook, lookback, data paths | Do not substitute another project with a similar name |
| Readiness | Collector availability and supported project shortNames | Fall back for an unsupported project instead of retrying invalid input |
| Collection | Source family, exact window/query, completion/error, freshness | Reuse only matching completed evidence; one narrower retry for failure |
| Extraction | Claim, source ID/link, date, owner, current uncertainty | Do not treat expired source references as freshly verified |
| Diff | Previous ID, linked thread/PR/work item, new evidence, status change | Recheck beyond lookback, including done actions; cite transitions by itemId; unavailable does not mean done |
| Validation | Parse/schema, source references, IDs, status and date fields | Keep last good output if the candidate is invalid |
| Publication | Staged and final paths, atomic replace result, digest status | Do not silently claim all files committed when only one changed |
| User state | Existing state file version/hash before and after | Never edit or regenerate user overrides during refresh |

## Reconcile stable identity

Match the actual action/decision/risk and its source lineage, not just title similarity. Keep a previous ID if rewording describes the same work. Avoid assigning an old ID to a different underlying task. The validator can check retention and duplicates, not semantic identity.

For a source outage or ambiguous evidence, carry forward the previous status with its original source/date and explicit unverified-current-status coverage. Do not fabricate a resolution or remove it as if the project became healthy. Recheck retained done actions for reopening; do not treat an unmerged PR closure, acknowledgement, or canceled work item as proof of fulfillment.

## Respect the plugin contract

The audited playbook wrote per-project snapshots, per-project digests, and a cross-project digest. It protected legacy `projects.json`, `queries.json`, `Search-ProjectIntel.ps1`, and `state.json`. Re-read the actual installed playbook before relying on those names.

Preserve current user pinning, ordering, and manual priorities through stable item IDs. Generated priority remains source-derived. Do not perform a schema migration or state-file rewrite as an incidental refresh repair.

Source link validation is not source truth validation. Never turn HTTP reachability or valid JSON into a claim that a decision, deadline, or owner was verified.
