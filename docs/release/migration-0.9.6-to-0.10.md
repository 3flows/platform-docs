---
title: Migrating from 0.9.6 to 0.10
sidebar_label: Migration 0.9.6 → 0.10
---

# Migrating from 0.9.6 to 0.10

0.10 makes Platform's API one language before 1.0. It is breaking on purpose, once: every rename below is a compile
error or a validation error that names the new form, never a silent change. [`platform-codemod 0.10`](../reference/codemod.md) rewrites most of it, run **before** upgrading (`yarn dlx -p @3flows/platform@0.10.0-next.3 platform-codemod 0.10`, with 0.9 still installed); this page lists everything, for review.

0.10 is in preview (`next`, `0.10.0-next.3`). What it brings, in short: [What's new in 0.10](./whats-new-0.10.md).

## Tenants

Every runtime has tenants: `tenants` is required (`CONFIGURATION_TENANTS_MISSING`). Every record is a tenant's, on
every level ([tenants](../configuration/tenants.md)).

1. **`npx platform-codemod 0.10`** adds a catalog of one tenant to each configuration (memory, a generated UUIDv7, P1).
   A runtime of one tenant works as before: every call is that tenant's, its containers and raw SQL its own.
2. **`npx platform-tenant migrate --config platform.yml --tenant <id> --dry-run`**, then without `--dry-run`: the data
   of before moves into the tenant's layout ([what, how](../reference/cli.md#platform-tenant-migrate)). Stop the
   application first; drain nothing by hand: the tool drains the queues.
3. **By hand**:
   - **SQL tables made after the migration** need the tenant's column, and keys with it: `PRIMARY KEY ("tenantId", id)`.
   - **The app's own secrets** (API keys) go into a vault entry with `shared: true` (`<app>/shared/<path>`); a plain
     entry's secrets are the tenant's. What the configuration references (`${{ vault:… }}`) stays where it is.
   - **docs and sqls on Postgres**: separate databases (both name their containers `app1`, `app1_4711`).
   - **MongoDB journals**: an admin drops the index `journal_sequence` (the journal's user may not); Platform makes
     `journal_tenant_sequence`.
   - **MongoDB vector search**: the search index of each new collection, with `{ "type": "filter", "path":
     "metadata.tenantId" }`.
   - **App names** (`tenants.app`) have no hyphen.

## One word per operation

`delete()` deletes what the chain points to, with the selection first. `add()`/`remove()` change membership.
`all()` returns everything selected. What a backend can't do throws `OPERATION_UNSUPPORTED` (501).

| 0.9.6 | 0.10 |
|---|---|
| `doc().drop()`, `collection.drop()`, `document.remove()` | `delete()` |
| `collection.remove(query)` | `collection.find(query).delete()` (not after `limit`, `skip`, `sort`) |
| `collection.createIndex(spec, { name })` · `dropIndex(name)` · `listIndexes()` | `collection.index(name).create(spec)` · `.delete()` · `collection.indexes()` |
| `kv().drop(namespace)` | `kv().namespace(name).delete()` |
| `bracket.drop()`, `pair.remove()` | `delete()` |
| `blob().drop(name)` | `blob().container(name).delete()` |
| `vector().drop(name)` | `vector().index(name).delete()` |
| `vector().index(n).ids([...]).delete()` | unchanged: the selection's documents |
| `wiki().drop(name)`, `drive().drop(name)` | `space(name).delete()` |
| SQL `row.remove()` | `row.delete()` |
| SQL `table.createIndex(name, columns)` · `dropIndex(name)` · `listIndexes()` | `table.index(name).create(columns)` · `.delete()` · `table.indexes()` |
| SQL `table.delete().where(…)`, `table.drop()`, `sql.drop()` | unchanged: SQL's own statements |
| `list()` on drive, wiki and registry chains | `all()` |

**Watch out:** deleting a drive space on Google Drive, SharePoint or Dropbox answered `false`; it throws now.

## Names

| 0.9.6 | 0.10 |
|---|---|
| `initialise(…)` on providers, `initialised`, `serialised`, `normalised…` | `initialize(…)`, `initialized`, `serialized`, `normalized…` |
| `timer.runImmediatly(…)` | `timer.runImmediately(…)` |
| `trigger.setReadble(…)` | `trigger.setReadable(…)` |
| `policy.user(…)` | `policy.principal(…)` |
| KV `existsSync`, `valueSync`, `setSync`, `addSync`, `containsSync`, `filterSync`, `mapSync`, `typeSync`, `removeSync`, `orElseSync` | the asynchronous ones (`exists()`, `value()`, …) |
| `Platform.get(…)`, `has`, `set`, `register`, `start`, `stop`, `ready`, `describe`, `serviceCount`, … | `Platform.runtime().get(…)` and so on (tests; applications use `trigger.context`) |
| `SMS`/`Email`/`Webhook`/GraphQL `ServiceConfiguration` (unexported) | `SMSServiceConfiguration`, `EmailServiceConfiguration`, `WebhookServiceConfiguration`, `GraphQLServiceConfiguration` |
| `DefaultHttpConfiguration`, `DefaultKVsConfiguration` and the other `Default*Configuration` values | not exported: Platform's defaults, not API |

## Configuration

Every configuration starts with `schema: 1`, the format of Platform's sections ([the schema](../configuration/overview.md#the-schema)). Without it the runtime doesn't start (`CONFIGURATION_SCHEMA_MISSING`); a configuration of 0.9 is told what it is, with each key of before. The codemod adds it: to `.yml` files, to the YAML of `Configuration.parse(…)` and to `new Configuration({ … })` where they are literals. A configuration made otherwise (in a function, from several parts, written at runtime) gets it by hand.

An old key fails validation with `CONFIGURATION_KEY_RENAMED`, the new name and the schema since which.

| 0.9.6 | 0.10 |
|---|---|
| `https[].wellknown` | `https[].wellKnown` |
| `https[].wellknown[].disabled: true` | `https[].wellKnown[].enabled: false` |
| `services[].wellknown` | `services[].wellKnown` |
| `admins[].readonly` | `admins[].readOnly` |
| `sqls[].parameters.readonly` (SQLite) | `sqls[].parameters.readOnly` |
| `timers[].runImmediatly` | `timers[].runImmediately` |

## Services

- A service that overrides `ping`, `version`, `health` or `log` writes a method (`async ping() { … }`), not a property
  (`ping = async () => …`): they are methods of `GenericService` now.
- The admin API's summary answers `readOnly`.

## Error codes

Every code Platform defines is `UPPER_SNAKE`, with no aliases. Code that compares codes (`error.code === …`,
`decision.code`, `inspect()`, metric labels, alerts) changes:

| 0.9.6 | 0.10 |
|---|---|
| `policy-not-configured`, `policy-evaluation-failed`, `policy-entrypoint-missing`, `policy-decision-shape-invalid`, `policy-constraint-conflict`, `policy-obligation-unfulfilled` | `POLICY_NOT_CONFIGURED`, `POLICY_EVALUATION_FAILED`, `POLICY_ENTRYPOINT_MISSING`, `POLICY_DECISION_SHAPE_INVALID`, `POLICY_CONSTRAINT_CONFLICT`, `POLICY_OBLIGATION_UNFULFILLED` |
| `policy-bundle-<reason>`, `policy-bundle-missing` | `POLICY_BUNDLE_<REASON>`, `POLICY_BUNDLE_MISSING` |
| `artifact-<reason>` (`-signature`, `-type`, `-invalid`, `-not-yet-valid`, `-expired`, `-scope`, `-downgrade`, `-unsupported`, `-unreadable`) | `ARTIFACT_<REASON>` (`ARTIFACT_SIGNATURE`, …) |
| Validation: `artifact-source-invalid`, `artifact-type-missing`, `artifact-keys-invalid`, `artifact-remember-kv-missing`, `journal-entity-read-only`, `remote-address-missing`, `remote-authorization-conflict`, `crypto_below_strict_policy` | `ARTIFACT_SOURCE_INVALID`, `ARTIFACT_TYPE_MISSING`, `ARTIFACT_KEYS_INVALID`, `ARTIFACT_REMEMBER_KV_MISSING`, `JOURNAL_ENTITY_READ_ONLY`, `REMOTE_ADDRESS_MISSING`, `REMOTE_AUTHORIZATION_CONFLICT`, `CRYPTO_BELOW_STRICT_POLICY` |
| Validation: `unresolved_vault_reference`, `vault_reference_in_vaults`, `vault_reference_siblings` | `VAULT_REFERENCE_UNRESOLVED`, `VAULT_REFERENCE_IN_VAULTS`, `VAULT_REFERENCE_SIBLINGS` |
| Validation, Zod's: `invalid_type`, `unrecognized_keys`, … | `INVALID_TYPE`, `UNRECOGNIZED_KEYS`, …; Zod's name in `zodCode` |
| Ping: `NOT_INITIALISED` | `NOT_INITIALIZED` |

A policy's own codes (Rego, Cedar) and OAuth's (`invalid_grant`) are not Platform's: unchanged.

## Errors on the wire

| | 0.9.6 | 0.10 |
|---|---|---|
| An error that is no `PlatformError`, over HTTP, JSON-RPC, WebSocket, GraphQL | `500` with **its message** | `INTERNAL_ERROR` (500), a generic message and `traceId`; the message and stack are in the log under that trace id |
| A `PlatformError` from `service(n).method(m).call()` or `jsonrpc()` | a plain `Error` (`Error calling …`), code and status lost | the `PlatformError` again: `code`, `status`, `details` |
| JSON-RPC `error.data` | the error's `details` (for invalid input: Zod's error) | `{ status, details }`; invalid input `{ status, errors: [{ path, message }] }` |
| An MCP tool's error | `Tool call failed`, `Tool call failed: invalid input` | `CODE: message`, and `structuredContent: { code, status, message, details }` |
| GraphQL errors | the message | `extensions: { code, status, details }` |
| A handler or MCP tool that isn't there | a plain error | `NOT_FOUND` (404) |
| A service that is nowhere (`Service X is not available locally, remotely, or through discovery`) | `ReferenceError` | `SERVICE_UNAVAILABLE` (503) |
| Platform's own errors at runtime (an empty id, `one()` without rows, a missing secret, raw SQL on memory SQL, …) | plain `Error`s (`TypeError`, `ReferenceError`, `RangeError`): 500 | `INVALID_ARGUMENT` (400), `NOT_FOUND` (404), `NOT_CONFIGURED` (500), `INVALID_STATE` (409), `BACKEND_FAILED` (502), `OPERATION_UNSUPPORTED` (501). The messages are the same |

**Watch out:**

- A client that showed `detail` of a 500 to its user now shows the generic message. For development,
  `triggering.exposeInternalErrors: true` brings the message back (not in production under `triggering.strict`).
- Code that caught `ReferenceError`, `TypeError` or `RangeError` from Platform checks the code instead:
  `error instanceof PlatformError && error.code === 'NOT_FOUND'` (or `isNotFound(error)`).
- A test that expected `Tool call failed: invalid input` expects `INVALID_INPUT: Invalid input for MCP tool <name>`.

## Handlers

A handler is a chain, and its answer is what it returns. The positional form doesn't compile any more.

```ts
// 0.9.6
handler('cancelAppointment', t.object({ id: t.string() }), Cancelled, async ({ id }, trigger) => {
    const found = await Appointments.findById(id);
    if (!found) return trigger.notFound(`There is no appointment ${id}`);
    await found.delete();
    await trigger.ok({ id, cancelled: true });
}, 'Cancel an appointment', { retry: 'safe' });

// 0.10
handler('cancelAppointment')
    .describe('Cancel an appointment')
    .input(t.object({ id: t.string() }))
    .output(Cancelled)
    .destroys()
    .idempotent()
    .errors({ NOT_FOUND: 404 })
    .do(async ({ id }, { fail }) => {
        const found = await Appointments.findById(id);
        if (!found) return fail('NOT_FOUND', `There is no appointment ${id}`);
        await found.delete();
        return { id, cancelled: true };
    });
```

| 0.9.6 | 0.10 |
|---|---|
| `handler(name, input, output, fn, description?, options?)` | `handler(name).describe(…).input(…).output(…).do(fn)` ([handlers](../concepts/services-and-routes.md#handlers)) |
| `trigger.ok(x)` | `return x` |
| `trigger.error(new PlatformError(m, 'C', s))`, `trigger.notFound(m)` | `fail('C', m)` with `.errors({ C: s })`; `fail('NOT_FOUND', m)` with `NOT_FOUND: 404` |
| `trigger.tooManyRequests(message, seconds)` | `tooManyRequests(seconds, message)` |
| `trigger.context`, `trigger.signal`, `trigger.timeout` in a handler | `context`, `signal`, `timeout` of the call: `.do(async (input, { context }) => …)` |
| `t.object({}).optional()`, `t.void()` as input | no `.input()` |
| `t.void()` as output | no `.output()` |
| `{ retry: 'safe' }` | `.idempotent()` |
| `tool.readOnly`, `tool.destructive` | `.reads()`, `.destroys()` (`.tool` can still say otherwise) |
| `attachHandlerMetadata(handler, { tool })` | `.tool({ … })` |
| `getHandlerMetadata(handler)?.tool` | unchanged; it adds `readOnly`, `destructive`, `requiresConfirmation` from what the handler does |
| `handler.options` | `handler.effect`, `handler.idempotent`, `handler.errors` |
| `handlers = () => [ … ]` | `handlers() { return [ … ]; }` (the property still works) |
| `trigger.setReadable(stream, meta)` in a handler | `.file()`, returning `{ stream \| buffer, name, type, size? }` |
| `trigger.setReadable(events, { mimeType: 'text/event-stream' })`, a stream that isn't a file | `.stream('text/event-stream')`, returning the stream (a `Readable` or an async iterable) |

**Watch out:**

- A handler that doesn't say whether it `reads()`, `changes()` or `destroys()` gets a warning at startup; under
  `triggering.strict` the runtime doesn't start.
- A flow step with `retry` over a handler of the same runtime that changes something and isn't `idempotent()`: a
  warning; under `triggering.strict`, an error.
- `do` takes an `async` function.
- Write `return fail(…)` where TypeScript should know the value is there afterwards.
- MCP tools of `reads()` handlers have `readOnlyHint` and `idempotentHint`; their descriptions end with the declared
  codes.
- JSON-RPC validates the answer now, as HTTP did (`INVALID_OUTPUT`).
- A file answer over HTTP has `Content-Disposition: attachment; filename="…"`.
- `Service.call` is a method.

## GraphQL

| 0.9.6 | 0.10 |
|---|---|
| Every handler a `Query` field | `.reads()` handlers in `Query`, `.changes()` and `.destroys()` in `Mutation` |
| `ping`, `metrics`, `version`, `health`, `openapiJson`, `openapiYml` in every schema | gone: HTTP endpoints |
| `bookAppointment(parameter: BookAppointmentInput)` | `bookAppointment(input: BookAppointmentInput!)` |
| `BookAppointment`, `ListAppointments` (types named after the handler) | `BookAppointmentResult`, `ListAppointmentsResult`; or the schema's `.meta({ id })`, one type wherever it is used |
| `[T]`, `{ totalCount: Int, elements: [T] }` | `[T!]!`, `{ totalCount: Int!, elements: [T!]! }`; required fields `!` |
| A handler without output: `Boolean` (null) | `Boolean!`: `true` |
| `_id: String` | `id: ID!` |
| `shardKey` on every entity, argument and input | only with `entities[].sharded: true` |
| `created: Float`, `updated: Float` (milliseconds) | `DateTime!` (ISO 8601) |
| `.datetime()` strings as `String` | `DateTime` |
| `FindInput.datetime: Int` (milliseconds) | `DateTime` |
| `addCustomer` | `createCustomer` |
| `assignCustomerToAppointment(…, customerID)` | `…(…, customerId)` |
| an `entities` entry of a domain's entity replaced what the domain said | it adds to it |

The codemod rewrites GraphQL documents in strings, templates and `.graphql` files: `parameter:` → `input:`,
`customerID` → `customerId`, and the fields with an alias, so that what reads the answer reads the same keys:
`_id` → `_id: id`, `addCustomer(…)` → `addCustomer: createCustomer(…)`. It leaves a note at `shardKey`. A query of a
handler that is now a mutation (`{ bookAppointment(…) }` → `mutation { … }`) it can't know: the schema says it.

## Removed without replacement

0.10 deprecates nothing: what is gone is gone.

| 0.9.6 | 0.10 |
|---|---|
| `Configuration.instance(path)`, `Configuration.read(path)`, `Configuration.reset()` | `Configuration.parse(readFileSync(path, 'utf8'))`; the runtime loads its own through its configuration provider |

## Experimental

Crypto, policies (Cedar, bundles), artifacts, journals and `service(name).http()` are `@beta` in the API report:
they may still change in a minor version. Everything else is covered by semver from 1.0.
