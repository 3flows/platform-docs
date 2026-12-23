# `identities` and `idps`

Workload identity lets platform processes prove who they are when they call each other. The caller **signs** a short-lived token with an identity provider from `identities`. The callee **verifies** it with an identity provider from `idps`.

## Caller

```yaml
runtime:
  identity:
    provider: workloads                       # an entry in identities
    workload: platform://workloads/appointments

identities:
  - name: workloads
    type: signed-jwt
    parameters:
      issuer: platform://identity/appointment-reminders
      secret:
        $vault: { path: workload-identity, key: signingKey }
      ttlSeconds: 300
```

### `identities[]`

| Field | Default | Description |
|---|---|---|
| `name` | `DEFAULT` | Referred to by `runtime.identity.provider` |
| `type` | `signed-jwt` | `signed-jwt`: tokens signed with `secret` (HS256) or `privateKey`. `static-token`: a fixed token |
| `parameters.issuer` | | `iss` of the tokens |
| `parameters.secret` | | Shared signing key (HS256). Use a `$vault` reference |
| `parameters.privateKey` | | Instead of `secret`: a private key (PEM). ML-DSA-44/65/87 (post-quantum), Ed25519, P-256 or RSA; the algorithm follows the key. Verifiers need only its public half |
| `parameters.ttlSeconds` | `300` | Token lifetime |

### `runtime.identity`

| Field | Default | Description |
|---|---|---|
| `provider` | | The `identities` entry that signs |
| `workload` | | The workload's identity, the token's subject |
| `propagation.serviceCalls` | `workload` | `none` turns signing off |
| `propagation.userDelegation` | `none` | User tokens are never forwarded. Delegation isn't supported yet |

A service can override the workload with `services[].identity.workload`.

A token is requested when the callee requires one: through `remotes[].identity.audience`, or, with discovery, from the callee's registration.

## Callee

```yaml
services:
  - name: NotificationsService
    identity:
      audience: platform://services/notifications   # published to the registry

https:
  - name: api
    port: 3001
    services:
      - name: NotificationsService
        auths:
          - idp: workloads
            identifies: service
            audience:
              - platform://services/notifications

idps:
  - name: workloads
    provider: platform-jwt
    parameters:
      issuer: platform://identity/appointment-reminders
      secret:
        $vault: { path: workload-identity, key: signingKey }
```

### `idps[]` with `provider: platform-jwt`

| Field | Description |
|---|---|
| `name` | Referred to by `auths[].idp` |
| `parameters.issuer` | Expected `iss` |
| `parameters.secret` | Verification key, the same as the signing key |
| `parameters.publicKey` | Instead of `secret`: the public key (PEM) of the signer's `privateKey`, or several one after another |

Other `idps` providers (`openid`, `entra`, `keycloak`, `auth0`, `okta`, …) verify user tokens the same way.

### `idps[]` with `provider: openid`

| Parameter | Description |
|---|---|
| `configurationUrl` | The provider's OpenID configuration (`https://auth.example/realms/app/.well-known/openid-configuration`): its issuer and keys |
| `issuers: catalog` | Instead: every issuer the [tenant catalog](./tenants.md#identity-providers-per-tenant) names, each discovered at `<issuer>/.well-known/openid-configuration` when its first token comes (HTTPS; loopback aside), its keys cached. An issuer no tenant is bound to is refused |

### `https[].services[].auths[]`

| Field | Description |
|---|---|
| `idp` | The `idps` entry |
| `identifies` | `service` for workloads, `user` for people. `api` is rejected because API-token principals are not implemented yet |
| `audience` | Accepted audiences |

Requests without a valid token get `401`. Built-in endpoints such as `/health` stay open. In handlers, `trigger.context.identity.workload` and `trigger.context.identity.subject` describe the caller.

### With `remotes`

```yaml
remotes:
  - name: NotificationsService
    url: http://notifications:3001/.jsonrpc
    identity:
      audience: platform://services/notifications
```

:::tip Post-quantum
With an ML-DSA `privateKey` and `crypto.signatures`, workload tokens are signed post-quantum. See [`crypto`](./crypto.md#signatures-signatures).
:::

:::caution
With `signed-jwt` and `secret`, the key is shared between signers and verifiers: anything that can read it can sign as any workload. Keep it in a vault, readable only by the processes that need it.
:::

See the tutorial chapter [Workload identity](../tutorial/workload-identity.md) for a runnable example.
