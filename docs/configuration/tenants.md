---
title: tenants
---

# `tenants`

The `tenants` section says which tenants there are (the **catalog**), and how this runtime stores what they own
(the **level**). A tenant is the boundary of data: every record carries its tenant's ID, on every level. The way
from one tenant to several, with an example: [From one tenant to several](../guides/several-tenants.md).

```yaml
tenants:
  type: memory # memory | docs | http
  level: P1 # P0 | P1 | P2 | P3
  app: app1 # the app's name in physical names
  tenants:
    - { id: "4711", name: Practice Smith }
```

| Field                            | Default                                    | Description                                                                                                                                                                                                              |
| -------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `type`                           |                                            | Where the catalog is: `memory` (listed here), `docs` (a collection of a `docs` store), `http` (a control plane)                                                                                                          |
| `level`                          |                                            | How this runtime stores (below)                                                                                                                                                                                          |
| `app`                            |                                            | The app's name in physical names (`app1`, `app1_4711`): lowercase letters and digits, a letter first, at most 26 characters (no hyphen: `app1-4711` names a bucket)                                                      |
| `cell`                           |                                            | The cell this runtime is part of, in front of every physical name (`early_app1`): lowercase letters and digits, at most 12, with `app` at most 25 characters (below)                                                     |
| `claim`                          |                                            | Where a request's tenant is in its verified token (`org_id`). No default: a guessed claim could mix tenants up                                                                                                           |
| `issuers`                        |                                            | `bound`: a token counts for a tenant only if its issuer is the tenant's ([below](#identity-providers-per-tenant))                                                                                                        |
| `organizationClaim`              |                                            | Where the token names the tenant's organization, when it names no tenant                                                                                                                                                 |
| `header`                         | `x-tenant`                                 | The header a request chooses its tenant by, among those its token allows                                                                                                                                                 |
| `field`                          | `tenantId`                                 | The field every record carries, in documents, rows, metadata, headers: letters, digits, `_` (Azure refuses `-` in metadata names)                                                                                        |
| `tenants`                        |                                            | `memory`: the tenants                                                                                                                                                                                                    |
| `docs`, `database`, `collection` | `DEFAULT`, the store's, `platform_tenants` | `docs`: where the catalog is                                                                                                                                                                                             |
| `url`, `headers`, `refresh`      | , , `30s`                                  | `http`: the control plane, its headers (a token, from a [vault](./vaults.md)), how often the catalog is read again                                                                                                       |
| `audience`                       |                                            | `http`: read as this runtime's workload ([`runtime.identity`](./identities.md)), every request with a token for this audience, so that the control plane knows who asks. Instead of a token in `headers` (both: refused) |
| `events`                         |                                            | `http`: hears of changes as they happen (`GET <url>/.events`)                                                                                                                                                            |

## The tenant of a request

Every request, call, message and job works for one tenant, its **tenant context**: `call.tenant` in a handler
(`{ id, organization, principal, status, epoch, origin }`), `context.tenant`, and `currentTenant()` wherever the call
goes, over every `await`.

| The token says                                           | The tenant                                                                                                           |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `claim` is one ID                                        | that one; a header naming another is `TENANT_MISMATCH`                                                               |
| `claim` is a list                                        | the one the request chooses by `header` (`x-tenant`), among them; one alone is it; none chosen of several: no tenant |
| `organizationClaim` is an organization                   | the one the request chooses by header, among the organization's tenants in the catalog                               |
| nothing, and the runtime has one tenant (and no `claim`) | that one (`origin: single`)                                                                                          |
| nothing else                                             | none. A header alone names no tenant (`TENANT_MISMATCH`)                                                             |

The tenant must be in the catalog (`TENANT_NOT_HERE`, 421). Its status decides what may run: while `moving`,
handlers that `changes()` or `destroys()` answer `TENANT_MOVING` (503, `Retry-After`) and those that `reads()` go
on; `readOnly` refuses changes (`TENANT_READ_ONLY`); `deleting` refuses everything (`TENANT_DELETING`).

In a runtime of one tenant, a call that names none is that tenant's (`single`), the lifecycle's too. A service that
works across tenants (`services[].system: true`) leaves that tenant's status to the stores, which check every write:
its `system()` work (a move's `import`, a `forget`) runs while the tenant moves or is deleted, and what it writes as the
tenant is refused there as for any other.

A call to another service takes the tenant along: in the process by its context, between runtimes in the workload
token Platform issues (under `claim`). Every log line written for a tenant names it (`tenant 4711`).

## Identity providers per tenant

Several tenants may log in at one identity provider (one realm, an organization each), and a tenant may bring its own.
`issuers: bound` binds every tenant to the issuers its tokens may come from, so that one tenant's identity provider
never names another:

```yaml
tenants:
  type: http
  level: P1
  app: app1
  claim: organization
  issuers: bound
idps:
  - name: users
    provider: openid
    parameters: { issuers: catalog } # every issuer the catalog names
```

with the catalog's tenants bound (`issuers`):

```json
[
  {
    "id": "acme",
    "name": "Acme",
    "issuers": ["https://auth.example/realms/robbyy"]
  },
  { "id": "bolt", "name": "Bolt", "issuers": ["https://login.bolt.example"] }
]
```

| The token                                      | The answer                                                        |
| ---------------------------------------------- | ----------------------------------------------------------------- |
| of `auth.example/realms/robbyy`, naming `acme` | `acme`                                                            |
| of `auth.example/realms/robbyy`, naming `bolt` | `TENANT_MISMATCH` (403): its issuer is not one `bolt` is bound to |
| naming a tenant bound to no issuer             | `TENANT_ISSUER_UNBOUND` (403)                                     |
| of an issuer no tenant is bound to             | refused (401)                                                     |

A tenant created or changed in the catalog with an issuer of its own is accepted without a restart. Platform's own
workload tokens (a call between services) and a runtime of one tenant are not bound.

## Across tenants

Work over the whole cell (a maintenance job, a report) asks for it, and says why:

```ts
await context.system({ reason: "nightly reminders" }, async () => {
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

| Level  | The stores                 | A tenant's data                                                                                                            |
| ------ | -------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **P0** | one instance for every app | in the app's containers, by its ID                                                                                         |
| **P1** | an instance per app        | in the app's containers, by its ID                                                                                         |
| **P2** | an instance per app        | in a container of its own (`app1_4711`; a bucket or blob container `app1-4711`, as S3 and Azure refuse `_`), and by its ID |
| **P3** | a runtime for one tenant   | as P2                                                                                                                      |

The same code runs on every level; the level is configuration.

## Several cells on one store

A **cell** is a deployment of an application for many tenants. Where the runtimes of several cells share a store's
instance (one MongoDB cluster for every cell of a stage), `cell` keeps their containers apart: the cell is put in
front of every physical name. The code stays as it is.

```yaml
tenants:
  type: http
  level: P1
  app: app1
  cell: early
```

| Store                 | Without `cell`                             | With `cell: early`                                   |
| --------------------- | ------------------------------------------ | ---------------------------------------------------- |
| docs, sqls            | `app1`, `app1_4711` (P2/P3), `app1_shared` | `early_app1`, `early_app1_4711`, `early_app1_shared` |
| blobs                 | `app1`, `app1-4711`                        | `early-app1`, `early-app1-4711`                      |
| kvs, idempotency keys | `app1:4711:…`                              | `early:app1:4711:…`                                  |
| mqs                   | `app1.jobs`                                | `early.app1.jobs`                                    |
| vectors               | `app1.<index>`                             | `early_app1.<index>`                                 |
| vaults                | `app1/4711/…`                              | `app1/4711/…`: a vault is the cell's own             |

A tenant ID's length counts the cell: `<cell>_<app>_<id>` within 63 characters, so `cell` and `app` together are at
most 25 (a UUID still fits). The `http` catalog is asked for the cell's tenants: `GET <url>?app=app1&cell=early`.

## Tenant data: docs and entities

Where the runtime has `tenants`, every document is a tenant's. The code stays as it is; Platform places, stamps and
filters:

|                         |                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The container**       | the database `app1` (P0/P1) or `app1_4711` (P2/P3). A database the code names (`db('crm')`) prefixes its collections there: `crm.notes`. A collection's name has no dot                                                                                                                                                                                                                           |
| **Every document**      | carries `tenantId` (the `field`), on every level; a document naming another tenant is `TENANT_MISMATCH`                                                                                                                                                                                                                                                                                           |
| **Every read**          | `find`, `by(id).get`, `count`, streams, `aggregate`: the tenant's documents only                                                                                                                                                                                                                                                                                                                  |
| **Every write**         | `set`, `update`, `delete`: the tenant's documents only                                                                                                                                                                                                                                                                                                                                            |
| **`_id`s**              | each tenant's are its own: the same `_id` in two tenants is two documents. The store keeps `t1/e-1` (on every level: a record is the same on P1 and P2), the code reads and queries `e-1`; `$lookup` on `_id` joins as stored. What cannot be written for a tenant's `_id`s (`$regex` or `$expr` on `_id`, `$graphLookup` through it) is `OPERATION_UNSUPPORTED`. `system()` sees the stored ones |
| **`delete()`**          | of a collection or a database: the tenant's documents, never the container                                                                                                                                                                                                                                                                                                                        |
| **`aggregate`**         | `$lookup`, `$unionWith`, `$graphLookup` (in `$facet` too) reach the tenant's documents only; `$out` and `$merge` are refused (`OPERATION_UNSUPPORTED`)                                                                                                                                                                                                                                            |
| **`watch()`** (MongoDB) | the tenant's changes, deletions by their pre-images: Platform enables `changeStreamPreAndPostImages` on the collection (MongoDB 6+, a replica set), or refuses                                                                                                                                                                                                                                    |
| **Indexes**             | the container's: `index(name).create()` and `.delete()` only in `system()` (`TENANT_SYSTEM_REQUIRED`), with `tenantId` first; on P2/P3 in the app's container and every tenant's of the catalog                                                                                                                                                                                                   |
| **Entities**            | as documents; the `_id` computed from a natural key includes the tenant, so the same key of two tenants is two entities. The field is the store's: an entity, its GraphQL type, MCP tool and OpenAPI schema don't show it                                                                                                                                                                         |
| **No tenant**           | `TENANT_REQUIRED` (TC-1): never a read or a write without the filter. `system()` works on the app's container, every tenant's documents                                                                                                                                                                                                                                                           |
| **The status**          | a `moving` tenant reads and doesn't write (`TENANT_MOVING`), in any route, not only a handler that declares it                                                                                                                                                                                                                                                                                    |

Platform's own collections (the tenant catalog, the registry) belong to the cell, not a tenant: they are outside the
scope.

## Shared data

What no tenant owns (catalogs, code lists, reference tables) is an entry of its own, marked `shared`:

```yaml
docs:
  - name: reference
    type: mongo
    shared: true
sqls:
  - name: codes
    type: postgres
    shared: true
kvs:
  - name: rates
    type: redis
    shared: true
```

|             |                                                                                                                                                                                                               |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Where**   | `app1_shared` (a database, a schema), `app1:shared:<namespace>` (a KV): the same on every level. On P3, every tenant's instance has it: putting it there is the control plane's                               |
| **Reading** | in every call, for any tenant or none (a timer, a health check): `context.doc('reference').collection('products')`                                                                                            |
| **Writing** | only in `system()` (`TENANT_SYSTEM_REQUIRED`): every verb that writes, indexes, `drop`, `truncate`, `$out`/`$merge`. Raw SQL outside `system()` runs in a read-only session: the database refuses what writes |
| **Records** | no tenant field, no filter                                                                                                                                                                                    |

The tenant ID `shared` is reserved.

## Tenant data: kvs and idempotency

Keys are a tenant's on every level, by a prefix (concept 4.4: the KV keeps no containers):

|                                  |                                                                                                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The namespace**                | `app1:<tenant>:<namespace>`, the default `app1:<tenant>:DEFAULT`; in `system()` `app1:<namespace>`                                                                        |
| **Every verb**                   | of a bracket and a pair works in the call's tenant's namespace. A bracket or a namespace a service keeps works for each call's tenant                                     |
| **Counters, locks, rate limits** | `increment` and `compareAndSet` count and lock per tenant                                                                                                                 |
| **`delete()`**                   | of a namespace or a bracket: the tenant's keys of it                                                                                                                      |
| **No tenant**                    | `TENANT_REQUIRED`                                                                                                                                                         |
| **The status**                   | a `moving` tenant reads and doesn't write (`TENANT_MOVING`)                                                                                                               |
| **Idempotency**                  | a key is the tenant's (`app1:<tenant>:<key>`): the same message ID of two tenants is two. Without a tenant (an inbound message before its tenant is known) it is as it is |

What artifacts and journals remember (their rollback floor) is the cell's: outside the scope.

## Tenant data: sqls

Every row is a tenant's, by a column of the field's name (`tenantId`; the tables are the app's, so is the column):

|                                |                                                                                                                                                                                                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **The container**              | the schema (Postgres) or database (MariaDB) `app1` (P0/P1) or `app1_4711` (P2/P3), made where it is first used; memory alike. SQLite keeps its file: P0, P1 and P3, not P2 (`OPERATION_UNSUPPORTED`), no `ATTACH`. An app has one schema: another one the code names is `INVALID_ARGUMENT` |
| **Every statement**            | of the builder: `select`, `insert`, `update`, `delete`, `by(id)`; the tenant's rows only, every table of a join by its own column (a join's condition, so that a left join stays left). A row naming another tenant is `TENANT_MISMATCH`                                                   |
| **Keys**                       | a table's key has the tenant's column: `PRIMARY KEY ("tenantId", id)`; then each tenant's keys are its own. An upsert's conflict target gets the column (`ON CONFLICT ("tenantId", id)`). With a key without it, an upsert onto another tenant's row leaves it and counts no row           |
| **Raw SQL**                    | runs in the container's schema; in a tenant's call only with `$tenant` (the tenant's ID): `SELECT * FROM orders WHERE "tenantId" = $tenant`, else `TENANT_RAW_UNSCOPED`. Work of `system()` for a tenant (`asTenant()`, a migration) may leave it out                                      |
| **Postgres**                   | row-level security on every table of a container with the column (`sqls[].parameters.rowLevelSecurity`, default `true`): a tenant's session sees and writes its rows, `system()` every row, any other none. It binds no superuser: the app's role is an ordinary one, owning its tables    |
| **The container's statements** | `drop()` of the schema or a table, and indexes (with the tenant's column first; on P2/P3 in every tenant's schema), only in `system()` (`TENANT_SYSTEM_REQUIRED`). `truncate()` in a tenant's call deletes its rows                                                                        |
| **No tenant**                  | `TENANT_REQUIRED`; **moving**: reads, no writes (`TENANT_MOVING`)                                                                                                                                                                                                                          |

## Tenant data: blobs, vectors, vaults

|             | P0/P1                                                                                                                                                  | P2/P3                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| **blobs**   | the bucket (Azure: container) `app1`, a tenant's files below `<tenant>/`; the container the code names a folder below that (`app1/4711/invoices/…`)    | the bucket `app1-<tenant>`, made where it is first used (`app1-4711/invoices/…`) |
| **vectors** | the index `app1.<index>`, a tenant's documents only: stamped `metadata.tenantId`, filtered before they are ranked                                      | the index `app1_<tenant>.<index>`, filtered too                                  |
| **vaults**  | `app1/<tenant>/<path>` (Azure Key Vault `app1--<tenant>--<name>`, a path's own `/` as `--` too: `connectors/slack` is `app1--4711--connectors--slack`) | the same                                                                         |

- **Blobs**: every file carries `tenantId` in its metadata. A path leaving its folder (`..`) is `INVALID_ARGUMENT`.
  `delete()` of a container takes the tenant's files, never the bucket. Bucket names take no `_`, hence the hyphen;
  an app's name has none, so `app1-4711` names its app unambiguously.
- **Vectors**: by id (`ids([...])`) a tenant gets, finds and deletes its documents only; its ids are its own (stored
  `t1/doc-1`, read `doc-1`); `delete()` of an index takes the tenant's documents. MongoDB's search index needs
  the filter field: `{ "type": "filter", "path": "metadata.tenantId" }` beside the vector.
- **Vaults**: a tenant's call reads and writes its secrets, `system()` the app's (`app1/<path>`); the app's own keys,
  read in every call, are a `shared` entry (`app1/shared/<path>`). What the configuration names (`${{ vault:… }}`) is
  the runtime's: outside the scope. So is a vault the application makes itself (`new AzureKeyVault()`, initialized by
  its code, not an entry of `vaults`): its own client, with its own address and credentials, its paths as it names
  them.
- Without `tenants`, every section is as it was.

## What runs over time

|                      |                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Timers**           | `route.timer('nightly').forEachTenant({ concurrency })` (or `timers[].forEachTenant` in YAML): once for every active tenant of the catalog, each in its context (`origin: job`); moving, read-only and deleted tenants are skipped. One failing stops none; the run is then `TENANT_RUNS_FAILED`, naming them. Without it, a timer runs for no tenant                                                                                                                         |
| **Pipelines, flows** | `.on.timer(cron, { forEachTenant: true })`: a run per tenant. A run is the tenant's that started it: its writes, dead letters and lineage are that tenant's                                                                                                                                                                                                                                                                                                                   |
| **Flows waiting**    | a wait is its tenant's: the same correlation in two tenants is two waits; an event resumes its tenant's flow only                                                                                                                                                                                                                                                                                                                                                             |
| **Journals**         | a chain per tenant: each from sequence 0, its own Merkle checkpoints and remembered size; every entry and checkpoint names the tenant (signed); `export()` names it, `platform-journal verify --tenant 4711` refuses another's. No tenant: `TENANT_REQUIRED`; `system()` writes the journal's own chain. MongoDB keeps `journal` and `tenantId` beside each other (index `journal_tenant_sequence`; a journal of before tenants has `journal_sequence`, which an admin drops) |

## What comes from outside, and decides

What a tenant may have is in the catalog too (`entitlements: [mail, slack]`): a setting that needs an entitlement is
switched on only where the tenant has it ([settings](./settings.md)).

A tenant's IDs in other systems are in the catalog (`externalIds`): one, or a list.

```yaml
tenants:
  tenants:
    - {
        id: t1,
        name: One,
        externalIds:
          { slack: T0123, sms: "+4930111", email: [inbox@one.example] },
      }
```

|                                 |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Connector events**            | an event's `account` (a Slack workspace) is looked up under its `provider`: the event is sent, its idempotency kept, its route run for that tenant. An account no tenant has is `TENANT_NOT_HERE` (421): not delivered                                                                                                                                                                                                                                                                                                                                          |
| **SMS, email, webhooks**        | the address a message arrives at (`sms`, `email`, `webhook`) names the tenant. HTTP intake (Twilio, webhooks) answers `TENANT_NOT_HERE`; mail pollers log and skip what arrives for none                                                                                                                                                                                                                                                                                                                                                                        |
| **Checked on input**            | in a call that has a tenant already, an ID of another tenant is `TENANT_MISMATCH`                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Credentials per tenant**      | `connectors[].tenants: { secret: connectors/slack }`: in a tenant's call, the tenant's secret (`app1/<tenant>/connectors/slack` in the vault) is merged over `parameters`, loaded before each handler, kept for 5 minutes. A tenant without it is refused (`NOT_CONFIGURED`), never served with the app's. Parameters from its settings and on or off per tenant: [connectors, per tenant](./connectors.md#per-tenant)                                                                                                                                          |
| **Drives and wikis per tenant** | `drives[].tenants`, `wikis[].tenants`: every tenant its own drive or wiki (its account, its folders, its spaces), an instance of the entry's `type` with the entry's `parameters`, its settings (`settings: { spaces.0.path: documents.folder }`), its secret (`secret`, merged at `secretAt`: `auth`), on where `when` holds (`SETTINGS_DISABLED` elsewhere). Made before the tenant's call runs; whether it is on and its settings are asked at every call, its secret read again after 5 minutes; a tenant not connected yet (no secret) is `NOT_CONFIGURED` |
| **Policies**                    | every decision's input has `tenant` (`{ id, organization }`), and `context.tenant` (for Cedar)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

## Tenant data: mqs

A message is its sender's tenant's (concept 4.4, RabbitMQ variant A):

|                  |                                                                                                                                                                                                                                                                        |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Names**        | the app's in front of every queue and topic: `app1.jobs`, on every level                                                                                                                                                                                               |
| **Sending**      | works for a tenant: the message carries it in its headers (Platform's envelope; RabbitMQ's headers and Service Bus's application properties beside it). In `system()` it carries none. No tenant: `TENANT_REQUIRED`; a `moving` tenant sends nothing (`TENANT_MOVING`) |
| **Receiving**    | the route runs for the tenant its message names, a tenant of the catalog (TC-2: else the message is rejected, `TENANT_NOT_HERE`); with `origin: message`. A message naming no tenant runs for none, never in its sender's context: tenant data then refuses it         |
| **Dead letters** | of a route are sent in its tenant's context: they carry it on                                                                                                                                                                                                          |

docs and sqls on Postgres name their containers alike (`app1`, `app1_4711`): give them **separate databases**, else a
collection `orders` and a table `orders` are the same table.

Tables are the app's to make, in `system()`: on P2/P3 in every tenant's schema, for example at the start:

```ts
await context.system({ reason: "tables" }, async () => {
  for (const tenant of await context.tenants().all())
    await context.asTenant(tenant.id, () =>
      sql.raw(
        'CREATE TABLE IF NOT EXISTS orders (id TEXT, "tenantId" TEXT, total INT, PRIMARY KEY ("tenantId", id))',
      ),
    );
});
```

## Moving and forgetting a tenant

A tenant moves to another cell (another ring, a dedicated cell), or its data is deleted for good. Both are `system()`
work, done by whoever runs the tenants (a control plane), through the catalog:

| Call                                     | When                                 | What                                                                                                                                                                                   |
| ---------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `await catalog.export(id, { sections })` | the tenant is `moving` or `readOnly` | its records, one by one: `settings` and `vaults` now (its secrets: keep an export as one)                                                                                              |
| `catalog.import(id, records)`            | `moving`                             | writes them into this runtime's layout, idempotently; a summary                                                                                                                        |
| `catalog.summary(id, { sections })`      |                                      | counts and a hash per section and entry: two sides that hold the same say the same                                                                                                     |
| `catalog.forget(id, { journals })`       | `deleting`                           | deletes what is the tenant's in every store: records, rows, keys, files, vectors, secrets, settings; P2/P3 its containers. Its journals are kept, as evidence, unless `journals: true` |

In another status, `TENANT_STATUS_REQUIRED` (409); outside `system()`, `TENANT_SYSTEM_REQUIRED`. Shared entries and
Platform's own data are no tenant's. A backend that can't list what it holds says so (`unsupported`), instead of
claiming to be complete: Memcached lists the namespaces written from 0.10.1 on, the macOS Keychain lists no secrets.

Changes of the catalog reach a runtime as they happen with `events: true` (`GET <url>/.events`, server-sent events;
a dot is in no tenant's ID), `refresh` beneath: a tenant set to `moving` stops writing at once.

## Data of before 0.10

`npx platform-tenant migrate` moves an application's data into a tenant's layout, section by section
([the command](../reference/cli.md#platform-tenant-migrate)); `--dry-run` first.

## The control plane

With `type: http`, a control plane keeps the catalog:

```text
GET  <url>?app=<app>[&cell=<cell>]   → 200 [{ id, name, organization?, status, epoch, externalIds?, entitlements?, issuers? }]
GET  <url>/<id>        → 200 { … } | 404
POST <url>             → 201 { … }    (an ID given, or one the control plane makes)
```

`status` is `active`, `moving` (a move: writes are held), `readOnly` or `deleting`; `epoch` changes with every move.
The runtime reads the catalog when it starts and every `refresh`, and keeps it: when the control plane can't be
reached, it answers from what it read last. What a read finds changed (a tenant added, changed, removed) is told to
whoever listens (`catalog.onChange(listener)`; connectors hear it as `onTenant`).

Read as the workload, the control plane can answer each runtime with its own tenants (a cell's, by the token's
subject):

```yaml
runtime:
  identity:
    provider: internal
    workload: platform://workloads/cell-devearly
tenants:
  type: http
  level: P1
  app: app1
  cell: devearly
  url: http://control-plane:3201/catalog
  audience: control-plane
  events: true
```

## On the command line

```sh
npx platform-tenant create --config platform.yml --name "Practice Smith" [--id 4711] [--organization firm-12]
npx platform-tenant list   --config platform.yml
```

Against a `docs` catalog (a runtime of its `docs`, `vaults` and `tenants`) or an `http` one (the control plane,
asked directly). A `memory` catalog lives in its runtime only.
