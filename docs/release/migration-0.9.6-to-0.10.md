---
title: Migrating from 0.9.6 to 0.10
sidebar_label: Migration 0.9.6 → 0.10
---

# Migrating from 0.9.6 to 0.10

0.10 makes Platform's API one language before 1.0. It is breaking on purpose, once: every rename below is a compile
error or a validation error that names the new form, never a silent change. A codemod (`npx platform-codemod 0.10`, with
phase 3 of 0.10) will rewrite most of it; this page lists everything, for review.

0.10 is in preview (`next`); this guide grows with each phase.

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

An old key fails validation with `CONFIGURATION_KEY_RENAMED` and the new name.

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

## Experimental

Crypto, policies (Cedar, bundles), artifacts, journals and `service(name).http()` are `@beta` in the API report:
they may still change in a minor version. Everything else is covered by semver from 1.0.
