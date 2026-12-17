# `artifacts`

The `artifacts` section configures sources of **signed artifacts**: configuration a control plane signs and cells take (a model catalog, routing tables, feature flags, tenant settings). Platform checks, versions and activates; the consumer only checks its content and compiles it.

:::info Preview
`artifacts` needs `@3flows/platform` `0.9.6-next.2` or later (the `next` tag).
:::

```yaml
instance:
  labels: { tenant: acme, cell: eu-prod-1 }   # whom an artifact must be for

artifacts:
  - name: gateway-config
    type: intelligence-gateway-config         # nothing of another type is taken
    source:
      url: https://gw-control/v1/bundles/config
      token: { $vault: { path: gateway, key: controlToken } }
    keys: { $vault: { path: gateway, key: configKeys } }   # one or several PEM public keys
    refresh: 60s
    requireScope: [tenant, cell]
    minVersion: 1
    remember: { kv: shared }                  # the version floor, across restarts and instances
```

## Fields

| Field | Description |
|---|---|
| `name` | Referred to by `this.artifacts(name)` |
| `type` | The artifact type it takes (lower case, digits, dots, dashes). Bound in the JWS header (`<type>+jws`) and in what is signed |
| `source` | `{ url, token }` (fetched through Platform's HTTP client), or `{ blob, container, path }` of a `blobs` provider |
| `keys` | The trusted public keys (PEM). Several during a rotation |
| `refresh` | How often the source is read again (`60s`, `5m`). Without it, only at startup |
| `scope` | Who this instance is. Defaults to `instance.labels.tenant` and `instance.labels.cell` |
| `requireScope` | What an artifact of this source must name |
| `minVersion` | The lowest version taken |
| `remember` | `{ kv }`: where the highest version activated is kept. Use a KV the instances share; where it can't be read, nothing is activated |

## Consuming

```ts
await this.artifacts('gateway-config')
    .content(GatewayConfigSchema)                          // checked after the signature
    .prepare(async (content, artifact) => compile(content)) // throws → rejected, the active one stays
    .activate((compiled) => { snapshot = compiled; })       // a swap of a reference, never in part
    .consume();
```

| Terminator | |
|---|---|
| `consume()` | Takes the active artifact now (if there is one) and every new one |
| `active()` | The active artifact without its content: `id`, `version`, `hash`, `algorithm`, `keyId`, `validUntil`, `graceUntil`, `scope`, `validity` |
| `refresh()` | Reads the source now |
| `push(jws)` | An artifact pushed from elsewhere, with the same checks |

Several consumers of one source are all prepared before any activates: one that fails rejects the artifact for all of them. A service that consumes a source is not ready while it has no valid artifact, or after its grace.

## When an artifact is taken

- Its signature, by one of the `keys`, with an algorithm [`crypto.signatures`](./crypto.md) allows, and its type, in the header and in what is signed.
- Its version: above the active one, `minVersion` and the remembered floor. A rollback is the old content as a new version.
- Valid now, and for this instance (every key of its scope names it).
- Every consumer prepared it. Otherwise the active one stays.

After `validUntil` it's still used until `graceUntil`, with a warning; then `active().validity` is `expired` and the consumers aren't ready.

| Code | |
|---|---|
| `artifact-signature` | No trusted key signed it, or with an algorithm not allowed |
| `artifact-type` | Another type, in the header or in what is signed |
| `artifact-invalid` | Not an artifact, its content doesn't fit, or a consumer can't use it |
| `artifact-downgrade` | Not above the active version, `minVersion` or the remembered floor |
| `artifact-not-yet-valid`, `artifact-expired` | Outside its time |
| `artifact-scope` | For another tenant or cell, or it doesn't name what the source requires |
| `artifact-unreadable` | The source couldn't be read |

## Signing

```yaml
# artifact.yml
type: intelligence-gateway-config
id: gateway-config
version: 7
validUntil: 2027-01-31T00:00:00Z
graceUntil: 2027-02-07T00:00:00Z
scope: { tenant: acme, cell: eu-prod-1 }
contentFile: ./gateway.json      # or content: {…} inline
```

```sh
npx platform-artifact sign --key control.key --manifest artifact.yml --out gateway.jws
npx platform-artifact verify --type intelligence-gateway-config --keys control.pub gateway.jws
npx platform-artifact inspect gateway.jws     # header and envelope, nothing checked
```

In code: `buildArtifact(fields, privateKeyPem)`, `signArtifact`, `verifyArtifact`. Signing refuses an algorithm the signature mode doesn't allow.

## What it shows

- `Platform.inspect().artifacts`: type, consumers, the active artifact and the last attempt. Never the content.
- Events `artifact.activated`, `artifact.rejected`.
- Metrics `platform_artifact_activations_total`, `platform_artifact_active_version`, `platform_artifact_validity_seconds`.
