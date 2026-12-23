---
title: What's new in 0.9.6
sidebar_label: What's new in 0.9.6
---

# What's new in 0.9.6

0.9 brought into the platform what every application otherwise writes itself: contracts, the model, pipelines, flows, connectors, vaults, and calls between processes. 0.9.6 takes the next step: **governance and trust**. It covers who may do what, under which conditions; configuration that a control plane signs and cells check; logs whose entries can't be changed unnoticed; and cryptography that holds up against future quantum computers (post-quantum ready, preview).

```sh
yarn add @3flows/platform@^0.9.6
```

How the pieces fit together is on [Security model](../concepts/security-model.md). Upgrading from 0.9? The [migration guide](./migration-0.9-to-0.9.6.md) lists the three behaviour changes.

## The short version

| | 0.9 | 0.9.6 |
|---|---|---|
| TLS key exchange | Node's defaults | **`crypto.postQuantum`**: hybrid ML-KEM, per runtime, provider, service or request; `strict` for no exceptions |
| Token signatures | RS256, ES256, EdDSA | **ML-DSA** too, with `crypto.signatures` deciding what's accepted |
| Policies | `authorized()`: yes or no | **Decisions** with constraints and obligations; Rego and **Cedar**; fail closed |
| Configuration from elsewhere | Files, reloads | **Signed artifacts** and **policy bundles**: versioned, checked, activated whole, never downgraded |
| Audit trails | An entity you hope nobody edits | **Journals**: append-only, a Merkle tree, signed checkpoints, verifiable offline |
| Counters and locks | Read, then write | **`increment`** and **`compareAndSet`**, atomic across instances |
| Calls between services | JSON-RPC | Also **HTTP routes and streams** (`service(name).http()`), with the same identity |
| HTTP | `HttpClient` or `fetch` | Only **`HttpClient`**: one path for tracing, TLS and post-quantum; `asFetch()` for libraries |

## Post-quantum cryptography

```yaml
crypto:
  postQuantum: prefer   # off | prefer | require
  signatures: prefer    # ML-DSA beside classical signatures
```

- **Key exchange:** `prefer` offers hybrid ML-KEM first, with a classical fallback. `require` accepts nothing else. A provider (`sqls[0].crypto`), a service (`services[].crypto`) or a single request (`.postQuantum(...)`) can have a mode of its own, and `strict: true` lets nothing fall below the runtime's.
- **What actually happened:** `inspect().crypto.connections` and each provider's `tls` show which key exchange every connection agreed on.
- **Signatures:** `signed-jwt` and `platform-jwt` sign and verify ML-DSA. `openid`, `auth0` and `entra` can be restricted to it.

See [`crypto`](../configuration/crypto.md).

## Policies decide

```ts
const decision = await this.policy('gateway')
    .from(trigger)
    .action('ai.chat')
    .resource({ type: 'model', id: 'smart' })
    .constraints(t.object({ maxTokens: t.number() }))
    .merge('maxTokens', PolicyMerge.MIN)
    .fulfils('audit')
    .authorize();
```

- **Decisions, not only yes or no:** a decision has an effect (permit, deny, not applicable, indeterminate), a reason and code, constraints, obligations and advice. An obligation the caller can't fulfil turns a permit into a deny.
- **Engines:** Rego (WebAssembly) and Cedar.
- **Fail closed:** whatever can't be decided is never a permit.
- **Signed policy bundles** deliver a policy's content from a control plane, and a tenant's own house rules can only tighten it.

See [`policies`](../configuration/policies.md).

## Signed artifacts

A control plane signs configuration such as a model catalog, routing tables or feature flags. Each cell then checks the signature, type, version, validity and scope before it activates anything. An older version never comes back: a rollback is the old content under a new version.

```ts
this.artifacts('model-catalog').content(Catalog).activate((catalog) => (this.catalog = catalog)).consume();
```

`platform-artifact sign|verify|inspect` signs and checks artifacts on the command line. See [`artifacts`](../configuration/artifacts.md).

## Journals

```ts
await this.journal('bookings').type('booking.cancelled', Cancelled).actor(trigger).subject(id).data(details).around(() => cancel(id));
```

- **Tamper-evident storage:** entries go into a Merkle tree (RFC 9162). Each one is signed by the service that writes it, and checkpoints are signed by several keys, such as ES384 and ML-DSA-87.
- **Ready only when intact:** a journal that was cut or changed isn't ready.
- **Proof and offline checks:** `prove` and `consistency` produce proofs, and `platform-journal verify` checks an export offline, for an auditor.
- **Stores:** MongoDB, with a user that can only insert.

See [`journals`](../configuration/journals.md).

## Atomic KV operations and rate limits

```ts
const count = await this.kv().bracket('rate').key(user).ttl(60_000).increment();
if (count > 100) return trigger.tooManyRequests('slow down', 60);
```

`kv.capabilities().atomicity` says whether an operation is atomic within a single process (memory) or across all instances (Redis, Memcached). See [`kvs`](../configuration/kvs.md).

## Calling HTTP routes and streams of another service

```ts
const response = await trigger.context
    .service('ai-gateway')
    .options({ signal: trigger.signal, idleTimeout: 60_000 })
    .http()
    .post('/v1/chat/stream')
    .data(request)
    .stream();
for await (const event of response.sse()) send(event);
```

- **Same identity as JSON-RPC:** the HTTP call uses the same resolution (local, `remotes[].http`, discovery), workload token, delegation and trace context.
- **Cancellation:** every HTTP trigger has a `signal`, which is aborted when the caller goes.

See [Service-to-service calls](../guides/service-to-service-calls.md#http-routes-and-streams).

## Also new

| | |
|---|---|
| `HttpClient` | `.raw()`, `.patch()`, `.head()`, `.send(method)`, `asFetch()` for libraries. Strings, Buffers and streams are sent as they are |
| `trigger.tooManyRequests` | A `429` with `Retry-After` over HTTP, and `TOO_MANY_REQUESTS` everywhere else |
| Delegation | `propagation.userDelegation: exchange`: a call on behalf of a person (`act`), with the claims you name |
| Versions of remotes | `remotes[].version`, `options({ version })`, discovery by version |
| A shared registry | `registries[].type: docs`, which all instances of an application share |
| Azure Service Bus | `manage: false` (send and receive rights only), `largeMessages` (claim check in blob storage) |
| Ontologies | `means(...)`, `d.ref('prefix:Concept')`, `internal`, and the prefixes they use |
| Health | A service is unhealthy only because of the providers it uses, not every provider of the application |
| Metrics | The HTTP metrics label the route as declared, so an ID in a path no longer creates a series |
| Admin API | `GET <path>/api/manifest`: the whole manifest, for a control plane |
| Problem responses | `code` (the error's code) and, for invalid input, `errors` with paths and messages, as RFC 9457 extension members |

## Known limits

- **Journals:** WORM storage, crypto-shredding, HSM signers, witnesses and RFC 3161 timestamps come in later phases.
- **Post-quantum:** "post-quantum ready (preview)" isn't a certification. Node 24 before 24.22 doesn't name hybrid TLS groups, so those connections count as unknown.
- **Policies:** AWS Verified Permissions isn't supported yet.
- **SSE:** `sse()` doesn't reconnect.
