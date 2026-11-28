# ai-assetra

Assetra tools: search, download, publish and manage 3D models in the shared library.

Part of the [IT Kamianets AI Framework](https://ai.itkamianets.com) (AI ITKP), layer **Integrations**.
Package page: https://ai.itkamianets.com/packages/ai-assetra

> Status: **initialized**. The repository, build, tests and CI are set up; the API below is planned
> and not written yet. Names and APIs may still change. Not published to npm yet.

Assetra is the shared library of 3D models used by IT Kamianets games. With `ai-assetra` an agent finds a model for what the user describes, downloads it into the project, and publishes new models with their metadata. Inside Unity, the 3D engine package `3d-unity-assetra` works with the same library.

## Planned API

| API | What it does |
|---|---|
| `assetraTools(options)` | The Assetra tools for `createAgent`. |
| `assetra.search` | Finds models by text, tags and size. |
| `assetra.download` | Downloads a model into a folder of the project. |
| `assetra.upload` | Publishes a model with its metadata. Needs the user's approval. |

## Depends on / used by

- Depends on: `ai-core`
- Used by: `ai-constructor-cli` (optional)

## Development

Node.js 24 LTS, TypeScript, ESM only.

```bash
npm install
npm test      # builds to dist/ and runs node --test
```

To work on it next to an agent, clone it, `npm link` it and link it in the agent
(see [Build an agent](https://ai.itkamianets.com/docs/build-an-agent)).

## License

MIT
