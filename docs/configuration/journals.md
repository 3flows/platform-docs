# `journals`

The `journals` section configures **append-only journals**: logs whose entries can't be changed or removed, and where an attempt to do so anyway is found. For audit trails, bookings (GoBD), and every action of an agent that has an effect.

:::info What's there
Merkle tree, producer signatures, signed checkpoints, MongoDB. WORM segments, HSM signers and witnesses follow.
:::

```yaml
docs:
  - name: journal
    type: mongo
    parameters:
      connectionString: { $vault: { path: journal, key: url } }   # a user with insert and find only

services:
  - name: LedgerService
    journal:
      key: { $vault: { path: ledger, key: journalKey } }   # Ed25519: the service signs what it writes

journals:
  - name: audit
    store: { type: mongo, docs: journal }
    checkpoint:
      every: 60s
      entries: 1000
      signers:                                            # every one signs every checkpoint
        - { type: key, key: { $vault: { path: journal, key: ecdsaKey } } }   # P-384
        - { type: key, key: { $vault: { path: journal, key: mldsaKey } } }   # ML-DSA-87
    producers:
      keys: { $vault: { path: journal, key: producerKeys } }   # whose entries are trusted
    entity: true                                          # its entries as a read-only entity
```

## Fields

| Field | Default | Description |
|---|---|---|
| `name` | | Referred to by `this.journal(name)` |
| `store` | | `{ type: mongo, docs, db?, collection? }`, or `{ type: memory }` for tests |
| `checkpoint.every`, `checkpoint.entries` | | How often a checkpoint is signed: a duration, and/or after that many entries |
| `checkpoint.signers` | | Who signs checkpoints. All of them sign each one; two of different algorithms make it hybrid |
| `checkpoint.keys` | the signers' | The public keys whose checkpoints are trusted (several during a rotation) |
| `producers.require` | `true` | Entries without a producer signature are refused |
| `producers.keys` | | The producers' public keys |
| `mode` | `durable` | `strict`: `append` returns only once a checkpoint covers the entry |
| `production` | from `instance.labels.environment` | Refuses a store that isn't tamper-proof, and isn't ready with a store user that has more rights than insert and find. A checkpoint key in the process is accepted with a warning, and named in `inspect().journals[].risks` |
| `remember` | | `{ kv }`: where the size of its last checkpoint is kept |
| `entity` | | `true` or `{ name }`: its entries as a read-only entity |

## Writing

```ts
await this.journal('audit')
    .type('invoice.approved', InvoiceApproved)   // the data is checked before anything is written
    .actor(trigger)                              // who: from the token, never from input
    .subject('invoice:2026-0042')
    .data({ invoice: '2026-0042', amount: 1200 })
    .append();                                   // → { sequence, leaf, at }

// Intent, the action, outcome: the action runs only once its intent is written.
await this.journal('audit').type('payment.execute').actor(trigger).data(order).around(() => pay(order));
```

There is no update and no delete. An entry that can't be written is an error (`JOURNAL_UNAVAILABLE`), and whatever needed it doesn't happen.

## Reading and proving

| Terminator | |
|---|---|
| `from(n).to(m).read()` | The entries, as written |
| `checkpoint()` | The last signed checkpoint |
| `prove(sequence)` | An inclusion proof against the last checkpoint |
| `consistency(first, second)` | A consistency proof: the journal at `second` extends the one at `first` |
| `verify()` | Everything, as an auditor would check it |
| `export()` | Entries and checkpoints, for `platform-journal verify` |

```sh
npx platform-journal verify --export audit.json --keys checkpoint-keys.pem --producers producer-keys.pem --require-producers
```

The offline check needs nothing of the runtime that wrote the journal, only its export and keys pinned by whoever checks.

## How it holds

| Someone… | What finds or stops it |
|---|---|
| changes an entry | Its leaf, its producer signature, and the root of every checkpoint after it no longer fit |
| removes, swaps or adds entries | The sequence has a gap, and the roots don't fit |
| cuts off the end | The last checkpoint says the journal was longer: not ready |
| rewrites the whole journal | The checkpoints are signed with keys the writer doesn't have |
| writes in another service's name | Every entry is signed by the service that wrote it |
| has the store user's password | It may insert and find, nothing else: MongoDB refuses updates and deletes |

The journal's MongoDB user should have a role with only `insert` and `find` on the journal's two collections (`journal_entries`, `journal_entries_checkpoints`). `inspect().journals[].problems` names the rights it has beyond them. In production, a journal with such a user isn't ready.

## As an entity

With `entity: true`, the entries are the entity `JournalEntry`: read from the journal itself, never a copy. In GraphQL its operations must be `get`, `find` and `count`; others, or the defaults, fail validation (`JOURNAL_ENTITY_READ_ONLY`). A save or delete through it refuses (`JOURNAL_APPEND_ONLY`).
