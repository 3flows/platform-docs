# `connectors`

The `connectors` section configures [connectors](../concepts/connectors.md) to external applications. Each entry is one provider account, for example one Slack workspace.

```yaml
connectors:
  - name: reception
    type: slack
    useHttp: slack
    parameters:
      botToken:
        $vault: { path: slack-reception, key: botToken }
      signingSecret:
        $vault: { path: slack-reception, key: signingSecret }
    events:
      queue: reception.events
      idempotency:
        ttlSeconds: 86400
      retry:
        attempts: 3
        backoffMs: 1000
      dlq:
        queue: reception.failed
```

The provider's package must be loaded, by importing it in code or with `modules`:

```yaml
modules:
  - "@3flows/connectors-slack"
```

## Fields

| Field                                     | Default                     | Description                                                                                                                            |
| ----------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                                    | `DEFAULT`                   | Connector name, used by `connector(name)`, `service(name)`, `route.connector(name)` and the manifest                                   |
| `type`                                    |                             | Provider type, e.g. `slack` or `slack-memory`. Required. An unregistered type fails at startup                                         |
| `parameters`                              | `{}`                        | Provider settings and credentials. Use `$vault` references for credentials                                                             |
| `useHttp`                                 |                             | `https` server for inbound events. Without it, the connector receives no events over HTTP. It does **not** expose connector operations |
| `path`                                    | `/connectors/<name>/events` | Path of the inbound intake endpoint                                                                                                    |
| `events.queue`                            | `connectors.<name>.events`  | Queue that inbound events are delivered through                                                                                        |
| `events.idempotency.store`                | `DEFAULT`                   | `idempotencies` store for duplicate events. Without an `idempotencies` section, duplicates aren't dropped by the intake                |
| `events.idempotency.ttlSeconds` / `ttlMs` | one day                     | How long an event ID is remembered                                                                                                     |
| `events.retry.attempts`                   | `1`                         | Attempts per route when it throws                                                                                                      |
| `events.retry.backoffMs`                  | `0`                         | Wait between attempts                                                                                                                  |
| `events.dlq.queue`                        |                             | Queue for events that failed every attempt. Without it, the error is thrown to the queue                                               |
| `tenants`                                 |                             | Where the runtime has [tenants](./tenants.md): what each tenant's are (below)                                                          |

Services with `route.connector(...)` routes need an `mqs[].use` entry, because events are delivered through `mqs`.

## Per tenant

In a runtime of many tenants, each tenant has its own account: its mailbox, its Slack workspace. `tenants` says
where its parameters come from, and whether the connector is on for it:

```yaml
connectors:
  - name: assistantMail
    type: gmail
    parameters: { pollIntervalMs: 30000 }
    tenants:
      secret: connectors/gmail # its credentials: app1/<tenant>/connectors/gmail in the vault
      settings: { address: mail.address } # a parameter from its settings
      when: mail.enabled # on only where this setting holds
```

| Field      | Description                                                                                                                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `secret`   | The tenant's secret in the vault (`app1/<tenant>/<secret>`), read before its calls, kept for 5 minutes (`connector.invalidate(tenant)` forgets it at once, after the secret is set again). A tenant without it is refused (`NOT_CONFIGURED`), never served with the app's |
| `vault`    | The vault, `DEFAULT`                                                                                                                                                                                                                                                      |
| `settings` | A parameter → the path of a [setting](./settings.md), read before each of its calls                                                                                                                                                                                       |
| `when`     | A boolean setting: the connector is on for the tenant only where it holds; elsewhere its calls are `SETTINGS_DISABLED`                                                                                                                                                    |

A tenant's parameters are `parameters`, then its settings, then its secret, each over the one before.

**What runs without a call** (polling a mailbox, renewing a watch) runs once for every tenant where the connector is
on, each with its parameters: `this.forEachTenant(work)` in a connector. A tenant whose secret isn't there yet is
skipped; one that fails stops none of the others.

**Tenants that come and go:** a connector hears of the catalog's changes (`onTenant(tenant, 'added' | 'changed' |
'removed')`, a method it may override), to start or stop what it keeps for a tenant; what it read for it is read
again or forgotten.

**Events handed on:** where one intake takes a provider's events for many cells (one Slack app for a stage), it checks
the provider's signature and hands each request on to its tenant's cell. There the connector takes it with
`connector.receive({ method, path, headers, query, body, rawBody })`: its events into its queue, each for the tenant
whose ID of the provider its account is (`externalIds`), as its own intake would, without checking the signature
again (good only for minutes, and the request may have waited). Only a route that authenticates who hands it on calls
it. An account no tenant has is refused (`TENANT_NOT_HERE`).

## Dead-letter messages

```json
{
  "connector": "reception",
  "type": "reaction.added",
  "event": { "id": "Ev02", "type": "reaction.added", "payload": { … }, … },
  "attempts": 3,
  "failedAt": "2026-10-04T20:57:51.000Z",
  "error": { "name": "Error", "message": "No waiting flow for referrals.reviewed:…" }
}
```

## Slack

`@3flows/connectors-slack` registers:

| Type           | Use it for                                                                           |
| -------------- | ------------------------------------------------------------------------------------ |
| `slack`        | A real workspace: Web API, Events API with signature verification, Socket Mode       |
| `slack-memory` | Development and tests: an `outbox` operation and an `inject` operation, same schemas |

| Parameter                | Description                             |
| ------------------------ | --------------------------------------- |
| `botToken`               | Bot token (`xoxb-…`)                    |
| `signingSecret`          | Signs the Events API requests           |
| `appToken`, `socketMode` | Socket Mode instead of an HTTP endpoint |
| `workspaceId`, `apiUrl`  | Optional                                |

Operations: `messages.send`, `reactions.add`, `reactions.remove`, `files.upload`, `files.download`. Events: `message.created`, `app.mentioned`, `reaction.added`, `reaction.removed`, `file.shared`, `file.created`.

## Exposing operations over HTTP

`useHttp` exposes only the connector intake path. Connector operations are service handlers. Call them from code with the provider helper, `trigger.context.connector(name).call(method, input)`, or through `service(name)`. If a development tool or test needs HTTP access to operations such as `outbox` or `inject`, expose the connector service explicitly:

```yaml
https:
  - name: slack-dev
    port: 3002
    services:
      - name: reception
        basepath: /

connectors:
  - name: reception
    type: slack-memory
    useHttp: slack-dev
```

For production, expose connector operations only when you intentionally want them as public HTTP handlers and protect them with the same `https.services[].auths` you use for any other service.

See the tutorial chapter [Reception works in Slack](../tutorial/slack.md) for a runnable example.
