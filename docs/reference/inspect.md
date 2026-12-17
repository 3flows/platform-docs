---
title: inspect() and the manifest
---

# `inspect()` and the manifest

`Platform.inspect()` (or `runtime.inspect()`, or `runtime.control().manifest()`) returns the **manifest**: a typed description of what is running, as it is running. The [admin API](../configuration/admins.md) serves it over HTTP for a control plane: `GET <path>/api/manifest`.

```ts
const manifest = Platform.inspect();
manifest.crypto.connections.filter((connection) => !connection.postQuantum);
```

The manifest never contains secrets, policy or artifact content, or journal entries. It describes what's there, not what's in it.

## Sections

| Section | What it says |
|---|---|
| `generatedAt` | When it was made |
| `runtime` | `running`, `generation` (one more at every reload), `cleanupFailed`, `serviceCount` |
| `instance` | `id`, `name`, `platformVersion`, `applicationVersion`, `startedAt`, `labels` (such as `tenant`, `cell`, `environment`) |
| `configuration` | `name`, `source`, `hash`, `loaded`, `watch`, the `sections` it has |
| `services[]` | Each service: `id`, `className`, `serviceName`, `status`, `dependencies`, `handlers` with their input and output schemas; `crypto` where its entry has a mode; `tls`, what its connections agreed on |
| `providers[]` | Each provider (docs, kvs, mqs, vaults, idps, …): `id`, `kind`, `status`; `crypto` (`postQuantum`, `source`: `provider` or `runtime`, `signatures`); `capabilities` of a KV (`increment`, `compareAndSet`, `atomicity`); `tls` |
| `connectors[]` | `name`, `type`, `status`, its inbound intake (path, queue, idempotency, retry, dead-letter queue), `health` with event counts, the `events` it emits |
| `timers[]` | `name`, `cron`, `timeZone`, `active`, `lastRunAt`, `lastError`, `failures` |
| `domains[]` | Each domain's entities with their fields and relationships |
| `policies[]` | `engine`, `entrypoint(s)`, `log`, `status`, the `services` that ask it, `decisions` so far by effect, its `bundle` |
| `policyBundles[]` | `source`, its `policies`, the `active` bundle (version, hash, algorithm, key id, validity, scope), the `lastAttempt` (outcome and code) |
| `artifacts[]` | `type`, `source`, `consumers`, the `active` artifact (version, hash, algorithm, key id, validity), the `lastAttempt` |
| `journals[]` | `store`, `tamperProof`, `production`, `ready` and `reason`, `size`, `lastCheckpoint` with `ageSeconds`, `signers` (algorithm, key id, `exportable`), `producers`, `mode`, `problems` (which make it not ready in production), `risks` (accepted knowingly: a checkpoint key in the process) |
| `crypto` | `postQuantum` and its `source`, `effective`, `strict`, `signatures`, `postQuantumAvailable`, `openssl`, `tls` (`minVersion`, `groups`), and `connections` |

## TLS: what was actually agreed

`tls` (on services and providers) and `crypto.connections` (the whole process) report what was negotiated, not what was configured:

| Field | |
|---|---|
| `endpoint` | `host:port` |
| `protocol` | `TLSv1.3`, … |
| `group` | The key exchange, such as `X25519MLKEM768` or `X25519` |
| `postQuantum` | Whether it was a hybrid post-quantum group. Absent where the Node runtime doesn't name the group |
| `failures`, `lastError` | Failed handshakes |
| `services` (`connections` only) | The services of this runtime that use the endpoint |

That's how a rollout of `crypto.postQuantum: require` is prepared: run with `prefer`, then look for the endpoints that are still classical.

## In tests

```ts
const manifest = runtime.inspect();
assert.equal(manifest.journals[0].ready, true);
assert.deepEqual(manifest.policies.find((policy) => policy.name === 'gateway')?.services, ['GatewayService']);
```

See [Platform runtime](../concepts/platform-runtime.md#inspecting-a-running-platform).
