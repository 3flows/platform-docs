// @ts-check

const sidebars = {
  platformSidebar: [
    {
      type: 'category',
      label: 'Tutorial: Appointment reminders',
      collapsed: false,
      link: { type: 'doc', id: 'tutorial/index' },
      items: [
        {
          type: 'category',
          label: 'Part 1: Build it',
          collapsed: false,
          items: [
            'tutorial/setup',
            'tutorial/hello-world',
            'tutorial/book-an-appointment',
            'tutorial/store-appointments',
            'tutorial/confirm-by-sms',
            'tutorial/send-reminders',
            'tutorial/remind-only-once',
            'tutorial/dont-block-booking',
            'tutorial/notifications-service'
          ]
        },
        {
          type: 'category',
          label: 'Part 2: Model it and open it up',
          collapsed: false,
          items: [
            'tutorial/entities',
            'tutorial/domain',
            'tutorial/graphql',
            'tutorial/natural-keys',
            'tutorial/ontology',
            'tutorial/mcp'
          ]
        },
        {
          type: 'category',
          label: 'Part 3: Become a data hub',
          collapsed: false,
          items: [
            'tutorial/transformers',
            'tutorial/pipelines',
            'tutorial/sync-from-a-database',
            'tutorial/dead-letters',
            'tutorial/medallion-and-lineage',
            'tutorial/flows'
          ]
        },
        {
          type: 'category',
          label: 'Part 4: Connect it',
          collapsed: false,
          items: ['tutorial/slack']
        },
        {
          type: 'category',
          label: 'Part 5: Operate it',
          collapsed: false,
          items: [
            'tutorial/operate-it',
            'tutorial/admin-api',
            'tutorial/vaults'
          ]
        },
        {
          type: 'category',
          label: 'Part 6: Scale it',
          collapsed: false,
          items: [
            'tutorial/separate-processes',
            'tutorial/discovery',
            'tutorial/workload-identity'
          ]
        },
        {
          type: 'category',
          label: 'Part 7: Govern it',
          collapsed: false,
          items: ['tutorial/cancel-by-the-rules', 'tutorial/keep-a-record', 'tutorial/post-quantum']
        },
        'tutorial/whats-next'
      ]
    },
    'why',
    {
      type: 'category',
      label: 'Release notes',
      collapsed: false,
      items: [
        'release/whats-new-0.10',
        'release/migration-0.9.6-to-0.10',
        'release/whats-new-0.9.6',
        'release/migration-0.9-to-0.9.6',
        'release/whats-new-0.9',
        'release/migration-0.8-to-0.9'
      ]
    },
    {
      type: 'category',
      label: 'Core Concepts',
      collapsed: true,
      items: [
        'concepts/platform-runtime',
        'concepts/security-model',
        'concepts/services-and-routes',
        'concepts/domain-model',
        'concepts/data-pipelines',
        'concepts/connectors',
        'concepts/discovery',
        'concepts/ownership',
        'concepts/idempotency'
      ]
    },
    {
      type: 'category',
      label: 'Guides',
      collapsed: true,
      items: [
        'guides/several-tenants',
        'guides/service-to-service-calls',
        'guides/streaming-between-services',
        'guides/post-quantum-rollout',
        'guides/signed-configuration',
        'guides/authorization-with-policies',
        'guides/audit-trails',
        'guides/rate-limits-and-locks',
        'guides/testing',
        'guides/distributed-platform',
        'guides/singleton-timers',
        'guides/mq-idempotency',
        'guides/email-and-sms-idempotency',
        'guides/deployment'
      ]
    },
    {
      type: 'category',
      label: 'Reference',
      collapsed: true,
      items: [
        'reference/http-client',
        'reference/errors',
        'reference/metrics',
        'reference/cli',
        'reference/codemod',
        'reference/inspect'
      ]
    },
    {
      type: 'category',
      label: 'Configuration Reference',
      collapsed: true,
      items: [
        'configuration/overview',
        'configuration/services',
        'configuration/tenants',
        'configuration/settings',
        'configuration/https',
        'configuration/entities',
        'configuration/graphqls',
        'configuration/ontologies',
        'configuration/mcps',
        'configuration/sqls',
        'configuration/kvs',
        'configuration/vaults',
        'configuration/connectors',
        'configuration/identities',
        'configuration/crypto',
        'configuration/policies',
        'configuration/artifacts',
        'configuration/journals',
        'configuration/pipelines-and-flows',
        'configuration/admins',
        'configuration/mqs',
        'configuration/timers',
        'configuration/registries-discovery',
        'configuration/coordinators',
        'configuration/idempotencies',
        'configuration/log'
      ]
    }
  ]
};

module.exports = sidebars;
