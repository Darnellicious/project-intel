# Development, packaging, and releases

[Documentation index](README.md) | [Architecture](ARCHITECTURE.md)

## Local setup

Use Node.js 22.18 or later, npm, and Python 3. The repository's `.npmrc` selects the
public npm registry. The lockfile pins dependency versions and integrity hashes;
company package feeds and credentials are not required by its URLs.
The release workflow regression tests also require Git and Bash on `PATH`.
On Windows, install Git for Windows and add its `bin` directory (normally
`C:\Program Files\Git\bin`) to `PATH` before running `npm test`.
Once the source app is running, **Settings > Package registry (optional)** can
configure an Azure Artifacts feed with a public npm upstream instead. See the
[package registry guide](USER-GUIDE.md#configure-a-package-registry-source-checkout-only)
for scope, authentication, and lockfile behavior. The public registry remains the
repository default; private feed configuration is opt-in and local.

```powershell
npm ci
npm run typecheck
npm run lint
npm test
$env:PROJECT_INTEL_NPM_PROVIDER_ROOT = 'C:\Tools\node_modules\@microsoft\artifacts-npm-credprovider'
$env:PROJECT_INTEL_NPM_PROVIDER_PLATFORM = 'win32-x64'
npm run package
node scripts\verify-package.mjs
```

The provider build input is an approved installed
`@microsoft/artifacts-npm-credprovider@1.2.1`, with
the selected native package at **2.0.5** resolvable from its installation:
`@microsoft/artifacts-credprovider-win-x64`, `@microsoft/artifacts-credprovider-linux-x64`,
or `@microsoft/artifacts-credprovider-linux-arm64`.
Use the directory containing the npm provider's `package.json`, not its `.cmd` shim.
`PROJECT_INTEL_NPM_PROVIDER_PLATFORM` selects `win32-x64`, `linux-x64`, or
`linux-arm64` (default: the build host's Node.js platform/architecture).
Cross-packaging is supported when the explicit input contains the selected native
dependency; packaging does not execute it. Linux requires glibc, not musl/Alpine.
The package includes the npm CLI and the complete self-contained target binary
payload, preserving licenses/notices and recording every file's SHA-256. It omits
the legacy wrapper/downloader, caches, credentials, and unrelated dependencies.
Source builds must supply this explicit input; there is no
automatic provider download or machine-wide fallback. Each bundle contains only one
native runtime; shell/Node and PowerShell setup helpers reject mismatched platforms.
Linux executable permissions are set during packaging and preserved in release tarballs.
The canvas/skills otherwise retain their existing platform limitations.

Release CI explicitly stages the pinned npm/native packages from Microsoft's public
[Azure Artifacts feed](https://pkgs.dev.azure.com/artifacts-public/23934c1b-a3b5-4b70-9dd3-d1bef4cc72a0/_packaging/AzureArtifacts/npm/registry/),
then builds all three targets; publication requires all six matching archives/checksums.
CI uses an isolated runner-temp prefix, disables install scripts and optional dependencies,
and explicitly selects the native package. Release cross-packaging uses npm's `--force`
only to stage foreign-platform binaries, never to execute them or relax TLS.
The installed plugin still never downloads providers or starts sign-in automatically.
For a single local bundle, run the archive command normally and use
`verify --platform linux-x64` (or the matching target) to verify only that archive.

Microsoft's normal native-host installation uses the same command on Windows/Linux:

```text
npm install --global @microsoft/artifacts-npm-credprovider --registry https://pkgs.dev.azure.com/artifacts-public/23934c1b-a3b5-4b70-9dd3-d1bef4cc72a0/_packaging/AzureArtifacts/npm/registry/
```

For reproducible plugin builds, pin version `1.2.1` and its target native package at
`2.0.5` rather than using an unpinned global install. Existing approved installations
remain supported through `PROJECT_INTEL_NPM_PROVIDER_ROOT`.

If a public registry request fails, diagnose connectivity, proxy policy, and TLS
trust. Do not disable certificate verification or reintroduce a private registry
reference as an undocumented workaround. An offline cache can support local checks,
but does not prove a fresh public-registry install works.

## Command reference

| Command | Purpose |
| --- | --- |
| `npm run dev` | Watch Vite client builds; no HTTP dev server |
| `npm start` | Start standalone source-mode server and CLI adapter |
| `npm run build:client` | Build SPA and Vite manifest into `dist` |
| `npm run build:server` | Bundle extension into `extension.mjs`, leaving host SDK external |
| `npm run build` | Build both parts |
| `npm run typecheck` | TypeScript checks for application and Vite/Vitest configuration |
| `npm run lint` | ESLint with zero tolerated warnings |
| `npm run test:unit` | Vitest suites in isolated Node fork workers |
| `npm run test:watch` | Watch the Vitest suites |
| `npm run test:python` | Snapshot/artifact and release helper suites |
| `npm test` | Both test groups |
| `npm run package` | Build and atomically stage the validated plugin directory |
| `npm run validate:package` | Validate the generated plugin directory without rebuilding |

Run a focused unit file when appropriate:

```powershell
npm run test:unit -- tests\packaging.test.ts
```

The Vitest configuration also reruns tests for source/resources read outside Vite's
normal import graph, including Python helpers, skills, plugin metadata, and the README.
Python tests remain separate; watch mode does not imply they ran.

## Editing conventions

`.editorconfig` defines UTF-8, LF, final newlines, two-space indentation, and four
spaces for Python. Markdown trailing spaces are preserved.
Root `.gitattributes` normalizes text and marks media/archives binary.
The plugin override disables text/filter/keyword transformations to preserve bytes.

ESLint checks JavaScript/TypeScript recommendations, unused variables, React Hook
rules/dependencies, and forbidden client-to-server value imports. Generated bundles,
dependencies, package output, coverage, and the generated route tree are excluded.
Use type-only shared contracts where appropriate; keep browser values out of server
implementation modules and vice versa.

Do not hand-edit `src/routeTree.gen.ts`. Vite's TanStack router plugin generates it
before the React transform. Keep `build.manifest: true`: package validation relies
on the manifest to verify imported and dynamic client chunks.

## Change checklist

| Change | Related contracts to inspect |
| --- | --- |
| UI route | File-based route, API hook, navigation, generated route tree |
| HTTP endpoint | Common Host/Origin checks, route validation, errors, local API docs |
| Snapshot field | Shared types, tolerant reader, strict validator, merge helper, playbook, tests |
| Item identity/status | Previous-snapshot retention, cited transitions, local triage keys |
| Ordering | Shared order helper, item/backlog families, filtered moves, pins |
| Authentication | Actual host/client implementation and public provider configuration; no parallel credential cache |
| Packaged resource | Explicit inventory, package validator, release archive rules, tests |
| Version | Package manifest, lockfile root versions, plugin manifest |

Keep tests focused on introduced or fixed behavior. Use temporary data directories
and synthetic evidence; automated checks must not depend on live mailbox/project access.

## Distribution layout

Source manifests and `plugin/.github/plugin/marketplace.json` live under `plugin`,
while skills, app source, shared code, and tooling remain at the repository root.
Compiled resources are not checked into the source branch. Packaging maps only approved
resources to:

```text
.output/project-intel/
  .claude-plugin/plugin.json
  agency.json
  .mcp.json
  README.md
  LICENSE
  skills/...
  extensions/project-intel/
    extension.mjs
    dist/index.html
    dist/.vite/manifest.json
    dist/assets/...
    REFRESH.md
```

[`package-plugin.mjs`](../scripts/package-plugin.mjs) validates the explicit resource
inventory, nonempty files, conventional manifest locations, expected MCP settings,
host SDK import, and hashed asset/manifest relationships. Symlinks and unexpected
client assets are rejected. A failed stage leaves the previous package in place.

## Marketplace branch publication

The **Publish marketplace plugin** workflow (`plugin.yml`) runs after a successful
stable release, or manually on the default branch to retry publication. It downloads
the latest stable release archive and checksum, checks the checksum and archive
inventory/path/metadata contracts using the existing release verifier, and publishes
the verified files to the dedicated `plugin` branch without rebuilding them.
It adds the source catalog at `.github/plugin/marketplace.json` with `source: "."`
and byte-preserving `.gitattributes`. RC releases do not update this branch.
The existing marketplace branch uses the Windows x64 archive; Linux users should
install the matching platform-specific release archive instead.

The distribution branch contains no application sources, tests, or dependencies.
Updates are normal fast-forward commits, identical payloads are no-ops, obsolete files
are removed, and concurrent branch changes cause push failure rather than a force push.
Publishing does not modify `main`, installed copies, or release assets.

```powershell
gh workflow run plugin.yml --repo Darnellicious/project-intel --ref main
```

The workflow and a stable release must exist remotely before this command works.
Users register `Darnellicious/project-intel#plugin` as the marketplace. The metadata-only
`plugin` directory on the source branch is not itself installable.

The distributed WorkIQ `oauthClientId` must remain blank, and the expected ADO header
is currently `"false"`. A configured developer client ID or secret-bearing MCP setting
must not enter a release.

The documentation in this directory is maintained in the repository, not copied into
the plugin. Root README links to it through repository URLs so installed copies do
not acquire broken local `docs` links.

To check an extracted plugin:

```powershell
node scripts\package-plugin.mjs --validate 'C:\Plugins\project-intel'
```

The separate [`verify-package.mjs`](../scripts/verify-package.mjs) gate checks the
generated directory's top-level layout and required runtime/resources. These checks
do not establish secret-free generated code, live service access, or host compatibility.

## Continuous integration

Pull-request CI targets `main` for opened, synchronized, and reopened PRs.
It uses Ubuntu, Node.js 22.x, Python 3.13, read-only repository permissions, and a
15-minute job timeout. Superseded PR runs are canceled.

The job installs locked dependencies, type-checks, lints, runs Vitest/Python suites,
builds/packages, and verifies the distributable. Maintainers can require its
**Validate** check through repository protection; the workflow does not configure
branch protection itself.

## Versioning and release triggers

Every push to `main` is released automatically, and nobody bumps a version by hand for a
patch. `package.json` sets the release line: when its version has no published release
yet, that exact version is released; otherwise the workflow takes the next patch after
the highest tag on that line and writes it into the version files inside the CI checkout
only. Nothing is committed back to `main`. A commit that doesn't contain the latest
published stable release, on any line, is never released, so reruns of older runs can't
ship older code.

To start a new minor or major line, align these values:

- `package.json` -> `version`.
- `package-lock.json` -> top-level `version` and `packages[""].version`.
- `plugin/.claude-plugin/plugin.json` -> `version`.

Preserve the existing public plugin identity in `plugin/agency.json`.
Supported release tags are exactly `vX.Y.Z` or `vX.Y.Z-rc.N` without leading zeroes.
RC versions are published as prereleases.

| Trigger | Release eligibility |
| --- | --- |
| Push to `main` | `package.json` version if unreleased, otherwise the next patch on its line |
| Daily schedule, 22:00 UTC | Same as a push, for the latest `main`; retries a failed release |
| Manual workflow on default branch | Same as a push, for the latest `main` |
| Pushed `v*` tag | Explicit tagged version, subject to strict metadata and ancestry validation |
| PR event | Never publishes |

An existing complete release is verified and skipped by normal version planning.
The immutable `v0.2.0` release retains its original archive/checksum pair and
pre-provider inventory for planning and marketplace publication. New publication
still requires all three platform bundles; this exception does not replace assets.
Matching incomplete drafts or tags left before publication can be retried using their
tagged commit only if it includes platform-bundle packaging. Unfinished pre-migration
tags require a new version from current source, not a legacy two-asset publication.
Retrying failed release jobs retains successful platforms' artifacts within that run.
Conflicting metadata or published assets fail rather than being replaced.
Explicit tag events require the remote tag to still exist and resolve to the checked-out
event commit; only automatic/manual version planning can select an existing tagged commit.

To retry the release of the latest `main` right away:

```powershell
gh workflow run release.yml --repo Darnellicious/project-intel --ref main
```

The workflow definition must first be present on the target branch. A local edit
does not change the hosted workflow or publish a release.

## Release pipeline and invariants

1. **Check:** validate metadata, determine the version/tag and exact commit, and
   distinguish a missing tag from a failed lookup.
2. **Build:** check out that commit, validate default-branch ancestry, install,
   type-check, lint, test, build, and package.
3. **Archive:** create a deterministic tar/gzip payload and checksum, then inspect
   the archive's inventory and source metadata.
4. **Transfer:** upload the verified outputs as a workflow artifact with seven-day
   retention; publication downloads that successful build's artifact ID.
5. **Publish:** revalidate commit ancestry, create an absent tag without moving an
   existing one, create/resume a draft release, verify uploaded asset bytes, then
   make the draft public.

Only the publication job receives `contents: write`. It does not install dependencies
or rebuild. Release runs are serialized without canceling the active publication.
The archive has one `project-intel` root and includes hidden manifest/MCP files.

For a local archive check after packaging:

```powershell
python scripts\release-plugin.py archive --tag v0.1.0
python scripts\release-plugin.py verify --tag v0.1.0
```

Replace the example tag with the version in the checkout. This creates local files
under `.output/releases`; it does not publish anything.

## Failure handling and live acceptance

An upload/verification failure leaves a draft unpublished. A retry can add missing
assets only when existing identity, status, and bytes match. It never uses an overwrite
option. A matching published release is left unchanged; an incomplete or conflicting
published release is an error.

Do not move published tags or replace binaries. Publish a new version for corrections.
If a failed unpublished draft has conflicting assets, inspect it and the failed run
before explicitly deleting that draft. After workflow artifact expiry, rerun the build
instead of assuming the previous artifact remains available.

After publication, inspect Actions, download the matching platform archive and checksum, and
load the extracted plugin in the intended host. Local tests do not exercise actual
GitHub publication, provider OAuth, host invocation, or real source correctness.
An RC is useful for a publication rehearsal but is not an automatic production-readiness
certificate.

## Documentation maintenance

Update the relevant guide with behavior changes, not just the root README.
Keep examples synthetic, use reserved example URLs, avoid corporate contacts/internal
feeds/tenant identifiers, and distinguish implemented behavior from desired behavior.
Check relative links and validate complete snapshot examples with the bundled validator.
