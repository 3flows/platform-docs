# `graphqls`

The `graphqls` section exposes GraphQL endpoints, generated from domains and entities, and from service handlers.

## On an existing HTTP server

```yaml
graphqls:
  - name: graphql
    useHttp: api
    path: /graphql
    domains:
      - Scheduling
```

## On its own port

```yaml
graphqls:
  - name: graphql
    port: 4000
    services:
      - name: AppointmentsService
```

## Fields

| Field | Default | Description |
|---|---|---|
| `name` | `DEFAULT` | Endpoint name |
| `useHttp` | | Attach to an existing `https` server. Don't combine with `port` |
| `port` | | Start a dedicated HTTP server |
| `basepath` / `path` | `''` / `/` | Location of the endpoint |
| `domains` | `[]` | Generate queries and mutations for all entities of these domains, with relationships in both directions |
| `entities` | `[]` | Generate for individual entities, with `typeName`, `operations`, `relationships` and `sharded`. For an entity of a listed domain, it adds to what the domain says |
| `services` | `[]` | Expose service handlers as GraphQL fields |
| `playground` | `true` | GraphQL playground |
| `introspection` | `true` | Schema introspection, and the SDL at `GET <path>/schema.graphql` |
| `subscriptions` | `false` | Subscriptions over WebSockets |
| `auth` | | Authentication with an identity provider |

## Handlers

What a handler [says it does](../concepts/services-and-routes.md#handlers) decides where it is: `.reads()` is a
field of `Query`; `.changes()` and `.destroys()` are fields of `Mutation`.

```graphql
type Query {
  freeSlots: [Slot!]!
}

type Mutation {
  takeSlot(input: TakeSlotInput!): Slot!
  dropSlot(input: DropSlotInput!): Boolean!
}
```

- The input is the argument `input`, `!` where it is required. A handler without `.input()` has no argument.
- A handler without `.output()` answers `Boolean!`: `true`. A `.file()` handler is no field (a warning at startup).
- Required is `!`, a list is `[T!]!`, `.optional()` and `.nullable()` are nullable.
- A schema with a name is one type wherever it is used: `t.object({ … }).meta({ id: 'Slot' })`. Without a name, a
  handler's types are `<Handler>Result` and `<Handler>Input`, and the types inside them `<Type><Field>`. A named
  schema as an input is `<Name>Input`. Two different types of one name (a handler's `Appointment` beside the entity
  `Appointment`) are an error at startup that names it.
- Strings, numbers (`Int` with `.int()`), booleans, enums, literals, arrays and objects become their GraphQL types;
  `.datetime()` strings a `DateTime` (ISO 8601); `t.any()`, `t.unknown()`, records and empty objects a `JSON`
  scalar. Anything else fails at startup.
- The `.describe()` of a handler, of its schemas and their fields are the descriptions in the schema.

Platform's own HTTP handlers (`ping`, `metrics`, `version`, `health`, `openapi.json`) are HTTP endpoints, no fields.

## Generated operations per entity

| Kind | Example for `Customer` |
|---|---|
| Get | `customer(id)` |
| Search | `customers(first, offset, sort, find, combine, match)` returns `{ totalCount: Int!, elements: [Customer!]! }` |
| Count | `countCustomers(find, combine, match)` |
| Create / update / delete | `createCustomer(id, input)`, `updateCustomer(id, input)`, `deleteCustomer(id)` |
| Relationships | Related fields in both directions, and `assign…` / `clear…` (one) or `add…To…` / `remove…From…` (many) mutations, with `<entity>Id` |

Restrict operations per entity with `entities[].operations`: `get`, `find`, `count`, `create`, `update`, `delete`.

An entity is what a client sees of it: `id: ID!`, `created` and `updated` as `DateTime!`, and its fields with the
descriptions of its domain. Platform's internals aren't there: no `_id`, no `shardKey`. An entity whose clients
choose its shard says so, and then has `shardKey` as a field, an argument and part of its inputs:

```yaml
graphqls:
  - name: graphql
    domains: [Scheduling]
    entities:
      - name: Room
        sharded: true
```

The generated operations are described: `createCustomer` says "Creates a Customer. Identified by phone: one with the
phone of an existing Customer replaces it." for an entity with a natural key. `FindInput.datetime` is a `DateTime`,
compared with `created` and `updated`; ISO strings of the entity's own fields compare as `string`.

## The schema as a file

`GET <path>/schema.graphql` answers the schema as SDL (`text/plain`), for code generators and reviews, where
`introspection` is on (else 404):

```sh
curl localhost:3000/graphql/schema.graphql > schema.graphql
```

See the tutorial chapter [GraphQL](../tutorial/graphql.md) for a runnable example.
