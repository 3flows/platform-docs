---
title: Security model
---

# Security model

Platform's security features each answer one question:

| Question | Answered by |
|---|---|
| **Who** is calling? | [Workload identity](../configuration/identities.md) for services, [`idps`](../configuration/identities.md#callee) for people, delegation for a service acting for a person |
| Can anyone **read or change it on the way**? | TLS, with post-quantum key exchange ([`crypto.postQuantum`](../configuration/crypto.md)) |
| Can a token or a signature be **forged**? | Signatures, post-quantum too ([`crypto.signatures`](../configuration/crypto.md#signatures-signatures)) |
| **May** they do it, and under which conditions? | [Policies](../configuration/policies.md): decisions with constraints and obligations |
| Is the configuration **the one that was intended**? | [Signed artifacts](../configuration/artifacts.md) and policy bundles |
| Can it be **proven later** what happened? | [Journals](../configuration/journals.md) |

This page shows how they fit together. The reference pages say how to configure each one, and the guides how to introduce them: [post-quantum](../guides/post-quantum-rollout.md), [signed configuration](../guides/signed-configuration.md), [policies](../guides/authorization-with-policies.md), [audit trails](../guides/audit-trails.md).

## Principles

- **Fail closed.** What can't be decided, checked or written isn't permitted, activated or done:
  - a policy that errs is `indeterminate`, never a permit;
  - an artifact that doesn't verify isn't activated;
  - an action whose journal entry can't be written doesn't run.
- **Opt-in, with unchanged defaults.** Without a `crypto` section, Node's TLS defaults stay as they are. Without `policies`, nothing is decided, and `authorized()` is `false`. Each feature changes behaviour only where it's configured.
- **Evidence over intent.** `inspect()` reports what *happened*: the key exchange each connection actually agreed on, the version and key ID of each active artifact, the readiness of each journal. See [`inspect()`](../reference/inspect.md).
- **One path.** Every HTTP request goes through [`HttpClient`](../reference/http-client.md), so tracing, TLS and post-quantum modes apply to all of them. Every service call carries workload identity the same way, over JSON-RPC and HTTP.
- **Escalate by mode.** `off`, then `prefer`, then `require`, then `strict`: each step is visible in `inspect()` before the next one is taken.

## Who acts

```text
person ──token (idps)──▶ assistant ──workload token, act: person──▶ ai-gateway ──workload token──▶ models
```

- **Services** prove who they are with a short-lived workload token. It's signed by an `identities` provider and checked by the callee's `idps` and `auths`, and it's bound to an **audience**: a token for `ai-gateway` isn't accepted elsewhere.
- **People** arrive with a token from an identity provider (OpenID, Entra, Auth0), checked by `idps`.
- **Delegation:** with `propagation.userDelegation: exchange`, a service calls on behalf of the person its trigger is for. The workload token then carries them as `act`, with the claims you name. On the receiving side, `onBehalfOf(identity)` returns that person, and `policy.from(trigger)` decides for them.
- **One identity per call.** An explicit `Authorization` header beside a workload identity is an error (`SERVICE_AUTHORIZATION_CONFLICT`), because the call would carry one identity or the other, silently.

## Protecting the wire and the signatures

There are two layers, protecting against two different attacks:

| | Key exchange (TLS) | Signatures |
|---|---|---|
| Against | Recording traffic now, decrypting it once quantum computers can (*harvest now, decrypt later*) | Forging tokens and artifacts, which needs a quantum computer at the time of the attack |
| Urgency | Now: what is recorded today stays readable later | When quantum computers come closer; but keys and trust anchors live long |
| Platform | `crypto.postQuantum`: hybrid ML-KEM (FIPS 203) | `crypto.signatures`: ML-DSA (FIPS 204) |

**Hybrid key exchange** combines a classical and a post-quantum algorithm. An attacker has to break both.

**Modes can be set per layer of the application:** for the runtime, a provider, a service, or a single request. `strict` lets nothing fall below the runtime's mode.

This is **post-quantum ready (preview)**: the algorithms are standardised and come from OpenSSL 3.5. Platform isn't certified for them.

## Deciding and enforcing

A service is the **enforcement point**: it asks, and does what the answer says. The policy is the **decision point**: it answers, but never enforces anything itself.

```ts
const decision = await this.policy('gateway').from(trigger).action('ai.chat').resource(model)
    .constraints(Limits).fulfils('audit').authorize();
// decision.constraints: what it may do, at most. decision.obligations: what it must do.
```

- **More than yes or no:** a permit can come with *constraints* (at most so many tokens, only these regions) and *obligations* (write an audit entry). An obligation the caller doesn't declare it fulfils turns the permit into a deny, so an obligation can't be ignored.
- **Several policies** permit only if all of them permit. That's how a tenant's house rules sit beside the platform's own: they can only tighten.
- **The engines:** Rego (OPA's WebAssembly) and Cedar. Both are evaluated in-process, with no network call per decision.

## Signed configuration

Configuration that decides something, such as policies, model catalogues, routing or limits, is **signed by a control plane** and checked by every cell before it's used:

```text
control plane ──signs──▶ blob storage / URL ──▶ cell A: checks, activates whole
                                            └─▶ cell B: checks, activates whole
```

A cell takes an artifact only when all of these hold:

| Check | Protects against |
|---|---|
| The signature, with a trusted key | Someone who can write to the storage, but doesn't hold the key |
| The type, in the header and in what's signed | Something signed with the same key for a different purpose |
| The version, which must be above the active one and the remembered floor | Bringing back an old artifact with a known weakness (downgrade) |
| Validity, with a grace period | Something stale that is still being served |
| Scope (tenant, cell) | One tenant's artifact being used for another |

An artifact is **activated whole or not at all**. Without a valid one, the service that needs it isn't ready.

## Proof

A [journal](../configuration/journals.md) is an append-only log whose entries can't be changed without it being noticed:

- its entries form a Merkle tree;
- each entry is signed by the service that wrote it;
- checkpoints are signed by several keys of different algorithms;
- an auditor checks an export offline with `platform-journal verify`, using keys **they** pinned.

`around(action)` writes the intent before an action runs and the outcome after it. If the intent can't be written, the action doesn't happen.

## Trust boundaries

| Domain | Holds | Must not hold |
|---|---|---|
| **The cell** (the runtime) | Its workload key, producer keys, the public keys of the control plane, an insert-only store user | The control plane's signing key, or a journal store user that can change entries |
| **The control plane** | The signing keys of artifacts and bundles | Access to a cell's data |
| **The journal** | Its entries and checkpoints, write-once | The keys that sign its checkpoints (in the target design) |
| **The auditor** | Pinned public keys, exports | Anything they would have to trust the operator for |

Keys belong in [vaults](../configuration/vaults.md), never in the configuration.

## What holds, and what doesn't

| An attacker who… | What holds | What doesn't |
|---|---|---|
| Records network traffic today | Hybrid key exchange, where it was agreed. `inspect().crypto.connections` shows where it wasn't | Connections that agreed on classical key exchange: peers without ML-KEM, or an SDK whose TLS doesn't follow `postQuantum` |
| Steals a workload token | It's bound to one audience, and short-lived | Within its lifetime, it's accepted by that audience |
| Takes over one service | It calls others as its own workload, and policies decide for that workload. It can't write journal entries in another service's name | What its workload and the person it acts for are allowed to do |
| Can write to the artifact storage | Signature, type, version floor: no forged or old artifact is activated | They can withhold new artifacts. The active one ages until it expires, and then the service isn't ready, which is visible |
| Holds the control plane's signing key | Scope limits what a key is trusted for; `requireScope` keeps a tenant's key to its tenant | Anything within that key's scope. Protect it accordingly |
| Is an administrator of the journal's database | A changed, removed or cut-off entry is found: the journal isn't ready, and `verify` names the entry | Removing entries *and* checkpoints together goes unnoticed without `remember` or an auditor's `--known-size`. Deleting everything is noticed only from outside |
| Has the checkpoint keys and the database | | Everything in the journal. That's why the target design keeps the keys in an HSM, outside the cell |

## Known limits

- **Journals in production:** phase 1 has only signers of type `key`, inside the process. In production, a journal runs with them, warns at startup and names the risk in `inspect().journals[].risks`: whoever has the process and the store could rewrite it. HSM and remote signers, WORM storage, witnesses and RFC 3161 timestamps follow in later phases.
- **Signing keys** of the control plane are files or vault secrets for now, not HSM-held.
- **SDKs with HTTP of their own** follow `crypto.postQuantum` at the TLS layer, but not per service.
