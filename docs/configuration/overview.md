# Configuration overview

Platform configuration is YAML. The configuration file describes which services and infrastructure should run in a platform instance.

```yaml
schema: 1
name: orders platform

services:
  - name: OrdersService

https:
  - name: api
    port: 3000
    services:
      - name: OrdersService
```

## The schema

`schema` is the format of Platform's sections, a whole number. It is required: 0.10 reads `schema: 1`.

| | |
|---|---|
| No `schema` | The runtime doesn't start: `CONFIGURATION_SCHEMA_MISSING`. A configuration of 0.9 is recognized by its keys of before 0.10, and told to run [`platform-codemod 0.10`](../reference/codemod.md) |
| A number it doesn't know | `CONFIGURATION_SCHEMA_UNSUPPORTED`: a newer schema needs a newer Platform |
| A key of an older schema | `CONFIGURATION_KEY_RENAMED`, with its new name and the schema since which (`readonly is readOnly since schema 1`) |

`version` stays the application's own version. `inspect().configuration.schema`, the manifest and the admin
summary show the schema. A key of Platform's sections that changes is a new schema, with a migration the validator
names and the codemod applies. A module's sections (Intelligence, connectors) are the module's: it versions them
with its package.

A configuration of 0.9 doesn't start, and says why (the codes are in the [reference](../reference/errors.md)):

```text
Configuration validation failed:
- schema (CONFIGURATION_SCHEMA_MISSING): this is a configuration of 0.9 (no schema, 4 keys of before 0.10): run `npx platform-codemod 0.10`, or add `schema: 1` and rename
- https[0].wellknown[0].disabled (CONFIGURATION_KEY_RENAMED): disabled: true is enabled: false since schema 1
- https[0].wellknown (CONFIGURATION_KEY_RENAMED): wellknown is wellKnown since schema 1
- admins[0].readonly (CONFIGURATION_KEY_RENAMED): readonly is readOnly since schema 1
- timers[0].runImmediatly (CONFIGURATION_KEY_RENAMED): runImmediatly is runImmediately since schema 1
```

## Common sections

| Section | Purpose |
|---|---|
| `services` | Application services |
| `https` | HTTP servers and exposed service routes |
| `docs`, `kvs`, `blobs`, `vectors` | Documents, key-value stores, files and vector search |
| `entities` | Where entities and the entities of `domains` are stored |
| `graphqls` | GraphQL endpoints |
| `ontologies` | Domains published as ontologies for people, catalogs and agents |
| `mcps` | MCP servers for agents: chosen handlers as tools, ontologies as resources |
| `sqls` | Relational databases, used by services and pipelines |
| `smss`, `emails` | SMS and email providers |
| `vaults` | Secret stores. Resolve `$vault` references before anything else starts |
| `connectors` | External applications, such as Slack: operations, inbound events, retries and dead letters |
| `identities`, `idps` | Signing workload tokens, and verifying user and workload tokens |
| `crypto` | Post-quantum key exchange (TLS) and signatures, and how strictly they hold |
| `policies`, `policyBundles` | Policy engines (Rego, Cedar) that decide, and signed bundles of their content |
| `artifacts` | Signed, versioned configuration from a control plane |
| `journals` | Append-only, tamper-evident logs |
| `admins` | The admin (control-plane) API |
| `pipelines` | Data pipelines to start |
| `flows` | Flows to start, and where their runs are kept |
| `mqs` | Message queues and topics |
| `timers` | Cron-like timer triggers |
| `registries` | Service registration and lookup |
| `discovery` | Automatic registration/resolution through registries |
| `coordinators` | Distributed leases and ownership |
| `idempotencies` | Duplicate suppression for async triggers |
| `remotes` | Static remote service endpoints |
| `runtime` | Runtime metadata: `id`, `identity`, configuration refresh |
| `instance` | Instance metadata for the manifest: `id`, `name`, `labels` |
| `modules` | Packages to import before startup, e.g. connector packages |
| `triggering` | Trigger behavior and strictness defaults |

## Naming

Most infrastructure sections support a `name`. If omitted, many providers use `DEFAULT`.

```yaml
mqs:
  - name: DEFAULT
    type: memory
```

Services can then use the default provider:

```ts
this.mq().queue('orders').send({ id: 'order-1' });
```

## Variables and secrets

Two kinds of values are filled in when the configuration is loaded:

| Syntax | Resolved from | Use it for |
|---|---|---|
| `${{ NAME }}` | The process environment, or the `env` section | Settings that differ per environment but aren't secret: host names, IDs, feature flags |
| `{ $vault: { path, key } }` | A vault in the `vaults` section | Passwords, tokens, API keys, connection strings |

```yaml
runtime:
  id: ${{ HOSTNAME }}

vaults:
  - name: DEFAULT
    type: hashicorp
    parameters:
      address: https://vault.internal:8200
      auth: { method: jwt, role: orders, jwt: ${{ VAULT_JWT }} }

sqls:
  - name: orders
    type: postgres
    parameters:
      connectionString:
        $vault: { path: orders-database, key: connectionString }
```

`$vault` references are resolved after the vaults start and before any other service does. Resolved values are redacted wherever the platform shows its configuration. See [`vaults`](./vaults.md).

## Validation

The configuration is validated when it loads, and again once `$vault` references are resolved. An error fails startup and lists every issue with its path and code. See [Error and validation codes](../reference/errors.md#configuration-validation).
