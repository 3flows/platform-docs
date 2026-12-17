---
title: Authorising with policies
sidebar_label: Authorising with policies
---

# Authorising with policies

This guide moves authorisation out of handler code and into policies: written once, reviewed on their own, tested, and later distributed signed. The reference is [`policies`](../configuration/policies.md).

## When a policy, when code

| Rule | Where it belongs |
|---|---|
| "Only authenticated users": the caller must have a token | `https[].services[].auths`: it never reaches the handler |
| "Only the owner may cancel": a check against the resource | A policy, or the handler, if it's one line and never changes |
| "Tenant X may use these models, at most so much, only in the EU, with redaction" | A policy: it changes without a release, has constraints and obligations, and differs by tenant |

## 1. Rego or Cedar

| | Rego (OPA) | Cedar |
|---|---|---|
| Strength | Anything computable: data transformations, complex conditions | Readable permit and forbid rules, checked against a schema |
| Constraints and obligations | In the decision object it returns | As annotations (`@constraint_…`, `@obligation_…`) |
| Groups and hierarchies | From the input | From an entities file only, never from a request |
| Build step | `opa build -t wasm` | None; `@cedar-policy/cedar-wasm` is a dependency |

Both run in-process: a decision takes well under a millisecond, with no network call.

## 2. Write it

A Rego policy that permits, under constraints and with an obligation:

```rego
package appointments

default decision := {"effect": "deny", "reason": "not the owner", "code": "not-owner"}

decision := {
	"effect": "permit",
	"constraints": {"maxReschedules": 3},
	"obligations": [{"type": "notify-customer"}],
} if {
	input.action == "appointment.cancel"
	input.resource.owner == input.principal.id
}
```

```sh
opa build -t wasm -e appointments/decision appointments.rego
tar -xzf bundle.tar.gz /policy.wasm && mv policy.wasm policies/appointments.wasm
```

The input is `{ principal, action, resource, context }`. The principal is whoever the token says, including its claims (`input.principal.claims.email`).

## 3. Configure

```yaml
policies:
  - name: appointments
    type: rego
    path: ./policies/appointments.wasm
    entrypoint: appointments/decision
    log: true

services:
  - name: AppointmentsService
    policies:
      - name: appointments
```

A service reaches only the policies it lists. An entrypoint that isn't in the WebAssembly fails startup.

## 4. Ask and enforce

```ts
const Limits = t.object({ maxReschedules: t.number() });

async cancel(id: string, trigger: Trigger) {
    const appointment = await this.appointments.get(id);
    const decision = await this.policy('appointments')
        .from(trigger)                                   // who, from the token: never from the input
        .action('appointment.cancel')
        .resource({ type: 'appointment', id, owner: appointment.customer })
        .constraints(Limits)
        .fulfils('notify-customer')                      // the obligations this handler carries out
        .authorize();                                    // 403 unless a permit

    await this.cancelAppointment(appointment);
    await this.notifyCustomer(appointment);              // because the decision obliges it
    return decision.constraints.maxReschedules;
}
```

- **The service enforces, the policy decides.** A constraint is a limit the handler has to apply. An obligation is something it has to do.
- **`fulfils(...)` is a promise.** A permit with an obligation the caller doesn't declare becomes a deny, so a new obligation in the policy can't be ignored by old code.
- `decide()` instead of `authorize()` returns the decision without throwing: for "show the button or not", or for a reason to display.

## 5. Several policies

A tenant's house rules, a data-residency policy and the platform's own permit only if **all** of them permit:

```ts
const decision = await this.policy()                    // every policy of the service
    .merge('maxReschedules', PolicyMerge.MIN)           // the strictest of their constraints
    .from(trigger).action('appointment.cancel').resource(resource)
    .authorize();
```

Two permits with different values for the same constraint and no `merge` rule are a conflict (`indeterminate`). Platform never picks one silently.

## 6. Test

Test the policy through the service, with the configuration it runs with:

```ts
const runtime = Platform.create();
await runtime.run({ load: async () => Configuration.parse(fs.readFileSync('platform.yml', 'utf8')) });
const service = runtime.get<AppointmentsService>('AppointmentsService');
const ask = (principal: string, owner: string) =>
    service.policy('appointments')
        .principal({ type: 'user', id: principal })
        .action('appointment.cancel')
        .resource({ type: 'appointment', id: 'a-1', owner })
        .fulfils('notify-customer')
        .decide();

assert.equal((await ask('ada', 'ada')).effect, PolicyEffect.PERMIT);
assert.deepEqual((await ask('ada', 'ada')).obligations, [{ type: 'notify-customer' }]);
assert.equal((await ask('bob', 'ada')).code, 'not-owner');

// Without fulfils('notify-customer'), even the owner's permit is a deny: the obligation is part of the contract.
```

Test the boundaries: the owner and someone else, each action, every tenant with house rules of its own. `opa test` (Rego) and Cedar's own tooling are useful for the policy alone. The test through the service also checks the configuration and the merge rules.

## 7. Operate

- `inspect().policies[].decisions` counts decisions by effect since startup.
- `platform_policy_decisions_total` by `effect` and `code`. Alert on `indeterminate`: a policy that can't decide is a bug or a missing bundle, never a permit.
- `log: true` writes one line per decision (effect, code, action, principal type, duration), never the input.

## 8. Distribute

Once policies change more often than releases, sign them as **policy bundles**, and let cells refresh them. A tenant's house rules get a source and key of their own. See [Distributing configuration](./signed-configuration.md#7-a-tenants-own-rules).
