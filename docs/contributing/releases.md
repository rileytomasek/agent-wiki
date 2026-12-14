# npm releases

## Package and ownership

`@rileytomasek/agent-wiki` contains the MIT-licensed library and `wiki` CLI.
The package depends directly on the official `@tobilu/qmd` release. This
repository publishes only Agent Wiki. Check the [integration contract](../design/references/qmd-integration.md)
before changing the dependency.

Package allowlists exclude personal context, source corpora, indexes, models, credentials, and
development tooling. Native dependencies install for the target platform.
Agent Wiki's published manifest omits development dependencies and scripts,
including `prepare`, so packing/installing it cannot invoke repository hooks.

## Verification

```sh
mise install --locked
mise exec -- bun ci
mise exec -- bun run check
mise exec -- bun run test:tooling
mise exec -- bun run test:hooks
mise exec -- bun run test:qmd:models
```

`check` includes fresh npm and isolated Bun consumers, public declaration
compilation with `skipLibCheck: false`, all eight CLI commands, metadata filters,
and the move/index/search lifecycle. CI covers Linux/macOS and the supported
minimum/development Node versions. Bun library execution is verified with Bun
1.4.2. Model verification also runs embeddings and native hybrid search in fresh
npm and Bun consumers; the roughly 2.1 GB model cache is reusable.

## Trusted publisher

The [publication workflow](../../.github/workflows/publish.yml) uses npm's
[trusted publishing](https://docs.npmjs.com/trusted-publishers/) with short-lived
GitHub Actions OIDC credentials. Check the registered publisher with
`npm trust list @rileytomasek/agent-wiki` when diagnosing authorization failures.
The publisher must identify `rileytomasek/agent-wiki` and `publish.yml`.
Keep registry write tokens out of repository and CI configuration.

## Publish and verify

1. Update `package.json` and `src/version.ts` together, regenerate the lockfile,
   and complete the verification above in a PR. Follow semantic versioning;
   public API changes may need a minor version while the package is below 1.0.
2. Merge passing changes. Tag that merged commit `v<package version>` and push
   the tag. `publish.yml` reruns the shared CI matrix, checks that the tag matches
   the manifest and belongs to `master`, builds the tarball, and publishes it.
3. Verify the exact registry version with both package managers:

   ```sh
   AGENT_WIKI_PACKAGE=registry mise exec -- bun run test:package
   AGENT_WIKI_PACKAGE=registry mise exec -- bun run test:package:bun
   ```

Publication retries compare the registry's SHA-512 integrity with the local
artifact. An identical published version is a successful no-op; a different
artifact under the same version is an error requiring a new version. Registry
failures are not treated as absence. Record the release tag, package links, and
checks in the issue/PR rather than a second local status file.

npm can acknowledge publication before package-name lookups expose the version.
The workflow waits for that metadata with bounded read-only retries before
installing consumers. This never retries publication; the job still fails if the
registry does not become ready. A later workflow rerun checks artifact integrity
before continuing verification.
