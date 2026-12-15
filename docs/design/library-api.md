# Library API

The package exports Node-compatible ESM functions and readonly TypeScript
contracts. Callers supply a wiki root; CLI root discovery is available separately.
The [format](document-format.md) and [CLI contract](cli-spec.md) govern behavior.

## Current source and parsing

```ts
import {
  resolveRoot,
  readDocument,
  refreshWorkspace,
} from '@rileytomasek/agent-wiki';

const root = await resolveRoot({ cwd: process.cwd() });
const current = await readDocument(root, 'projects/wiki.md');
const workspace = await refreshWorkspace(root);
```

`readDocument` reads one current Markdown file. `refreshWorkspace` returns current
document snapshots, discovered file/document paths, operational diagnostics,
confirmed cache removals, and a `complete` flag. Unreadable files are absent from
current snapshots and leave operational diagnostics; older cache records are
retained only for recovery. Discovery does not follow directory symlinks or read
outside the root. Missing, corrupt, or incompatible caches are reconstructed.
Neither operation creates a marker. Optional cache persistence is nonfatal.

`unavailable` contains unvisited directory prefixes. Coordinators reconciling
their own prior inventories must preserve entries beneath those prefixes; the
`removed` list describes only records present in the compatible parse cache.

A `DocumentSnapshot` pairs `source` with a `ParsedDocument`. The parsed document
contains the path, hash, display title, valid shared metadata, body and section
spans, footnotes, references, local diagnostics, and `referencesComplete`.
Content diagnostics do not prevent a useful snapshot. `parseDocument` also works
without filesystem access, accepting `{ path, source, sourceHash }`; `hashSource`
provides the same SHA-256 fingerprint used by workspace reads.

All spans address the original JavaScript string: UTF-16 offsets, exclusive ends,
and one-based line/column locations. They are not byte offsets. Body slices retain
the original line endings and exclude a recognized leading frontmatter block.
The cache stores normalized parse facts, never source bodies, parser ASTs,
cross-document resolution, or clock-dependent freshness.

## Destinations and review dates

`normalizeWikiPath` normalizes literal root-relative paths without URL decoding.
`normalizeReferencePath` resolves authored URI destinations from their containing
document, decodes URI escapes, and rejects escapes outside the root.
`normalizeDocumentPath` resolves named YAML reference fields as literal paths:
`notes%20today.md` names a file containing `%20`, not a space. These fields target
documents; section fragments belong in Markdown links. Backslash separators are
unsupported; wiki paths consistently use `/`.
`typeSegments` derives category/name only when slash segments exist.

`invocationDate(clock?)` captures one local calendar date for an operation.
`reviewStatus(deadline, today)` returns a stale flag and, when a deadline exists,
the deadline and nonnegative days overdue. Today is already due. No read, edit,
or index operation changes an authored deadline.

## Exact edit information

A reference has one destination span and any number of use sites. Shared
Markdown definitions can appear in several origin contexts with the same edit
span; an edit planner must deduplicate that span. Unused definitions remain
available for preserving authored destinations, with no use sites.

Markdown spans address the destination inside any angle delimiters. YAML spans
address the scalar token, including its quote or block style; editors must retain
the style and comments when changing its value. `referencesComplete: false`
means a full reference-preserving rewrite cannot be guaranteed. It does not make
the source unreadable.

## Inspection operations

`showDocument(root, target, { clock? })` returns a `ShowResult` with `document`
metadata/review status, `content`, optional `section`, ancestor `headingContext`,
included `footnotes`, diagnostics, and `complete`. Whole-document content is the
unchanged source. Section content joins original heading/body/footnote slices.
`OperationError` carries a stable code and candidate paths for ambiguous aliases.

`listDocuments(root, { filters?, limit?, clock? })` returns a `ListResult` with
`documents`, `total`, `truncated`, diagnostics, and `complete`. Each document has
its path, title, normalized metadata, and review status. Exact filters combine
with AND before the positive integer limit; the default is unlimited. `total`
counts matching readable documents; `complete: false` distinguishes partial
filesystem coverage from an exhaustive list. Content diagnostics describe the
returned documents, with operational problems reported separately in the same
diagnostic array. Both operations capture their clock once before asynchronous
reads and do not initialize search.

## Explicit indexing and status

```ts
import { indexWiki, indexStatus } from '@rileytomasek/agent-wiki';

const result = await indexWiki(root, { pattern: 'records/**/*.md' });
if (!result.complete) console.error(result.diagnostics);
const status = await indexStatus(root);
```

`indexWiki(root, { pattern?, rebuild?, clock?, embed? })` returns `root`,
`complete`, QMD `update` and `embedding` results, `state` and `diagnostics`.
An optional `embed` callback allows offline tests to defer inference. Pending
work still leaves the run incomplete. Use `validate` for full content diagnostics.
QMD can reuse a prior result without invoking the processor on unchanged input.

Starting in 0.3, pass one root-relative Markdown `pattern` in place of
`selections`. Use `'records/**/*.md'` for a directory. Omission reuses the saved
pattern or defaults to `'**/*.md'` for a new database. Use `'.'` to explicitly
select the entire wiki. A valid empty match clears the collection. The
[CLI pattern rules](cli-spec.md#root-discovery) also apply to library calls.
Validation still accepts multiple selections and resolves references across
the full root.

For a 0.2 database, or missing or invalid state beside an existing database,
close open stores and call
`indexWiki(root, { pattern: 'records/**/*.md', rebuild: true })` with the desired
pattern. This replaces derived search data. Ordinary updates delegate source
fingerprinting, partial failures, deletion and embedding reuse to QMD.

Version 3 state records `pattern`, `complete`, `updatedAt`, `qmd` and `digest`.
An optional verification hash on disk lets `indexWiki` reuse verified text.
Explicit indexing populates this hash. Search-triggered updates omit it.
On reuse, `update` reports all documents unchanged with zero additions, edits,
skips and removals. Embedding and final status still run through QMD.
`indexStatus(root)` returns `root`, `status`, `availability`, `currency`, `complete`,
`indexComplete`, `pattern`, `pendingEmbeddings`, `updatedAt` and `diagnostics`.
`complete` describes the status inspection. `indexComplete` describes the
indexing run. An embedding failure can leave text current and indexing
incomplete. The status digest covers matched paths, sizes, modification
and change times, the processor fingerprint and the pattern. A change that
preserves these inputs can escape detection. Run `indexWiki` when you need
to check the actual bytes. `indexStatus` never starts a refresh.

Index and move share a workspace writer lock. Verify a prior writer has stopped
before clearing an abandoned lock. See [recovery](../user/commands.md#check-progress-and-recover).

## Search on demand

```ts
import { searchWiki } from '@rileytomasek/agent-wiki';

const current = await searchWiki(root, 'orchid', { mode: 'keyword' });
const snapshot = await searchWiki(root, 'orchid', {
  mode: 'keyword',
  refresh: 'manual',
});
```

`searchWiki(root, query, { mode?, refresh?, filters?, limit?, clock?, store?, search? })`
checks index status before retrieval. In 0.4 the default is `refresh: 'auto'`.
This creates a missing index or refreshes stale text before the query. A new
index defaults to `'**/*.md'`. To use a narrower scope, call `indexWiki(root, { pattern: 'records/**/*.md' })`
**before the first search**. Later searches reuse that pattern. If an existing
database lacks valid state, supply the pattern and rebuild explicitly.

Keyword search never initiates document embedding. A keyword query can
succeed with current text and an incomplete-index notice for pending vectors.
The next semantic or hybrid search waits for the necessary embeddings before
querying. Use `indexWiki` to prepare them in advance. Required refresh failures
reject the search instead of returning stale hits.

To retain 0.3's snapshot-only behavior, pass `refresh: 'manual'`. A stale
snapshot remains searchable in this mode. A missing index causes an error.
This option controls document indexing only. Semantic and hybrid queries may
still load models. Use keyword mode with manual refresh to avoid both indexing
and model inference.

Exact type/category/name/about and review deadline filters combine with AND.
QMD owns candidate selection, ranking, chunking and the default result limit.
The optional `search` callback controls retrieval after index preparation.

The public `SearchMode` is `keyword | semantic | hybrid`. Omission preserves
`hybrid`, including the unchanged CLI default. `keyword` uses native lexical
retrieval without inference. `semantic` supplies the original query as both
lexical and vector input to QMD structured search, with expansion and reranking
skipped. `hybrid` retains QMD's automatic expansion, retrieval, and reranking.
Filters, limits, native scores/snippets, and index notices apply to every mode.
Scores are mode-specific ranking values, not comparable confidence estimates.

Semantic queries fold line breaks to spaces for QMD's single-line API; other
text is preserved. QMD requires balanced double quotes and rejects `-term`
exclusions in vector queries. Use keyword mode for exclusions. Native errors
remain explicit; no query rewriting, fallback, or automatic escalation occurs.
The low-level `SearchStore.search(query, { mode? })` supports the same modes.
`searchLex` always performs lexical search. Neither method starts a refresh.

### Reusing a store

First call `searchWiki` without a store or prepare the index with `indexWiki`.
Opening an empty database first can leave an existing database without a
saved pattern, which requires an explicit scoped rebuild.

`indexPaths(root)` returns the
absolute `root`, `dbPath`, `cachePath` and `statePath`. In 0.3, the low-level
`openSearchStore({ root, dbPath }, pattern?)` accepts the authored root in
place of `mirrorPath`. Use a dedicated database per wiki root. With a custom
database, choose a pattern on the first update or accept `**/*.md`. Subsequent
updates reuse QMD's stored pattern unless you supply a new one. Opening a store
alone leaves the existing collection settings intact.
`store.update()` registers the native document processor.
Use `indexWiki` for a complete refresh with pattern recovery, locking,
embeddings and status. Low-level
`MetadataFilter` predicates use `field` in place of `key`, for example
`{ field: 'type', operator: 'eq', value: 'doc/guide' }`. Pass a store
opened with those paths to `searchWiki` for the same root; the caller closes it
at shutdown. Search never closes a supplied store, including on failure.
Concurrent calls for the same root with the same refresh requirements can
share a freshness inspection. Calls without a supplied store can share one
temporary store until the last query settles. For example, run independent keyword queries together.

```ts
const results = await Promise.all(
  queries.map((query) => searchWiki(root, query, { mode: 'keyword' }))
);
```

After an await, a new search inspects freshness again. An open store can reuse
its last small semantic or hybrid result for identical requests while the
database remains unchanged. Each call still derives the review date and index
notice. QMD controls its native idle-model disposal policy.

```ts
import {
  indexPaths,
  openSearchStore,
  searchWiki,
} from '@rileytomasek/agent-wiki';

await searchWiki(root, 'orchid', { mode: 'keyword' });
const store = await openSearchStore(indexPaths(root));
try {
  const semantic = await searchWiki(root, 'winter plant care', {
    store,
    mode: 'semantic',
  });
  const keyword = await searchWiki(root, 'orchid', {
    store,
    mode: 'keyword',
  });
} finally {
  await store.close();
}
```

Open stores see ordinary refreshes. Stop and reopen long-running
search stores around `indexWiki(root, { rebuild: true })` or `wiki index --rebuild`,
which replace the SQLite file. Stores are caller-owned resources, not an automatic
pool; use the matching root and coordinate shutdown/rebuild in the embedding app.

### Search results

Results contain `documents` with original indexed path, title, score, metadata,
review status, and `{ text, source: 'index' }` snippets. The adapter calls QMD's
public `extractSnippet` with its indexed body and native chunk information.
Snippet header positions address indexed content, including generated metadata.
Search adds no custom heading breadcrumbs or footnote definitions.

`total` and `truncated` are `null`: QMD does not expose exhaustive totals or a
reliable truncation signal. `indexNotice` is either `null` or one notice with
status, source `currency`, recovery command, and diagnostics. Applications can
render those structured fields with their own recovery instructions instead of
parsing the display message. If the saved pattern is unavailable,
rebuild with an explicit pattern. `complete` describes the status inspection.
It makes no claim about the currency of the snapshot or exhaustiveness of results.
Use `indexStatus(root)` for pending embedding counts. Call `readDocument` for
the current source, including edits made since the last refresh.

## Relationships and validation

`buildGraph(workspace)` is a pure operation over normalized snapshots and file
inventory. It reconstructs target, alias, incoming, and outgoing maps, preserving
unresolved reference occurrences. No graph state is persisted.

`related(root, target, { limit? })` returns the target and immediate
`relationships`, known `total`, `truncated`, diagnostics, and `complete`. Each
relationship has a direction and an occurrence retaining the authored reference,
source path/section, use location, and resolved or unresolved destination. A
self-reference has direction `both` and consumes one relationship slot.

`validate(root, selections?)` returns `selectedPaths`, diagnostics, `complete`,
and `valid`. Selection accepts literal files, recursive directories, and globs;
an unmatched selection throws `OperationError`. Whole-wiki context is always
available to resolution, even when reporting diagnostics for selected files.
`complete` describes operational coverage, while `valid` additionally requires
no structural errors. Neither operation initializes QMD or fetches URLs.

GitHub recognition is intentionally limited to `github.com`; other hosts use
conservative generic URL identities. Recognized resources include the host and
owner/repository namespace. Authored URLs and selectors stay on occurrences.
Generic URL identities retain query parameters and fragments, including for
non-HTTP schemes. Alias collisions are lookup ambiguity, not structural errors.

## Planned document moves

```ts
import {
  applyMove,
  formatMoveDiff,
  moveDocument,
} from '@rileytomasek/agent-wiki';

const preview = await moveDocument(root, 'old.md', 'notes/new.md', {
  dryRun: true,
});
console.log(formatMoveDiff(preview.plan));
const result = await applyMove(preview.plan);
```

`moveDocument(root, from, to, { dryRun?, io? })` holds the shared writer lock
through a current refresh, planning, and application or preview. `applyMove(plan,
{ io? })` acquires the same lock and rechecks every discovered document hash and
file identity. It regenerates the complete plan, rejecting omitted or altered
edits. `buildMovePlan(workspace, from, to)` is the pure planning boundary for
callers with an existing snapshot. Only operational entrypoints lock or write.

`MovePlan` contains normalized `from`/`to`, complete file inventory, all source
fingerprints, diagnostics, and `changes`. Each change retains original/resulting
paths, `before`/`after` source, source hash, and deduplicated exact `SourceEdit`s.
`formatMoveDiff` produces complete before/after hunks and rename information.
The planner reparses projected source and verifies reference identities, origins,
uses, and scalar styles before exposing a plan. It preserves unresolved local
targets and refuses outgoing destinations whose meaning cannot be safely rebased.

`MoveResult` has `status` (`dry-run`, `applied`, `rolled-back`, or `partial`),
`complete`, the plan, diagnostics, recovery paths, and current per-path `files`
states. `complete: false` always means the requested operation did not finish
cleanly, including cleanup or lock-release failures after content was applied.
Unrelated content diagnostics alone do not make a move incomplete.

Apply stages replacements beside their destination, preserves temporary original
files beside each source, and exclusively creates destination entries. Rechecks
catch changed sources and newly occupied destinations; external editors do not
honor the cooperative writer lock. Rollback never overwrites a concurrent writer.
Partial rollback retains originals and staging files for explicit recovery, with
original filenames embedded in backup names. No multi-file atomicity is claimed.
A successful move invalidates affected parses. The next default search checks
the new paths and refreshes the affected index.

Reads may follow supported in-root file symlinks. Moves refuse authored symlink
entries, symlinked parents, and any discovered file symlink pointing at a moved
or rewritten source. An alternate path can interpret the same changed bytes
relative to a different directory; symlinks to unaffected files remain usable.

The optional `MoveIO` seam supports deterministic filesystem-failure testing.
Separate Linux/macOS behavior jobs exercise move failures; macOS tests establish
that their filesystem is case-insensitive before proving case-only rename and
reference outcomes. Those are separate from packed-consumer compatibility checks.
