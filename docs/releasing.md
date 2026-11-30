# SDK releases

Run from a clean branch whose commits have already been pushed to `origin`:

```sh
npm run release
```

The command reads remote stable `vX.Y.Z` tags and proposes the next patch version.
If the current package version is higher, it is proposed instead. Without remote
stable tags, it proposes the current package version. Press Enter to accept or
type another stable version. To skip the prompt:

```sh
npm run release -- 0.1.2
```

The version must exceed every remote stable release tag, be at least the current
package version, and have no existing local or remote tag. Prereleases are not
supported by this command. Use Node.js 22 or newer, npm and Git with branch/tag
push access. The command installs locked dependencies, updates package and lockfile
versions, and runs `npm pack`. Its existing `prepack` hook builds the bundle and
`src/version.js`, checks syntax, runs Node and QuickJS tests, and generates docs.
Only after successful verification does it commit metadata and the generated source
version, create an annotated tag and push the branch and tag atomically. Invoking
this command authorizes that push; there is no second confirmation prompt.

The existing `.github/workflows/publish.yml` workflow checks out the tagged commit,
verifies metadata, builds and tests the package through `npm pack`, and requires
tracked files to remain unchanged. It publishes that verified tarball publicly to
npm, using the existing OIDC configuration. It does not publish a collector ZIP.
Publication is asynchronous: follow the workflow link printed by the command and
verify the npm package version before updating consumers.

## npm configuration

Configure a Trusted Publisher for `@tibudget/collector-sdk` on npm with GitHub owner
`tibudget`, repository `tibudget-collector-sdk`, and workflow filename `publish.yml`.
The workflow preserves this identity and uses Node 24, npm 11 and `id-token: write`.
No npm token or local npm login is required for the release command. See the
[npm Trusted Publishing documentation](https://docs.npmjs.com/trusted-publishers/).
The workflow only publishes from the official repository. Adding this tooling does
not itself run a release or change publication settings on npm.

## Failure recovery

There is no automatic rollback. If verification fails, inspect `git status` and
review the prepared metadata before retrying. If the atomic push fails, the local
release commit and tag remain; the command prints the exact push command to retry.
Do not rerun version preparation for an existing release tag. If CI fails, inspect
the logs and rerun the workflow when appropriate. Source fixes need a new version
and tag; do not move published tags or attempt to reuse a published npm version.

The Node and QuickJS tests are offline checks. They do not establish live collector
or Android compatibility.
