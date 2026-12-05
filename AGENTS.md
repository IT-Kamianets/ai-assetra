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
- CI (`.github/workflows/ci.yml`) runs `npm test` on every push to `master` and on pull requests.
- Published to npm as `@wawjs/ai-assetra` when the owner asks for a release; no tags or GitHub releases. `ai-core` comes from npm (`^0.3.0 || ^0.4.0`).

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

## Writing and commits

- Never use the em dash in any text: code, comments, docs or commit messages.
- Commit messages carry no Co-Authored-By or other AI attribution.
- When the API or status changes, update the catalog of the site repository
  (https://github.com/IT-Kamianets/ai.itkamianets.com, `src/data/catalog/packages.json` and `src/i18n/ua.json`) and the package docs
  in webart-work.
