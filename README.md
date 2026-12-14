# Agent Wiki

Agent Wiki is a small Markdown document format and a local library and
`wiki` CLI for maintaining and searching a directory of knowledge. Files remain
the source of truth. Ordinary Markdown links form a reference graph, and QMD
provides ranked search.

The library and `wiki` CLI implement `search`, `show`, `list`,
`related`, `validate`, `index`, `status`, and `move`, including exact filters,
a review queue, and moves with precise reference updates.
They use tolerant document parsing, current source snapshots, a versioned parse
cache, and a dedicated QMD index with deterministic generated metadata.
See the [library API](docs/design/library-api.md). Strict quality checks,
development hooks, and CI apply throughout.

## Development setup

Install [mise](https://mise.jdx.dev/getting-started.html), then run:

```sh
mise trust
mise install --locked
mise exec -- bun ci
mise exec -- bun run check
mise exec -- node dist/cli/bin.js --help
```

`mise.toml` installs Node 24.21.0 (development), Node 22.22.1 (minimum
compatibility runtime), and Bun 1.4.2. `bun ci` installs the official
`@tobilu/qmd` 2.9.0 package. `mise run qmd` uses its local executable.
Agent Wiki uses TypeScript 7.0.2. The library and executable run on Node; Bun
manages development dependencies and scripts. Local installation also enables
the pre-commit and pre-push hooks.

```sh
mise exec -- bun run test          # Node/Vitest; no model downloads
mise exec -- bun run test:tooling  # Demonstrate checks rejecting violations
mise exec -- bun run test:hooks    # Exercise actual hooks in temporary Git repos
mise exec -- bun run test:qmd:models # Real embedding and hybrid search
```

The separate model proof downloads roughly 2.1 GB into `.cache/model-smoke` on
first use. Package verification installs a local tarball into fresh temporary
Node/npm and Bun consumers and needs access to dependency sources. It does not publish.

## Upgrading from 0.2

Stop processes holding an open search store. From your wiki root, rebuild with
an explicit pattern. For example, run `wiki index --rebuild 'records/**/*.md'`
for a records-only index or `wiki index --rebuild .` for all visible Markdown.
Check `wiki status` before reopening the service. Your source files stay intact.

In 0.3.0, QMD's [native processor](docs/design/references/qmd-integration.md)
indexes regular Markdown files directly. Search excludes symlinks. QMD keeps
generated metadata in its database and manages incremental processing.
The CLI accepts one pattern. In the library, use
`indexWiki(root, { pattern: 'records/**/*.md' })` in place of `selections`.
See the [library changes](docs/design/library-api.md#explicit-indexing-and-status)
for store paths, filters and status fields.

## For wiki authors

### Install

```sh
npm install --global @rileytomasek/agent-wiki
wiki --help
wiki show guides/deployment.md --root /path/to/your/wiki
wiki index --root /path/to/your/wiki
wiki search 'deployment' --root /path/to/your/wiki
```

For the library:

```sh
npm install @rileytomasek/agent-wiki
```

```js
import { showDocument, indexWiki, searchWiki } from '@rileytomasek/agent-wiki';

const root = '/absolute/path/to/your/wiki';
const document = await showDocument(root, 'guides/deployment.md');
const index = await indexWiki(root);
if (!index.complete) throw new Error('Check index.diagnostics before retrying');
const results = await searchWiki(root, 'deployment');
```

Library search defaults to QMD's hybrid mode. Choose `{ mode: 'keyword' }` for
lexical retrieval or `{ mode: 'semantic' }` for keyword and vector retrieval
without query expansion or reranking. Long-running processes can
[reuse an open store](docs/design/library-api.md#snapshot-search).

The package supports Node `^22.22.1` or `^24.21.0`. Fresh Bun 1.4.2
installations are also verified. For Bun projects with an explicit lifecycle
allowlist, include `better-sqlite3` and `node-llama-cpp` in
`trustedDependencies`, then run `bun install`. Node consumers get QMD as a dependency and
need no global QMD installation, Bun runtime, or development hooks.

The first index/search operation that needs models can download roughly 2.1 GB.
Current-file inspection and validation work without those models. Reads use the
current Markdown files; search uses the last explicit `wiki index` snapshot.

Agent Wiki is published as
[`@rileytomasek/agent-wiki`](https://www.npmjs.com/package/@rileytomasek/agent-wiki)
under the MIT license. See the [release guide](docs/contributing/releases.md)
for packaging and publication.

- [Authoring guide](docs/user/authoring.md): write and connect documents.
- [Type examples](docs/user/type-examples.md): choose useful descriptive labels.
- [Example wiki](examples/wiki/README.md): a small, connected, fictional corpus.
- [Document format](docs/design/document-format.md): the authoritative field and
  content contract.

Start with the [command guide](docs/user/commands.md) for inspection, review,
search indexing, and safe document moves. See [verification and implementation
decisions](docs/contributing/verification.md) for tests, benchmarks, and remaining
operational limits.

## For contributors

Start with [CONTRIBUTING.md](CONTRIBUTING.md). Agents should also read
[AGENTS.md](AGENTS.md).

| Document                                                  | Authority                                                                 |
| --------------------------------------------------------- | ------------------------------------------------------------------------- |
| [Document format](docs/design/document-format.md)         | Supported authored content and validation rules.                          |
| [CLI specification](docs/design/cli-spec.md)              | Commands, flags, root discovery, and observable behavior.                 |
| [Architecture](docs/design/architecture.md)               | Models, component boundaries, parsing, graph, QMD, and failure handling.  |
| [Implementation plan](docs/design/implementation-plan.md) | Technical sequence, integration prerequisites, and verification approach. |
| [Conformance](docs/design/conformance.md)                 | Durable behavioral scenarios to turn into tests.                          |
| [Tooling policy](docs/contributing/tooling.md)            | Strict types, lint, format, Knip, tests, hooks, packaging, and CI.        |

[The Agent Wiki Linear project](https://linear.app/tomasekio/project/agent-wiki-fc8efac8c2ef)
owns implementation issues, dependencies, priorities, and delivery status.
Specifications and technical plans stay in this repository; no separate backlog
or progress checklist is maintained here.

Agent Wiki ships as a single TypeScript ESM package with a reusable library and
a Node executable. Bun is a development tool. Optional background indexing and
external enrichment are future work, described only where they affect boundaries.
