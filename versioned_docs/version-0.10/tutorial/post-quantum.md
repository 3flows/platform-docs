---
title: 29. Post-quantum ready
---

# 29. Post-quantum ready

**Where we are:** the app keeps a signed record of bookings and cancellations ([chapter 28](./keep-a-record.md)). In production it talks to PostgreSQL, Twilio, Slack and a vault over TLS.

**What we want:** what we send today stays confidential even once quantum computers can break today's key exchange.

## The obvious way

Wait. Quantum computers that break RSA and elliptic curves don't exist yet.

## Where it breaks

Traffic recorded today can be decrypted later: *harvest now, decrypt later*. Appointment data, phone numbers and tokens that cross the network now are only as safe as the key exchange that protected them. Keeping them safe needs post-quantum key exchange **now**, not when the quantum computers arrive.

Then the next question: which of our connections actually use it? Node 24 already offers hybrid key exchange first, but whether a connection agrees on it depends on the other side. Nobody can answer that from the YAML.

## The concept: `crypto`

One section, for the whole process:

```yaml title="platform.yml"
schema: 1
tenants:
  type: memory
  level: P1
  app: appointmentreminders
  tenants:
    - { id: 01a29f8a-a5d5-7d41-8d69-23edc584e238, name: "appointment-reminders" }
name: appointment-reminders

# highlight-start
# How the process protects what it sends. Hybrid post-quantum key exchange first on every TLS connection
# (databases, Twilio, Slack, vaults), classical where a peer has nothing else; ML-DSA signatures where keys allow.
# `inspect().crypto` shows what each connection agreed on: the list to work through before `require`.
crypto:
  postQuantum: prefer
  signatures: prefer
# highlight-end
```

- `prefer` offers hybrid ML-KEM key exchange first (`X25519MLKEM768`), and falls back to classical only where the other side has nothing else.
- Every TLS connection of the process follows it: database drivers, SDKs, connectors and every `HttpClient` request.
- **What actually happened** is in `inspect()`: for each endpoint, the key exchange it agreed on, and which services use it. A classical connection where post-quantum was possible is logged as a warning.

No application code changes: the sample checks that every `.ts` file is identical to chapter 28.

## Try it

```sh
yarn step:29
curl localhost:3000/admin/api/manifest
```

The startup log says it too: `crypto • postQuantum=prefer • tls>=1.2 • OpenSSL 3.5.9`. The manifest:

```json
"crypto": {
  "postQuantum": "prefer",
  "source": "configuration",
  "strict": false,
  "signatures": "prefer",
  "effective": "prefer",
  "postQuantumAvailable": true,
  "openssl": "3.5.9",
  "tls": {
    "minVersion": "TLSv1.2",
    "groups": "X25519MLKEM768:SecP256r1MLKEM768:SecP384r1MLKEM1024:X25519:P-256:P-384"
  },
  "connections": []
}
```

The hybrid groups come first; the classical ones after them are the fallback.

In development everything is in memory, so `connections` is empty. In production, it lists every endpoint:

```json
{ "endpoint": "db.internal:5432", "group": "X25519", "postQuantum": false, "services": ["PracticeSyncPipeline"] }
```

That's the list to work through before `require`.

## Stricter, step by step

| Step | YAML | Effect |
|---|---|---|
| Now | `postQuantum: prefer` | Post-quantum where possible, visible everywhere |
| Once the list is clear | `postQuantum: require` | Classical handshakes fail. Exceptions go on their entries: `sqls[0].crypto.postQuantum: prefer` |
| No exceptions | `strict: true` | An entry below the runtime's mode fails validation, with its path |

The sample's test tries `strict` with the practice database at `off`. The platform refuses to start:

```text
sqls[0].crypto.postQuantum: "off" is below crypto.postQuantum "prefer", and crypto.strict allows none below it
```

## What you learned

- **Protect today's traffic now.** Key exchange is what *harvest now, decrypt later* attacks; it's one line of YAML.
- **Evidence, not intent.** `inspect()` says what each connection agreed on, not what was configured.
- **Escalate by mode.** `prefer`, then `require` with exceptions next to their entries, then `strict`.

This makes the app **post-quantum ready (preview)**, not certified. The whole path, including ML-DSA workload tokens, is in [Rolling out post-quantum](../guides/post-quantum-rollout.md).
