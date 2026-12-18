# Service-to-service calls

Services call other services through the service client on the trigger context.

```ts
const result = await trigger.context
    .service('PaymentsService')
    .method('charge')
    .input({ orderId: 'order-1', amount: 100 })
    .call<{ status: string }>();
```

`method` must be the name of a handler on the target service.

## Resolution order

The call is the same whether the target runs locally or remotely. The platform resolves the target in this order:

1. A local service with that name
2. A static `remotes` entry
3. The discovery registry, if [discovery](../concepts/discovery.md) is configured

## Local

```yaml
services:
  - name: OrdersService
  - name: PaymentsService
```

The call runs in-process.

## Static remote

```yaml
services:
  - name: OrdersService

remotes:
  - name: PaymentsService
    url: http://127.0.0.1:3001/.jsonrpc
```

The same code now calls `PaymentsService` over JSON-RPC. The remote platform must expose the service through `https`.

| Field | Description |
|---|---|
| `name` | Service name used in `service(name)` |
| `url` | JSON-RPC endpoint of the remote platform |
| `http` | Base address of its HTTP routes, for `.http()` calls |
| | A remote needs one of `url`, `http` or `discovery`. One with only `http` (an AI gateway) answers `.http()` calls; a JSON-RPC call to it fails with `SERVICE_JSONRPC_UNAVAILABLE` |
| `headers` | Optional HTTP headers. Not `Authorization` where the caller has a workload identity: it sends its own |
| `timeout` | Optional timeout in milliseconds |

## HTTP routes and streams

`service(name).http()` calls a service's HTTP routes instead of JSON-RPC, resolved and secured the same way: the same workload token and audience, user delegation, trace context, and Platform's HTTP client. A service of the same runtime is reached over its local HTTP server.

```yaml
remotes:
  - name: ai-gateway
    http: https://gw.cell.internal/ai-gateway   # HTTP only: no JSON-RPC url needed
    identity:
      audience: ai-gateway
```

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
    // { event?, data, id? }: breaking out cancels the request
}

const models = await trigger.context.service('ai-gateway').http().get('/v1/models').json<Models>();
```

| Step / terminator | |
|---|---|
| `get`, `post`, `put`, `delete(path)` | Method and path, below the service's base address |
| `query`, `header`, `data`, `accept` | Query parameters, headers, the body, the accepted type |
| `json<O>()` | The answer, parsed |
| `stream()` | Once the headers are there: `status`, `headers`, `body`, `sse()`, `readable()`, `cancel()` |
| `raw()` | The `Response` as it is |

- A non-2xx answer rejects before anything is streamed: a `PlatformError` with the status, the code of its body, and the body.
- `timeout` covers a stream until its headers are there; `idleTimeout` aborts a stream that sends nothing for so long; `signal` aborts all of it.
- On the other side, `trigger.signal` is aborted when the caller goes: pass it on to what the handler does upstream.

The whole path, from the streaming route to a browser, is in [Streaming between services](./streaming-between-services.md).

## Discovery

Use registries and discovery when remote locations shouldn't be wired statically into every consumer. See [Distributed platform](./distributed-platform.md).

The [tutorial chapter on separate processes](../tutorial/separate-processes.md) shows a complete, runnable example.

## Securing calls between processes

Calls to another process carry a signed workload token when the caller has a `runtime.identity` and the callee requires an audience, through `remotes[].identity.audience` or its registry registration. The callee verifies the token with an `idps` entry and `auths` on its `https` service. Application code doesn't change. An explicit `Authorization` header beside a workload identity is an error (`SERVICE_AUTHORIZATION_CONFLICT`): it would be one or the other. See [`identities` and `idps`](../configuration/identities.md) and the tutorial chapter [Workload identity](../tutorial/workload-identity.md).
