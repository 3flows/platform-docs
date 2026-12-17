---
title: Metrics
---

# Metrics

Every HTTP server answers `GET /metrics` in the Prometheus text format (see [`https`](../configuration/https.md#built-in-endpoints-wellknown)). The registry is shared by the process: with several runtimes in one process, their metrics add up.

## Platform metrics

| Metric | Type | Labels | |
|---|---|---|---|
| `http_requests_total` | counter | `method`, `route`, `status` | HTTP requests answered |
| `http_request_duration_seconds` | histogram | `method`, `route`, `status` | Their duration. Buckets 0.1, 0.5, 1, 2, 5 s |
| `platform_mq_route_failures_total` | counter | `mq`, `route` | Failed attempts of a queue route |
| `platform_mq_dead_lettered_total` | counter | `mq`, `route`, `dlq` | Messages a route sent to a dead-letter queue |
| `platform_timer_failures_total` | counter | `service`, `timer` | Failed timer runs |
| `platform_policy_decisions_total` | counter | `policy`, `engine`, `effect`, `code` | Policy decisions. `code` is Platform's own code, or `policy` for a code the policy set itself, so that codes with IDs in them can't create unbounded series |
| `platform_policy_evaluation_seconds` | histogram | `policy`, `engine` | Evaluation time. Buckets from 0.5 ms to 250 ms |
| `platform_artifact_activations_total` | counter | `name`, `type`, `outcome`, `code` | Attempts to take a signed artifact or policy bundle. `outcome`: `activated`, `unchanged`, `rejected` |
| `platform_artifact_active_version` | gauge | `name`, `type` | The version of a source's active artifact |
| `platform_artifact_validity_seconds` | gauge | `name`, `type` | How long the active artifact still holds (until `graceUntil`, else `validUntil`). Negative once it has run out |

Node's default metrics (`process_*`, `nodejs_*`: CPU, memory, event loop lag, garbage collection) are included.

## Alerts worth having

| Alert | Expression |
|---|---|
| An artifact or bundle runs out within a day | `platform_artifact_validity_seconds < 86400` |
| Artifacts are rejected | `increase(platform_artifact_activations_total{outcome="rejected"}[15m]) > 0` |
| Policies can't decide | `increase(platform_policy_decisions_total{effect="indeterminate"}[5m]) > 0` |
| Messages end in dead-letter queues | `increase(platform_mq_dead_lettered_total[15m]) > 0` |
| Timers fail | `increase(platform_timer_failures_total[1h]) > 0` |

Journals have no metric yet. Watch their readiness instead: a journal that isn't ready makes its services unhealthy, and `inspect().journals[].lastCheckpoint.ageSeconds` says how old its last checkpoint is.

## Metrics of your own

```ts
import { globalPrometheusRegistry, prometheus } from '@3flows/platform';

const bookings = new prometheus.Counter({
    name: 'appointments_booked_total',
    help: 'Appointments booked',
    labelNames: ['channel'],
    registers: [globalPrometheusRegistry]
});

bookings.labels('web').inc();
```

`prometheus` exports `Counter`, `Gauge`, `Histogram` and `Registry`. Metrics registered in `globalPrometheusRegistry` appear under `/metrics`.

## Known limits

- **High cardinality:** the `route` label of the HTTP metrics is the request path as it arrived (`/orders/4711`), not the route pattern (`/orders/:id`). Behind routes with IDs in their path, it creates one series per ID. Aggregate it away in Prometheus (`sum without (route)`), or drop it in your scrape configuration.
