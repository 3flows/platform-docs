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

| Field               | Default             | Description                                                                                                                                                                               |
| ------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`              | `docs`              | `docs`: kept here, versioned, saved here. `service`: read from another service of the cell (below)                                                                                        |
| `service`, `method` |                     | `service`: the service that answers a tenant's current settings, and its method                                                                                                           |
| `docs`              | `DEFAULT`           | The `docs` entry the versions are kept in, each version its tenant's ([tenants](./tenants.md))                                                                                            |
| `collection`        | `platform_settings` | Its collection                                                                                                                                                                            |
| `cache`             | `30s`               | How old a tenant's settings may be at most. A save invalidates at once in its instance; other instances learn through `watch()` where the store can (MongoDB, P0/P1), else within `cache` |

## A value of the configuration as a setting

Where a section is read once at start (a document's look, an invoice's layout, a channel's senders), a value may name
a tenant's setting: `{ $setting: path }`, as `{ $vault: … }` names a secret. The configuration keeps it as it is; its
consumer reads it per call, for the call's tenant:

```yaml
documents:
  look:
    name: { $setting: documents.name }
    colour: { $setting: documents.colour }
```

```ts
const look = await settingValues(configuration.look); // { name: 'Acme GmbH', colour: '#0a6' }
```

`settingValues(value)` resolves every reference, however deep (in objects and lists); a setting that is not there is
its reference's `default`, else `undefined`. A `default` is what the deployment gives a tenant that set nothing, kept out
of the tenant's versions (a schema default is saved with each):

```yaml
chatbots:
  - name: desk
    clock:
      timeZone: { $setting: general.timeZone, default: "${{ TIME_ZONE }}" }
```

A value without a reference is as it is and needs no tenant; with one, the runtime needs a settings
section and the call a tenant (`TENANT_REQUIRED`). `isSettingReference(value)` says whether a value is one.

## Read from another service

A runtime that keeps no settings of its own (a skill group beside the agent that keeps them) reads its tenants' from
the service that does:

```yaml
settings:
  { type: service, service: SettingsKeeperService, method: current, cache: 30s }
remotes:
  - name: SettingsKeeperService
    url: http://agent:3105/.jsonrpc
    identity: { audience: platform://services/agent }
```

The call goes through `remotes` with the workload identity, whose token takes the call's tenant along: the keeper's
handler answers that tenant's `{ id, number, values }` (`context.settings().current()`). Gates and
`context.settings().get()` work as with `docs`; saving and versions are the keeper's (`OPERATION_UNSUPPORTED` here).
Both runtimes declare the same schema.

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

A save may switch on only what the tenant is entitled to: a setting that is entitled and becomes `true` (it was not
before, its default included) is refused without the entitlement (`SETTINGS_NOT_ENTITLED`). One that is on already, by
default, is no refusal: the gate still asks for the entitlement.

A version's id is a UUIDv7: two saves at once are two versions, the later one current.

### Before the start

What an application is still configured from at start (a runtime of one tenant: a section that takes a tenant's value
once) is read before it starts, with `Settings.read`:

```ts
const configuration = await new FileConfigurationProvider("./index.yml").load();
const { number, values } = await Settings.read<MySettings>(configuration, "t1");
// number 0: the defaults; the tenant saved nothing yet
```

It runs a runtime of its own with only what the settings need (`docs`, `vaults`, `tenants`, `settings`) and stops it
again; the application's runtime is left as it was. Where the settings are read from another service (`type: service`),
it is refused (`OPERATION_UNSUPPORTED`); without a `settings` section, `NOT_CONFIGURED`.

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
