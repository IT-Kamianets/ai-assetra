# Agent Guide: ai-assetra

`ai-assetra` is the **Integrations** package of the IT Kamianets AI Framework (AI ITKP):
Assetra tools: search, download, publish and manage 3D models in the shared library.

The framework documentation is the source of truth for what this package does:

- Package page: https://ai.itkamianets.com/packages/ai-assetra
- All packages, as Markdown for agents: https://ai.itkamianets.com/packages.md
- Architecture: https://ai.itkamianets.com/docs/architecture
- Security: https://ai.itkamianets.com/docs/security

Status: 0.1.1 (on npm as `@wawjs/ai-assetra`). `assetra.search`, `assetra.get`, `assetra.download` and `assetra.upload` work, tested
against a fake Assetra (`test/fake-assetra.js`). Search and get were tried read-only against the live API;
download and upload were not tried live. Upload needs an admin Firebase ID token from the host.

## Source map

| File | What it holds |
|---|---|
| `src/tools.ts` | `assetraTools()`: the four tools, search filters, output lines, upload flow, `parseId`. |
| `src/client.ts` | `AssetraClient` on `fetch`: library models and collections, catalog assets through Firestore REST, upload, create model, download; `AssetraError`, `fromFields`, defaults. |
| `src/paths.ts` | `insideCwd`, `folderInsideCwd`, `safeFileName`: keeps files inside the agent's folder, links included. |
| `test/fake-assetra.js` | The fake API as an injected `fetch`, with the real answer shapes. |

## Where the real API is defined

Read these before changing the client; do not change them from here.

- `it.webart.work/server/assetra/api.js` (workspace: `frameworks/api/it.webart.work`): `/api/assetra/*` routes,
  field limits (`MODEL_FIELDS`), who may do what. Models and collections are public to read, admin to write;
  `asset` and `project` routes need a sign-in.
- `it.webart.work/server/cloudflare/api.js`: `/api/cloudflare/upload-base64` and `DELETE /api/cloudflare/:id`,
  which need a Firebase ID token.
- `3d/assetra.itkamianets.com`: `firestore.rules` (public read of `models`, `assets`, `collections`),
  `src/environments/environment.prod.ts` (API url, Firebase web config, upload container),
  `src/app/feature/user-models/user-models.service.ts` (model record, 7 MB / 2 MB limits),
  `src/app/feature/catalog/catalog.interface.ts` (`Product`, the catalog asset), `src/app/feature/cloud/cloud.ts`.
- `3d/3d-unity-assetra`: `Runtime/AssetraClient.cs` and `Runtime/AssetraTypes.cs` (the same API from Unity),
  `Editor/AssetraPush.cs` (upload then create model), `Editor/AssetraAuth.cs` (Google sign-in with PKCE).

## Stack and commands

- Node.js 24 LTS, TypeScript 7, ESM only, as few runtime dependencies as possible.
- `npm test` builds `src/` to `dist/` and runs `node --test` on `test/**/*.test.js`. Tests import from `dist/` and never use the network.
- CI (`.github/workflows/ci.yml`) runs `npm test` on every push to `master` and on pull requests, plus the changeset check, a release dry run and the pkg.pr.new preview.
- Published to npm as `@wawjs/ai-assetra` only from pull requests (Changesets, trusted publishing); see "Pull requests and releases". `ai-core` comes from npm at an exact version (`"@wawjs/ai-core": "0.5.0"`): exact versions only, never `^`, `~` or `||`, and `.npmrc` has `save-exact=true` (owner decision 2026-12-20).

## Framework rules

- Layers, from generic to specific: schemas (`ai-*-schema`), core (`ai-core`), providers (`ai-<provider>`),
  integrations (`ai-<service>`), constructors (`ai-constructor-*`), agent packages (`<agent>-*`).
  Each layer uses only the layers above it.
- Depends on: `ai-core`. Add a framework dependency only when code first uses it.
- Every tool declares what it touches; the user approves privileged actions.
- Secrets stay on the agent host and never reach the model or apps.

## Rules for this package

- Uploading publishes content, so it needs the user's approval (`access: ['publish']` with a `summary`).
- Downloading writes into the project (`access: ['write']`); never outside the agent's folder, never over an existing file unless asked.
- The user's Assetra credentials stay on the agent host and are never returned to the model, not even in errors.
- Searching and downloading work without an account.
- Use only endpoints the Assetra code above really has; keep `test/fake-assetra.js` in step with them.
- Keep tool output compact: one line per search result.

## Next steps

- Try download and upload against the live Assetra with a real admin token.
- Uploads above 7 MB through `/api/cloudflare/upload-intent` (direct upload).
- Non-admin uploads (the site writes Firestore `models` with the Firebase SDK under the user's rules).
- Projects and placeholders (`/api/assetra/project`): list what a game still needs and fill a placeholder.
- Manage the user's own models.
- Find a model and place it in the scene together with `ai-unity`.

## Pull requests and releases (agents open them)

Follow `CONTRIBUTING.md`. The owner reviews and merges; agents never merge a pull request, never merge the release
pull request and never tag, publish or create a GitHub release by hand.

1. `git switch master && git pull`, then `git switch -c <type>/<topic>` (`fix/`, `feat/`, `docs/`, `chore/`).
2. Make the change with its tests and docs; run `npm test`.
3. Write the changeset by hand as `.changeset/<topic>.md` (`'@wawjs/ai-assetra': patch|minor` and one or two sentences
   for app developers). `src/`, `package.json`, `README.md`, `AI.md`, `BREAKING.md` and `LICENSE` ship; a change to
   them needs a changeset, or an empty one (`npx changeset --empty`) when it ships nothing. CI, tests and
   repository docs need none. Keep `README.md`, `AI.md` and `BREAKING.md` in step with the code.
4. Commit in conventional style with a plain message, push the branch, and open the pull request with
   `gh pr create --base master` and a body that follows `.github/PULL_REQUEST_TEMPLATE.md`; request a Copilot review.
5. Watch CI and fix failures on the branch. The Changeset job fails when shipped files changed without a
   changeset; the Preview job publishes a pkg.pr.new build (never commit its URL).
6. After the owner merges, the Release workflow opens or updates "chore(release): publish". Check its version bump
   and `CHANGELOG.md` entry and tell the owner; merging it releases.

How a release works: `.github/workflows/release.yml` runs `changesets/action` with `scripts/release.mjs` as the
publish script. It builds, publishes `./` when the version is not on npm yet with `npm publish --provenance`
(trusted publishing over OIDC, no npm token in the repository), creates the tag `@wawjs/ai-assetra@<version>` and
writes it to `CHANGESETS_OUTPUT`; the action pushes the tag and creates the GitHub release from `CHANGELOG.md`.
`npm run release:dry-run` shows what would be published. The package's trusted publisher on npmjs.com is
`IT-Kamianets/ai-assetra` with `release.yml`.

## Writing and commits

- Never use the em dash in any text: code, comments, docs or commit messages.
- Commit messages carry no Co-Authored-By or other AI attribution.
- When the API or status changes, update the catalog of the site repository
  (https://github.com/IT-Kamianets/ai.itkamianets.com, `src/data/catalog/packages.json` and `src/i18n/ua.json`) and the package docs
  in webart-work.
