---
title: Rate limits, counters and locks
sidebar_label: Rate limits and locks
---

# Rate limits, counters and locks

`increment` and `compareAndSet` on a key-value store are enough for the small coordination problems every application runs into: rate limits, quotas, counters, and locks that hold across instances. The reference is [`kvs`](../configuration/kvs.md#atomic-operations).

:::caution Use a shared store
On `memory`, these operations are atomic only **within one process**. With two instances, each counts on its own, and both win the same lock. Use `redis` or `memcached` (`atomicity: shared`) as soon as more than one instance runs. Check it in a test:

```ts
assert.equal(kv.capabilities().atomicity, 'shared');
```
:::

## A rate limit

A fixed window: one counter per caller and minute.

```ts
async book(input: Booking, trigger: Trigger) {
    const caller = trigger.context.identity?.subject?.id ?? 'anonymous';
    const minute = Math.floor(Date.now() / 60_000);
    const count = await this.kv().bracket('rate').key(`${caller}:${minute}`).ttl(60_000).increment();
    if (count > 10) return trigger.tooManyRequests('at most 10 bookings a minute', 60);
    …
}
```

- A new key starts at 0 and gets the TTL. An existing key **keeps** the time it has left, so the window counts from its first request.
- `tooManyRequests(message, seconds)` answers `429` with `Retry-After` over HTTP. On a queue, the delivery fails and is retried by the queue's policy. A caller through `service(name)` gets `TOO_MANY_REQUESTS`.
- Count per caller from the **token**, never from the input.
- A fixed window allows up to twice the limit across a window boundary. Where that matters, count the current and the previous window and weight them (a sliding window), or use a smaller window.

:::note No built-in limit yet
Platform's HTTP servers send `RateLimit-*` headers, but don't limit yet: the values are placeholders. Limit in the handler, as shown here, or at the gateway in front.
:::

## A quota

The same, with a longer window and a larger delta:

```ts
const month = new Date().toISOString().slice(0, 7);   // 2026-06
const used = await this.kv().bracket('tokens').key(`${tenant}:${month}`).ttl(40 * 86_400_000).increment(response.usage.totalTokens);
if (used > quota) …
```

Count **after** the work for what it actually used, and check **before** the next request.

## A lock

One instance at a time, such as for a nightly export:

```ts
const lock = this.kv().bracket('locks').key('nightly-export').ttl(5 * 60_000);
const instance = Platform.inspect().instance.id;

if (!(await lock.compareAndSet(null, instance))) return;   // someone else has it
try {
    await exportEverything();
} finally {
    await lock.compareAndSet(instance, null);               // release only our own
}
```

- `compareAndSet(null, value)` creates only if absent, so exactly one instance wins.
- The **TTL** frees a lock whose holder crashed. Choose it longer than the work. For long work, renew it with `compareAndSet(instance, instance)`, which sets the TTL again.
- Release with `compareAndSet(instance, null)`, so an instance never releases a lock that has expired and been taken by another.
- For timers, prefer a [coordinator](../configuration/coordinators.md) and singleton timers: they do this for you.

## A conditional update

`compareAndSet` also updates a small value only if nobody changed it in between:

```ts
const key = this.kv().bracket('settings').key(tenant);
for (let attempt = 0; attempt < 5; attempt++) {
    const current = await key.value<Settings>();
    if (await key.compareAndSet(current, { ...current, ...changes })) return;
}
throw new Error('settings changed too often under us');
```

Values are compared as JSON, so the order of their keys doesn't matter.

## Errors

| Code | Means | Do |
|---|---|---|
| `KV_OPERATION_UNSUPPORTED` | The store has no atomic operations | Use `redis` or `memcached` |
| `KV_TYPE_MISMATCH` | `increment` on a value that isn't a whole number | Use a bracket of its own for counters |
| `KV_CONFLICT` | Under heavy contention, the key changed 16 times during one operation | Try again; or split a hot key |
