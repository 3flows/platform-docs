# Services and routes

Services contain application behavior. Handlers and routes connect that behavior to triggers such as HTTP requests, JSON-RPC calls, queue messages, timers, email, SMS, webhooks and connector events.

## Service registration

```ts
@Register()
class AppointmentsService extends Service {}
```

Enable it in YAML:

```yaml
services:
  - name: AppointmentsService
```

## Handlers

Handlers are what a service does, by name: with an input and an answer, each a schema. They're exposed over HTTP
(`POST /<name>`), over JSON-RPC (`POST /.jsonrpc`), to other services through `service(name).method(...)`, and,
where configured, as GraphQL fields and MCP tools.

```ts
handlers() {
    return [
        handler('rescheduleAppointment')
            .describe('Move an appointment to another time')
            .input(Reschedule)
            .output(Appointment)
            .changes()
            .errors({ APPOINTMENT_NOT_FOUND: 404, SLOT_TAKEN: 409 })
            .do(async ({ id, at }, { context, fail }) => {
                const appointment = await Appointments.findById(id);
                if (!appointment) return fail('APPOINTMENT_NOT_FOUND', `There is no appointment ${id}`);
                if (await taken(at)) return fail('SLOT_TAKEN', `${at} is taken`);
                return moved(appointment, at);
            })
    ];
}
```

**The answer is the return value.** What `do` returns is checked against `.output` and answered; what it throws is
answered as an error, the same on every transport ([errors](../reference/errors.md)). `do` takes an `async`
function.

| Step | |
|---|---|
| `handler(name)` | Its name: the HTTP path, the JSON-RPC method, the default tool name |
| `.describe(text)` | What it does, for people and models: OpenAPI, GraphQL, MCP, the ontology |
| `.input(schema)` | What it takes, enforced. Without: nothing (or `{}`) |
| `.output(schema)` | What it answers, enforced. Without: nothing, and a returned value is `INVALID_OUTPUT` |
| `.file()` | Its answer is a file: `do` returns `{ stream \| buffer, name, type, size? }`; HTTP streams it with `Content-Disposition` |
| `.stream(type)` | Its answer may be a stream: what `do` returns as a `Readable` or an async iterable is sent as it comes with that `Content-Type` (`text/event-stream`), any other answer as usual, checked against `.output(…)`. A stream only over HTTP (`OPERATION_UNSUPPORTED` elsewhere); no GraphQL field, no default MCP tool |
| `.reads()` · `.changes()` · `.destroys()` | What it does (below). A handler that says none: a warning at startup, an error under `triggering.strict` |
| `.idempotent()` | Running it twice is running it once: a change that may be retried |
| `.when('mail.enabled')` | It runs for a tenant only where this boolean setting is on (and entitled): elsewhere `SETTINGS_DISABLED` ([settings](../configuration/settings.md)) |
| `.errors({ CODE: status })` | The codes it fails with: what `fail` takes, OpenAPI's responses, the MCP tool's description |
| `.tool({ name, grounded, requiresConfirmation, … })` | How it is offered to models ([MCP](../configuration/mcps.md), Intelligence) |
| `.around(fn)` | Runs `(input, call, next, handler) => answer` around `do`: before and after it, an answer of its own, or `next` with another input. More than one: the first is outermost |
| `.do(fn)` | The handler |

Each step returns a copy, so a chain is a template: `const booking = handler('book').input(Booking).output(Appointment)`
can be finished more than once.

**What `do` gets** beside the input is the call:

| | |
|---|---|
| `context` | The [context](#trigger-context): `kv()`, `doc()`, `service(…)`, `policy(…)`, `identity`, `httpContext`, … |
| `fail(code, message?, details?)` | Throws a `PlatformError` of a code declared in `.errors`, with its status. An undeclared code doesn't compile. Write `return fail(…)`: TypeScript narrows after a `return` |
| `tooManyRequests(seconds?, message?)` | `TOO_MANY_REQUESTS` (429), over HTTP with `Retry-After` |
| `signal`, `timeout` | The caller's: it went away, how long it waits |

A `PlatformError` of a code the handler doesn't declare, thrown from deeper down, is answered as it is and logged as
a warning. Never declared, always possible: `INVALID_INPUT`, `INVALID_OUTPUT`, `INTERNAL_ERROR` and the platform's own
(`POLICY_DENIED`, `TOO_MANY_REQUESTS`, `NOT_FOUND`, …). The call is a `TriggerLike`: `policy().from(call)` and
`journal.actor(call)` take it.

**What it does** says how it may be used:

| | `reads()` | `changes()` | `destroys()` |
|---|---|---|---|
| MCP | `readOnlyHint`, `idempotentHint` | — | `destructiveHint`, confirmation by default |
| A flow step with `retry` | fine | with `.idempotent()`, else a warning (an error under `strict`) | the same |

Writing HTTP itself (a status, headers, a redirect, server-sent events) is a route's: routes keep the trigger (below).
A handler that wrote the response itself through `context.httpContext` has answered: what it returns is not sent.

## Contracts

A handler's input and output schemas are **contracts**, and the platform enforces both:

| Contract | Checked | On failure |
|---|---|---|
| Input | Before the handler runs. The handler receives the parsed, typed input | `INVALID_INPUT` (400) with `errors: [{ path, message }]`, never the values sent: a problem over HTTP, `error.data.errors` over JSON-RPC |
| Output | What `do` returns, before it is answered (on every transport) | `INVALID_OUTPUT` (500). The malformed answer is never sent |

The errors are `InputValidationError` and `OutputValidationError`, both `PlatformError`s with a `code`, a `status` and `details`.

The handler receives the **parsed** input: defaults are filled in, and fields that the schema doesn't declare are gone. A handler that needs a field has to declare it.

The same schemas describe the handler everywhere: in `/openapi.json`, in `rpc.schema`, in GraphQL, as MCP tool input schemas, and in the runtime manifest. `t` is [Zod](https://zod.dev).

## Routes

Routes connect other trigger types. Override `routes()`:

```ts
routes(): Route {
    const route = super.routes();

    route.http().get('/appointments/:id').do(async (params, trigger) => { /* ... */ });
    route.mq().queue('appointment-booked').do(async (message, trigger) => { /* ... */ });
    route.timer('reminders').do(async (_params, trigger) => { /* ... */ });
    route.sms().anyFrom().to('+15550000001').do(async (sms, trigger) => { /* ... */ });
    route.connector('reception').event('reaction.added').do(async (event, trigger) => { /* ... */ });

    return route;
}
```

## Trigger context

A handler gets it as `context`, a route as `trigger.context`. Use it to reach infrastructure and other services:

```ts
const { doc, kv, blob, mq, sms, email, sql, vault, log, service, connector } = context; // in a route: trigger.context
```

Using the context, rather than `this` or global lookups, keeps handlers independent of the service instance and easy to test. It also resolves everything through the runtime that owns the service, which matters as soon as a process has [more than one](./platform-runtime.md).

Source-specific data is also available, for example `trigger.context.mqContext?.message` for queue routes. `trigger.context.identity` says who called: the user, or, for calls between processes, the calling workload. See [`identities`](../configuration/identities.md).

## When a route fails

A handler answers its caller, so its errors become the answer, the same on every transport: a `PlatformError` with its code and status; anything else as `INTERNAL_ERROR` (500), its message only in the log, under the `traceId` the caller gets ([errors](../reference/errors.md)). Queue, timer, SMS, email, webhook and connector routes have no caller to answer. Their errors are **thrown to whatever delivered the trigger**, which is what makes retries, redelivery and dead letters possible:

| Route | A route that throws |
|---|---|
| Queue | Retried and dead-lettered as configured in [`mqs[].routes`](../configuration/mqs.md). Without a policy, the error is logged and the broker gets the message back |
| Connector event | Retried and dead-lettered as configured in [`connectors[].events`](../configuration/connectors.md) |
| Timer | Logged, counted in `platform_timer_failures_total` and shown in `Platform.inspect().timers`. The next run happens as scheduled |

`route.…do(fn).error((trigger, error) => …)` handles an error in the route itself. An error that's handled there isn't thrown.

## Queue and connector routes

Queue routes and connector routes are delivered through `mqs`. The service needs an `mqs[].use` entry:

```yaml
mqs:
  - name: DEFAULT
    type: memory
    use:
      - ReceptionService
```

Connector routes get retries and a dead-letter queue from the connector's configuration. See [Connectors](./connectors.md).
