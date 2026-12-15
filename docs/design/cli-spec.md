# Agent Wiki CLI

Functional specification for the `wiki` CLI operating on the [Agent Wiki format](document-format.md).

See the [architecture](architecture.md) for component boundaries, data models, and indexing; the [implementation plan](implementation-plan.md) describes the technical sequence.

## Commands

| Command                  | Behavior                                                                                                                                                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search <query>`         | Refresh the index as needed, then search with native QMD ranking and filters. Return indexed paths, titles, metadata, scores, snippets and review status.                                                         |
| `show <target>`          | Display a document or section by path, heading anchor, or unambiguous alias. Include footnote definitions referenced by displayed content.                                                                        |
| `list`                   | List documents and metadata using exact filters, ordered by path unless `--stale` is supplied.                                                                                                                    |
| `related <target>`       | Show immediate incoming and outgoing references for a local target or external URL, distinguishing body links, citations, and named frontmatter references, with originating fields or source locations.          |
| `validate [selections…]` | Validate the whole wiki without arguments; otherwise accept files, recursive directories, globs, and multiple selections.                                                                                         |
| `index [pattern]`        | Update the QMD search index from current selected wiki files and generate missing embeddings. Report changes, skipped files, and failures. `--rebuild` recreates the search index.                                |
| `status`                 | Show the resolved root, index availability, saved pattern, estimated currency, pending embeddings, update time, and known indexing problems.                                                                      |
| `move <from> <to>`       | Move or rename a document, updating incoming Markdown and frontmatter references plus relative references inside it. Preserve unrelated content, refuse destination collisions, and support `--dry-run` previews. |

## Flags

- Global flags work before or after the command: `--root <directory>` overrides root discovery; `--json` returns structured results and diagnostics; `--help` shows general or command help; `--version` prints the CLI version and exits.
- `search` accepts `--mode keyword`, `--mode semantic` or `--mode hybrid` (default). `--no-refresh` requires an existing index and skips document updates in any mode.
- `search` and `list` share `--type <value>` (exact type), `--category <value>` (category segment), `--name <value>` (name segment), `--about <path>` (principal subject), and `--stale`, combined with AND. `list` also supports `--path <glob>` and applies exact filters before limiting. Search uses QMD's native filters and ranking; returned results satisfy filters, but selective queries may underfill QMD's candidate window.
- `search`, `list`, and `related` share `--limit <number>`, requiring a positive safe integer and counting documents for search/list and relationships for related. Lists and relationships are unlimited by default; search retains QMD's native default. Report known truncation; search totals may be unknown.

## Root discovery

Use explicit `--root` directly, resolving relative values from the current directory. Otherwise, look for the nearest `.agent-wiki/` in the current directory or ancestors, stopping after checking the Git working-tree root. Its containing directory becomes the content root. Outside a Git working tree, check only the current directory. Without a match, use the original current directory.

The marker needs no configuration; explicit roots need no marker. Exclude `.agent-wiki/` contents from document discovery. Command paths and globs resolve relative to the content root; authored references resolve relative to their containing document.

Indexing accepts one quoted, root-relative QMD pattern ending in `.md`, such
as `wiki index 'records/**/*.md'`. A directory alone is invalid. Use forward slashes
and simple wildcards (`*`, `**`, `?`). Reject absolute paths, empty or
dot-prefixed segments, outer whitespace, control characters, backslashes,
colons, commas, exclamation points, braces, parentheses and brackets.
A symlink in the literal directory prefix fails the update. The index command warns
when a matching entry is a symlink and excludes it from search.
The pattern controls only the search collection. The full wiki remains available
for reference resolution. Empty matches remove previously indexed documents
outside the new set. QMD skips symlinks, hidden paths and build or dependency
directories. Search indexing uses regular files up to 10 MiB.

The first automatic search or `index` creates the marker and index if needed.
A new index defaults to `**/*.md`. To limit scope from the outset, first run
`wiki index 'records/**/*.md'`. Search reuses the saved pattern. Use
`wiki index .` to request the whole wiki explicitly. If an existing database
has missing, damaged or pre-0.3 state, require a rebuild with an explicit
pattern, for example `wiki index --rebuild 'records/**/*.md'`.
Status and automatic refresh compare each matched path, size, mtime and ctime
with the last update. Edits preserving those statistics can escape detection.
An explicit `wiki index` checks source bytes.

## Search refresh policy

Inspect the saved scope and estimated currency before retrieval. Update a
missing or stale index in that scope. Apply the workspace writer lock to
refreshes. Leave current text alone when the requested mode has everything
it needs.

| Mode       | On-demand indexing                                                    | Retrieval                                                  |
| ---------- | --------------------------------------------------------------------- | ---------------------------------------------------------- |
| `keyword`  | Refresh text only. Pending embeddings can leave the index incomplete. | Lexical search without inference.                          |
| `semantic` | Wait for pending document embeddings.                                 | Combine lexical and vector matches for the original query. |
| `hybrid`   | Wait for pending document embeddings.                                 | Use QMD's default expansion, retrieval and reranking.      |

`--no-refresh` searches the existing snapshot, even when stale. A missing
index is an error in this mode. Query inference still depends on `--mode`.
`status` never refreshes an index or loads inference models.

## Validation and freshness

Validation checks frontmatter, exactly one H1, internal destinations and heading anchors, and footnote definitions. Report diagnostics with file and line locations. Expand quoted globs within the CLI, deduplicate matches, and reject unmatched selections. Resolve references against the whole wiki even for selected files, such as `wiki validate 'docs/**/*.md' projects/agent-wiki.md`.

`list --stale` is the review queue: show documents due today or earlier, deadlines, and days overdue, ordered most overdue first. Documents without `stale_after` are excluded. Ordinary results include stale documents and identify freshness; staleness is separate from structural errors. Edits never reset freshness automatically.

## Reliability

Authored files remain authoritative; QMD's search index is replaceable derived data. Other read commands use current files. Provide readable output and structured JSON, identifying known indexing gaps and relevant content limitations. Document errors should not block otherwise usable read operations; `validate` returns nonzero for structural errors. Ambiguous aliases report candidates, and operational failures return nonzero. Successful empty results remain distinct from failures. Commands do not fetch external content; only `move` modifies authored files.

If a required refresh fails, report the error and exit nonzero. Never silently
substitute stale results. Emit at most one index-level notice for a stale or
incomplete snapshot, including after a successful keyword search with pending
vectors. Keep index currency separate from review deadlines.

Search presentation uses QMD's public snippet helper and native chunk selection.
Any snippet positions describe indexed content, not exact original-file lines.
Custom heading breadcrumbs, automatic citation-definition expansion, and exact
source-line mapping are deferred. Use `show` for current document or section
inspection with referenced footnotes. Search does not parse Markdown bodies or
build a reference graph to enrich results.
