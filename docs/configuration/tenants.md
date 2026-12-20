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
| `app` | | The app's name in physical names (`app1`, `app1__4711`): lowercase letters, digits, single hyphens, at most 25 characters |
| `claim` | | Where a request's tenant is in its verified token (`org_id`). No default: a guessed claim could mix tenants up |
| `field` | `tenantId` | The field every record carries, in documents, rows, metadata, headers: letters, digits, `_` (Azure refuses `-` in metadata names) |
| `tenants` | | `memory`: the tenants |
| `docs`, `database`, `collection` | `DEFAULT`, the store's, `platform_tenants` | `docs`: where the catalog is |
| `url`, `headers`, `refresh` | , , `30s` | `http`: the control plane, its headers (a token, from a [vault](./vaults.md)), how often the catalog is read again |

## Tenant IDs

An ID is **given** (an organization's existing one) or **generated** (a UUIDv7, sorted by creation). It must fit into
physical names: lowercase letters, digits and single hyphens, and `<app>__<id>` within 63 characters, the limit of
Postgres, MongoDB, S3 and Azure. Anything else is `TENANT_ID_INVALID`.

## Levels

| Level | The stores | A tenant's data |
|---|---|---|
| **P0** | one instance for every app | in the app's containers, by its ID |
| **P1** | an instance per app | in the app's containers, by its ID |
| **P2** | an instance per app | in a container of its own (`app1__4711`), and by its ID |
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
