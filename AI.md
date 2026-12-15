# AI.md: @wawjs/ai-assetra

For coding agents that use or change this package. People read `README.md`.

## What it is

Tools for agents built on `@wawjs/ai-core` (AI ITKP, layer Integrations) that search, inspect, download and
publish 3D models of the shared Assetra library (https://assetra.itkamianets.com). It uses the built-in `fetch`,
no SDK. ESM only, Node.js 24, one dependency: `@wawjs/ai-core`.

## Public API

- `assetraTools(options?)` returns `Tool[]` for `createAgent({ tools })`:
  - `assetra.search` (access `read`): words, tags, collection (id or title), `maxSizeMb`, `maxPolygons`,
    `source` (`models`, `catalog` or `all`), `limit`. One line per model with its id.
  - `assetra.get` (`read`): all metadata of `model:<id>` (library) or `asset:<slug>` (catalog).
  - `assetra.download` (`write`): saves the GLB, optionally the low-poly file and the preview image, into a folder
    of the project and lists the saved paths.
  - `assetra.upload` (`publish`, with a `summary`): uploads a GLB (up to 7 MB, image up to 2 MB) and creates the
    model. Included only when `options.idToken` is set.
- Options: `apiUrl`, `siteUrl`, `firebaseProject`, `firebaseApiKey`, `idToken` (a string or a function returning a
  fresh Firebase ID token), `downloadFolder` (default `assetra`), `maxDownloadMb` (default 100), `fetch`.
- `AssetraClient`: `listModels`, `getModel`, `listCollections`, `listAssets`, `getAsset`, `uploadFile`,
  `createModel`, `download`. `AssetraError`, `fromFields`, `formatBytes`, the `DEFAULT_*`, `UPLOAD_CONTAINER`,
  `MAX_UPLOAD_MB`, `MAX_IMAGE_MB` constants and the types.
- `parseId`, `insideCwd`, `folderInsideCwd`, `isInside`, `safeFileName`: the path and id helpers the tools use.
- `packageName`: `'@wawjs/ai-assetra'`.

```ts
import { createAgent } from '@wawjs/ai-core';
import { assetraTools } from '@wawjs/ai-assetra';

const agent = createAgent({
	name: 'my-agent',
	provider,
	cwd: '/path/to/game',
	tools: [...assetraTools({ downloadFolder: 'Assets/Models', idToken: async () => freshToken() })],
});
```

## Rules for using it

- Search and get need no account. Upload needs an admin Firebase ID token that the host provides; the package
  never signs in itself. Pass a function, not a string, for long sessions: the token lasts an hour.
- Downloads and uploads stay inside the agent's folder (`cwd`), also through links. Never pass paths outside it.
  Existing files are replaced only with `overwrite: true`.
- The token stays on the agent host: it goes only into the `Authorization` header and never into a tool result or
  an error. Do not log it.
- Search runs in the package over the listed models (the API returns at most 500), not on the server.

## Traps

- Tests use `test/fake-assetra.js` as an injected `fetch`; keep it in step with the real answer shapes of
  `it.webart.work/server/assetra/api.js`. Tests never use the network.
- Tests import from `dist/`: run `npm test` (it builds first).
- Upload and download were not tried against the live API; search and get were, read-only.
- Do not add endpoints the real Assetra code does not have.
