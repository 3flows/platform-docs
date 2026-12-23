---
title: From one tenant to several
sidebar_label: Several tenants
---

# From one tenant to several

Since 0.10, every configuration names its `tenants`. The codemod gives an application one tenant, and it runs as
before. This guide goes from there to several: which shape to choose, what changes in the configuration (and what
doesn't change in the code), what belongs to the cell rather than a tenant, and how to test it. What every key does
is in the reference, [`tenants`](../configuration/tenants.md).

The example is a small notes service. Each practice keeps its notes; every practice reads one code list:

```ts title="services.ts"
import { Register, Service, handler, t } from '@3flows/platform';

const Note = t.object({ id: t.string(), text: t.string() });

@Register()
export class NotesService extends Service {
    handlers() {
        return [
            handler('addNote')
                .input(Note)
                .output(Note)
                .changes()
                .do(async (note, { context }) => {
                    await context.doc().collection('notes').by(note.id).set(note);
                    return note;
                }),

            handler('listNotes')
                .output(t.array(Note))
                .reads()
                .do(async (_input, { context }) => {
                    const notes = await context.doc().collection('notes').find({}).all<{ _id: string; text: string }>();
                    return notes.map((note) => ({ id: note._id, text: note.text }));
                })
        ];
    }
}
```

Nothing in it names a tenant, and nothing will. Which tenant a call works for, and where its data goes, is
configuration.

## Where you start

The codemod wrote a catalog of one tenant, with a generated ID:

```yaml title="platform.yml"
schema: 1
tenants:
  type: memory
  level: P1
  app: notes
  tenants:
    - { id: 01a2a3a3-6d0f-7579-b4ab-c68b0d7d0817, name: "notes" }
name: notes
```

A runtime with one tenant needs no token to find it: every call is that tenant's (`origin: single`). Its records
already carry `tenantId`. Going to several tenants is a decision about **who says which tenant a call is for**.

## Choose: a runtime per tenant, or one for several

| | A runtime per tenant (**P3**) | One runtime for several (**P1**, **P2**) |
|---|---|---|
| Who says the tenant | the runtime's configuration (`${{ TENANT_ID }}`) | the caller's token (`claim`) |
| A tenant's data | in its own containers: the database `notes_4711` | P1: in the app's containers, by its ID; P2: in its own, as P3 |
| A tenant that is busy, or broken | alone in its process | beside the others |
| What it costs | a process (a pod) per tenant | one runtime for all |
| Good for | few tenants with much data, or a contract that wants them apart | many tenants, each small |

The code is the same for both, and you can change your mind later: the level is configuration.

## A runtime per tenant (P3)

Each runtime serves one tenant, given by the environment where it is deployed:

```yaml title="cell.yml"
schema: 1
name: notes
tenants:
  type: memory
  level: P3
  app: notes
  tenants:
    - { id: '${{ TENANT_ID }}', name: '${{ TENANT_NAME }}' }

docs:
  - name: DEFAULT
    type: mongo
    parameters:
      connectionString: ${{ MONGO_URL }}

services:
  - name: NotesService

https:
  - name: api
    port: ${{ PORT }}
    services:
      - name: NotesService
```

Two practices, two processes:

```sh
TENANT_ID=4711 TENANT_NAME="Practice Smith" PORT=3191 node dist/main.js ./cell.yml
TENANT_ID=4712 TENANT_NAME="Practice Jones" PORT=3192 node dist/main.js ./cell.yml
```

Both get a note with the same ID:

```sh
curl -s -X POST localhost:3191/addNote -H 'content-type: application/json' -d '{"id":"n-1","text":"Call the tax office"}'
curl -s -X POST localhost:3192/addNote -H 'content-type: application/json' -d '{"id":"n-1","text":"Order paper"}'
curl -s -X POST localhost:3191/listNotes -H 'content-type: application/json' -d '{}'
```

```json
[{"id":"n-1","text":"Call the tax office"}]
```

In MongoDB, each practice has a database of its own, and each record names its tenant:

```text
notes_4711  notes  { _id: "4711/n-1", id: "n-1", text: "Call the tax office", tenantId: "4711" }
notes_4712  notes  { _id: "4712/n-1", id: "n-1", text: "Order paper", tenantId: "4712" }
```

The code reads `n-1`; the store keeps `4711/n-1`, the same on every level, so a record can move between levels
unchanged. A call needs no token to say which tenant: the runtime has only one.

## One runtime for several (P1, P2)

With several tenants, a call's tenant comes from its **token**. `claim` names where the token has it; there is no
default, because a guessed claim could mix tenants up:

```yaml title="platform.yml"
schema: 1
name: notes
tenants:
  type: memory
  level: P2
  app: notes
  claim: org_id
  tenants:
    - { id: '4711', name: Practice Smith }
    - { id: '4712', name: Practice Jones }

idps:
  - name: users
    provider: platform-jwt
    parameters:
      issuer: https://login.example
      secret: ${{ JWT_SECRET }}

docs:
  - name: DEFAULT
    type: mongo
    parameters:
      connectionString: ${{ MONGO_URL }}

services:
  - name: NotesService

https:
  - name: api
    port: 3193
    services:
      - name: NotesService
        auths:
          - { idp: users, identifies: user, audience: [notes] }
```

A user's token names their tenant, or the tenants they may work for:

```json
{ "iss": "https://login.example", "sub": "ada", "aud": "notes", "scope": "openid", "org_id": "4711" }
```

What the runtime answers:

| The request | The answer |
|---|---|
| `addNote`, token `org_id: "4711"` | `{"id":"n-1","text":"Call the tax office"}`, stored in `notes_4711` |
| `listNotes`, token `org_id: "4712"` | `[]`: the other practice's note isn't there |
| token `"4711"`, header `x-tenant: 4712` | `403` `TENANT_MISMATCH`: *The token is for tenant 4711, the request names 4712* |
| token `["4711","4712"]`, header `x-tenant: 4712` | works for 4712 (`origin: token`) |
| token `["4711","4712"]`, no header | no tenant: tenant data answers `403` `TENANT_REQUIRED` |
| token `"9999"` | `421` `TENANT_NOT_HERE`: *Tenant 9999 is not served here* |
| no token | `401` |

A header alone never names a tenant: it only chooses among those the token allows. An organization that has several
tenants can be named instead (`organizationClaim`). On P1 instead of P2, the answers are the same; the notes are then
in the app's database `notes`, each by its tenant's ID.

## What belongs to the cell: shared data and `system()`

Some data is no tenant's: a code list, a catalog, a reference table. It goes into an entry of its own, marked
`shared`:

```yaml
docs:
  - name: DEFAULT
    type: mongo
    parameters: { connectionString: '${{ MONGO_URL }}' }
  - name: reference
    type: mongo
    shared: true
    parameters: { connectionString: '${{ MONGO_URL }}' }

services:
  - name: NotesService
  - name: CodesService
    system: true # it writes the cell's data
```

Every tenant reads it. Only the cell writes it, in `system()`, and says why:

```ts title="services.ts"
handler('listCodes')
    .output(t.array(Code))
    .reads()
    .do(async (_input, { context }) => {
        const codes = await context.doc('reference').collection('codes').find({}).all<{ _id: string; label: string }>();
        return codes.map((code) => ({ code: code._id, label: code.label }));
    }),

handler('putCode')
    .input(Code)
    .output(Code)
    .changes()
    .do(async (code, { context }) => {
        await context.system({ reason: 'code list' }, () =>
            context.doc('reference').collection('codes').by(code.code).set({ label: code.label })
        );
        return code;
    })
```

The list is in `notes_shared`, and the runtime of 4712 reads what 4711's wrote. The two mistakes, and their
answers:

| The mistake | The answer |
|---|---|
| writing to `reference` without `system()` | `403` `TENANT_SYSTEM_REQUIRED`: `A shared collection is shared data: every tenant reads it, it is written only in context.system({ reason })` |
| `system()` in a service without `system: true` | `403` `TENANT_SYSTEM_DENIED`: *CodesService may not work across tenants: services[].system is not true* |

`system()` is for the cell's work, never a way around a missing tenant. Work for each tenant from inside it goes
through `context.asTenant(id, …)` ([Across tenants](../configuration/tenants.md#across-tenants)).

## Work over time: once per tenant

A timer runs for no tenant unless it says so. `forEachTenant` runs it once for every active tenant, each in its
context:

```yaml
timers:
  - service: NotesService
    name: nightly
    cron: '0 3 * * *'
    forEachTenant: true # or { concurrency: 4 }
```

```ts
route
    .timer('nightly')
    .forEachTenant()
    .do(async () => {
        const count = await this.doc().collection('notes').find({}).count();
        console.log(`nightly: ${count} notes`);
    });
```

The runtime with two tenants logs `nightly: …` twice, once for each. A tenant that fails stops none of the others.
Pipelines and flows take the same option (`.on.timer(cron, { forEachTenant: true })`). With more than one instance,
give the timer an `ownership` ([singleton timers](./singleton-timers.md)), or each instance runs it for every
tenant.

## Indexes and tables

An index belongs to the container, not to a tenant: it is created in `system()`, with `tenantId` first; on P2 and P3
in every tenant's container. Tables (`sqls`) alike: the app makes them in `system()`, for each tenant through
`asTenant()`. See [indexes](../configuration/tenants.md#tenant-data-docs-and-entities) and
[sqls](../configuration/tenants.md#tenant-data-sqls).

## Test with two tenants

Test with two tenants from the start: a test with one can't fail where tenants are mixed up. Memory stores work, so
the test needs no database:

```yaml title="test.yml"
schema: 1
name: notes test
tenants:
  type: memory
  level: P2
  app: notes
  claim: org_id
  tenants:
    - { id: '4711', name: Practice Smith }
    - { id: '4712', name: Practice Jones }

idps:
  - name: users
    provider: platform-jwt
    parameters:
      issuer: https://login.example
      secret: test-secret-of-at-least-32-characters

docs:
  - name: DEFAULT
    type: memory

services:
  - name: NotesService

https:
  - name: api
    port: 3194
    services:
      - name: NotesService
        auths:
          - { idp: users, identifies: user, audience: [notes] }
```

```ts title="notes.test.ts"
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Platform } from '@3flows/platform';
import { SignJWT } from 'jose';
import './services.js';

const secret = new TextEncoder().encode('test-secret-of-at-least-32-characters');
const tokenFor = (tenant: string) =>
    new SignJWT({ scope: 'openid', org_id: tenant })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuer('https://login.example')
        .setSubject('ada')
        .setAudience('notes')
        .setExpirationTime('5m')
        .sign(secret);

const post = async (tenant: string, path: string, body: unknown = {}) => {
    const response = await fetch(`http://127.0.0.1:3194/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${await tokenFor(tenant)}` },
        body: JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
};

describe('two tenants', () => {
    before(() => Platform.run('./test.yml'));
    after(() => Platform.shutdown());

    test("a note is its tenant's: the other doesn't see it", async () => {
        await post('4711', 'addNote', { id: 'n-1', text: 'Call the tax office' });
        await post('4712', 'addNote', { id: 'n-1', text: 'Order paper' });

        assert.deepEqual((await post('4711', 'listNotes')).body, [{ id: 'n-1', text: 'Call the tax office' }]);
        assert.deepEqual((await post('4712', 'listNotes')).body, [{ id: 'n-1', text: 'Order paper' }]);
    });

    test('a tenant the runtime does not serve is refused', async () => {
        const { status, body } = await post('9999', 'listNotes');
        assert.equal(status, 421);
        assert.equal(body.code, 'TENANT_NOT_HERE');
    });
});
```

Code that runs without a request (a job, a helper in a test) works for a tenant with `runWithTenant`:

```ts
import { runWithTenant } from '@3flows/platform';

await runWithTenant({ id: '4711', status: 'active', epoch: 0, origin: 'token' }, () => sendReminders());
```

## Bringing the data along

Data written before 0.10 has no tenant. `platform-tenant migrate` moves it into a tenant's layout, section by
section ([the command](../reference/cli.md#platform-tenant-migrate)):

1. Run it with `--dry-run` and read what it would move.
2. Stop what writes, then move. Run it **once**: a second run after the switch copies the old state over what the
   tenant has written since.
3. Start the runtime with `tenants`, and check a tenant's data through its calls, not in the database.

Data you don't need can stay behind: a new tenant starts empty.

## Before you go live

- **Database rights.** A tenant's user needs its containers (`notes_4711`) and, where Platform keeps its own
  collections (a `docs` catalog, the registry), the database the store is configured with (`master` by default). Platform's own
  collections are the cell's, outside every tenant.
- **Names.** `app` is at most 26 lowercase letters and digits, with no hyphen; a tenant ID fits into `<app>_<id>` within
  63 characters. Buckets and blob containers are `notes-4711`, as S3 and Azure refuse `_`.
- **docs and sqls on one Postgres** name their containers alike: give them separate databases.
- **Blobs on P2 and P3**: a tenant's bucket is made where it is first used, and the store is healthy before.
- **A vault the application makes itself** (`new AzureKeyVault()`, not an entry of `vaults`) keeps its paths: it is
  outside the tenant scope. Entries of `vaults` are scoped.
- **The catalog of a real cell** lives in a control plane (`type: http`), not in the YAML: a tenant is added, moved
  or suspended there, and the runtime reads it every `refresh` ([the control plane](../configuration/tenants.md#the-control-plane)).
- **A tenant's status** decides what may run: while `moving`, it reads and doesn't write (`TENANT_MOVING`, 503).
