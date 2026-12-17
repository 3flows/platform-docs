# `kvs`

The `kvs` section configures key-value stores: small state such as flags, markers, counters and locks. Services reach them with `kv(name)`.

```yaml
kvs:
  - name: DEFAULT
    type: redis
    parameters:
      url: { $vault: { path: redis, key: url } }
      keyPrefix: 'appointments:'
```

## Fields

| Field | Default | Description |
|---|---|---|
| `name` | `DEFAULT` | Referred to by `kv(name)` |
| `type` | `memory` | `memory`, `redis` or `memcached` |
| `parameters.url` | | `redis`, `memcached`: where the server is |
| `parameters.keyPrefix` | | Put in front of every key: several applications on one server |
| `parameters.username`, `parameters.password` | | `redis` |
| `parameters.timeoutMs` | `2000` | `memcached` |

## Atomic operations

:::info Preview
`increment` and `compareAndSet` need `@3flows/platform` `0.9.6-next.1` or later (the `next` tag).
:::

```ts
// A counter of a rate-limit window: a new key gets the ttl, an existing one keeps the time it has left.
const count = await kv().bracket('rate').key(`${user}:${minute}`).ttl(60_000).increment();
if (count > 10) return trigger.tooManyRequests('10 a minute', 60); // 429 with Retry-After

// A lock: create if absent, release only if it is still ours.
const won = await kv().bracket('locks').key('nightly-export').ttl(30_000).compareAndSet(null, instanceId);
await kv().bracket('locks').key('nightly-export').compareAndSet(instanceId, null);
```

| Operation | What it does |
|---|---|
| `increment(delta = 1)` | Adds a whole number and returns the new value. A missing key counts as 0. A value that is no whole number isn't overwritten (`KV_TYPE_MISMATCH`), a result outside the safe range neither (`KV_OUT_OF_RANGE`) |
| `compareAndSet(expected, next)` | Sets `next` only if the key holds `expected` (equal as JSON); `true` if it did. `expected` `null`: only if absent. `next` `null`: removes it. Sets the chain's `ttl`, as `set` does |

### Across what they are atomic

`kv().capabilities()` and `Platform.inspect().providers[].capabilities` say it:

| Backend | `atomicity` | |
|---|---|---|
| `memory` | `process` | Atomic only within its process. A counter or a lock of several instances is **not** safe with it |
| `redis` | `shared` | Across every instance of the same Redis (`WATCH` and `MULTI`) |
| `memcached` | `shared` | Across every instance of the same Memcached (`gets` and `cas`) |

Under contention the shared backends try again; after a few attempts they answer `KV_CONFLICT`. A backend without these operations answers `KV_OPERATION_UNSUPPORTED`.
