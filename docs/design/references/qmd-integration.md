# QMD integration contract

## Dependency

Use the exact official [`@tobilu/qmd` 2.9.0](https://github.com/tobi/qmd/releases/tag/v2.9.0)
dependency in `package.json`. The local `mise run qmd` task uses the executable
from that package. Runtime integration uses the public SDK. Upgrade the
dependency, lockfile and QMD build identifier together and run the [release
checks](../../contributing/releases.md#verification).

## Native collection processor

`openSearchStore({ root, dbPath }, pattern?)` loads QMD lazily. Each wiki uses
absolute paths, one persistent `wiki` collection rooted at the authored files, and
one [Markdown pattern](../cli-spec.md#root-discovery). Leave global QMD
configuration untouched. The library uses local model defaults.

Open the SDK in database-only mode. On update, use `listCollections` to read
the stored root and pattern. Use `addCollection` only to create the collection
or change its pattern. A custom database keeps its own scope across reopens.
The managed index also records its pattern for offline status and rebuilds.
Opening a reader never replaces the collection settings.

Every update explicitly registers a [document processor](https://github.com/tobi/qmd/blob/v2.9.0/docs/PROCESSORS.md).
QMD scans the collection, hashes source bytes and compares its saved processor
fingerprint. Bump the parser or projection version whenever processing changes,
including changes to what metadata gets indexed. QMD reuses unchanged output
and can skip the callback entirely. For each input requiring processing, the
callback parses the supplied bytes and emits one Markdown document under the
stable key `_.md`. The generated frontmatter carries the original path, title
and normalized filter values. The original body follows unchanged. Generated
documents live inside QMD's database.

Generated metadata example

```markdown
---
qmd:
  metadata:
    source_path: 'projects/café %20#[a].md'
    type: doc/guide
    about: [projects/wiki.md]
    stale_after: '2026-09-15'
---

# Example

Indexed body.
```

`source_path` is the authoritative original identity. Do not URL-decode QMD paths
or derive source identity from generated filenames. Missing source identity is an
error. The virtual QMD path includes the child key and can influence lexical
scores. Expose only the original wiki identity to callers.

QMD 2.9.0 [filter conditions](https://github.com/tobi/qmd/blob/v2.9.0/src/metadata-filter.ts)
use `field`, for example `{ field: 'category', operator: 'eq', value: 'doc' }`.
Apply filters during native retrieval. Dates use ISO strings. Documents without
deadlines do not match a deadline comparison.

## Reconciliation and failure handling

Update the complete configured collection. Narrowing its pattern to a list of
changed files would retire other documents. QMD skips symlinks. A regular
file replaced by a symlink disappears from search even if the target is still
readable through `show`. A source over 10 MiB exceeds the processor limit.
When a matched source fails to process, QMD retains its previous successful
output. Throw on a missing mandatory `source_path`. Returning an empty array
would retire the document instead. Processor skips leave the refresh incomplete.
The per-source guarantee does not make a whole update transactional.

`indexWiki` coordinates the workspace lock, update and embedding calls. It
records the pattern, a digest of file statistics, the outcome and QMD counts.
The digest combines each matched
path, size, mtime and ctime with the pattern and processor fingerprint. A
change during the text update invalidates the run. The digest provides only
a staleness hint.

During explicit indexing, read the matched files with bounded concurrency. Combine
their ordered SHA-256 hashes with the statistics digest and the identities,
sizes and timestamps of SQLite and its write-ahead log. Persist one verification
hash after a successful text update. Matching hashes allow the next explicit run to
skip the whole collection update and retry missing embeddings.
Missing verification, unreadable files, pending metadata, changes and rebuilds
take the normal QMD path. A checkpoint or cache write can cause an extra update.
See the [library contract](../library-api.md#explicit-indexing-and-status)
for rebuild and upgrade behavior.

## Search-triggered updates

`searchWiki` and `wiki search` check the saved pattern and estimated currency
before opening a query. A missing or stale index triggers a refresh in the
same request. Keyword search needs only current text. Semantic and hybrid
modes also need a complete index, including document embeddings.
When only embeddings remain, reuse current text and call QMD to embed it.
Search-triggered updates skip the separate byte verification pass. The next
explicit index checks all bytes and records a new verification hash.
`refresh: 'manual'` and `--no-refresh` skip the update step. The low-level
store's query methods always use the existing database.

Use the workspace lock for updates and recheck readiness after acquiring it.
If the refresh fails, reject the automatic search. Preserve the
[explicit rebuild requirement](../library-api.md#explicit-indexing-and-status)
for invalid or lost state beside a database. Never change scope from search.

## Query reuse

Calls for one root and refresh requirement (manual, text or full) before the
next microtask share an inspection. A temporary
store closes after its last reader finishes. Caller-owned stores remain separate.
An open store retains at most one semantic or hybrid result of up to ten hits.
Compare query, mode, filter, limit and SQLite and WAL file statistics. Cache
only successful responses when those statistics match before and after retrieval.
Return independent copies, and release retained hits on close. Keyword searches
always call QMD. Review dates and currency notices stay outside the cached hits.

## Search results

Search mapping retains indexed `body`, `bestChunk`, and `bestChunkPos`, then uses
the exported `extractSnippet` helper. Public wiki search returns its native text
with an indexed-content label; it does not turn generated positions into exact
original-source lines. Titles, metadata, and review deadlines come from the
snapshot, even when current files have changed or moved. Search totals and
truncation are unknown. [QMD 2.9.0](https://github.com/tobi/qmd/releases/tag/v2.9.0)
caps the body returned for each search hit at 262,144 characters. A later
match may still be found but its snippet and reranking passage can come from
the beginning. Use `show` to inspect the current full document.

## Search modes

The adapter uses only the pinned public SDK. `keyword` calls `searchLex`;
`semantic` calls `search` with the original query as both `lex` and `vec` entries
in `queries`, plus `rerank: false`; `hybrid` calls `search({ query })` with native
defaults. Structured queries bypass expansion. QMD owns fusion weights, candidate
selection, chunking, and scores. No manual merging or private-table access is
introduced. Agent Wiki and CLI defaults remain hybrid; embedding applications
can select a different default explicitly.

Semantic input folds CR/LF to spaces, preserving the query otherwise. QMD's
balanced-quote and vector-negation validation stays authoritative. Unknown mode
values fail instead of silently selecting expensive inference. The model proof
observes native inference calls: keyword invokes none, semantic embeds but
cannot invoke expansion/reranking, and hybrid invokes the existing reranker.
The observation uses native internals only in verification, not shipped code.

## Verification

Routine tests use synthetic Markdown and real temporary SQLite stores. They cover
native type/subject/deadline filters, spaces/Unicode/punctuation, full updates and
removals, pending embeddings, two interleaved stores, reopening, and unchanged
synthetic global configuration. Each store is closed and its fixture removed.

`test:package` packs compiled JavaScript and declarations, installs outside the
checkout using Node/npm with no Bun on PATH, compiles a TypeScript 7 consumer with
`skipLibCheck: false`, runs the installed executable, and repeats metadata and
deletion operations through the package's public exports. `test:package:bun`
repeats these workflows with a fresh isolated Bun install/cache and Bun library
execution, including the Node CLI installed by Bun. `test:qmd:models` additionally
exercises real embeddings and hybrid search through both installed packages.
