---
name: ado-auth-readiness
description: Diagnose Azure DevOps authentication readiness across Azure CLI, MCP tools, and desktop clients using read-only evidence. Use when CLI login works but PR/build-log access fails, developer credentials or Windows WAM require attention, or tenant/audience/permission errors interrupt reviews and Project Intel. Reuse existing identity implementations without PAT or secret fallbacks.
---

# ADO authentication readiness

## Composition

Use the failing client's available, authorized read-only account/status and ADO tools.
Discover actual tool schemas before use. The external `az` and `ado` skills are optional
helpers, not installation prerequisites. Only select a CLI token path if a supported
helper can keep token acquisition/output internal; never print tokens in chat, logs,
diagnostics, or shell history. If the failing client's tools or safe credential helper
are unavailable, report that boundary as blocked, with the missing capability, rather
than guessing a token command or claiming authentication succeeded.

When the failing client uses a shared authentication package, inspect its current
source/configuration contract if available. Desktop client source code and optional
plugin-management tools are not required for standard Copilot MCP diagnosis.
Do not hardcode another user's installation path or assume a README describes the
latest credential chain.

## Identify the failing boundary

Read [Identity boundaries](references/identity-boundaries.md). Capture the exact operation, organization/project/repository, execution host/process, error class/status, account/tenant evidence, and timestamp. Redact authorization headers, cookies, secrets, and raw token-bearing responses.

Distinguish Azure management, ADO resource access, private Bicep registry, and Graph/M365 access. A successful Azure CLI login does not establish the identity used by an MCP broker or a desktop extension.

## Probe read-only

1. Inspect supported tool health/status and non-secret configuration identifiers. Do not read credential stores or browser storage.
2. Verify the selected account and intended tenant using account/status APIs; check the target organization's access independently.
3. Confirm the requested resource audience. For ADO, use resource `499b84ac-1321-427f-aa17-267ca6975798` and scope `499b84ac-1321-427f-aa17-267ca6975798/.default` where supported.
4. Use one minimal read-only request against the intended target through the failing client, not merely a different working client. Record status and sanitized error.
5. Compare DNS/TLS/network, token acquisition, audience/tenant, organization membership, delegated permission, and operation authorization as separate checks.

Avoid repeated broad retries. Retry once only when evidence suggests a transient condition; otherwise identify the exact intervention or blocked layer.

## Reuse the existing implementation

For the selected client, inspect its documented credential chain and any broker fallback, configured registration identifiers, silent acquisition behavior, interaction-required handling, and native dependency packaging. Do not create a second cache or replace durable identity with an expiring PAT.

If code changes are requested, use the existing package and its tests for developer credential reuse, broker-required handling, failure propagation, and restart behavior. Verify the actual extension uses the package. Do not modify authentication code during a diagnosis-only request.

## Remediate only with authorization

Report reauthentication, account selection, consent, application registration, or permissions as explicit next boundaries. Do not launch interactive sign-in on another person's behalf without the required approval, bypass MFA/Conditional Access, create secrets, broaden roles, or delete a cache to make a probe pass.

Return `client | target | identity path | passed/failed/blocked/not run | sanitized evidence | required intervention`. Claim readiness only for the tested client, account, tenant, operation, and time.

## Azure Artifacts npm setup (explicit opt-in)

For private npm feeds, the bundled
`scripts\Setup-AzureArtifactsNpm.ps1` uses Microsoft's MIT-licensed
`@microsoft/artifacts-npm-credprovider` **1.2.1**, bundled in
`providers\azure-artifacts` with its self-contained platform-specific native provider
**2.0.5**, licenses, third-party notices, and a SHA-256 file inventory.
Separate bundles support Windows x64 and **glibc Linux x64/ARM64**. Use the bundle
matching the Node.js architecture. The bundled `artifacts-npm-credprovider.cmd`
(Windows) or `artifacts-npm-credprovider` (Linux) is the new npm provider, not the legacy
`vsts-npm-auth`. A separate .NET runtime or global provider installation is not needed.
The plugin never invokes it on load, during refresh, or when saving a registry.

Only run setup when the user explicitly authorizes signing in. The helper validates
the bundled inventory before invocation and never downloads a provider, invokes an
installer, or falls back to a global installation. Missing or modified provider files
are a packaging/reinstallation boundary, not permission to change registry or TLS policy.

From the installed plugin root (or repository root):

```powershell
powershell -NoProfile -File .\skills\ado-auth-readiness\scripts\Setup-AzureArtifactsNpm.ps1 -ProjectRoot 'C:\Source\project-intel' -CheckOnly
powershell -NoProfile -File .\skills\ado-auth-readiness\scripts\Setup-AzureArtifactsNpm.ps1 -ProjectRoot 'C:\Source\project-intel'
```

On Linux, use the bundled Node helper instead of PowerShell:

```bash
node skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs --project-root "$HOME/source/project-intel" --check-only
node skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs --project-root "$HOME/source/project-intel"
```

Linux requires the distro's .NET native dependencies (including ICU/OpenSSL), MSAL
libraries, and a working Secret Service keyring. Follow Microsoft's
[Linux prerequisites](https://learn.microsoft.com/entra/msal/dotnet/acquiring-tokens/desktop-mobile/linux-dotnet-sdk)
or [WSL setup](https://learn.microsoft.com/entra/msal/dotnet/acquiring-tokens/desktop-mobile/linux-dotnet-sdk-wsl).
Without appropriate libraries/keyring configuration, token caches may be **unencrypted**
and browser/broker sign-in may fail. Setup warns about this; it does not install OS
packages, configure a keyring, or guarantee encrypted provider caches.
Alpine/musl is **not supported by these native bundles**: Microsoft's alternative
is the portable `@microsoft/artifacts-credprovider` with .NET 8, managed separately
under organization-approved authentication instructions.

The source checkout must already select an Azure Artifacts npm registry in `.npmrc`.
`-CheckOnly` (Linux: `--check-only`) reports provider presence/integrity and platform support without downloads,
sign-in, or credential reads; it does not establish authentication. Running without
`-CheckOnly` can launch interactive sign-in. From source, run `npm run package` with the
explicit provider build input first; the script then uses `.output\project-intel`.
The script passes only the selected feed in a temporary config using the provider's
`--config-file` option. It selects the bundled native package through Microsoft's
`ARTIFACTS_NPM_CREDENTIAL_PROVIDER_PACKAGE_OVERRIDE` setting, restoring the environment
after invocation. Tokens go to the npm user configuration resolved by `npm config get userconfig`,
which must be outside the source checkout, plugin, and provider installation.
Never read or print that credential file, copy it into a package, or accept tokens in chat.
Helper success is not a verified package restore; verify separately with the user's intended npm operation.
For other platforms or a mismatched bundle, report the limitation and use the feed's supported
organization-approved authentication instructions.
