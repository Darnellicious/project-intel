# Project Intel

Project Intel is a GitHub Copilot canvas for gathering project activity and prioritizing actions, risks, decisions, and backlog candidates. This repository contains the canvas source and its refresh and authentication-readiness companion skills. Plugin packaging is not yet configured.

## Build

Install Node.js 22.18 or later and npm, then run from the repository root:

```powershell
npm ci --prefix .\extensions\project-intel
npm run build --prefix .\extensions\project-intel
```

The build produces `extensions\project-intel\extension.mjs` and `extensions\project-intel\dist`; both are generated locally and excluded from Git. Type-check and run the existing tests with:

```powershell
npm run typecheck --prefix .\extensions\project-intel
npm test --prefix .\extensions\project-intel
```

The canvas requires a Copilot host that supports extensions and canvases. Refreshes also require access to WorkIQ and, when needed, read-only Azure DevOps tools. Those integrations and the general-purpose `workiq`, `ado`, and `az` skills are external prerequisites; they are not bundled here.

## Data

By default, the canvas keeps configuration, snapshots, digests, and triage state under `Documents\CopilotAutomations\project-intel` in the user's home directory. Set `PROJECT_INTEL_DATA` to use another directory. Existing data is not included in this repository.

New configurations start without a name or projects; add them in the canvas settings. If a legacy `projects.json` exists in the data directory, its projects are imported on first initialization without modifying that file.
