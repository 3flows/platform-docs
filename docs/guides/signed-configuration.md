---
title: Distributing configuration from a control plane
sidebar_label: Signed configuration
---

# Distributing configuration from a control plane

A control plane decides, and the cells carry it out. This guide sets up the path between them: a model catalogue, routing tables, limits or policies, signed once and checked by every cell before use. The reference pages are [`artifacts`](../configuration/artifacts.md) and [policy bundles](../configuration/policies.md#signed-policy-bundles). What this protects against is on [Security model](../concepts/security-model.md#signed-configuration).

```text
control plane                         storage                 every cell
─────────────                         ───────                 ──────────
manifest + content ─▶ sign (CI) ─▶ blob / URL ─▶ check ─▶ prepare ─▶ activate
     private key, in the control plane            public keys, in the cell's vault
```

## 1. Keys

```sh
openssl genpkey -algorithm ML-DSA-65 -out catalog.key
openssl pkey -in catalog.key -pubout -out catalog.pub
```

- The **private key** stays in the control plane: in its vault or KMS, available only to the pipeline that signs. A cell never has it.
- The **public key** goes into each cell's vault, and the source refers to it with `$vault`.
- Use one key per kind of artifact, or per control plane. A tenant's own artifacts (house rules) use a key of their own (see step 7).

## 2. The consumer: what the content is

The service that uses the artifact defines its schema, and how a new artifact becomes active:

```ts
const Catalog = t.object({ models: t.array(t.object({ alias: t.string(), provider: t.string(), region: t.string() })) });

class GatewayService extends Service {
    private catalog = new Map<string, Model>();

    async setup() {
        await this.artifacts('model-catalog')
            .content(Catalog)                                    // checked after the signature
            .prepare((catalog) => new Map(catalog.models.map((model) => [model.alias, model])))
            .activate((compiled) => (this.catalog = compiled))   // a swap of one reference
            .consume();
    }
}
```

- `prepare` does everything that can fail: parsing, compiling, cross-checks. If it throws, the artifact is rejected and the active one stays.
- `activate` only swaps a reference, so a request sees either the old catalogue or the new one, never half of each.
- Until a valid artifact is there, the service **isn't ready**. A load balancer sends it nothing.

## 3. The cell: where it comes from

```yaml
instance:
  labels: { tenant: acme, cell: eu-prod-1 }

kvs:
  - name: shared
    type: redis
    parameters: { url: { $vault: { path: redis, key: url } } }

artifacts:
  - name: model-catalog
    type: model-catalog
    source: { blob: DEFAULT, container: artifacts, path: model-catalog.jws }
    keys: { $vault: { path: artifacts, key: catalogPublicKeys } }
    refresh: 60s
    remember: { kv: shared }
```

- **`type`** binds the source to one kind: a policy bundle or a token signed with the same key isn't taken as a catalogue.
- **`remember`** keeps the highest version activated in a KV that all instances share. Without it, a restarted instance knows no version and takes whatever the storage serves, which could be an old one.
- **`scope`** defaults to the instance's `tenant` and `cell` labels. An artifact scoped to another cell is refused.

## 4. Sign, in CI

```yaml
# model-catalog.yml, in the control plane's repository
type: model-catalog
id: model-catalog
version: 14
validUntil: 2027-01-31T00:00:00Z
graceUntil: 2027-02-07T00:00:00Z
scope: { cell: eu-prod-1 }
contentFile: ./catalog.json
```

```sh
npx platform-artifact sign --key catalog.key --manifest model-catalog.yml --version "$BUILD_NUMBER" --out model-catalog.jws
npx platform-artifact verify --type model-catalog --keys catalog.pub model-catalog.jws   # what a cell will check
```

- **Versions only go up.** A build number or a timestamp works well. A cell refuses anything not above its active version.
- **`validUntil`** forces regular re-signing. A control plane that stops working shows up as artifacts running out (with a warning during `graceUntil`), instead of cells running stale configuration forever. Pick an interval you can always re-sign within, such as weeks.
- **Validate the content in CI too.** The cell's `prepare` rejects bad content, but CI is the cheaper place to find it.

For policies, `platform-policy-bundle build` does the same and compiles every policy before it signs. See [Building one](../configuration/policies.md#building-one).

## 5. Publish

Upload the JWS to the source's location: the blob container, or the address behind `url`. Cells pick it up at their next `refresh`. To skip the wait, a service can take one directly with the same checks:

```ts
await this.artifacts('model-catalog').push(jws);
```

## 6. Watch it

| Look at | For |
|---|---|
| `inspect().artifacts[].active` | The version, hash and key ID each cell runs |
| `inspect().artifacts[].lastAttempt` | Why the last one was rejected (`ARTIFACT_DOWNGRADE`, `ARTIFACT_SCOPE`, …) |
| `platform_artifact_validity_seconds` | Alert well before it runs out |
| `platform_artifact_activations_total{outcome="rejected"}` | Alert on any |

All cells on the same hash means the rollout is complete.

## Rolling back

An older artifact is never taken again, not even one that was signed correctly. Otherwise, anyone with write access to the storage could bring back a version with a known flaw. To roll back, **sign the old content as a new version**:

```sh
git checkout v13 -- catalog.json
npx platform-artifact sign --key catalog.key --manifest model-catalog.yml --version "$BUILD_NUMBER" --out model-catalog.jws
```

## Rotating a key

1. Add the new public key next to the old one in the cells' vault (several PEM keys in one value), then reload the cells. `$vault` values are read when the configuration loads.
2. Sign with the new key. Its key ID (`kid`) is in the header, and cells try that key first.
3. Once every active artifact is signed with the new key, remove the old one and reload again.

## 7. A tenant's own rules

A tenant can tighten what the platform allows, but never loosen it. Give their artifacts or policy bundles a **source of their own** with **their own key**, and require their scope:

```yaml
policyBundles:
  - name: house-rules
    source: { url: https://admin.acme.example/policies/house-rules.jws }
    keys: { $vault: { path: tenants/acme, key: houseRulesPublicKey } }
    requireScope: [tenant, cell]
    refresh: 60s
```

`requireScope` means a bundle from this source must name this tenant and cell, so a tenant's key is worth nothing in another tenant's cell. Listed beside the platform's own policies, the house rules can deny, constrain and oblige, never permit more: several policies permit only if all of them permit.
