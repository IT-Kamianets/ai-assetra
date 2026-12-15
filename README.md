# ai-assetra

[Assetra](https://assetra.itkamianets.com) tools for the
[IT Kamianets AI Framework](https://ai.itkamianets.com) (AI ITKP): search, inspect, download and publish
3D models of the shared library. Layer **Integrations**.

> Status: **0.1.1**, on npm as `@wawjs/ai-assetra`. Search, metadata, download and upload work and are tested against a fake Assetra
> (`test/fake-assetra.js`). Search and metadata were also tried read-only against the live Assetra.
> Upload works only with an admin sign-in token provided by the host (see below).

Assetra is the shared library of 3D models used by IT Kamianets games. With `ai-assetra` an agent finds a
model for what the user describes, downloads it into the project, and publishes new models with their
metadata. Inside Unity, the 3D engine package `3d-unity-assetra` works with the same library.

## What it talks to

No SDK: the package calls the same endpoints as the Assetra site and the Unity package, with the built-in `fetch`.

| What | Where | Account |
|---|---|---|
| Library models (the ones games fill placeholders with) | `GET https://it.webart.work/api/assetra/model[/:id]`, `GET /api/assetra/collection` | none |
| Catalog assets shown on assetra.itkamianets.com | Firestore `assets` of project `vroom-8ef42`, through the Firestore REST API (public read by the Firestore rules) | none |
| Uploading a file | `POST https://it.webart.work/api/cloudflare/upload-base64` (container `assetka`, up to 7 MB) | Firebase ID token |
| Adding a model to the library | `POST https://it.webart.work/api/assetra/model` | Firebase ID token of an Assetra admin |

The API filters models only by collection and author, so text, tag and size search happens in the
package over the listed models (up to 500, as the API allows). The catalog's built-in `products.json`
ships inside the site and is not reachable through an API; only assets published from the site's admin
are searched.

## Install


```bash
npm install @wawjs/ai-assetra
```

Requires Node.js 24 and [`@wawjs/ai-core`](https://github.com/IT-Kamianets/ai-core).

## Use it

```ts
import { createAgent } from '@wawjs/ai-core';
import { assetraTools } from '@wawjs/ai-assetra';

const agent = createAgent({
	name: 'my-agent',
	provider,
	cwd: '/path/to/game',
	tools: [...assetraTools({ downloadFolder: 'Assets/Models' })],
});
await agent.chat();
```

To publish, pass the sign-in. A function is better than a string, since a Firebase ID token lasts an hour:

```ts
assetraTools({ idToken: async () => getFreshAssetraToken() });
```

## API

| API | What it does |
|---|---|
| `assetraTools(options)` | The Assetra tools for `createAgent`. `assetra.upload` is included only when `idToken` is set. |
| `assetra.search` | Finds models by words, tags, collection (id or title), largest size in MB and most polygons, in the library, the catalog or both. One line per model with its id. Access `read`. |
| `assetra.get` | All metadata of one model: `model:<id>` (library) or `asset:<slug>` (catalog). Access `read`. |
| `assetra.download` | Downloads the GLB (optionally the low-poly file and the preview image) into a folder of the project and lists the saved paths. Access `write`, so the user approves it. |
| `assetra.upload` | Publishes a GLB from the project (up to 7 MB, optional low-poly GLB and image) with title, description, category and collection. Access `publish`, so the user approves it. |
| `AssetraClient` | The client the tools use: `listModels`, `getModel`, `listCollections`, `listAssets`, `getAsset`, `uploadFile`, `createModel`, `download`. |
| `insideCwd`, `folderInsideCwd` | The path checks the tools use. |

Options: `apiUrl` (default `https://it.webart.work`), `siteUrl`, `firebaseProject` (default `vroom-8ef42`),
`firebaseApiKey` (default: the public web key the site ships), `idToken`, `downloadFolder` (default
`assetra`), `maxDownloadMb` (default 100), `fetch` (for tests).

## Security

- Search and metadata are read only and need no account.
- Downloads go only into the agent's folder: paths that climb out, absolute paths elsewhere and links
  that lead outside are refused, stored file names are cleaned, existing files are never replaced unless
  `overwrite` is true, and only `http(s)` urls are fetched, up to `maxDownloadMb`.
- Upload reads files only from inside the agent's folder and needs the user's approval every time
  (unless the agent trusts the tool).
- The sign-in token stays on the agent host: it goes only into the `Authorization` header to the Assetra
  API and never into a tool result or an error message.
- Upload is limited: the API adds models to the library only for Assetra admins (verified Google email
  on the server's admin list), and the package does not sign in itself. The Google sign-in of Assetra
  runs in the browser or in the Unity Editor (`3d-unity-assetra`, PKCE with a Desktop OAuth client); the
  host has to get the Firebase ID token and pass it. Non-admin users publish from their profile on the
  site, which writes Firestore directly with the Firebase SDK; that path is not wrapped here.

## Development

```bash
npm install
npm test   # builds and runs node --test against a fake Assetra (test/fake-assetra.js), no network
```

## Contributing

Every change ships through a pull request with a changeset. Merging the "chore(release): publish" pull
request that Changesets opens publishes to npm with provenance. See [CONTRIBUTING.md](CONTRIBUTING.md). For
coding agents, see [AI.md](AI.md); breaking changes are in [BREAKING.md](BREAKING.md).

## License

MIT
