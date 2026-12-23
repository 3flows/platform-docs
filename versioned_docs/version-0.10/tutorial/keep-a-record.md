---
title: 28. Keep a record
---

# 28. Keep a record

**Where we are:** appointments can be booked and, by the rules of [chapter 27](./cancel-by-the-rules.md), cancelled.

**What we want:** when a customer says "I never cancelled that", the practice can show what happened, and nobody, including us, can have changed the record afterwards.

## The obvious way

A `history` collection in `docs`. Every handler adds a document: `{ type: 'cancelled', appointment, at }`.

## Where it breaks

Anyone who can write to the database can change the history: a support script, a migration, an administrator with a bad day, an attacker. A deleted line leaves no trace. A cancellation that failed halfway may be recorded as done, or not at all. And when the practice shows the record to an auditor, the auditor has to trust whoever runs the database.

## The concept: a journal

A **journal** is an append-only log where changes don't go unnoticed:

- Every entry is **signed by the service that wrote it**. An entry in its name is one it wrote.
- The entries form a **Merkle tree**, and **checkpoints** of the tree are signed with two keys: a classical one and a post-quantum one. A changed, removed or inserted entry no longer fits the checkpoints.
- A journal that doesn't verify **isn't ready**, and refuses to write. An auditor can check an export **offline**, without trusting us.
- There's no update and no delete.

Keys come from the vault, like every other secret:

```yaml title="platform.yml"
services:
  - name: AppointmentsService
    policies:
      - name: appointments
    # highlight-start
    # The key it signs its journal entries with: an entry in its name is one it wrote.
    journal:
      key:
        $vault: { path: journal, key: producerKey }
    # highlight-end

# highlight-start
journals:
  - name: appointments
    store: { type: memory } # mongo in production, with a user that may only insert and read
    checkpoint:
      entries: 10 # and every minute: a signed checkpoint of all entries so far
      every: 60s
      signers: # both sign every checkpoint: classical and post-quantum
        - { type: key, key: { $vault: { path: journal, key: ecdsaKey } } } # P-384
        - { type: key, key: { $vault: { path: journal, key: mldsaKey } } } # ML-DSA-87
    producers:
      keys:
        $vault: { path: journal, key: producerPublicKey }
# highlight-end
```

The sample's memory vault has keys made for development:

```sh
openssl genpkey -algorithm ed25519 -out producer.key
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-384 -out ecdsa.key
openssl genpkey -algorithm ML-DSA-87 -out mldsa.key
```

A booking is a fact, so it's **appended**. A cancellation is an action, so it goes **around** the action: the intent is written first, the action runs only if that worked, and its outcome is written after.

```ts title="appointments.ts"
// bookAppointment, after the appointment is created
await this.journal('appointments')
    .type('appointment.booked', AppointmentRecord)
    .actor(call)
    .subject(`appointment:${appointment.id}`)
    .data({ at })
    .append();

// cancelAppointment, once the policy permitted it
await this.journal('appointments')
    .type('appointment.cancelled', AppointmentRecord)
    .actor(call)
    .subject(`appointment:${id}`)
    .data({ at: appointment.at })
    .around(async () => {
        await found.delete();
        await call.context.service('NotificationsService').method('appointmentCancelled').input(appointment).call();
    });
```

- `AppointmentRecord` is `t.object({ at: t.string() })`. The data is checked before anything is written, and the schema is named in the entry.
- **No personal data in the journal.** It refers to the appointment (`subject`). The customer is in the domain, where they can be corrected or deleted. Entries can't be.
- `actor(trigger)` records who did it, from their token, never from the input. The app has no login yet, so it's empty here.

An `auditTrail` handler shows the record, and whether it verifies:

```ts title="appointments.ts"
handler('auditTrail')
    .input(t.object({}).optional())
    .output(AuditTrail)
    .changes()
    .do(async () => {
        const journal = this.journal('appointments');
        const entries = (await journal.read()).map(({ sequence, entry }) => ({ sequence, at: entry.at, type: entry.type, … }));
        return { intact: (await journal.verify()).ok, entries };
    }),
```

## Try it

```sh
yarn step:28
```

Book an appointment two days ahead, cancel it, then look:

```sh
curl -X POST localhost:3000/auditTrail
```

```json
{
  "intact": true,
  "entries": [
    { "sequence": 0, "at": "…", "type": "appointment.booked", "subject": "appointment:…" },
    { "sequence": 1, "at": "…", "type": "appointment.cancelled", "phase": "intent", "subject": "appointment:…" },
    { "sequence": 2, "at": "…", "type": "appointment.cancelled", "phase": "outcome", "subject": "appointment:…", "outcome": { "ok": true } }
  ]
}
```

A cancellation the policy refuses isn't in the record at all: it never got as far as its intent. `Platform.inspect().journals` shows the journal's size, its last checkpoint, both signers (`ES384`, `ML-DSA-87`) and whether it's ready.

## In production

- **Store:** `mongo`, with a database user that may only insert and read. MongoDB then refuses every change. See [Audit trails](../guides/audit-trails.md#2-the-database).
- **Auditors** get the public checkpoint keys once, and exports regularly, and check them with `platform-journal verify`.
- **The checkpoint keys** are still in the process. In production the journal says so, at startup and in `inspect().journals[].risks`. HSM signers follow.

## What you learned

- **A record you can show.** Signed entries, signed checkpoints, and an offline check that doesn't need to trust us.
- **Facts and actions.** `append()` for what happened; `around()` for what's done: the intent first, the action only after it was written.
- **Fail closed.** An entry that can't be written stops what needed it.
- **Refer to people, don't copy them.** The journal keeps what happened, and the domain keeps who.
