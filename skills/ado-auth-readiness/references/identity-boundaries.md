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

## Inspect the selected client without forking it

Inspect the client's current implementation and supported authentication documentation.
An Azure Identity client may use developer credentials, an interactive browser, or a
native broker. Do not assume a particular credential chain or infer one client's
identity from another client's successful sign-in.

Verify environment overrides and non-secret registration settings using the selected
client's documented configuration names and locations. Never substitute another
client's application ID, tenant, installation path, or cache.

Keep broker account records distinct from bearer tokens. Do not dump either store into diagnostics. Ensure native broker packages remain available at runtime rather than assuming a successful JavaScript bundle proves native loading.

For delegated app configuration, verify the permissions required by the actual
operation and the existing consent. A diagnostic skill does not authorize app
registration, redirect-URI changes, public-client-flow changes, or tenant consent.

## Report precisely

Keep account sign-in, target authorization, tool availability, and deployment results
separate. Do not infer a build failure's cause from an exit code when its log cannot
be read.

Do not parse a raw access token just to show identity when a safe status API is available. Never reuse an authentication result from another tenant, host, audience, or stale session as current proof.
