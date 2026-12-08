---
name: ado-auth-readiness
description: Diagnose Azure DevOps authentication readiness across Azure CLI, MCP tools, and desktop Argus/Athena clients using read-only evidence. Use when CLI login works but PR/build-log access fails, developer credentials or Windows WAM require attention, or tenant/audience/permission errors interrupt reviews and Project Intel. Reuse existing identity implementations without PAT or secret fallbacks.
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

Only when the failing client is Argus/Athena, locate its actual shared `ado-client`
package and inspect its current source/config contract if available. Those clients,
their source code, and Agency are not required for standard Copilot MCP diagnosis.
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

For the observed shared client, inspect the developer-credential chain and WAM broker fallback, configured registration identifiers, silent acquisition behavior, interaction-required handling, and native dependency packaging. Do not create a second cache or replace durable identity with an expiring PAT.

If code changes are requested, use the existing package and its tests for developer credential reuse, broker-required handling, failure propagation, and restart behavior. Verify the actual extension uses the package. Do not modify authentication code during a diagnosis-only request.

## Remediate only with authorization

Report reauthentication, account selection, consent, application registration, or permissions as explicit next boundaries. Do not launch interactive sign-in on another person's behalf without the required approval, bypass MFA/Conditional Access, create secrets, broaden roles, or delete a cache to make a probe pass.

Return `client | target | identity path | passed/failed/blocked/not run | sanitized evidence | required intervention`. Claim readiness only for the tested client, account, tenant, operation, and time.
