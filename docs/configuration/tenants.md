---
title: tenants
---

# `tenants`

The `tenants` section says which tenants there are (the **catalog**), and how this runtime stores what they own
(the **level**). A tenant is the boundary of data: every record carries its tenant's ID, on every level.

```yaml
tenants:
  type: memory          # memory | docs | http
  level: P1             # P0 | P1 | P2 | P3
  app: app1             # the app's name in physical names
  tenants:
    - { id: '4711', name: Practice Smith }
```

| Field | Default | Description |
|---|---|---|
| `type` | | Where the catalog is: `memory` (listed here), `docs` (a collection of a `docs` store), `http` (a control plane) |
| `level` | | How this runtime stores (below) |
| `app` | | The app's name in physical names (`app1`, `app1_4711`): lowercase letters, digits, single hyphens, at most 26 characters |
| `claim` | | Where a request's tenant is in its verified token (`org_id`). No default: a guessed claim could mix tenants up |
| `organizationClaim` | | Where the token names the tenant's organization, when it names no tenant |
| `header` | `x-tenant` | The header a request chooses its tenant by, among those its token allows |
| `field` | `tenantId` | The field every record carries, in documents, rows, metadata, headers: letters, digits, `_` (Azure refuses `-` in metadata names) |
| `tenants` | | `memory`: the tenants |
| `docs`, `database`, `collection` | `DEFAULT`, the store's, `platform_tenants` | `docs`: where the catalog is |
| `url`, `headers`, `refresh` | , , `30s` | `http`: the control plane, its headers (a token, from a [vault](./vaults.md)), how often the catalog is read again |

## The tenant of a request

Every request, call, message and job works for one tenant, its **tenant context**: `call.tenant` in a handler
(`{ id, organization, principal, status, epoch, origin }`), `context.tenant`, and `currentTenant()` wherever the call
goes, over every `await`.

| The token says | The tenant |
|---|---|
| `claim` is one ID | that one; a header naming another is `TENANT_MISMATCH` |
| `claim` is a list | the one the request chooses by `header` (`x-tenant`), among them; one alone is it; none chosen of several: no tenant |
| `organizationClaim` is an organization | the one the request chooses by header, among the organization's tenants in the catalog |
| nothing, and the runtime has one tenant (and no `claim`) | that one (`origin: single`) |
| nothing else | none. A header alone names no tenant (`TENANT_MISMATCH`) |

The tenant must be in the catalog (`TENANT_NOT_HERE`, 421). Its status decides what may run: while `moving`,
handlers that `changes()` or `destroys()` answer `TENANT_MOVING` (503, `Retry-After`) and those that `reads()` go
on; `readOnly` refuses changes (`TENANT_READ_ONLY`); `deleting` refuses everything (`TENANT_DELETING`).

A call to another service takes the tenant along: in the process by its context, between runtimes in the workload
token Platform issues (under `claim`). Every log line written for a tenant names it (`tenant 4711`).

## Across tenants

Work over the whole cell (a maintenance job, a report) asks for it, and says why:

```ts
await context.system({ reason: 'nightly reminders' }, async () => {
    for (const tenant of await context.tenants().all())
        await context.asTenant(tenant.id, () => sendReminders());
});
```

`system()` is only for a service with `services[].system: true` (`TENANT_SYSTEM_DENIED`), and its reason goes to the
log; `asTenant()` works inside it only (`TENANT_SYSTEM_REQUIRED`). It is never a way around a missing tenant.

## Tenant IDs

An ID is **given** (an organization's existing one) or **generated** (a UUIDv7, sorted by creation). It must fit into
physical names: lowercase letters, digits and single hyphens, and `<app>_<id>` within 63 characters, the limit of
Postgres, MongoDB, S3 and Azure. Anything else is `TENANT_ID_INVALID`.

## Levels

| Level | The stores | A tenant's data |
|---|---|---|
| **P0** | one instance for every app | in the app's containers, by its ID |
| **P1** | an instance per app | in the app's containers, by its ID |
| **P2** | an instance per app | in a container of its own (`app1_4711`; a bucket or blob container `app1-4711`, as S3 and Azure refuse `_`), and by its ID |
| **P3** | a runtime for one tenant | as P2 |

The same code runs on every level; the level is configuration.

## The control plane

With `type: http`, a control plane keeps the catalog:

```text
GET  <url>?app=<app>   → 200 [{ id, name, organization?, status, epoch, externalIds? }]
GET  <url>/<id>        → 200 { … } | 404
POST <url>             → 201 { … }    (an ID given, or one the control plane makes)
```

`status` is `active`, `moving` (a move: writes are held), `readOnly` or `deleting`; `epoch` changes with every move.
The runtime reads the catalog when it starts and every `refresh`, and keeps it: when the control plane can't be
reached, it answers from what it read last.

## On the command line

```sh
npx platform-tenant create --config platform.yml --name "Practice Smith" [--id 4711] [--organization firm-12]
npx platform-tenant list   --config platform.yml
```

Against a `docs` catalog (a runtime of its `docs`, `vaults` and `tenants`) or an `http` one (the control plane,
asked directly). A `memory` catalog lives in its runtime only.
