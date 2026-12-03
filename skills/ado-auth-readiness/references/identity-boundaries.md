# Identity boundaries

| Evidence | Establishes | Does not establish |
| --- | --- | --- |
| `az account` account metadata | CLI-selected management context | MCP identity, ADO organization access, desktop broker readiness |
| ADO-audience token acquisition | The credential can acquire that resource token | The intended PR/log endpoint authorizes this operation |
| Desktop shared-client status | That client's configured/signed-in state | Another extension or execution host shares the same identity |
| Minimal target read succeeds | Target operation works through that client now | Write permissions, all organizations, or future refresh success |
| HTTP 401 | Authentication/audience/expiry investigation is needed | A need for broader Azure RBAC |
| HTTP 403 | Authorization/tenant/policy investigation is needed | Permission to grant consent or change roles |
| DNS, TLS, or connection failure | Network boundary failed | The token or application code is defective |

## Inspect the observed shared client without forking it

The audited implementation used an Azure Identity `ChainedTokenCredential` with `AzureCliCredential` and `DefaultAzureCredential` for silent developer reuse, plus `InteractiveBrowserCredential` with the native broker plugin for WAM interaction. Re-read current source: a stale README said extensions did not use CLI credentials.

Verify environment overrides and the actual package's default configuration paths. The observed configuration used `DEVSTART_ADO_CLIENT_ID`, `DEVSTART_ADO_TENANT_ID`, and `DEVSTART_ADO_CONFIG_PATH`; the default non-secret registration file was under `%LOCALAPPDATA%\devstart`. Never treat these names or paths as universal for another client.

Keep broker account records distinct from bearer tokens. Do not dump either store into diagnostics. Ensure native broker packages remain available at runtime rather than assuming a successful JavaScript bundle proves native loading.

For delegated app configuration, the observed client used `vso.code` for PR reads and `vso.work_write` for work-item operations. Verify the actual requested operation and existing consent. A diagnostic skill does not authorize app registration, redirect-URI changes, public-client-flow changes, or tenant consent.

## Report precisely

Keep "Azure CLI signed in", "ADO tool broker blocked", and "private gallery publish blocked" separate. Do not guess an Aspire exception from exit code 6 when the actual build log cannot be read.

Do not parse a raw access token just to show identity when a safe status API is available. Never reuse an authentication result from another tenant, host, audience, or stale session as current proof.
