# Agent Guide: ai-assetra

`ai-assetra` is the **Integrations** package of the IT Kamianets AI Framework (AI ITKP):
Assetra tools: search, download, publish and manage 3D models in the shared library.

The framework documentation is the source of truth for what this package does:

- Package page: https://ai.itkamianets.com/packages/ai-assetra
- All packages, as Markdown for agents: https://ai.itkamianets.com/packages.md
- Architecture: https://ai.itkamianets.com/docs/architecture
- Security: https://ai.itkamianets.com/docs/security

Status: initialized. `src/index.ts` only exports `packageName`; the planned API is in `README.md`.

## Stack and commands

- Node.js 24 LTS, TypeScript 7, ESM only, as few runtime dependencies as possible.
- `npm test` builds `src/` to `dist/` and runs `node --test` on `test/**/*.test.js`. Tests import from `dist/`.
- CI (`.github/workflows/ci.yml`) runs `npm test` on every push to `master` and on pull requests.
- Release: set `version` in `package.json`, push an annotated tag `vX.Y.Z`, create a GitHub release with
  notes. `.github/workflows/publish.yml` publishes to npm with provenance when the `NPM_TOKEN` secret exists.

## Framework rules

- Layers, from generic to specific: schemas (`ai-*-schema`), core (`ai-core`), providers (`ai-<provider>`),
  integrations (`ai-<service>`), constructors (`ai-constructor-*`), agent packages (`<agent>-*`).
  Each layer uses only the layers above it.
- Depends on: `ai-core`. Add a framework dependency only when code first uses it.
- Every tool declares what it touches; the user approves privileged actions.
- Secrets stay on the agent host and never reach the model or apps.

## Rules for this package

- Uploading publishes content, so it needs the user's approval.
- The user's Assetra credentials stay on the agent host and are never returned to the model.
- Searching and downloading work without an account.

## Next steps

- Search and download.
- Upload with metadata.
- Manage the user's own models.
- Find a model and place it in the scene together with `ai-unity`.

## Writing and commits

- Never use the em dash in any text: code, comments, docs or commit messages.
- Commit messages carry no Co-Authored-By or other AI attribution.
- When the API or status changes, update the catalog of the site repository
  (https://github.com/IT-Kamianets/ai.itkamianets.com, `src/data/catalog/packages.json` and `src/i18n/ua.json`) and the package docs
  in webart-work.
