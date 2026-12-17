---
title: Migrating from 0.9 to 0.9.6
sidebar_label: Migration 0.9 → 0.9.6
---

# Migrating from 0.9 to 0.9.6

Most of 0.9.6 is new and opt-in. Without the new sections (`crypto`, `policies`, `policyBundles`, `artifacts`, `journals`), an application behaves as before, with three exceptions. Check each one before you upgrade.

```sh
yarn up @3flows/platform@^0.9.6
```

## Behaviour changes

### 1. `authorized()` without policies is `false`

`authorized()` of a service that lists no policies used to return `true`. It now returns `false`, with the decision `not-applicable` and the code `policy-not-configured`. A missing policy is no longer a permit.

Also, a configured Rego `entrypoint` that isn't in the WebAssembly now fails startup, instead of failing every evaluation.

**Do:** list the policies a service asks under `services[].policies`:

```yaml
services:
  - name: OrdersService
    policies:
      - name: orders
```

### 2. An `Authorization` header beside a workload identity is an error

A header in `remotes[].headers` or in `options({ headers })` used to replace the workload's token silently, so the call went out without the caller's identity. Where a workload identity applies, this is now an error, `SERVICE_AUTHORIZATION_CONFLICT`. Validation reports it at `remotes[i].headers` (`remote-authorization-conflict`). This applies to JSON-RPC calls too.

Where no workload identity applies, the header is sent as before. That's the case when there are no `identities`, no `runtime.identity` provider or workload, or `propagation.serviceCalls: none`.

**Do:** remove the header, or turn workload identity off for the service that calls with a token of its own:

```yaml
services:
  - name: LegacyCaller
    identity:
      propagation:
        serviceCalls: none
```

### 3. Policy bundles must be signed again

A policy bundle is now a [signed artifact](../configuration/artifacts.md). Its signed payload has a `type` and `content: { policies }`. A bundle signed with an earlier preview is refused with `policy-bundle-invalid`.

**Do:** run `platform-policy-bundle build` again with the same manifest and key. This only affects you if you used `policyBundles` in a preview build.

## Smaller changes

| Change | Do |
|---|---|
| A problem's `title` is the HTTP reason phrase (`Conflict`); the error's code is in `code`. Before, `title` was the code of a `PlatformError` | Read `code` |
| HTTP responses no longer carry `RateLimit-*` headers: they had fixed values, and nothing was limited | Nothing, unless something read them |
| `HttpClient.data(string)` sends the string as it is. Before, it sent it as a JSON string in quotes. Buffers, streams, `URLSearchParams`, `FormData` and `Blob` are sent as they are, too | Pass an object where you relied on the quoting |
| Platform makes every HTTP request through `HttpClient`, with the caller's `traceparent`. A lint rule forbids the global `fetch` in Platform's own code | Nothing. In your code, prefer `this.http()`, and give libraries `asFetch()` |
| `weare`'s key id (`kid`) is the JWK thumbprint | Nothing: its key is new at every start anyway |
| A remote named twice without versions is refused | Give each one a `version`, or remove the duplicate |
| A service's health includes only the providers it uses. Before, any failing provider made every service unhealthy | Check alerts that relied on everything failing at once |
| A memory registry's `heartbeat` answers `ok: false` for a registration it doesn't know, and the caller registers again | Nothing |
| `mqs` starts after `blobs` (for `largeMessages`) | Nothing |
| The `route` label of `http_requests_total` and `http_request_duration_seconds` is the route as declared (`/api/orders/:id`), not the path (`/api/orders/4711`); `(unmatched)` where none matches | Change dashboards and alerts that name paths with IDs |
| With a `basepath` on an `https` entry, its built-in endpoints (`/health`, `/metrics`, …) are below it once (`/api/health`). Before, they were at `/api/api/health` | Point probes and scrapers at the new address |

## New, and worth adopting

| Feature | Start with |
|---|---|
| Post-quantum key exchange and signatures | `crypto: { postQuantum: prefer }`, then read `inspect().crypto.connections`. See [`crypto`](../configuration/crypto.md) |
| Decisions instead of yes or no | `decide()`, `authorize()`. See [`policies`](../configuration/policies.md) |
| Configuration from a control plane | [`artifacts`](../configuration/artifacts.md) |
| Audit trails | [`journals`](../configuration/journals.md) |
| Rate limits and locks | `increment`, `compareAndSet`, `trigger.tooManyRequests`. See [`kvs`](../configuration/kvs.md) |
| Streams between services | `service(name).http()…stream()`. See [Service-to-service calls](../guides/service-to-service-calls.md#http-routes-and-streams) |
| Cancelling when the caller goes | `trigger.signal` in HTTP routes: pass it on to what the route calls upstream |

See [What's new in 0.9.6](./whats-new-0.9.6.md) for the whole picture.
