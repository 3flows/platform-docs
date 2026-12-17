---
title: Streaming between services
sidebar_label: Streaming between services
---

# Streaming between services

Some answers take long and arrive in pieces: a model's tokens, the progress of an export, a log tail. This guide streams them from one service to another and on to a browser, with the caller's identity all the way, and with cancellation all the way back. The API is in [Service-to-service calls](./service-to-service-calls.md#http-routes-and-streams).

```text
browser ──SSE──▶ assistant ──service('ai-gateway').http()…stream()──▶ ai-gateway ──▶ model provider
        ◀─────── events ◀──────────────── events ◀─────────────────────────────── tokens
   closes tab ─▶ trigger.signal ─▶ cancel ─▶ trigger.signal ─▶ aborts upstream
```

## 1. The service that streams

An HTTP route that writes Server-Sent Events and stops when the caller goes:

```ts
routes() {
    const route = super.routes();
    route.http().post('/v1/chat/stream').do(async (request, trigger) => {
        const response = trigger.context.httpContext!.response;
        response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });

        for await (const token of model.stream(request, { signal: trigger.signal })) {
            response.write(`data: ${JSON.stringify(token)}\n\n`);
        }
        response.end('event: done\ndata: [DONE]\n\n');
    });
    return route;
}
```

- `trigger.signal` is aborted when the client closes the connection before the answer is complete. Pass it to whatever the route calls upstream, so that a closed tab stops a paid model call.
- An event is `event:` (optional), one or more `data:` lines, `id:` (optional), and a blank line. Send JSON in `data` and keep it on one line.
- Expose the route with `auths` as any other (`identifies: service`, its audience), so only workloads with a token for it get through.

## 2. The service that calls

```ts
const response = await trigger.context
    .service('ai-gateway')
    .options({ signal: trigger.signal, timeout: 30_000, idleTimeout: 60_000 })
    .http()
    .post('/v1/chat/stream')
    .data(request)
    .accept('text/event-stream')
    .stream();

for await (const event of response.sse()) {
    if (event.event === 'done') break;
    handle(JSON.parse(event.data));
}
```

- **Who calls:** the workload token for `ai-gateway`'s audience is minted as for JSON-RPC. With `propagation.userDelegation: exchange`, the person the trigger is for travels as `act`, so the gateway's policies decide for them.
- **Where:** a local service over loopback, otherwise `remotes[].http`, otherwise discovery.
- **Errors first:** a `401`, `403`, `429` or `5xx` rejects `stream()` with a `PlatformError` carrying the status and the body's code, before any event is read.
- **Leaving early:** `break` out of the loop, or call `response.cancel()`. Either closes the connection, and the gateway's `trigger.signal` is aborted.

## 3. On to the browser

Relay the events as they come, and let the browser's disconnect travel back:

```ts
route.http().post('/chat').do(async (request, trigger) => {
    const upstream = await trigger.context
        .service('ai-gateway')
        .options({ signal: trigger.signal, idleTimeout: 60_000 })
        .http()
        .post('/v1/chat/stream')
        .data(request)
        .stream();

    const response = trigger.context.httpContext!.response;
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    for await (const event of upstream.sse()) {
        response.write(`${event.event ? `event: ${event.event}\n` : ''}data: ${event.data}\n\n`);
    }
    response.end();
});
```

The browser closes the tab, the route's `trigger.signal` aborts, the upstream request is cancelled, and the gateway's `trigger.signal` aborts in turn. Nothing keeps running for a reader who is gone.

## Timeouts

| Option | Covers | Choose |
|---|---|---|
| `timeout` | Until the answer's **headers** arrive | How long the other side may think before it starts: seconds |
| `idleTimeout` | The longest gap between two chunks | Longer than the slowest pause in a healthy stream. Send a comment line (`: keep-alive`) on long pauses |
| `signal` | Everything, at any time | `trigger.signal`, so the caller's disconnect counts |

A stream is never cut just for being long: `timeout` ends with its headers.

## Behind proxies

- Turn off buffering for `text/event-stream` (nginx: `proxy_buffering off`, or the header `X-Accel-Buffering: no`). Otherwise events arrive in bursts.
- Set the proxy's read timeout above your `idleTimeout`.
- Workload tokens signed with ML-DSA are about 4.5 kB. Check the proxy's header size limit.

## Testing

Run the streaming side in a child process, so the two runtimes don't share their configuration, and assert on the events:

```ts
const events = [];
for await (const event of response.sse()) events.push(event);
assert.deepEqual(events.at(-1), { event: 'done', data: '[DONE]' });
```

To test cancellation, break out of the loop after a few events, then check the other side's `trigger.signal.aborted`.

## Limits

- `sse()` doesn't reconnect. A dropped stream is an error for the caller, who decides whether to start again, and from where (`id`).
- WebSockets aren't covered by `service(name).http()`.
