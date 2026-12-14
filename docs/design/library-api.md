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
Read operations create no marker. Optional cache persistence is nonfatal.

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
The first refresh of an older version 3 index populates this hash automatically.
On reuse, `update` reports all documents unchanged with zero additions, edits,
skips and removals. Embedding and final status still run through QMD.
`indexStatus(root)` returns `root`, `status`, `availability`, `currency`, `complete`,
`indexComplete`, `pattern`, `pendingEmbeddings`, `updatedAt` and `diagnostics`.
`complete` describes the status inspection. `indexComplete` describes the
indexing run. An embedding failure can leave text current and indexing
incomplete. The status digest covers matched paths, sizes, modification
and change times, the processor fingerprint and the pattern. A change that
preserves these inputs can escape detection. Always run `indexWiki` after an edit
to check the actual bytes.

Index and move share a workspace writer lock. Verify a prior writer has stopped
before clearing an abandoned lock. See [recovery](../user/commands.md#check-progress-and-recover).

## Snapshot search

`searchWiki(root, query, { mode?, filters?, limit?, clock?, store?, search? })` uses QMD's
native hybrid search by default. Exact type/category/name/about and review
deadline filters combine with AND. QMD owns candidate selection, ranking,
chunking, and the default result limit. The optional `search` callback is an
integration seam for deterministic offline tests using the same store's lexical
search; it is not a second retrieval engine.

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
The optional `search` callback overrides normal mode routing for integrations.
`SearchStore.search(query, { mode? })` supports the same modes; `searchLex` always
performs lexical search.

Long-running callers can reuse an open store. `indexPaths(root)` returns the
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
at shutdown. Search never closes a supplied store, including on failure, and
never calls its update or document-embedding methods. Calls started together
for the same root share a freshness inspection and, when no store is supplied,
one temporary store until the last query settles. Use this pattern for independent queries.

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

Open stores see ordinary explicit index updates. Stop and reopen long-running
search stores around `indexWiki(root, { rebuild: true })` or `wiki index --rebuild`,
which replace the SQLite file. Stores are caller-owned resources, not an automatic
pool; use the matching root and coordinate shutdown/rebuild in the embedding app.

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
A stale snapshot remains searchable. A missing index throws an actionable
`OperationError`; search never starts document indexing or embedding work.
Normal query embeddings and reranking remain part of native hybrid search.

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
Affected parses are invalidated after success; search state is left stale.

Reads may follow supported in-root file symlinks. Moves refuse authored symlink
entries, symlinked parents, and any discovered file symlink pointing at a moved
or rewritten source. An alternate path can interpret the same changed bytes
relative to a different directory; symlinks to unaffected files remain usable.

The optional `MoveIO` seam supports deterministic filesystem-failure testing.
Separate Linux/macOS behavior jobs exercise move failures; macOS tests establish
that their filesystem is case-insensitive before proving case-only rename and
reference outcomes. Those are separate from packed-consumer compatibility checks.
