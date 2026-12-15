## What changes for apps

<!--
What app developers get and what they need to do (the API, the behaviour, a new option). The changeset of this
pull request repeats it in one or two sentences; that text goes into CHANGELOG.md and the GitHub Release, with a
link back to this pull request.
-->

## How it was tested

<!-- `npm test`, and the pkg.pr.new preview build if you tried it in an app or an agent. -->

## Checklist

- [ ] A changeset describes the change (`npm run changeset`), or this pull request releases nothing
      (`npx changeset --empty`).
- [ ] `npm test` passes.
- [ ] `README.md`, `AI.md` and `AGENTS.md` are updated where the behaviour changed.
- [ ] A breaking change is listed in `BREAKING.md` (only the next major may break; otherwise make it
      backward compatible).
