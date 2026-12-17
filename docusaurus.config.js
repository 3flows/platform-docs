// @ts-check

const config = {
  title: '3flows Platform',
  tagline: 'Simple primitives your team can read, review and own.',
  favicon: 'img/3flows-mark-3f.png',

  url: 'https://3flows.github.io',
  baseUrl: '/platform-docs/',
  organizationName: '3flows',
  projectName: 'platform-docs',
  deploymentBranch: 'gh-pages',
  trailingSlash: false,

  onBrokenLinks: 'throw',
  markdown: {
    hooks: {
      onBrokenMarkdownLinks: 'warn'
    }
  },

  i18n: {
    defaultLocale: 'en',
    locales: ['en']
  },

  plugins: [
    [
      '@docusaurus/plugin-client-redirects',
      {
        // Pages only the preview has: their addresses without /next/ (as announced) lead there.
        redirects: ['crypto', 'policies', 'artifacts', 'journals', 'kvs'].map((page) => ({
          from: `/docs/configuration/${page}`,
          to: `/docs/next/configuration/${page}`
        }))
      }
    ]
  ],

  presets: [
    [
      'classic',
      {
        docs: {
          sidebarPath: require.resolve('./sidebars.js'),
          routeBasePath: 'docs',
          editUrl: 'https://github.com/3flows/platform-docs/tree/main/',
          // The released version is the default (/docs/…); the preview of the next one is /docs/next/….
          lastVersion: '0.9',
          versions: {
            current: { label: 'next (preview)', path: 'next', banner: 'unreleased' },
            '0.9': { label: '0.9', path: '' }
          }
        },
        blog: false,
        theme: {
          customCss: require.resolve('./src/css/custom.css')
        }
      }
    ]
  ],

  themeConfig: {
    image: 'img/3flows-wordmark-blue.png',
    colorMode: {
      defaultMode: 'light',
      respectPrefersColorScheme: true
    },
    navbar: {
      title: 'Platform',
      logo: {
        alt: '3flows',
        src: 'img/3flows-wordmark-blue.png',
        srcDark: 'img/3flows-wordmark-white.png'
      },
      items: [
        { to: '/docs/tutorial', label: 'Tutorial', position: 'left' },
        { to: '/docs/why', label: 'Why', position: 'left' },
        { type: 'docSidebar', sidebarId: 'platformSidebar', position: 'left', label: 'Docs' },
        { type: 'docsVersionDropdown', position: 'right' },
        { href: 'https://github.com/3flows/platform-samples', label: 'Samples', position: 'right' },
        { href: 'https://github.com/3flows/platform', label: 'GitHub', position: 'right' }
      ]
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Docs',
          items: [
            { label: 'Tutorial', to: '/docs/tutorial' },
            { label: 'Why 3flows Platform', to: '/docs/why' },
            { label: 'Configuration', to: '/docs/configuration/overview' }
          ]
        },
        {
          title: 'Community',
          items: [
            { label: 'Samples', href: 'https://github.com/3flows/platform-samples' },
            { label: 'GitHub', href: 'https://github.com/3flows/platform' }
          ]
        }
      ],
      copyright: `© ${new Date().getFullYear()} 3flows GmbH · We build bridges.`
    },
    prism: {
      theme: require('prism-react-renderer').themes.github,
      darkTheme: require('prism-react-renderer').themes.oceanicNext,
      additionalLanguages: ['bash', 'typescript', 'yaml', 'json']
    }
  }
};

module.exports = config;
