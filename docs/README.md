# Project Intel documentation

Project Intel turns authorized project evidence into a local, prioritized view of
actions, risks, decisions, questions, milestones, updates, and proposed backlog work.
It combines agent-driven collection with deterministic ranking and durable user triage.

## Documentation map

| Guide | Audience | Contents |
| --- | --- | --- |
| [Installation and setup](INSTALL.md) | Users and evaluators | Runtime choices, prerequisites, package verification, authentication, upgrades, troubleshooting |
| [Product guide](USER-GUIDE.md) | Daily users | Project setup, refresh, Focus, project details, notes, triage, backlog drafts, recovery |
| [Architecture](ARCHITECTURE.md) | Engineers | Components, execution modes, data flow, refresh lifecycle, ranking, trust boundaries |
| [Data reference](DATA.md) | Engineers and operators | Files, configuration, snapshots, citations, resources, state, validation, backup |
| [API reference](API.md) | Local integration developers | HTTP contracts, request safeguards, responses, errors, canvas actions |
| [Development and releases](DEVELOPMENT.md) | Contributors and maintainers | Build, lint, tests, packaging, versioning, publication, safe changes |

For a first evaluation, follow [Installation and setup](INSTALL.md), configure one
synthetic or explicitly authorized project, then use the [Product guide](USER-GUIDE.md).
For implementation work, start with [Architecture](ARCHITECTURE.md) and consult the
[Data reference](DATA.md) before changing any persisted shape.

## Capabilities and boundaries

| Capability | Current behavior |
| --- | --- |
| Collection | An authorized agent reads available M365/ADO sources using the supplied playbook |
| Dashboard | React UI in a compatible Copilot canvas or a standalone local browser |
| Prioritization | Source-derived P0/P1/P2 plus deterministic urgency and local overrides |
| Project resources | Referenced links and discovery lineage, not downloaded document copies |
| Notes | User-written Markdown stored separately from generated snapshots |
| Follow-ups and backlog | Drafts for human review; no automatic sending or work-item creation |
| Storage | Local files in a configurable data directory; no bundled project dataset |
| Deployment | Local execution; not a hosted, multi-user service |

Refresh collection must remain read-only against external systems. The shipped ADO
definition currently disables read-only tool filtering; that exposes capabilities,
not authorization to use them during refresh. WorkIQ's OAuth client ID is intentionally
blank and requires supported host-side setup.

## Evidence and compatibility

The code and configuration in the selected Git revision are the implementation reference.
These guides describe that revision, not every historical release or every host:

- The canvas requires a compatible experimental extension host and its SDK.
- Claude Code support is limited to companion skills; it does not render this canvas.
- Local Windows plugin-loading checks are recorded in the root [README](../README.md).
- Live provider access, tenant consent, cross-platform behavior, and a cross-version
  upgrade require separate checks in the intended environment.
- Passing local tests or validating JSON is not proof that collected claims are true.

When diagnosing an older installation, select its release tag in the repository before
reading implementation-specific documentation. These detailed guides are repository
documentation; the plugin archive includes the root README and refresh playbook, not
the entire `docs` directory.
