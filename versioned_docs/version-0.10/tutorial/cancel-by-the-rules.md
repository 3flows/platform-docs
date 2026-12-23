---
title: 27. Cancel by the rules
---

# 27. Cancel by the rules

**Where we are:** the app of [chapter 23](./vaults.md), in one process again. Part 7 starts from there; everything in it works the same in each process of Part 6.

**What we want:** customers can cancel an appointment, but only up to a day before it starts, and they always hear that it's cancelled.

## The obvious way

An `if` in the handler:

```ts
if (hoursAhead < 24) throw new Error('too late to cancel');
await appointment.delete();
await notifyCustomer(appointment);
```

## Where it breaks

It works, until the practice asks for the first exception: reception may cancel late; one partner practice cancels 48 hours ahead; nobody may cancel during an audit. Each one is another `if`, in another handler (the reception assistant cancels through MCP, Slack through a connector), and each needs a release.

Nobody can read the rule anywhere except in code. The caller gets a 500 with "too late to cancel" and no code a client could act on. And when someone later adds a second way to cancel, nothing reminds them to notify the customer.

## The concept: a policy

Take the rule out of the handler. A **policy** decides, the handler does what the decision says. The decision is more than yes or no: a permit can come with **obligations**, things the handler must do. A handler that doesn't declare it fulfils them gets a deny, so an obligation can't be forgotten.

The rule, in Rego:

```rego title="policies/appointments.rego"
package appointments

# Not decided otherwise: no.
default cancel := {
	"effect": "deny",
	"reason": "an appointment can be cancelled up to 24 hours before it starts; please call reception",
	"code": "too-late",
}

# A day ahead or more: yes, and the customer hears about it.
cancel := {
	"effect": "permit",
	"obligations": [{"type": "notify-customer"}],
} if {
	input.action == "appointment.cancel"
	input.resource.hoursAhead >= 24
}
```

The platform runs Rego compiled to WebAssembly, in its own process, in well under a millisecond. The sample has the compiled file. To change the rule, install [OPA](https://www.openpolicyagent.org/docs/latest/#running-opa) and compile again:

```sh
cd steps/27-cancel-by-the-rules/policies
opa build -t wasm -e appointments/cancel appointments.rego
tar -xzf bundle.tar.gz /policy.wasm && mv policy.wasm appointments.wasm
```

The service lists the policies it may ask, and YAML says where they are:

```yaml title="platform.yml"
services:
  - name: AppointmentsService
    # highlight-start
    policies:
      - name: appointments
    # highlight-end

# highlight-start
policies:
  - name: appointments
    type: rego
    path: ./steps/27-cancel-by-the-rules/policies/appointments.wasm
    entrypoint: appointments/cancel
    log: true # one line per decision: effect, code, action. Never the input
# highlight-end
```

The handler asks, then does what it was told:

```ts title="appointments.ts"
handler('cancelAppointment')
    .input(CancelAppointment)
    .output(Cancelled)
    .changes()
    .errors({ NOT_FOUND: 404 })
    .do(async ({ id }, call) => {
        const found = await Appointments.findById(id);
        if (!found) return call.fail('NOT_FOUND', `There is no appointment ${id}`);
        const appointment = await toAppointment(found);
    
        // highlight-start
        await this.policy('appointments')
            .from(call) // who asks, from their token (nobody yet: the app has no login)
            .action('appointment.cancel')
            .resource({ type: 'appointment', id, hoursAhead: (new Date(appointment.at).getTime() - Date.now()) / HOUR })
            .fulfils('notify-customer') // the obligations this handler carries out
            .authorize(); // anything but a permit: 403, with the policy's code
        // highlight-end
    
        await found.delete();
        await call.context.service('NotificationsService').method('appointmentCancelled').input(appointment).call();
        return { id, cancelled: true };
    }),
```

`NotificationsService` gets an `appointmentCancelled` handler that sends the SMS. Nothing else changes.

## Try it

```sh
yarn step:27
```

Book one appointment two days ahead and one in three hours, then cancel both:

```sh
curl -X POST localhost:3000/cancelAppointment -H 'Content-Type: application/json' -d '{"id":"<the one in two days>"}'
# {"id":"…","cancelled":true}, and Ada gets "your appointment … is cancelled"

curl -X POST localhost:3000/cancelAppointment -H 'Content-Type: application/json' -d '{"id":"<the one in three hours>"}'
```

```json
{
  "type": "about:blank",
  "title": "Forbidden",
  "status": 403,
  "detail": "Policy appointments did not permit it (deny): an appointment can be cancelled up to 24 hours before it starts; please call reception",
  "instance": "/cancelAppointment",
  "code": "too-late"
}
```

A client can act on `code`: show "please call reception" instead of an error. `Platform.inspect().policies` counts what the policy decided, by effect, and with `log: true` each decision is one log line.

## What you learned

- **The rule has a home.** It's in one file, reviewed on its own, the same for every way of cancelling: HTTP, GraphQL, MCP, Slack.
- **The handler enforces, the policy decides.** A new exception is a change to the policy, not to every handler.
- **Obligations can't be forgotten.** A permit with an obligation the handler doesn't `fulfils(...)` is a deny.
- **Fail closed.** A policy that can't decide (an error, a missing rule) never permits.
- **The caller gets a code.** `403` with `code: too-late`, not a 500 with a sentence.

Later, policies can be distributed signed, and a practice can add house rules that only tighten them. See [Authorising with policies](../guides/authorization-with-policies.md).
