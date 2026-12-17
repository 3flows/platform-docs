# `policies`

The `policies` section configures policy engines. A service asks the policies it lists (`services[].policies`) for a **decision**: an effect, and where it permits, under which constraints and obligations.

:::info Preview
Structured decisions need `@3flows/platform` `0.9.4-next.20` or later (the `next` tag). Before, a policy answered `authorized()` only.
:::

```yaml
services:
  - name: GatewayService
    policies:
      - name: ai-gateway
      - name: residency

policies:
  - name: ai-gateway
    type: rego
    path: ./policies/gateway.wasm
    entrypoint: gateway/decision
    log: true
  - name: residency
    type: rego
    path: ./policies/gateway.wasm
    entrypoint: gateway/residency
```

## Fields

| Field | Default | Description |
|---|---|---|
| `name` | `DEFAULT` | Referred to by `services[].policies[].name` and `this.policy(name)` |
| `type` | `rego` | The engine. `rego`: a Rego policy compiled to WebAssembly. `cedar`: Cedar policies, see [Cedar](#cedar) |
| `path` | | `rego`: the WebAssembly file (`opa build -t wasm -e gateway/decision gateway.rego`). `cedar`: the policies |
| `entrypoint` | | `rego`: the rule that decides. One that is not in the file fails startup |
| `schema`, `entities`, `namespace`, `types` | | `cedar` only, see [Cedar](#cedar) |
| `log` | `false` | One log line per decision: effect, code, action, the `type` of principal and resource, duration. Never the input |

## What a Rego rule answers

| The rule answers | Decision |
|---|---|
| `true` / `false` | `permit` / `deny` |
| nothing (the rule is undefined) | `not-applicable` |
| `{ "effect": "permit", "constraints": {…}, "obligations": […], "advice": […] }` | as it says |
| anything else | `indeterminate` (`policy-decision-shape-invalid`) |

```rego
package gateway

decision := {
	"effect": "permit",
	"constraints": {"requiredRegion": "eu", "maxReasoningEffort": "medium"},
	"obligations": [{"type": "redact", "classes": ["pii"]}],
} if {
	input.context.tenantId == "acme"
}
```

The input is `{ principal, action, resource, context }`; `input.user` is the principal too, for rules written before.

## Cedar

```yaml
policies:
  - name: ai-gateway
    type: cedar
    path: ./policies/gateway.cedar
    schema: ./policies/gateway.cedarschema   # required
    entities: ./policies/gateway.entities.json
    namespace: Gateway                        # ai.chat is Gateway::Action::"ai.chat"
    types:                                    # Platform's type → Cedar entity type
      service: Gateway::Service
      model-alias: Gateway::ModelAlias
```

Cedar needs `@3flows/platform` `0.9.4-next.21` or later. The application adds `@cedar-policy/cedar-wasm` (`yarn add @cedar-policy/cedar-wasm`); Platform loads it only where a `cedar` policy is configured.

Cedar answers allow or deny. What a decision carries beyond that comes from the annotations of the policies that decided it, one annotation per key:

```cedar
@id("eu-chat")
@constraint_requiredRegion("eu")
@constraint_maxReasoningEffort("medium")
@constraint_allowedProviders("[\"azure-openai-eu\", \"anthropic-eu\"]")
@obligation_redact("{\"classes\": [\"pii\"]}")
@advice_preferProvider("{\"provider\": \"azure-openai-eu\"}")
permit (principal in Gateway::Tenant::"acme", action == Gateway::Action::"ai.chat", resource)
when { context.region == "eu" };

@id("reasoning-off")
@reason("reasoning is switched off for this tenant")
@code("reasoning-off")
forbid (principal, action == Gateway::Action::"ai.chat", resource)
when { context has effort && context.effort == "off" };
```

| Cedar answers | Decision |
|---|---|
| allow | `permit`, with the annotations of the permits that decided; several are merged by the caller's `merge(...)` rules |
| deny, decided by a forbid | `deny`, with its `@reason` and `@code` |
| deny, nothing decided (nothing permits it) | `not-applicable` |
| an error of a policy, a request that doesn't fit the schema | `indeterminate` |

- An annotation's value is JSON where it is JSON (numbers, lists, booleans), else the string. An obligation or advice is `""` or a JSON object of its fields.
- **Only what the schema declares reaches Cedar**: of the principal (its attributes and its token's claims), the resource and the context. A claim reaches a policy only if the schema declares it.
- **Who is in which group comes from the entities file only**, never from a request.
- Startup fails for a missing or invalid schema, invalid policies, policies that don't fit the schema, and entities the schema doesn't know.
- `inspect().policies[].entrypoints` are the `@id`s of the Cedar policies.

## Signed policy bundles

Instead of files, a policy can take its content from a **signed, versioned bundle**, read from blob storage or an address and refreshed (`@3flows/platform` `0.9.4-next.22` or later):

```yaml
instance:
  labels: { tenant: acme, cell: eu-prod-1 }   # whom a bundle must be for

policyBundles:
  - name: gateway                             # the platform's: signed by the platform key
    source: { blob: DEFAULT, container: policies, path: bundles/gateway.jws }
    keys: { $vault: { path: policy-bundles, key: platformPublicKey } }
    refresh: 60s
  - name: house-rules                         # the tenant's own: its key, bound to its tenant and cell
    source: { url: https://admin.acme.example/policies/house-rules.jws, token: { $vault: { path: policy-bundles, key: token } } }
    keys: { $vault: { path: policy-bundles, key: tenantPublicKey } }
    requireScope: [tenant, cell]
    refresh: 60s

policies:
  - name: ai-gateway
    type: cedar
    bundle: gateway
  - name: house-rules
    type: rego
    bundle: house-rules

services:
  - name: GatewayService
    policies: [{ name: ai-gateway }, { name: house-rules }]   # several permit only where all permit
```

| Field of `policyBundles[]` | Description |
|---|---|
| `name` | Referred to by `policies[].bundle` |
| `source` | `{ blob, container, path }` of a `blobs` provider, or `{ url, token }` (fetched through Platform's HTTP client) |
| `keys` | The trusted public keys (PEM, one or several). Use a `$vault` reference |
| `refresh` | How often the source is read again (`60s`, `5m`). Without it, only at startup |
| `scope` | Who this instance is. Defaults to `instance.labels.tenant` and `instance.labels.cell` |
| `requireScope` | What a bundle of this source must name: a tenant's own `[tenant, cell]` |
| `minVersion` | The lowest version taken, also after a restart |
| `remember` | `{ kv: <kvs name> }` (`0.9.4-next.23` or later): where the highest version activated is kept. After a restart nothing below it is taken, nor another bundle with the same version. Use a KV the instances share (Redis); where it can't be read, nothing is activated |

### Building one

A manifest names the files; `platform-policy-bundle` compiles every policy as a cell would, then signs:

```yaml
# bundle.yml
id: gateway
version: 42
validUntil: 2027-01-31T00:00:00Z
graceUntil: 2027-02-07T00:00:00Z
scope: { tenant: acme }
policies:
  ai-gateway: { type: cedar, policies: ./gateway.cedar, schema: ./gateway.cedarschema, entities: ./entities.json, namespace: Gateway }
  residency: { type: rego, wasm: ./gateway.wasm, entrypoint: gateway/residency }
```

```sh
openssl genpkey -algorithm ML-DSA-65 -out platform.key
openssl pkey -in platform.key -pubout -out platform.pub
npx platform-policy-bundle build bundle.yml --key platform.key --out gateway.jws
```

In code: `buildPolicyBundle`, `signPolicyBundle`, `verifyPolicyBundle`. A bundle is a [signed artifact](./artifacts.md) of type `platform-policy-bundle` (JWS type `platform-policy-bundle+jws`), its policies the content, signed with the algorithm of its key as [`crypto.signatures`](./crypto.md) allows.

### When a bundle is activated

- **Whole, or not at all**: its signature, type, version, validity, scope, and every policy of it that is used compiles. Any failure leaves the active bundle in place.
- **Only a higher version.** An old bundle never comes back, not even one signed correctly. A rollback is the old content published as a new version. Across restarts, `remember` (or `minVersion`) keeps it so: without either, a restarted instance knows no version and takes what its source serves.
- **Only for this instance**: every key of its scope must name this tenant and cell.
- **Without a valid bundle**, at startup too, the runtime starts, but its policies decide `indeterminate` (`policy-bundle-missing`) and are **not ready**: their ping, and the ping of every service that asks them.
- **After `validUntil`** it decides until `graceUntil`, with a warning; then `indeterminate` (`policy-bundle-expired`).
- Decisions carry `metadata.bundleVersion`. `inspect().policyBundles` shows the active bundle and the last attempt; the events are `policy.bundle.activated` and `policy.bundle.rejected`.

A tenant's own bundle only adds restrictions: listed beside the platform's policies, it can deny, constrain and oblige, never permit what they don't.

## Asking

```ts
const gateway = this.policy()                    // all policies of the service
    .constraints(GatewayConstraints)             // a t schema: checks and types the constraints
    .merge('allowedProviders', PolicyMerge.INTERSECT)
    .merge('maxReasoningEffort', PolicyMerge.LOWEST, ['low', 'medium', 'high'])
    .fulfils('redact');                          // obligations this caller carries out

const decision = await gateway
    .from(trigger)                               // the principal from the caller's token
    .action('ai.chat')
    .resource({ type: 'model-alias', id: 'smart' })
    .context({ tenantId: 'acme', reasoning: { effort: 'high' } })
    .decide();

await gateway.from(trigger).action('ai.chat').authorize();   // throws PolicyDeniedError (403) unless a permit
```

| Terminator | Returns |
|---|---|
| `decide()` | The decision: `effect`, `reason`, `code`, `constraints`, `obligations`, `advice`, `metadata` |
| `authorize()` | The decision if it permits; else throws `PolicyDeniedError` (HTTP 403, the decision's code) |
| `authorized()` | `true` for a permit, `false` for anything else |

`this.policy(name)` asks one of the service's policies. A policy the service doesn't list isn't reached.

## Rules

- **Fail-closed.** What can't be decided is `indeterminate`, never a permit: an evaluation error, an entrypoint that isn't there, an answer that is no decision, constraints that don't fit the schema.
- **Obligations are never dropped.** A permit with an obligation the caller doesn't `fulfils(...)` is a deny (`policy-obligation-unfulfilled`).
- **Several policies permit only where every one of them permits.** A deny decides, then an indeterminate, then a policy that says nothing (`not-applicable`).
- **Constraints of several permits are merged by the caller's rules**: `INTERSECT` and `UNION` for lists, `MIN` and `MAX` for numbers, `LOWEST` and `HIGHEST` along an order, `EQUAL`. Different values without a rule are a conflict: `indeterminate` (`policy-constraint-conflict`).
- A service without policies decides nothing: `not-applicable`, and `authorized()` is `false`.

## What it shows

- `Platform.inspect().policies`: every policy with its engine, entrypoint and the entrypoints it has, `log`, the services that list it, and what it decided since it started, by effect.
- `platform_policy_decisions_total` (policy, engine, effect, code) and `platform_policy_evaluation_seconds` on the metrics endpoint. Platform's own codes are labels as they are; a code a policy sets itself counts as `policy`, since it could be anything.
- With `log: true`, one line per decision as the caller got it.
