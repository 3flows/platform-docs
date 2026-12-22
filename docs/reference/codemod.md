---
title: platform-codemod
---

# platform-codemod

`platform-codemod` moves code to a version of Platform. It ships with `@3flows/platform` and needs `typescript`
(a development dependency of almost every project; without it, it says so).

```sh
yarn dlx -p @3flows/platform@0.10.0-next.2 platform-codemod 0.10 [paths…] [--dry]
# npm: npx -p @3flows/platform@0.10.0-next.2 platform-codemod 0.10 [paths…] [--dry]
```

Run it **on a clean working tree, with the version you come from still installed**: the type checker reads that
version's declarations, so a rename touches only what is Platform's (`drop()` of a collection, not any `drop()`).
That is why it runs from the package of 0.10 (`dlx`, `npx -p`) and not from the project's: the project still has
0.9. It uses the project's `typescript`. Once 0.10 is installed, `npx platform-codemod 0.10` runs it again, for what
was added since (a second run notes nothing twice).
Then upgrade, format, build and test. `--dry` prints what it would change. Without paths it takes the current
directory (without `node_modules`, `dist`, `.git`), and the `tsconfig.json` there.

It rewrites what it can rewrite safely. Where it can't, it leaves the code as it was, with a note on the line
before, and lists the notes:

```text
note src/appointments.ts:106 listAppointments: reads()?
changed 133 files: 234 handlers, 128 renames, 29 notes (// platform-0.10:)
```

Search for `platform-0.10:` and decide each one.

## 0.10

| It rewrites | to |
|---|---|
| `handler(name, I, O, fn, description, options)` | `handler(name).describe(description).input(I).output(O)…do(fn)`. `t.void()` as input or output is left out |
| `{ retry: 'safe' }` | `.idempotent()` |
| `attachHandlerMetadata(handler(…), { tool })` | `.tool({…})`; `readOnly: true` → `.reads()`, `destructive: true` → `.destroys()` |
| no effect it can tell | `.changes()`, the safe assumption. For a name that reads (`get…`, `list…`, `find…`, `search…`) with a note: `reads()?` |
| `await trigger.ok(x)`, `return trigger.ok(x)`, `trigger.ok(x); return;` where nothing of the handler runs after it | `return x` |
| `trigger.error(new PlatformError(m, 'C', s))` | `fail('C', m)`, and `C: s` in `.errors`; `return` stays where it was |
| `trigger.error(error)` | `throw error` |
| `trigger.notFound(m)` | `fail('NOT_FOUND', m)`, and `NOT_FOUND: 404` in `.errors` |
| `trigger.tooManyRequests(message, seconds)` | `tooManyRequests(seconds, message)` |
| `trigger.context`, `trigger.signal`, `trigger.timeout` | `context`, `signal`, `timeout`; the parameter becomes `{ context, fail, … }`, or `call` where the trigger is passed on |
| `handlers = () => [ … ]` | `handlers() { return [ … ]; }` |
| `Platform.get(…)`, `has`, `set`, `register`, `start`, `stop`, `ready`, `describe`, `serviceCount`, … | `Platform.runtime().get(…)` and so on |
| `drop`, `remove`, `list`, `createIndex`, `dropIndex`, `listIndexes` of Platform's chains | `delete()`, `find(query).delete()`, `namespace(n).delete()`, `container(n).delete()`, `index(n).delete()`, `space(n).delete()`, `all()`, `index(n).create(…)`, `indexes()` |
| `initialise`, `runImmediatly`, `setReadble`, `policy.user(…)` | `initialize`, `runImmediately`, `setReadable`, `policy.principal(…)` |
| The codes of before as string literals (`'policy-not-configured'`, `'artifact-downgrade'`, …) | `'POLICY_NOT_CONFIGURED'`, `'ARTIFACT_DOWNGRADE'`, … |
| A configuration (`.yml`, the YAML of `Configuration.parse(…)`, `new Configuration({ … })`, where literals) | `schema: 1` at the top |
| `wellknown`, `readonly`, `runImmediatly`, a well-known entry's `disabled: true`, at their paths in Platform's sections | `wellKnown`, `readOnly`, `runImmediately`, `enabled: false`, through the YAML document: comments, layout and quotes stay |
| GraphQL documents (strings, templates, `.graphql`): `parameter:`, `<entity>ID`, `_id`, `add<Entity>` | `input:`, `<entity>Id`, `_id: id`, `add<Entity>: create<Entity>` (aliased: the answer keeps its keys); a note at `shardKey` |
| An import of `attachHandlerMetadata`, `HandlerOptions`, `HandlerMetadataKey` nothing uses any more | gone |

It leaves a note for:

- `trigger.ok(…)` where the handler goes on after it, or inside a callback: return the answer instead.
- A trigger passed on to a function: that function gets the call (`{ context, fail, … }`), not a trigger.
- `trigger.setReadable`, `trigger.after` and other members of the trigger: a handler that writes HTTP is a route.
- `createIndex(spec, { name })` of a collection: `index(name).create(spec)`.
- The KV `…Sync` methods: `await` the asynchronous one.
- `instanceof ReferenceError`, `TypeError`, `RangeError`: Platform's errors are `PlatformError`s with a code.

What it doesn't see: TypeScript in strings (a script a test spawns), and code generated at runtime.

On the [tutorial's samples](https://github.com/3flows/platform-samples) (29 steps, 234 handlers) it changes 137
files with 29 notes, all `reads()?` of `listAppointments`. Once those are decided, the samples compile against 0.10,
and their 150 tests pass once the three that check what 0.10 answers differently (the
[migration guide](../release/migration-0.9.6-to-0.10.md)) expect the new answers.
