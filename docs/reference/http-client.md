---
title: HttpClient
---

# `HttpClient`

Every HTTP request of an application goes through `HttpClient`. It's the one place where tracing (`traceparent`), TLS, the post-quantum mode of a service or request, timeouts and signals apply, so every request gets them without extra code.

In a service, `this.http()` gives you a client whose requests count as that service's own. They appear under its `tls` in `inspect()` and use its `crypto.postQuantum`.

```ts
const orders = await this.http().url('https://erp.example/api/orders').parameter('status', 'open').get<Order[]>();

await this.http()
    .url('https://erp.example/api/orders')
    .bearer(token)
    .timeout(10_000)
    .data({ customer: 'C-1', lines })
    .post();
```

Every step returns a **new client**, so a configured client can be kept and reused:

```ts
const erp = this.http().url('https://erp.example/api').bearer(token);
const open = await erp.path('/orders').parameter('status', 'open').get();
const one = await erp.path(`/orders/${id}`).get();
```

## Steps

| Step | |
|---|---|
| `url(address)` | The whole address. Its query is sent as it was written |
| `protocol`, `hostname`, `port`, `path` | Parts of the address |
| `parameter(key, value)`, `parameters({...})` | Query parameters |
| `header(key, value)`, `headers({...})` | Request headers |
| `bearer(token)`, `username`, `password` | Authorization: a bearer token, or basic authentication |
| `cookie(key, value)` | A cookie |
| `data(value)` | The body. An object or array is sent as JSON. A string, `Buffer`, stream, `URLSearchParams`, `FormData` or `Blob` is sent as it is |
| `form(key, value, fileName?)` | A multipart form field or file |
| `contentType(type)` | The content type (default: JSON) |
| `timeout(ms)` | Aborts the request after so long, including reading its body |
| `signal(signal)` | Aborts the request with an `AbortSignal`, such as a trigger's `signal` |
| `postQuantum(mode)` | This request's post-quantum mode (`PostQuantumMode.OFF`, `PREFER`, `REQUIRE`), instead of the service's or the runtime's. See [`crypto`](../configuration/crypto.md) |
| `raw()` | Return the `Response` as it is: no JSON parsing, and no error for a 4xx or 5xx |
| `asJson(false)` | Return the `Response` of a 2xx instead of its parsed JSON |
| `redirect('manual')` | Don't follow redirects: a 3xx is returned with its `location` header |
| `credentials`, `mode`, `referrerPolicy` | As in `fetch` |
| `trailingSlash(true)` | Keep a slash at the end of the path |
| `log(log)` | Log requests and responses at `verbose`, and failures at `error` |
| `dispatcher(agent)`, `fetchWith(fetch)`, `agent(agent)` | Bring a transport of your own (an undici `Agent`, a `fetch`, a Node agent). Its new connections still get the post-quantum mode at the TLS layer |

## Terminators

| Terminator | Sends |
|---|---|
| `get<T>()` | `GET` |
| `post<T>()`, `put<T>()`, `patch<T>()` | With the body of `data()` or `form()` |
| `delete()` | `DELETE` |
| `head()` | `HEAD` |
| `send<T>(method)` | Any method, with a body where one is set (`send('DELETE')` with data, `send('PROPFIND')`) |

A 2xx resolves with the parsed JSON (or the `Response`, with `raw()` or `asJson(false)`). Anything else rejects:

| Error | When | Fields |
|---|---|---|
| `HttpClientRateLimitError` | `429` | `retryAfterMs`, from `Retry-After` |
| `HttpClientError` | Any other non-2xx | `status`, `statusText`, `body` (the `detail` of an `application/problem+json`), `url`, `method` |
| `CryptoPolicyError` (`CRYPTO_POLICY`) | `postQuantum(...)` below the runtime's mode under `crypto.strict` | Thrown before anything is sent |

With `raw()`, the status is yours to judge:

```ts
const response = await this.http().url(address).raw().get<Response>();
if (response.status === 404) return undefined;
```

## Libraries: `asFetch()`

A library that takes a `fetch`, such as `jose`, `graphql-request` or an SDK, gets the client's:

```ts
const jwks = createRemoteJWKSet(new URL(jwksUri), { [customFetch]: this.http().asFetch() });
```

That `fetch` carries the client's headers, credentials, transport, signal and timeout, its trace context and post-quantum mode. Whatever the library sets itself takes precedence.

## No `fetch`

Platform's own code uses no global `fetch`, and a lint rule enforces it. Do the same in an application: a `fetch` bypasses tracing, the service's post-quantum mode and its entry in `inspect()`. Add the rule to your ESLint configuration:

```js
rules: {
    'no-restricted-globals': ['error', { name: 'fetch', message: 'Use this.http() (HttpClient), or asFetch() for a library.' }],
    'no-restricted-properties': ['error', { object: 'globalThis', property: 'fetch', message: 'Use this.http() (HttpClient).' }]
}
```

SDKs with HTTP of their own (AWS, Azure, Twilio, Google APIs) keep it. Their TLS connections still follow `crypto.postQuantum`.

## Related clients

| Client | |
|---|---|
| `service(name)` | Calls another Platform service, over JSON-RPC or its HTTP routes (`.http()`), with workload identity. See [Service-to-service calls](../guides/service-to-service-calls.md) |
| `GraphQLClient` | GraphQL over `HttpClient` |
| `RPCClient` | JSON-RPC over `HttpClient` |
| `OAuthTokenProvider` | OAuth tokens: requested once however many calls wait, refreshed, and invalidated on refusal |
