---
title: settings
---

# `settings`

A tenant's own values: its organisation's name, a mailbox's address, a capability on or off. In a runtime of many
tenants they can't be fixed in the configuration at start, and a tenant that changes one must not restart the
others. `settings` keeps them per tenant, versioned, read per call.

```yaml
settings:
  docs: DEFAULT # the store; its collection platform_settings is tenant data
  cache: 30s # what a runtime read is at most this old; a save holds at once in its instance
```

| Field        | Default             | Description                                                                                                                                                                               |
| ------------ | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs`       | `DEFAULT`           | The `docs` entry the versions are kept in, each version its tenant's ([tenants](./tenants.md))                                                                                            |
| `collection` | `platform_settings` | Its collection                                                                                                                                                                            |
| `cache`      | `30s`               | How old a tenant's settings may be at most. A save invalidates at once in its instance; other instances learn through `watch()` where the store can (MongoDB, P0/P1), else within `cache` |

## Declaring them

The application declares its settings once, as a schema with defaults, and which settings need which of the
tenant's entitlements (the catalog's `entitlements`) to be on:

```ts
import { Settings, t } from "@3flows/platform";

Settings.define(
  t.object({
    organisation: t.string().default(""),
    mail: t
      .object({
        enabled: t.boolean().default(false),
        address: t.string().optional(),
      })
      .default({ enabled: false }),
  }),
  { entitles: { "mail.enabled": "mail" } },
);
```

## Reading and saving

`context.settings()` is the call's tenant's (`TENANT_REQUIRED` for a call of none):

| Call                                     | What                                                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `await context.settings<T>().get()`      | the current values, checked, defaults applied                                                       |
| `current()`, `versions()`, `version(id)` | versions: `{ id, number, values, by, note, at, changed }`; number 0: the defaults, never saved      |
| `save(values, { by, note })`             | a new version: checked (`SETTINGS_INVALID`), what it switches on entitled (`SETTINGS_NOT_ENTITLED`) |
| `entitled(name)`, `holds(path)`          | an entitlement of the tenant; whether a boolean setting is on (and entitled)                        |

A version's id is a UUIDv7: two saves at once are two versions, the later one current.

## Gates

A handler runs for a tenant only where a boolean setting holds:

```ts
handler("send")
  .output(t.string())
  .changes()
  .when("mail.enabled")
  .do(
    async (_input, { context }) =>
      `sent from ${(await context.settings<MySettings>().get()).mail.address}`,
  );
```

What a tenant sees, before and after its admin switches mail on (`save`), without a restart:

```text
POST /send          403 {"status":403,"detail":"send is off for this tenant: its setting mail.enabled is not on","code":"SETTINGS_DISABLED", …}
POST /saveSettings  200 {"number":1,"changed":["organisation","mail.enabled","mail.address"]}
POST /send          200 sent from desk@smith.example
```

- A gate names a boolean setting; one that names anything else fails at start (`SETTINGS_INVALID`).
- A setting that needs an entitlement holds only while the tenant has it: an entitlement the control plane withdraws
  switches it off at the next read of the catalog.
- A call for no tenant (`system()`) is not gated.
- The manifest says it (`Platform.inspect()`: a handler's `when`).
- Jobs alike: `route.timer('sweep').forEachTenant().when('mail.enabled')`, `timers[].forEachTenant: { when }`,
  `forEachTenant(platform, what, work, { when })`: the tenants for which it is off are skipped.
