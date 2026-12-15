# Implementation Plan

This plan explains how to turn the [CLI specification](cli-spec.md) and
[architecture](architecture.md) into one usable library and executable. Delivery
issues, dependencies, progress, and issue-specific acceptance criteria live in the
[Linear project](https://linear.app/tomasekio/project/agent-wiki-fc8efac8c2ef).
This document is technical guidance, not a second work tracker.

## Establish the integration baseline

Create a single TypeScript ESM package with library and CLI entrypoints, explicit
exports, declarations, and a local package-consumer smoke test. Implement the
complete [tooling policy](../contributing/tooling.md) from the start. Keep tests, scripts,
and config code within the same type and size/complexity rules as production code.

Choose and pin compatible Node, Bun, TypeScript, Oxlint/type-aware engine, Oxfmt,
Knip, Vitest, and QMD artifacts. Bun invokes development scripts; shipped code
and tests run on Node. Add strict checks, staged fixes, pre-push checks, and CI
through shared scripts. Verify the minimum supported and development Node
versions against the actual dependency set.

Verify the official QMD package against the [integration contract](references/qmd-integration.md)
in a temporary store. Check that the installed SDK supports these operations.

- Explicit database path and database-backed collection settings isolate each wiki.
- `createStore`, full-collection update, missing embeddings, search with native
  metadata filters, and status are exposed by the selected artifact.
- Original path mapping survives spaces, Unicode, and punctuation.
- Updates and confirmed deletions work without changing global QMD configuration.
- Store cleanup and packaged Node imports work outside the source checkout.

Use ordinary non-model integration tests for metadata, lifecycle, and isolation.
Perform a separate real embedding/hybrid-search smoke test when selecting or
upgrading QMD. Record the selected artifact and any contract adaptation in the
architecture/reference documentation; do not depend on private database tables
or treat a mocked adapter as proof of compatibility.

## Build the document core

Implement shared immutable contracts and diagnostic codes first, then root
resolution, discovery, source snapshots, and the pure parser. Parse GFM,
footnotes, and optional leading YAML using ASTs and source spans. Validate the
closed shared frontmatter fields without making a valid document a prerequisite
for useful output. Preserve unambiguous valid fields and the readable body.

Keep path normalization, heading anchors, date handling, type-segment extraction,
and reference-destination spans shared across operations. Use an injected clock
and explicit root in library APIs. Offsets always refer to the original JavaScript
string, including its actual line endings.

Add the versioned source-local parse cache around that pure contract. Discover,
read, and hash the current files; reparse only new/changed/incompatible records.
Drop only confirmed deletions. Corrupt derived state is recoverable. An unreadable
source or incomplete scan cannot become a successful current empty document.

Prove cache behavior with actual temporary directories, including same-size edits
with unchanged modification times. Avoid persistent graph structures and stat-only
correctness shortcuts. Keep direct path reads narrow and optional cache writes
nonfatal.

## Add current-file inspection

Build `show` and `list` on the document core. A shared CLI boundary handles
global flags, normalized filter inputs, text/JSON rendering, and exit behavior.
Specify and test the public result shapes as they are introduced; keep data and
diagnostics structured instead of making callers parse human output.

`show` uses current source slices and includes referenced footnote definitions.
Path/anchor lookup should not require a complete graph; alias lookup needs an
inventory and must report ambiguity. `list` applies exact filters before limiting,
including root-relative subjects, type/category/name, path globs, and review
deadlines. Compute one invocation-wide date; do not cache a stale boolean.

Neither command needs QMD, model loading, or a search database. Test globals both
before and after commands and keep progress off JSON stdout.

## Resolve references and validate

Construct target, alias, and adjacency maps from normalized parses. Preserve every
reference occurrence, origin, destination span, use site, and unresolved outcome.
Resolve document/section/attachment targets and offline external URLs; support
GitHub resource recognition with a conservative generic fallback.

Use these indexes for `related` and whole-wiki or selected `validate`. Selection
limits reported document diagnostics, not the lookup context used to resolve
references. Quoted globs are expanded by the CLI, matches are deduplicated, and
unmatched selections are errors. Incomplete discovery must be visible.

Keep footnote citations, ordinary links, and named metadata relationships distinct.
There is no implication of evidential support from a citation or from a Sources
heading. External recognition does not require network access.

## Integrate indexing and status

Bind QMD to the authored root and one Markdown pattern. Register an explicit
SDK processor that parses input bytes and projects the original body and
footnotes with normalized `qmd.metadata`. Preserve the original path and title.
Keep generated fields out of the authored schema.

Serialize indexing and moves with the workspace lock. Use QMD's public
`update` and `embed` operations for the full configured collection. QMD owns
source hashes, processor reuse, removals and vector management. Test retries
after failures, including a text update with pending embeddings.

Keep enough state to reuse the selected pattern safely and report the last
update. Use a digest of file statistics to flag likely changes in `status`.
Explicit indexing checks source bytes. A rebuild replaces derived search data
without modifying authored content. Test [upgrade and recovery](../user/commands.md#check-progress-and-recover)
with an explicit scope.

## Refresh search on demand

Translate the agreed filters to QMD's native metadata conditions and use its
ranking/candidate limits. Do not add exhaustive filtered retrieval, repeated
post-filtering, or search path globs. Every returned result must satisfy the
filters; selective queries may return fewer documents than requested.

Use native QMD hybrid-search defaults and the exported `extractSnippet` helper
for one snippet per returned document. Preserve indexed body, best chunk, and
chunk position through the adapter. Return exact original paths from metadata
without URL decoding, indexed title and metadata, QMD scores, and review status.
Optional positions describe indexed content. Defer custom heading breadcrumbs,
automatic citation-definition expansion, and exact original-source locations;
do not add Markdown parsing or graph reconstruction to search presentation.

Inspect currency before querying. Use the same writer coordination as explicit
indexing to create an absent index or update stale content. Preserve the saved
pattern and fail on missing or unsafe scope state beside a database. Keyword
queries request text only. Semantic and hybrid queries wait for missing
embeddings. Failed refreshes must be visible to callers. Keep `--no-refresh`
and `refresh: 'manual'` available for snapshot reads. Emit one index notice at
most. Test the full sequence in the separate model proof while keeping
ordinary tests model-free.

## Implement safe moves

Reuse the graph, source spans, shared path rules, and workspace write lock.
Separate planning from application. Gather sufficiently complete reference
coverage, refuse collisions/root escapes, and expose the full path/content diff
through `--dry-run`.

Rewrite incoming destinations and reference fields, plus outgoing relative
references inside the moved file. Include sections, attachments, self-links,
reference definitions, and citations. Preserve YAML style, link labels, fragments,
footnote identifiers, and unrelated source bytes. Patch shared destinations once.

Recheck source hashes and destination conditions before writing. Stage replacement
files and temporary originals, attempt rollback on failure, and report partial
outcomes honestly. A multi-file move is not inherently atomic. Invalidate affected
parses and check that the next default search sees the move. Exercise case-only renames on macOS
as well as ordinary Linux filesystem behavior.

## Integrate and verify the package

Tests accompany each implementation stage. Use the [conformance scenarios](conformance.md)
as a durable cross-command suite, then verify complete workflows on a temporary
copy of the [example wiki](../../examples/wiki/README.md). Do not defer basic tests
or strict checks to a final integration stage.

Verify actual CLI subprocess behavior and the library's public types. Build a
tarball, install it in a fresh consumer outside the checkout, and exercise both
entrypoints under the supported Node/platform matrix. Run the full quality gate
once per required primary environment. Verify
CI and required-check enforcement when a remote is configured; report that
separately from local results.

Update user documentation to describe implemented commands and real setup steps.
Retain honest availability language until the features work. Benchmark cold/warm
operations with realistic document sizes and malformed inputs, reporting environment
and model costs separately. The exploratory architecture timings are not release
latency targets.

## Scope boundaries and implementation discretion

Agent Wiki includes the eight specified commands, offline external targets,
and development quality hooks. Indexing-hook installation, background watchers,
external enrichment and provider configuration are deferred. Public npm distribution is specified in the [release guide](../contributing/releases.md).
Do not add plugin loading or schedulers merely to reserve future extension points.

Choose compatible dependency versions, helper APIs, JSON field names, diagnostic
codes, and source filenames while preserving the observable contracts. Document
consequential choices and test them. A requirement change belongs in the relevant
specification and Linear scope; a routine internal choice need not reopen the
approved architecture.
