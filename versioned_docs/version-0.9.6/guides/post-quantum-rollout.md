---
title: Rolling out post-quantum cryptography
sidebar_label: Rolling out post-quantum
---

# Rolling out post-quantum cryptography

This guide takes an application from Node's defaults to `crypto.strict`, one step at a time. Each step is visible in `inspect()` before you take the next one. There are two tracks, which can go at different speeds:

- **key exchange** (`postQuantum`), against *harvest now, decrypt later*: start now;
- **signatures** (`signatures`), against forged tokens: start when your identity providers can.

The reference is [`crypto`](../configuration/crypto.md). Why the two layers differ is on [Security model](../concepts/security-model.md#protecting-the-wire-and-the-signatures).

## Before you start

```sh
node -p "process.versions.node + ' / OpenSSL ' + process.versions.openssl"
# 26.12.1 / OpenSSL 3.5.9
```

You need Node.js 24 or later, with OpenSSL 3.5. Node 24 before 24.22 doesn't name hybrid TLS groups, so those connections show as unknown rather than post-quantum. Use 24.22 or later, or Node 26.

## Key exchange

### 1. Make it visible: `prefer`

```yaml
crypto:
  postQuantum: prefer
```

Node 24 and later already offer X25519MLKEM768 first, so `prefer` changes little on the wire. What it adds is **visibility**: the policy is in `inspect().crypto`, and a connection that agreed on classical key exchange while post-quantum was possible is logged as a warning:

```text
crypto • doc::mongo::default → db.internal:27017 • classical key exchange X25519, not post-quantum
```

### 2. Find what is still classical

Let the application run under real traffic, then look:

```ts
const { connections } = Platform.inspect().crypto;
for (const connection of connections.filter((c) => c.postQuantum === false))
    console.log(connection.endpoint, connection.group, connection.services);
```

`postQuantum` is `false` for classical connections, `true` for hybrid ones, and absent where the runtime can't tell. `services` names which of your services use the endpoint. Per provider, the same data is in `inspect().providers[].tls`.

Expect three kinds of endpoints:

| Endpoint | Typically | Do |
|---|---|---|
| Your own services, Platform to Platform | Post-quantum already | Nothing |
| Managed cloud services (databases, queues, storage, identity) | Depends on the provider and region | Ask, or wait. Give the provider entry `prefer` for now |
| Legacy servers and partners | Classical | Give the entry `prefer` (or `off`), and plan their upgrade |

### 3. Require it, with exceptions next to their entries

```yaml
crypto:
  postQuantum: require      # TLS 1.3, hybrid groups only

sqls:
  - name: LEGACY
    type: postgres
    crypto:
      postQuantum: prefer   # until its server has OpenSSL 3.5

services:
  - name: PartnerService
    crypto:
      postQuantum: prefer   # the partner's API is classical
```

Under `require`, a peer without post-quantum key exchange **fails the handshake**. The log names it (`TLS handshake of … failed • … • postQuantum=require`), and it shows up under `failures` in `inspect()`. Roll this out to one environment first.

Each exception sits on the entry it applies to, and a reviewer sees it there. `inspect().providers[].crypto.source` says whether a provider has its own mode (`provider`) or the runtime's (`runtime`).

### 4. No exceptions: `strict`

```yaml
crypto:
  postQuantum: require
  strict: true
```

Under `strict`, an entry below the runtime's mode fails validation, and a request asking for less (`.postQuantum(PostQuantumMode.OFF)`) throws `CRYPTO_POLICY`. TLS options a driver sets itself are replaced. Take this step once the list from step 2 is empty, or keep `strict` off and the exceptions documented.

## Signatures

### 1. ML-DSA keys for workload tokens

```sh
openssl genpkey -algorithm ML-DSA-65 -out workload.key
openssl pkey -in workload.key -pubout -out workload.pub
```

Put the private key in the caller's vault, and the public key in the callee's.

### 2. Accept both, then switch

The order matters: callees must accept the new key **before** any caller signs with it.

1. **Callees** trust both keys. `platform-jwt` takes several PEM keys in one value:

    ```yaml
    crypto:
      signatures: prefer
    idps:
      - name: workloads
        provider: platform-jwt
        parameters:
          publicKey: { $vault: { path: workload-identity, key: publicKeys } }   # the classical and the ML-DSA key
    ```

2. **Callers** sign with the ML-DSA key (`identities[].parameters.privateKey`).
3. Once every caller has switched, **remove** the classical key from the callees.

ML-DSA tokens are large: about 4.5 kB with ML-DSA-65, against under 1 kB for ES256. Before step 2, check the header limits of every proxy and gateway between your services.

### 3. External identity providers

Entra, Auth0 and most OpenID providers still sign with RSA. Keep their entries at `prefer` while the runtime requires ML-DSA:

```yaml
crypto:
  signatures: require
idps:
  - name: users
    provider: entra
    crypto:
      signatures: prefer
```

### 4. Require it

With `signatures: require`, an identity or `platform-jwt` with a classical key fails startup, and `openid`, `auth0` and `entra` accept only ML-DSA-signed tokens, except where their entry says otherwise. HMAC with a shared secret (HS256) stays allowed: there's no public-key signature to forge.

## Checklist

| Step | Done when |
|---|---|
| `postQuantum: prefer` everywhere | `inspect().crypto.postQuantum` is `prefer` in every environment |
| Classical endpoints known | The list from step 2 is known, with an owner for each |
| `postQuantum: require` | No handshake failures in `inspect()`; exceptions on their entries |
| ML-DSA workload keys | Callees accept both keys; callers sign with ML-DSA; classical keys removed |
| `signatures: require` | External IdPs at `prefer` on their own entries |
| `strict: true` | Validation passes; no exceptions left, or each one accepted on purpose |

This makes an application **post-quantum ready (preview)**. It isn't a certification.
