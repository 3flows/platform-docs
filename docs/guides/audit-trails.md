---
title: Audit trails with journals
sidebar_label: Audit trails
---

# Audit trails with journals

This guide sets up a journal for an audit trail: who did what, when, on whose behalf, written so that changes can't go unnoticed, and checkable by an auditor without trusting the operator. The reference is [`journals`](../configuration/journals.md). What it holds against is on [Security model](../concepts/security-model.md#what-holds-and-what-doesnt).

## 1. Decide what goes in

A journal is for facts that have to be provable later. It isn't a log for debugging:

- decisions with consequences: approvals, cancellations, payments, permission changes;
- every action of an agent that has an effect;
- bookings that have to be kept (GoBD).

Give every kind of entry a **type with a schema**, so that what's written can be relied on years later:

```ts
const InvoiceApproved = t.object({ invoice: t.string(), amount: t.number(), currency: t.string() });
```

Keep personal data out of entries where you can: reference it (`subject: 'customer:4711'`) instead of copying it. Entries can't be deleted.

## 2. The database

An administrator creates the collections, the index and a user that can **only insert and read**. The journal's own user can't create indexes, and shouldn't be able to:

```js
// mongosh, as an administrator
use journals
db.journal_entries.createIndex({ journal: 1, sequence: 1 }, { unique: true, name: 'journal_sequence' })
db.createCollection('journal_entries_checkpoints')
db.createRole({
  role: 'journalWriter',
  privileges: ['journal_entries', 'journal_entries_checkpoints'].map((collection) => ({
    resource: { db: 'journals', collection },
    actions: ['insert', 'find']
  })),
  roles: []
})
db.createUser({ user: 'journal', pwd: passwordPrompt(), roles: ['journalWriter'] })
```

MongoDB itself then refuses every update and delete from the application. `inspect().journals[].problems` names any rights the user has beyond these, and in production the journal isn't ready with such a user.

## 3. Keys

| Key | Who holds it | Algorithm |
|---|---|---|
| A **producer key** per service that writes | That service's vault | Ed25519 |
| **Checkpoint keys**, two of different algorithms | The journal's signer | P-384 and ML-DSA-87: a hybrid, which holds as long as either one does |

```sh
openssl genpkey -algorithm ed25519 -out ledger-producer.key
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-384 -out checkpoint-ecdsa.key
openssl genpkey -algorithm ML-DSA-87 -out checkpoint-mldsa.key
for key in *.key; do openssl pkey -in "$key" -pubout -out "${key%.key}.pub"; done
```

Give the **public** checkpoint keys to the auditors now, through a channel of their own, not with the exports later. Those keys are what they'll check against.

## 4. Configuration

```yaml
docs:
  - name: journal
    type: mongo
    parameters:
      connectionString: { $vault: { path: journal, key: url } }   # the journal user

services:
  - name: InvoiceService
    journal:
      key: { $vault: { path: invoices, key: journalKey } }

journals:
  - name: audit
    store: { type: mongo, docs: journal }
    checkpoint:
      every: 60s
      entries: 1000
      signers:
        - { type: key, key: { $vault: { path: journal, key: ecdsaKey } } }
        - { type: key, key: { $vault: { path: journal, key: mldsaKey } } }
    producers:
      keys: { $vault: { path: journal, key: producerKeys } }   # every producer's public key
    remember: { kv: shared }                                  # the size of the last checkpoint, outside the database
```

`remember` matters: someone who can delete entries **and** checkpoints in the database would otherwise leave a shorter journal that is consistent with itself. With the last size kept in a separate store, the journal is not ready after a restart.

## 5. Write

```ts
// A fact
await this.journal('audit')
    .type('invoice.approved', InvoiceApproved)
    .actor(trigger)                       // who: from the caller's token, never from the input
    .subject(`invoice:${invoice.id}`)
    .data({ invoice: invoice.id, amount: invoice.amount, currency: 'EUR' })
    .append();

// An action: its intent is written first, and the action runs only if that worked
await this.journal('audit')
    .type('payment.execute', Payment)
    .actor(trigger)
    .subject(`payment:${payment.id}`)
    .data(payment)
    .around(() => bank.transfer(payment));
```

- `actor(trigger)` takes the identity from the token: the caller, or, where a workload acts for a person (delegation), that person. The service that wrote the entry is its `producer`, signed with its key. Input can't claim to be someone else.
- If an entry can't be written, the call fails (`JOURNAL_UNAVAILABLE`), and whatever needed the entry doesn't happen.
- `around()` writes the outcome (`ok`, or `ok: false` with the error) after the action. If the action succeeds but the outcome **can't be written**, `around()` still throws, and the action **has happened**. An intent without an outcome means "unknown": make such actions idempotent, or reconcile them.
- `mode: strict` makes `append` wait until a checkpoint covers the entry. That's slower, but nothing is acknowledged before it's signed.

## 6. Operate

| Watch | Means |
|---|---|
| The journal's readiness (its services' `/health`) | Not ready: it was cut or changed, a checkpoint doesn't verify, or the user has too many rights. That's an incident, not a hiccup |
| `inspect().journals[].reason` | Why it isn't ready |
| `inspect().journals[].lastCheckpoint.ageSeconds` | Checkpoints are being signed |
| `inspect().journals[].risks` | What it runs with on purpose: in production, checkpoint keys inside the process (see below) |

**When a journal isn't ready**, don't restart it until it's ready again: find out why. `verify()` names the first entry or checkpoint that isn't as it should be. Compare with the auditor's last known size and with a backup.

**Checkpoint keys in the process:** until HSM and remote signers arrive, checkpoint keys live in the process. In production, the journal says so at startup and in `risks`: whoever has both the process and the database could rewrite the journal. Keep the keys in a vault, the database user restricted, and exports with the auditors. Those exports are what catches a rewrite.

## 7. Audit

Export regularly, and hand the export over:

```ts
fs.writeFileSync('audit-2026-06.json', JSON.stringify(await this.journal('audit').export()));
```

The auditor checks it with **their** copy of the public keys, and the size they saw last time:

```sh
npx platform-journal verify --export audit-2026-06.json --keys checkpoint-keys.pem \
    --producers producer-keys.pem --require-producers --known-size 18342
```

Exit code `0` means intact; `1` means it isn't, and `problem` names where. To prove a single entry without the whole journal, use `prove(sequence)` (an inclusion proof against the last checkpoint). To prove the journal only grew, use `consistency(first, second)`.

## 8. Show it

`entity: true` makes the entries a read-only entity (`JournalEntry`) for GraphQL, the ontology and MCP, so people and agents can search the trail. It's read from the journal itself, and saves and deletes through it are refused.
