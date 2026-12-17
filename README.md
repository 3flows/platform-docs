# 3flows Platform Docs

Documentation site for `@3flows/platform`.

## Development

```bash
npm install
npm run start
```

## Build

```bash
npm run build
```

## Versions

- `docs/` is the **next** version (preview builds of `@3flows/platform` under the `next` tag), served at `/docs/next/…` with an "unreleased" banner. New features are documented here, without "needs version X" notes.
- `versioned_docs/version-0.9/` is the released **0.9** line, served at `/docs/…` (the default). Change it only for fixes to what 0.9 does.
- Release notes and migration guides live in `docs/release/`, one pair per release.

When a version is released (for example 0.9.6):

```bash
npx docusaurus docs:version 0.9.6
```

Then, in `docusaurus.config.js`, set `lastVersion: '0.9.6'`, give `0.9` a `path: '0.9'`, and remove the redirects for pages that are in the released version now.

## Deployment

The repository is configured for GitHub Pages deployment through GitHub Actions.
Update `docusaurus.config.js` if the GitHub organization, repository name, custom domain, or base URL changes.
