# `crypto`

The `crypto` section decides how the process protects what it sends: the key exchange of its TLS connections, and the signatures of the tokens it makes and checks. Both can be post-quantum: hybrid ML-KEM key exchange (FIPS 203) and ML-DSA signatures (FIPS 204).

:::info Preview
`crypto` needs `@3flows/platform` `0.9.4-next.17` or later (the `next` tag), Node.js 24 or later, and OpenSSL 3.5 (which Node 24 brings).
:::

```yaml
crypto:
  postQuantum: require # TLS key exchange: off | prefer | require
  signatures: prefer   # tokens: off | prefer | require
  strict: true         # nothing below these
```

Without a `crypto` section nothing changes: Node's own TLS defaults apply, and the keys you configure decide how tokens are signed.

## Fields

| Field | Default | Description |
|---|---|---|
| `postQuantum` | | `off`: classical key exchange only (X25519, P-256, P-384). `prefer`: hybrid post-quantum first (X25519MLKEM768 …), classical where the peer has nothing else. `require`: post-quantum only, TLS 1.3; a peer without it fails the handshake |
| `signatures` | | `off`: classical signatures only. `prefer`: both, and ML-DSA where Platform makes the key itself. `require`: ML-DSA only (HMAC with a shared secret stays allowed) |
| `strict` | `false` | Nothing of the runtime goes below `postQuantum` and `signatures`: no provider, service, request or driver. Needs one of them |

In code, the modes are the enum `PostQuantumMode` (`OFF`, `PREFER`, `REQUIRE`), with the same values.

## Key exchange: `postQuantum`

It applies to every TLS connection of the process: databases, queues, vaults, identity providers, connectors, SDKs and every `HttpClient` request. TLS defaults are per process: with several runtimes in one process, the strictest one that runs applies.

### A provider or service of its own

Any provider entry, and any `services` entry, can have a mode of its own, for its connections only:

```yaml
sqls:
  - name: LEGACY
    type: postgres
    crypto:
      postQuantum: prefer # this server has no post-quantum key exchange yet

services:
  - name: PartnerService
    crypto:
      postQuantum: require # every call of its handlers to a partner
```

A service's mode covers its HTTP requests: those of `this.http()`, and of every `HttpClient`, `GraphQLClient` or service client its handlers use, whatever triggers them. A cloud SDK called directly in a handler keeps the runtime's mode.

One request can ask for its own:

```ts
await this.http().postQuantum(PostQuantumMode.REQUIRE).url('https://partner.example').post();
```

A request goes over a connection pool of its mode: a connection a looser service opened to the same host is never lent to a stricter one.

## Signatures: `signatures`

| Provider | What `signatures` does |
|---|---|
| `identities[]` `signed-jwt` | Signs with the algorithm of its `privateKey`: ML-DSA-44/65/87, EdDSA, ES256 or RS256. Under `require`, a classical key fails startup |
| `idps[]` `platform-jwt` | Checks with the `publicKey`s the mode allows. Under `require`, a classical key fails startup |
| `idps[]` `openid`, `auth0`, `entra` | `require` accepts only ML-DSA-signed tokens, `off` only classical ones |
| `idps[]` `weare` | Signs with its own key: ML-DSA-65 under `prefer` and `require`, RS256 otherwise. `parameters.algorithm` chooses another |

External identity providers mostly still sign with RSA. Give such an entry a mode of its own:

```yaml
crypto:
  signatures: require
idps:
  - name: users
    provider: entra
    crypto:
      signatures: prefer # Entra signs RS256 tokens
```

A key pair for workload tokens:

```sh
openssl genpkey -algorithm ML-DSA-65 -out workload.key
openssl pkey -in workload.key -pubout -out workload.pub
```

ML-DSA tokens are large (an ML-DSA-65 signature is 3.3 kB, a token about 4.5 kB). Check the header limits of proxies between your services.

## `strict`

With `strict: true`:

- an entry below the runtime's mode fails validation, with its path (`sqls[0].crypto.postQuantum`, `idps[0].crypto.signatures`);
- a request below it fails with `CryptoPolicyError` (code `CRYPTO_POLICY`) before anything is sent;
- TLS options a driver sets itself (`ecdhCurve`, `minVersion`) are replaced where they don't meet the mode;
- `prefer` fails startup where OpenSSL has no post-quantum key exchange, instead of falling back to classical.

Asking for more than the runtime is always allowed.

## What it shows

- `Platform.inspect().crypto`: the policy, what the process applies, and every endpoint with the services that use it.
- `inspect().providers[].crypto` and `.tls`, `inspect().services[].crypto` and `.tls`, `ping().tls`: which mode a provider's or service's connections get, and what each endpoint agreed on (`group: X25519MLKEM768`, `postQuantum: true`).
- A classical connection where post-quantum was possible, and a failed handshake under the policy, are logged as warnings, once each.
