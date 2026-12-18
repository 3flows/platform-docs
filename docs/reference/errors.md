---
title: Error and validation codes
---

# Error and validation codes

Platform errors are `PlatformError`s, with a `code`, an HTTP `status` and optional `details`. Over JSON-RPC and `service(name)` calls, the caller gets the same code and status. Over HTTP they're answered as an RFC 9457 problem (`application/problem+json`):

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
| `detail` | The error's message |
| `code` | The `PlatformError`'s code. Absent for other errors. Read this, not `title` |
| `errors` | For invalid input (`INVALID_INPUT`) only: `[{ path, message }]`, such as `messages.0.role`. Never the values sent |

`service(name).http()` turns a problem back into a `PlatformError` with its `code`, `status` and `detail`.

```ts
try {
    await this.kv().bracket('rate').key(user).increment();
} catch (error) {
    if (error instanceof PlatformError && error.code === 'KV_OPERATION_UNSUPPORTED') …
}
```

## Runtime errors

### Contracts and requests

| Code | Status | Meaning | Do |
|---|---|---|---|
| `INVALID_INPUT` | 400 | The input doesn't fit the handler's input schema | Fix the caller; `details` lists the issues |
| `INVALID_OUTPUT` | 500 | The handler answered something its output schema doesn't allow | Fix the handler |
| `PAYLOAD_TOO_LARGE` | 413 | The request body exceeds the server's limit | Send less, or raise the limit of the `https` entry |
| `TOO_MANY_REQUESTS` | 429 | `trigger.tooManyRequests(...)`. `details.retryAfterSeconds`, and `Retry-After` over HTTP | Wait, then try again |
| `PLATFORM_ERROR` | 500 | A `PlatformError` without a code of its own | |
| `UNKNOWN_CONFIGURATION_SECTION` | 500 | At startup: a top-level section no service is started for, with "Did you mean …?" | Fix the name, or list the package that brings it under `modules` |

### Services

| Code | Status | Meaning | Do |
|---|---|---|---|
| `SERVICE_AUTHORIZATION_CONFLICT` | 500 | An `Authorization` header beside a workload identity, which sends its own | Remove the header, or set `propagation.serviceCalls: none` |
| `SERVICE_HTTP_UNAVAILABLE` | 404, 500 | `service(name).http()` found no HTTP address: 404 when the service isn't found locally, in `remotes` or through discovery; 500 when its remote has no `http` | Set `remotes[].http` |
| `SERVICE_JSONRPC_UNAVAILABLE` | 500 | A JSON-RPC call (`.method(…)`) to a remote with only `http` | Call it with `.http()`, or give it `url` |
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
| `policy-not-configured` | not applicable | The service lists no policies |
| `policy-evaluation-failed` | indeterminate | The engine failed |
| `policy-entrypoint-missing` | indeterminate | The requested package or rule isn't in the policy |
| `policy-decision-shape-invalid` | indeterminate | The answer isn't a decision, or its constraints don't fit `constraints(schema)` |
| `policy-constraint-conflict` | indeterminate | Several permits have different values for a constraint without a `merge` rule |
| `policy-obligation-unfulfilled` | deny | A permit has an obligation the caller doesn't `fulfils(...)` |
| `policy-bundle-missing` | indeterminate | The policy's bundle isn't active (yet) |
| `policy-bundle-expired` | indeterminate | The bundle is past its `graceUntil` |

### Signed artifacts and policy bundles

The same reasons apply to `artifacts` (`artifact-…`) and `policyBundles` (`policy-bundle-…`). They appear in `inspect()` as the last attempt's code, in the `…rejected` events, and in the `code` label of `platform_artifact_activations_total`.

| Code | Meaning |
|---|---|
| `…-signature` | No trusted key verifies it, or its algorithm isn't allowed by `crypto.signatures` |
| `…-type` (artifacts) | Its type isn't the source's: in the header (`typ`) or in what's signed |
| `…-invalid` | Not a JWS, or not an envelope; its content doesn't fit the consumer's schema; a policy in it doesn't compile |
| `…-not-yet-valid` | Before its `validFrom` |
| `…-expired` | After its `validUntil` (and `graceUntil`) |
| `…-scope` | Its `scope` isn't this instance's, or lacks what `requireScope` asks |
| `…-downgrade` | Not above the active version, below `minVersion` or the remembered floor, or a different artifact with the same version |
| `…-unsupported` | It uses something this runtime doesn't have |
| `…-unreadable` | The source can't be read, or `remember.kv` can't be read |

### Journals

| Code | Status | Meaning | Do |
|---|---|---|---|
| `JOURNAL_UNAVAILABLE` | 503 | The entry wasn't written: the journal isn't ready, or the store failed. What needed it doesn't happen | See `inspect().journals[].reason` |
| `JOURNAL_PRODUCER_UNKNOWN` | 403 | A service without a journal key writes to a journal that requires signed entries | Give it `services[].journal.key` |
| `JOURNAL_INVALID` | 400 | The entry's data doesn't fit its type's schema | Fix the data |
| `JOURNAL_NOT_COVERED` | 409 | `prove` or `consistency` beyond what a checkpoint covers | Wait for the next checkpoint |
| `JOURNAL_APPEND_ONLY` | 405 | A save or delete through the journal's entity | Only `append()` writes |
| `JOURNAL_NOT_READY` | | In a ping: the journal was cut or changed, a checkpoint doesn't verify, or the store user has too many rights in production | Investigate: that's what the journal is for |

### Key-value stores

| Code | Status | Meaning | Do |
|---|---|---|---|
| `KV_OPERATION_UNSUPPORTED` | 501 | `increment` or `compareAndSet` on a store without them | See `kv.capabilities()` |
| `KV_TYPE_MISMATCH` | 400, 409 | A delta that isn't a whole number (400); a value that isn't one (409) | |
| `KV_OUT_OF_RANGE` | 409 | The result is outside the safe range of whole numbers | |
| `KV_CONFLICT` | 409 | The key changed under the operation 16 times | Try again |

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
| `AUTHENTICATION_FAILED` | It refused the credentials (401) |
| `AUTHORIZATION_FAILED` | It refused the access (403) |
| `RESOURCE_NOT_FOUND` | What it should use isn't there |
| `NOT_INITIALISED` | The provider hasn't started |
| `CHECK_NOT_AUTHORITATIVE` | The check can't say for sure |

## Configuration validation

The configuration is validated when it loads (`bootstrap`) and again once `$vault` references are resolved (`resolved`). An error fails startup with a `ConfigurationValidationError` that lists every issue with its `path`, `code` and `message`. `inspect()` and the admin API show the last report.

| Code | Path | Meaning |
|---|---|---|
| `invalid_type`, `invalid_value`, `unrecognized_keys`, … | Any | The section doesn't fit its schema (Zod's codes) |
| `unresolved_vault_reference` | Where it's used | A `$vault` reference that couldn't be resolved |
| `vault_reference_in_vaults` | `vaults` | A vault's own configuration can't use `$vault` |
| `vault_reference_siblings` | Where it's used | `$vault` with other keys beside it |
| `crypto_below_strict_policy` | `<section>[i].crypto.<key>` | A provider, service or idp below the runtime's mode under `crypto.strict` |
| `artifact-source-invalid` | `artifacts[i]`, `policyBundles[i]` | No name, a name used twice, no source, or a `refresh` that isn't a duration |
| `artifact-type-missing` | `artifacts[i].type` | A source without a type |
| `artifact-keys-invalid` | `…keys` | No keys, or keys that don't parse |
| `artifact-remember-kv-missing` | `…remember.kv` | A `kvs` entry that isn't configured |
| `journal-entity-read-only` | `graphqls[i].entities[j].operations` | A journal's entity with operations other than `get`, `find`, `count` |
| `invalid_url` | `remotes[i].http` | Not an absolute http(s) URL |
| `remote-address-missing` | `remotes[i]` | None of `url`, `http`, `discovery` |
| `remote-authorization-conflict` | `remotes[i].headers` | An `Authorization` header beside a workload identity |
