---
title: Error and validation codes
---

# Error and validation codes

Platform errors are `PlatformError`s, with a `code`, an HTTP `status` and optional `details`. Every code is
`UPPER_SNAKE`, and every transport answers an error the same way:

| Transport | A `PlatformError` | Any other error |
|---|---|---|
| HTTP | An RFC 9457 problem with `code`, `status`, `detail` (its message) | `500`, `code: INTERNAL_ERROR`, a generic `detail` and `traceId` |
| WebSocket | `{ code, status, message, details }` | `{ code: INTERNAL_ERROR, status: 500, message }` |
| JSON-RPC | `error: { code, message, data: { status, details } }` | `error: { code: INTERNAL_ERROR, …, data: { status: 500, traceId } }` |
| `service(name)…call()`, `jsonrpc()` | The `PlatformError` again: its `code`, `status`, `details` | A `PlatformError` `INTERNAL_ERROR` |
| `service(name).http()` | The problem as a `PlatformError` with its `code`, `status` and `detail` | The same, `INTERNAL_ERROR` |
| MCP tool | `isError`, the text `CODE: message`, `structuredContent: { code, status, message, details }` | `Tool call failed (INTERNAL_ERROR, trace …)` |
| GraphQL | `message`, `extensions: { code, status, details }` | `extensions: { code: INTERNAL_ERROR, status: 500, traceId }`. Apollo's own errors keep theirs (`GRAPHQL_VALIDATION_FAILED`, …) |
| Queue, timer, event | The delivery fails: the retry policy decides | The same |

```json
{
    "type": "about:blank",
    "title": "Conflict",
    "status": 409,
    "detail": "the slot was taken in between",
    "instance": "/appointments/a-1",
    "code": "SLOT_TAKEN"
}
```

| Member | |
|---|---|
| `title` | The HTTP reason phrase of the status |
| `detail` | The error's message; generic for `INTERNAL_ERROR` |
| `code` | The code. Read this, not `title` or `detail` |
| `errors` | For invalid input (`INVALID_INPUT`) only: `[{ path, message }]`, such as `messages.0.role`. Never the values sent |
| `traceId` | For `INTERNAL_ERROR` only: the trace id under which the log has the error's message and stack |

```ts
try {
    await this.kv().bracket('rate').key(user).increment();
} catch (error) {
    if (error instanceof PlatformError && error.code === 'KV_OPERATION_UNSUPPORTED') …
}
```

## Internal errors

An error that is no `PlatformError` is a bug, or a failure nobody named: its message can say what the caller must
not know (a host, a statement, a path). The caller gets `INTERNAL_ERROR` and a `traceId`; the log line has the same
trace id, the message and the stack:

```text
[ERROR] … INTERNAL_ERROR (trace 4bf92f3577b34da6a3ce929d0e0e4736) Error: connect ECONNREFUSED db-internal:5432
    at …
```

For development, `triggering.exposeInternalErrors: true` sends the message along. Platform warns when it starts with
it; under `triggering.strict` in production (`instance.labels.environment: production`, or `NODE_ENV=production`)
it doesn't start (`INTERNAL_ERRORS_EXPOSED`).

## General codes

What Platform's own APIs raise at runtime, where no module has a code of its own. A plain `Error` that Platform
still throws is an invariant (a bug), and is `INTERNAL_ERROR` for a caller.

| Code | Status | Meaning | Do |
|---|---|---|---|
| `INVALID_ARGUMENT` | 400 | An API was called with what it can't take: an empty id, a query that is no object, a negative limit | Check what the handler passes on; often the caller's input |
| `NOT_FOUND` | 404 | What was asked for isn't there: `one()` without rows, a secret, a drive item, a wiki page, a handler, an MCP tool | |
| `NOT_CONFIGURED` | 500 | What the call needs isn't configured: a policy, an IDP, a vault, an embedding function, an entry of a section | Configure it |
| `INVALID_STATE` | 409 | Not now: not initialized, not running, already there, deleted, a folder that isn't empty | |
| `BACKEND_FAILED` | 502 | An external system refused or failed: Confluence, Microsoft Graph, a vault, Memcached's protocol | See the message, and the system |
| `OPERATION_UNSUPPORTED` | 501 | The backend can't do it (raw SQL on memory SQL, `zip` on S3, deleting a Google Drive space) | Use a backend that can |
| `INTERNAL_ERROR` | 500 | Anything else; see above | Find the `traceId` in the log |

## Runtime errors

### Contracts and requests

| Code | Status | Meaning | Do |
|---|---|---|---|
| `INVALID_INPUT` | 400 | The input doesn't fit the handler's input schema | Fix the caller; `details` lists the issues |
| `INVALID_OUTPUT` | 500 | The handler answered something its output schema doesn't allow | Fix the handler |
| `PAYLOAD_TOO_LARGE` | 413 | The request body exceeds the server's limit | Send less, or raise the limit of the `https` entry |
| `TOO_MANY_REQUESTS` | 429 | `trigger.tooManyRequests(...)`. `details.retryAfterSeconds`, and `Retry-After` over HTTP | Wait, then try again |
| `PLATFORM_ERROR` | 500 | A `PlatformError` without a code of its own | Give it one |
| `UNKNOWN_CONFIGURATION_SECTION` | 500 | At startup: a top-level section no service is started for, with "Did you mean …?" | Fix the name, or list the package that brings it under `modules` |
| `FORBIDDEN` | 403 | A registration under an owner label by someone else (`registries[].owner`) | Register with the identity the label names |

### Services

| Code | Status | Meaning | Do |
|---|---|---|---|
| `SERVICE_AUTHORIZATION_CONFLICT` | 500 | An `Authorization` header beside a workload identity, which sends its own | Remove the header, or set `propagation.serviceCalls: none` |
| `SERVICE_HTTP_UNAVAILABLE` | 404, 500 | `service(name).http()` found no HTTP address: 404 when the service isn't found locally, in `remotes` or through discovery; 500 when its remote has no `http` | Set `remotes[].http` |
| `SERVICE_JSONRPC_UNAVAILABLE` | 500 | A JSON-RPC call (`.method(…)`) to a remote with only `http` | Call it with `.http()`, or give it `url` |
| `SERVICE_UNAVAILABLE` | 503 | A JSON-RPC call to a service that isn't local, in `remotes` or in discovery. `details.service`, `details.version` | Add it to `remotes`, or register it |
| `SERVICE_HTTP_NO_BODY` | 502 | `stream()` of an answer without a body | Check the route |
| `FLOWS_NOT_CONFIGURED` | | `this.flow(...)` without a `flows` section | Add `flows` |
| `PIPELINE_NOT_DEFINED` | 404 | `this.pipeline(name)` of a pipeline that isn't registered | Register it under `pipelines` |
| `PIPELINE_PAUSED` | 409 | The pipeline is paused | Resume it |

### Policies

| Code | Status | Meaning |
|---|---|---|
| The decision's code, else `POLICY_DENIED` | 403 | `authorize()` got anything but a permit (`PolicyDeniedError`). `details` has its `effect`, `code` and `policy`; `error.decision` the whole decision |

A decision's `code` (not an error) names why it didn't permit:

| Decision code | Effect | Meaning |
|---|---|---|
| `POLICY_NOT_CONFIGURED` | not applicable | The service lists no policies |
| `POLICY_EVALUATION_FAILED` | indeterminate | The engine failed |
| `POLICY_ENTRYPOINT_MISSING` | indeterminate | The requested package or rule isn't in the policy |
| `POLICY_DECISION_SHAPE_INVALID` | indeterminate | The answer isn't a decision, or its constraints don't fit `constraints(schema)` |
| `POLICY_CONSTRAINT_CONFLICT` | indeterminate | Several permits have different values for a constraint without a `merge` rule |
| `POLICY_OBLIGATION_UNFULFILLED` | deny | A permit has an obligation the caller doesn't `fulfils(...)` |
| `POLICY_BUNDLE_MISSING` | indeterminate | The policy's bundle isn't active (yet) |
| `POLICY_BUNDLE_EXPIRED` | indeterminate | The bundle is past its `graceUntil` |

### Signed artifacts and policy bundles

The same reasons apply to `artifacts` (`ARTIFACT_…`) and `policyBundles` (`POLICY_BUNDLE_…`). They appear in `inspect()` as the last attempt's code, in the `…rejected` events, and in the `code` label of `platform_artifact_activations_total`.

| Code | Meaning |
|---|---|
| `…_SIGNATURE` | No trusted key verifies it, or its algorithm isn't allowed by `crypto.signatures` |
| `…_TYPE` (artifacts) | Its type isn't the source's: in the header (`typ`) or in what's signed |
| `…_INVALID` | Not a JWS, or not an envelope; its content doesn't fit the consumer's schema; a policy in it doesn't compile |
| `…_NOT_YET_VALID` | Before its `validFrom` |
| `…_EXPIRED` | After its `validUntil` (and `graceUntil`) |
| `…_SCOPE` | Its `scope` isn't this instance's, or lacks what `requireScope` asks |
| `…_DOWNGRADE` | Not above the active version, below `minVersion` or the remembered floor, or a different artifact with the same version |
| `…_UNSUPPORTED` | It uses something this runtime doesn't have |
| `…_UNREADABLE` | The source can't be read, or `remember.kv` can't be read |

### Journals

| Code | Status | Meaning | Do |
|---|---|---|---|
| `JOURNAL_UNAVAILABLE` | 503 | The entry wasn't written: the journal isn't ready, or the store failed. What needed it doesn't happen | See `inspect().journals[].reason` |
| `JOURNAL_PRODUCER_UNKNOWN` | 403 | A service without a journal key writes to a journal that requires signed entries | Give it `services[].journal.key` |
| `JOURNAL_INVALID` | 400 | The entry's data doesn't fit its type's schema | Fix the data |
| `JOURNAL_NOT_COVERED` | 409 | `prove` or `consistency` beyond what a checkpoint covers | Wait for the next checkpoint |
| `JOURNAL_APPEND_ONLY` | 405 | A save or delete through the journal's entity | Only `append()` writes |
| `JOURNAL_NOT_READY` | | In a ping: the journal was cut or changed, a checkpoint doesn't verify, or the store user has too many rights in production | Investigate: that's what the journal is for |

### Tenants

| Code | Status | Meaning | Do |
|---|---|---|---|
| `TENANT_ID_INVALID` | 400 | A tenant ID that doesn't fit into physical names: lowercase letters, digits, single hyphens, and `<app>_<id>` within 63 characters | Choose another, or let one be generated (a UUIDv7) |
| `TENANT_NOT_FOUND` | 404 | The catalog has no tenant of the ID | |
| `TENANT_EXISTS` | 409 | A tenant of the ID is in the catalog already | |
| `TENANT_REQUIRED` | 403 | Tenant data (a collection, a document) in a call that works for no tenant and isn't `system()` (TC-1) | Call with a token naming the tenant, or `context.system({ reason })` |
| `TENANT_RUNS_FAILED` | 500 | A run for every tenant (`forEachTenant()`) failed for some: the others ran; `details` names whom | See the log lines of those tenants |
| `TENANT_RAW_UNSCOPED` | 403 | Raw SQL in a tenant's call without `$tenant` | Say how the statement keeps to the tenant: `WHERE tenantId = $tenant` |
| `TENANT_MISMATCH` | 403 | The request names a tenant its token doesn't allow: a header beside the token's tenant, outside its list or its organization's tenants; or a header alone. A document naming another tenant | Send the tenant the token is for |
| `TENANT_NOT_HERE` | 421 | The token's tenant isn't in this runtime's catalog | Ask the control plane where it is |
| `TENANT_MOVING` | 503 | A change while the tenant moves (reads go on); `Retry-After` | Try again |
| `TENANT_READ_ONLY` | 409 | A change of a read-only tenant | |
| `TENANT_DELETING` | 410 | Anything for a tenant being deleted | |
| `TENANT_ISSUER_UNBOUND` | 403 | `tenants.issuers: bound`, and the token's tenant is bound to no issuer | Bind the tenant to its issuers in the catalog |
| `TENANT_STATUS_REQUIRED` | 409 | Exporting, importing or forgetting a tenant in a status that doesn't allow it (`details.required`) | Set the tenant `moving`, `readOnly` or `deleting` first |
| `TENANT_SYSTEM_DENIED` | 403 | `system()` of a service without `services[].system: true` | |
| `TENANT_SYSTEM_REQUIRED` | 403 | `asTenant()` outside `system()`; a container's operation (an index) in a tenant's call | Do it in `context.system({ reason })` |

### Settings

| Code | Status | When | What to do |
|---|---|---|---|
| `SETTINGS_INVALID` | 400 | Settings that don't fit the declared schema (`details.issues` with the paths); a gate (`.when(path)`) on no boolean setting, at start | Fix the values, or the gate's path |
| `SETTINGS_NOT_ENTITLED` | 403 | A save switches on what the tenant isn't entitled to (`details.refused`) | Entitle the tenant in the catalog, or leave it off |
| `SETTINGS_DISABLED` | 403 | A handler gated by a setting that is off for the call's tenant (`details.setting`) | Switch it on in the tenant's settings |

### Docs

| Code | Status | Meaning | Do |
|---|---|---|---|
| `DOCS_DELETE_SELECTION` | 400 | `find(query).delete()` after `limit`, `skip` or `sort`: what a delete deletes is the query, not a page | Delete by the query alone |

### Key-value stores

| Code | Status | Meaning | Do |
|---|---|---|---|
| `KV_OPERATION_UNSUPPORTED` | 501 | `increment` or `compareAndSet` on a store without them | See `kv.capabilities()` |
| `KV_TYPE_MISMATCH` | 400, 409 | A delta that isn't a whole number (400); a value that isn't one (409) | |
| `KV_OUT_OF_RANGE` | 409 | The result is outside the safe range of whole numbers | |
| `KV_CONFLICT` | 409 | The key changed under the operation 16 times | Try again |
| `KV_NAMESPACE_REQUIRED` | 400 | `kv().delete()` without `namespace(name)`: a store is not deleted whole | Name the namespace |

### Crypto

| Code | Status | Meaning |
|---|---|---|
| `CRYPTO_POLICY` | 500 | `CryptoPolicyError`: a request below the mode under `strict`; `require` without post-quantum groups in OpenSSL; an identity with a classical key under `signatures: require` |

### Connectors

| Code | Status | Meaning |
|---|---|---|
| `CONNECTOR_ERROR` | 500 | A connector failed |
| `CONNECTOR_CONFIGURATION_ERROR` | 500 | Its configuration is incomplete, or its type isn't registered |
| `CONNECTOR_AUTHENTICATION_ERROR` | 401 | The external application refused its credentials |
| `CONNECTOR_SIGNATURE_ERROR` | 401 | An inbound event's signature doesn't verify |
| `CONNECTOR_RATE_LIMITED` | 429 | The external application asks to slow down. `retryAfterMs` |
| `CONNECTOR_OPERATION_ERROR` | 500 | An operation failed |

### Health

A failing ping has one of these codes, and `causes` in the health report names the checks that fail:

| Code | Meaning |
|---|---|
| `CONNECTION_FAILED`, `BACKEND_UNAVAILABLE` | The backend can't be reached |
| `TIMEOUT` | It didn't answer in time |
| `AUTHENTICATION_FAILED` | It refused the credentials (401) |
| `AUTHORIZATION_FAILED` | It refused the access (403) |
| `RESOURCE_NOT_FOUND` | What it should use isn't there |
| `NOT_INITIALIZED` | The provider hasn't started |
| `CHECK_NOT_AUTHORITATIVE` | The check can't say for sure |

## Configuration validation

The configuration is validated when it loads (`bootstrap`) and again once `$vault` references are resolved (`resolved`). An error fails startup with a `ConfigurationValidationError` that lists every issue with its `path`, `code` and `message`. `inspect()` and the admin API show the last report.

| Code | Path | Meaning |
|---|---|---|
| `INVALID_TYPE`, `INVALID_VALUE`, `UNRECOGNIZED_KEYS`, … | Any | The section doesn't fit its schema: Zod's codes, upper-cased (Zod's own name is `zodCode`) |
| `CONFIGURATION_SCHEMA_MISSING` | `schema` | No `schema:`. For a configuration of 0.9 (keys of before 0.10), it says so and names `platform-codemod 0.10` |
| `CONFIGURATION_TENANTS_MISSING` | 500 | A configuration without `tenants` (required since 0.10) | `npx platform-codemod 0.10` adds a catalog of one; `npx platform-tenant migrate` moves the data of before |
| `CONFIGURATION_SCHEMA_UNSUPPORTED` | `schema` | No integer, or newer than this runtime knows: upgrade Platform |
| `CONFIGURATION_KEY_RENAMED` | Where it is | A key of an older schema (`wellknown`, `readonly`, `disabled`, `runImmediatly`); the message names the new one and the schema since which (`readonly is readOnly since schema 1`) |
| `VAULT_REFERENCE_UNRESOLVED` | Where it's used | A `$vault` reference that couldn't be resolved |
| `VAULT_REFERENCE_IN_VAULTS` | `vaults` | A vault's own configuration can't use `$vault` |
| `VAULT_REFERENCE_SIBLINGS` | Where it's used | `$vault` with other keys beside it |
| `CRYPTO_BELOW_STRICT_POLICY` | `<section>[i].crypto.<key>` | A provider, service or idp below the runtime's mode under `crypto.strict` |
| `ARTIFACT_SOURCE_INVALID` | `artifacts[i]`, `policyBundles[i]` | No name, a name used twice, no source, or a `refresh` that isn't a duration |
| `ARTIFACT_TYPE_MISSING` | `artifacts[i].type` | A source without a type |
| `ARTIFACT_KEYS_INVALID` | `…keys` | No keys, or keys that don't parse |
| `ARTIFACT_REMEMBER_KV_MISSING` | `…remember.kv` | A `kvs` entry that isn't configured |
| `JOURNAL_ENTITY_READ_ONLY` | `graphqls[i].entities[j].operations` | A journal's entity with operations other than `get`, `find`, `count` |
| `INVALID_URL` | `remotes[i].http` | Not an absolute http(s) URL |
| `REMOTE_ADDRESS_MISSING` | `remotes[i]` | None of `url`, `http`, `discovery` |
| `REMOTE_AUTHORIZATION_CONFLICT` | `remotes[i].headers` | An `Authorization` header beside a workload identity |
