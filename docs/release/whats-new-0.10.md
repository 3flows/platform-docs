---
title: What's new in 0.10
sidebar_label: What's new in 0.10
---

# What's new in 0.10

0.9 brought into the platform what every application otherwise writes itself; 0.9.6 added governance and trust.
0.10 makes the API **one language** before 1.0, and makes every record **a tenant's**. It is breaking on purpose,
once: every change is a compile error or a validation error that names the new form, and a codemod rewrites most of
it. Nothing of 0.9 is kept for compatibility.

## 0.10.1: a security fix

A service's `auths` (and a server's `auth`) now hold at its **root** too. Before, without `includes`, they covered every
path but `/`: a route `GET /` under a basepath (`/catalog`, `/catalog/`) answered **without a token**. Update to 0.10.1
(`yarn up @3flows/platform`, and `@3flows/intelligence` 0.10.1, which is built on it) where a service has a route at its
root and `auths` without `includes`. A root that is to stay open says so: `excludes: [/]`.

```sh
yarn add @3flows/platform@^0.10.0
```

Upgrading? The [migration guide](./migration-0.9.6-to-0.10.md) lists every change, and
[`platform-codemod`](../reference/codemod.md) runs **before** you upgrade, with 0.9 still installed.

## The short version

|                | 0.9                                                                                           | 0.10                                                                                                        |
| -------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A handler      | `handler(name, input, output, async (input, trigger) => trigger.ok(x), description, options)` | **`handler(name).describe(…).input(…).output(…).reads().do(async (input, call) => x)`**                     |
| What it does   | Unsaid                                                                                        | **`.reads()`, `.changes()`, `.destroys()`**: GraphQL Query or Mutation, MCP hints, safe retries             |
| Its failures   | `throw new PlatformError(…)` anywhere                                                         | **`.errors({ SLOT_TAKEN: 409 })`** and `call.fail('SLOT_TAKEN')`: OpenAPI responses, the tool's description |
| Files, streams | `trigger.setReadable(…)`                                                                      | **`.file()`**, **`.stream('text/event-stream')`**: returned, like any answer                                |
| Error codes    | Three styles, many plain `Error`s                                                             | **`UPPER_SNAKE`** everywhere, on every transport, in one [reference](../reference/errors.md)                |
| Operations     | `delete`, `drop`, `remove`; `list`, `all`, `values`                                           | **One verb each**: `delete()`, `all()`, …                                                                   |
| GraphQL        | Every handler a Query, `_id`, `shardKey`, dates as `Float`, `addCustomer`                     | **By what it does**, `id: ID!`, no `shardKey`, `DateTime`, `createCustomer`, `input:`                       |
| Configuration  | Any keys                                                                                      | **`schema: 1`**, and keys checked against it                                                                |
| Tenants        | A label of an instance                                                                        | **Every record is a tenant's**, on every level, without code                                                |

## Handlers as a chain

```ts
handler("bookAppointment")
  .describe("Books an appointment and confirms it by SMS")
  .input(BookAppointment)
  .output(Appointment)
  .changes()
  .errors({ SLOT_TAKEN: 409 })
  .do(async (input, { context, fail }) => {
    if (await taken(input.at)) fail("SLOT_TAKEN", `${input.at} is taken`);
    return await book(context, input);
  });
```

- The answer is what `do` returns; the call (`{ context, signal, tenant, fail, tooManyRequests }`) is everything
  else a handler needs. Each step returns a copy: a chain is a template.
- `.file()` answers `{ stream | buffer, name, type }`; `.stream(type)` answers a `Readable` or an async iterable
  as it comes, and anything else as usual (an endpoint that streams when asked to).
- `.around(fn)` runs around `do`: Intelligence's tools run in their turn with it.
- `.tool({ name, requiresConfirmation, grounded, tags })` says what a model sees.
- A route takes a finished handler: a chain without `.do(fn)` is refused where it is written.

See [Services and routes](../concepts/services-and-routes.md).

## Tenants

```yaml
tenants:
  type: http # the catalog: memory, docs, or a control plane
  level: P1 # P0 | P1 | P2 (a container per tenant) | P3 (a runtime per tenant)
  app: billing
  claim: org_id # where a request's verified token names its tenant
  url: https://control.example/tenants
```

- **Every section keeps tenants apart**: docs and entities, SQL (row by row, Postgres row-level security), KV,
  queues, blobs, vectors, vaults, journals (a chain per tenant). The code stays as it is.
- **A call knows its tenant**: from the token, a message, a connector's account (`externalIds`), or the runtime's
  only one. No tenant on tenant data is `TENANT_REQUIRED`, never an unfiltered read.
- **Shared data** (`shared: true`) is read by everyone and written in `system()`; work across tenants asks for
  `context.system({ reason })`, timers run `forEachTenant()`.
- **One customer, nothing to do**: a runtime of one tenant works as before. The codemod writes one into each
  configuration.
- **Data of before 0.10** moves with `platform-tenant migrate` (`--dry-run` first); `platform-tenant discover` says
  what there is.

See [tenants](../configuration/tenants.md).

## Errors

Every error a caller can meet has an `UPPER_SNAKE` code: `INVALID_INPUT` with `errors` (where, never the values
sent), `NOT_FOUND`, `POLICY_DENIED`, `TENANT_MOVING` with `Retry-After`, an application's own `SLOT_TAKEN`. HTTP
answers a problem (`code`, `errors`), JSON-RPC an error with the same `data`, MCP a tool result with
`structuredContent`. In code: `isNotFound(error)`, `error.code`, never `instanceof`. See [Errors](../reference/errors.md).

## GraphQL

- Handlers by what they do: `.reads()` is a Query, the rest Mutations, with one `input:` argument.
- Entities as a client sees them: `id: ID!`, `DateTime`, no `shardKey`, `createCustomer` / `updateCustomer` /
  `deleteCustomer`, descriptions for what is generated.
- Platform's own endpoints (`ping`, `health`, `metrics`, `openapi`) are HTTP only.
- `GET <path>/schema.graphql`: the SDL, for code generators (where introspection is on).

## The codemod

```sh
yarn dlx -p @3flows/platform@0.10.0 platform-codemod 0.10 --dry
```

It rewrites positional handlers (and Intelligence's tools) into chains, renames methods by their type, error codes,
configuration keys and GraphQL documents, adds `schema: 1` and a tenant to every configuration, and leaves a
`// platform-0.10:` note where a person decides (`reads()?`). It migrated Intelligence, the connectors, the skills,
the samples and a production application; what it got wrong there is tested now.
