---
title: Command-line tools
---

# Command-line tools

`@3flows/platform` installs three tools for signing and checking outside a running application: in a control plane's pipeline, or on an auditor's machine.

```sh
yarn platform-artifact verify --type model-catalog --keys catalog-keys.pem catalog.jws
npx platform-journal verify --export audit.json --keys checkpoint-keys.pem
```

Keys are PEM files. A private key's type decides the algorithm: ML-DSA-44/65/87, Ed25519, P-256 or RSA (and P-384 for journal checkpoints). Several public keys can be concatenated in one file, which is how a key rotation works.

## `platform-artifact`

Signs and checks [signed artifacts](../configuration/artifacts.md).

```sh
platform-artifact sign    --key private.pem --manifest artifact.yml [--out artifact.jws] [--version 8] [--signatures require]
platform-artifact verify  --type <type> --keys public.pem artifact.jws [--signatures require]
platform-artifact inspect artifact.jws
```

| Command | Does |
|---|---|
| `sign` | Builds an artifact from a manifest (see [Signing](../configuration/artifacts.md#signing)) and signs it. Without `--out`, the JWS goes to stdout. `--version` overrides the manifest's version |
| `verify` | Checks the signature, type, validity and form, as a cell does. Prints `{ valid, hash, algorithm, keyId, envelope }` without the content |
| `inspect` | Prints the header and envelope **without checking anything** (`verified: false`) |

`--signatures off|prefer|require` applies a `crypto.signatures` mode: under `require`, signing with or accepting a classical key fails.

**Exit codes:** `0` success; `1` anything else, with the reason on stderr.

## `platform-policy-bundle`

Builds a signed [policy bundle](../configuration/policies.md#signed-policy-bundles).

```sh
platform-policy-bundle build bundle.yml --key private.pem [--out gateway.jws] [--version 43]
```

It compiles every policy before signing, the way a cell will: a Rego entrypoint that isn't in the WebAssembly, or Cedar policies that don't fit their schema, fail here, not in production. See [Building one](../configuration/policies.md#building-one) for the manifest.

**Exit codes:** `0` success; `1` anything else, with the reason on stderr.

## `platform-tenant`

Creates and lists tenants in the catalog of a configuration ([tenants](../configuration/tenants.md)):

```sh
npx platform-tenant create --config platform.yml --name "Practice Smith" [--id 4711] [--organization firm-12]
npx platform-tenant list   --config platform.yml
```

It prints a line per tenant (ID, name, status, epoch, organization); a refused create says why, with its code
(`TENANT_EXISTS`), and exits 1.

### `platform-tenant migrate`

Moves an application's data of before 0.10 (the layout without tenants) into the layout of one tenant:

```sh
npx platform-tenant migrate --config platform.yml --tenant 4711 --dry-run
npx platform-tenant migrate --config platform.yml --tenant 4711 [--remove-source] [--only docs,sqls] \
    [--docs-databases master,crm] [--kv-namespaces DEFAULT,cache] [--blob-containers invoices] \
    [--vector-indexes DEFAULT] [--secrets payments/key] [--queues jobs] [--journal-producer LedgerService]
npx platform-tenant discover --config platform.yml
```

It runs a runtime of the data sections only (no HTTP, no timers, no listeners), and moves what the application
names, never what it finds (on P0 several apps share an instance):

| Section | What | How |
|---|---|---|
| docs | the default database, those of `entities` and `flows`, `--docs-databases` | every document written again through the tenant's scope (`tenantId`, its `_id` the tenant's) |
| sqls | the configured schema | its tables **moved** into the container: `tenantId` added and filled, primary, unique and foreign keys with it first (SQLite makes each table again) |
| kvs | `DEFAULT`, `--kv-namespaces` | every pair of every bracket, to `<app>:<tenant>:<namespace>`; a pair's time to live starts again |
| blobs | the default container, `--blob-containers` | every file, with `tenantId` |
| vectors | `DEFAULT`, `--vector-indexes` | every document, its embedding as it was (MongoDB: the new collection's search index is the operator's) |
| vaults | `--secrets` | to `<app>/<tenant>/<path>`; one the configuration names stays at its source too |
| journals | every journal | its chain of before stays (append-only, it verifies); its entries go into the tenant's chain as `platform.journal.migrated` (their canonical text, sequence and leaf), then its checkpoints; signed by `--journal-producer` or the first service with a journal key |
| mqs | `--queues`, the connectors' event queues, the routes' dead letters | drained into `<app>.<queue>`, each message with the tenant |

A `shared` entry's data goes into `<app>_shared` instead. `--dry-run` says what it would move; `--remove-source` deletes
the source once copied (SQL tables are moved anyway, queues drained). `discover` lists the databases, collections
and tables of the configuration's stores, to name them.

### `platform-tenant export`, `import`, `summary`, `forget`

A tenant's data of a runtime, to move it to another cell or to delete it
([moving and forgetting a tenant](../configuration/tenants.md#moving-and-forgetting-a-tenant)):

```sh
npx platform-tenant export  --config platform.yml --tenant 4711 --out 4711.ndjson   # moving or readOnly
npx platform-tenant import  --config target.yml   --tenant 4711 --in 4711.ndjson    # moving
npx platform-tenant summary --config platform.yml --tenant 4711                     # counts and hashes
npx platform-tenant forget  --config platform.yml --tenant 4711 --confirm 4711      # deleting
```

`export` writes one record per line (`{ section, entry, key, value }`): the tenant's settings and secrets now. The
file holds secrets and is written readable by its owner only. `import` and `summary` print a line per section and
entry: its count and hash, the same on two sides that hold the same. `forget` prints what it deleted, per section;
its journals are kept (`kept`) unless `--journals`; a backend that can't list what it holds says `unsupported`.

## `platform-journal`

Checks a [journal](../configuration/journals.md) offline, without the runtime that wrote it, as an auditor does.

```sh
platform-journal verify --export audit.json --keys checkpoint-keys.pem \
    [--producers producer-keys.pem] [--require-producers] [--known-size 4711] [--signatures require] \
    [--tenant t1]
```

| Option | |
|---|---|
| `--export` | What `journal.export()` produced: `{ journal, tenant, entries, checkpoints }` |
| `--keys` | The checkpoint keys you trust, pinned by **you**, not taken from the export. Every algorithm among them must have signed every checkpoint |
| `--producers` | The producers' public keys: each entry's signature is checked against them |
| `--require-producers` | An entry without a producer signature is a problem |
| `--known-size` | The size you saw before: a shorter journal is a problem (it was cut) |
| `--signatures require` | Only post-quantum signatures count |
| `--tenant` | The tenant whose chain you expect: an export of another's is refused; every entry and checkpoint must name it |

It checks:
- every entry's canonical form, leaf and producer signature;
- that the sequence has no gaps;
- every checkpoint: all of its signatures, that its root is the root of the entries before it, and its link to the previous one.

It prints:

```json
{ "ok": false, "journal": "bookings", "size": 4711, "checkpoints": 48,
  "lastCheckpoint": { "size": 4700, "root": "…", "at": "…" },
  "problem": { "reason": "the producer signature of entry 812 is wrong", "sequence": 812 } }
```

`problem` names the first entry or checkpoint that isn't as it should be.

**Exit codes:** `0` the journal is intact; `1` it isn't (see `problem`); `2` wrong usage or an unreadable file.
