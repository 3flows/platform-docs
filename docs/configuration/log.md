---
title: log
---

# `log`

The `log` section says where a runtime's log lines go: the console (text or JSON), Loki, an OpenTelemetry collector
(OTLP), or several of them.

```yaml
log:
  type: console # console | loki | otlp | multi
  level: info # verbose | info | warn | error
  parameters:
    format: yyyy-MM-dd HH:mm:ss
    output: json
```

| Field        | Default   | Description                      |
| ------------ | --------- | -------------------------------- |
| `type`       | `console` | Where lines go                   |
| `level`      | `info`    | The lowest level written         |
| `separator`  | `•`       | Between the parts of a text line |
| `name`       | `Service` | The logger's name                |
| `parameters` |           | The type's (below)               |

## console

| Parameter | Default               | Description                                                                  |
| --------- | --------------------- | ---------------------------------------------------------------------------- |
| `format`  | `yyyy-MM-dd HH:mm:ss` | The date in a text line (Luxon's format)                                     |
| `output`  | `text`                | `text`: `[INFO] <date> • <name> • <parts>`. `json`: one JSON object per line |

With `output: json`, every line is an object a log store can query (Log Analytics, Loki, Elasticsearch):

```json
{
  "time": "2026-12-23T20:30:38.633Z",
  "level": "info",
  "name": "Service",
  "message": "🧾 • OrdersService • tenant 4711 • order 17 placed",
  "service": "OrdersService",
  "tenant": "4711",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
  "spanId": "00f067aa0ba902b7"
}
```

| Key                                | What                                                                               |
| ---------------------------------- | ---------------------------------------------------------------------------------- |
| `time`, `level`, `name`, `message` | the line: ISO time, its level, the logger, its parts joined                        |
| `service`                          | the service that wrote it (a service's `log()`)                                    |
| `tenant`                           | the tenant the call works for ([tenants](./tenants.md))                            |
| `traceId`, `spanId`                | the call's trace, where one is open (an HTTP request carries `traceparent`)        |
| `code`                             | a logged error's code (`TENANT_MOVING`)                                            |
| your own                           | `log.field(key, value)`: every line of that log carries it; `undefined` removes it |

The text form doesn't show fields: it stays as it was.

## loki

| Parameter       | Description                                                  |
| --------------- | ------------------------------------------------------------ |
| `url`           | The push endpoint (`http://localhost:3100/loki/api/v1/push`) |
| `user`, `token` | Basic authentication                                         |

A line is pushed to the stream `{ app: <name>, level }`. Fields are not labels: a label per tenant would multiply the
streams.

## otlp

| Parameter                                        | Description                                                                  |
| ------------------------------------------------ | ---------------------------------------------------------------------------- |
| `endpoint`                                       | The collector (`http://localhost:4318`); lines go to `/v1/logs`              |
| `headers`                                        | Headers for the collector (a token): an object, or JSON                      |
| `serviceName`, `serviceNamespace`, `environment` | The resource's `service.name`, `service.namespace`, `deployment.environment` |

Every record carries `logger.name`, the fields as attributes (`service`, your own), `tenant.id`, an error's
`error.code`, and the call's `traceId` and `spanId` on the record itself.

## multi

`parameters` is a list of log configurations; every line goes to each of them:

```yaml
log:
  type: multi
  parameters:
    - { type: console, level: info, parameters: { output: json } }
    - {
        type: otlp,
        level: warn,
        parameters: { endpoint: http://collector:4318 },
      }
```
