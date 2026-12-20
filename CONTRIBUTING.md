# Contributing

## Local setup

Node.js 24 or newer:

```shell
npm install
npm test     # builds src/ to dist/ and runs node --test; no network
```

## From pull request to release

Every change reaches npm the same way, as in the framework packages (`WebArtWork/ngx-packages`). App developers
find each change in `CHANGELOG.md` and in its GitHub release, with a link to the pull request.

1. **Branch** from `master` (`fix/<topic>`, `feat/<topic>`, `docs/<topic>`, `chore/<topic>`).
2. **Change and test:** `npm test`.
3. **Add a changeset:** `npm run changeset`, pick `patch` (fix) or `minor` (feature), write one or two sentences
   for app developers, and commit the file in `.changeset/` with the change. Without a terminal, write it by hand
   as `.changeset/<topic>.md`:

   ```md
   ---
   '@wawjs/ai-assetra': patch
   ---

   One or two sentences for app developers.
   ```

   `src/`, `package.json`, `README.md`, `AI.md`, `BREAKING.md` and `LICENSE` ship in the package, so a change to
   them needs a changeset (a change to only `README.md` or `AI.md` is a `patch`). A change that ships nothing
   (a dev dependency, a script) gets an empty one: `npx changeset --empty`. CI, tests and repository docs need
   none.
4. **Open the pull request** and fill in the template. The title is a conventional commit (`fix: ...`).
5. **CI** builds, runs the tests, checks that a changeset is there and shows it in the run summary, and lists the
   files the release would publish. pkg.pr.new publishes a preview build an app can install.
6. **Review and merge** (squash). The changesets wait on `master`.
7. **Release pull request.** The Release workflow opens or updates "chore(release): publish": it bumps the version
   and writes `CHANGELOG.md`, every entry with its pull request link and author.
8. **Release.** Merging the release pull request publishes to npm (`scripts/release.mjs`: trusted publishing over
   OIDC with provenance, no npm token in the repository), tags `@wawjs/ai-assetra@<version>` and creates the GitHub
   release.

Nobody publishes, tags or creates a GitHub release by hand. `npm run release:dry-run` shows what would ship.

## Versions

Until the package reaches its framework family's first stable line it uses plain semver. A breaking change waits
for the next major or is made backward compatible first; list it in `BREAKING.md`.

## Dependencies

Our own packages (`@wawjs/*`) are `dependencies` at exact versions (owner decision 2026-12-20): never `^`, `~` or `||`,
and `.npmrc` has `save-exact=true`. Update one with `npm install @wawjs/<package>@<version>` in a pull request with a
changeset, after npm serves the new version.
