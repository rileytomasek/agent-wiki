# Verification and implementation decisions

The [tooling policy](tooling.md) defines required gates. This guide records how
the implemented behavior is exercised and the operational choices behind it.
Linear and pull requests retain delivery status.

## Executable conformance

Run `mise exec -- bun run check` for strict formatting, lint, types, both Knip
modes, behavior tests, build, and fresh npm and Bun tarball consumers. Tests run on
Node and use real temporary files and SQLite stores. Normal tests do not require
models or network services after dependencies are installed; the package consumer
does need access to dependency sources.

| Scenarios | Principal executable coverage                                                                                          |
| --------- | ---------------------------------------------------------------------------------------------------------------------- |
| F01–F14   | `documents/frontmatter-*`, `document-values`, `markdown-*`                                                             |
| W01–W11   | `workspace-*`, `index-*`                                                                                               |
| R01–R14   | `graph-*`, `external-identities`, `show*`, `list-*`, `related`, `validate`                                             |
| T01–T05   | `list-review`, `show`, `search-filters`, `conformance-reading`                                                         |
| Q01–Q23   | `projection-*`, `qmd-*`, `index-*`, `search-*`, `conformance-indexing`                                                 |
| M01–M10   | `move-*` and the packaged move/index/search workflow                                                                   |
| C01–C08   | `cli*`, `read-cli-*`, `graph-cli-*`, `index-cli`, `search-cli`, `move-cli`, tarball consumers, enforcement scripts, CI |

Names refer to files under `tests/`. Property tests exercise path normalization,
graph identities, deterministic projection, and exact-span move invariants.
The example wiki is copied to temporary roots for public-library and actual CLI
workflows. Malformed test additions stay outside the valid examples.

Use regular Markdown files to exercise QMD's processor, including path mapping,
native metadata predicates, scoped updates, deletion, repeated runs and failure
handling. Confirm that changing search scope leaves the full reference root
intact. Check both explicit recovery and reuse of a valid saved pattern.

Cover initial creation, edits, renames, deletions, partial failures and concurrent
searches. Check that a current keyword query leaves pending vectors alone and
a semantic or hybrid query finishes them. Repeat with manual refresh to verify
snapshot behavior. The model checks run against both packaged consumers.

A borrowed search store stays open across ordinary updates. Test shutdown
and reopening after rebuilding the database separately. Move failure tests
exercise write failures, rollback, concurrent changes and uncertain outcomes.

The package consumer installs the actual tarball outside the checkout, removes
Bun from PATH, checks declarations, invokes all eight CLI commands, and exercises
move/index/search through public exports. Normal search tests use native lexical
retrieval through the same QMD store. Successful hybrid CLI search is covered by
the separate real-model smoke test.

CI separates Linux quality/enforcement, Linux/macOS package compatibility, and
move behavior. The macOS move tests assert that the test filesystem is actually
case-insensitive before exercising case-only renames; they verify final filenames
and references. Package installation alone is not evidence of those behaviors.

## Real model proof

Run `mise exec -- bun run test:qmd:models` separately. It uses QMD's default
embedding, expansion, and reranking models in `.cache/model-smoke` (roughly
2.1 GB on first download). Historical results before 0.3 on 2026-09-16, macOS arm64/Node 24.21.0

- Actual `wiki index --json` embedded three documents with zero errors and zero
  pending work. A public-library repeat indexed/embedded no changed documents.
- Actual `wiki search --json` ranked the expected garden document first for a
  semantic cold-weather query, preserving literal Unicode/percent/hash paths,
  native snippets, metadata filtering, scores, and document limits.
- Cached-model process times were 1,379 ms for initial indexing and 5,095 ms for
  hybrid search. These include child-process startup and model initialization;
  downloads were excluded. They are observations, not latency guarantees.

## Representative benchmark

Run `mise exec -- bun run benchmark`. The disposable corpus has 1,000 Markdown
documents, 4,025,800 source bytes, section/citation/named references, and 40
documents with intentionally invalid metadata. Model generation/downloads are
excluded; the text index intentionally retains pending embeddings.

Historical results before 0.3, one sample per operation on 2026-09-16, Apple M4/macOS arm64/Node 24.21.0

| Operation                   |     Time |
| --------------------------- | -------: |
| Parse without derived cache | 1,082 ms |
| Parse with unchanged cache  |    50 ms |
| List, warm                  |    54 ms |
| Validate whole wiki, warm   |    53 ms |
| Related, warm               |    55 ms |
| First text index            |   893 ms |
| Unchanged text index        |   173 ms |
| Status, warm                |    30 ms |

Cold means no derived cache, not a cold operating-system disk cache. Corpus
creation is excluded. Warm reads still hash current source bytes. These results
describe the previous indexing implementation. Measure the native processor
with the current benchmark before comparing update costs.

### Search and refresh comparison

Run `mise exec -- bun run benchmark:search` for JSON samples on the same
1,000-document corpus. Use `mise exec -- bun run benchmark:search --models`
separately for a three-document local-model probe. Use the same script on
both revisions. Compare medians, the complete keyword result hash and the
ordered model result paths. Each model repeat must equal its initial result.

Observed on Apple M4, macOS arm64, Node 24.21.0 and QMD 2.9.0.
The baseline is `546a46c`. The first six rows defer embedding. The last two
time five repeats after the first model query on an open store.

| Operation                              | Samples |  Baseline | With reuse |
| -------------------------------------- | ------: | --------: | ---------: |
| Rebuild text                           |       3 |  2,504 ms |   2,601 ms |
| Refresh unchanged text                 |      11 | 262.32 ms |   22.98 ms |
| Edit one document and refresh          |       5 | 268.09 ms |  283.09 ms |
| Single keyword query                   |      11 |   2.64 ms |    2.69 ms |
| 32 distinct concurrent keyword queries |      11 |  87.96 ms |    8.37 ms |
| Same batch with a borrowed store       |      11 |  73.95 ms |    7.42 ms |
| Repeated semantic query                |       5 |   8.72 ms |    0.63 ms |
| Repeated hybrid query                  |       5 |  29.03 ms |    0.56 ms |

Rebuilds and edits pay for verification reads as well as QMD processing.
The batch uses selective queries matching numbered notes. Less selective
searches can spend more time in QMD itself. A model query that changes the
database can require another native retrieval before its result is reusable.
These timings exclude CLI startup and model downloads.

## On-demand search benchmark

Run `mise exec -- bun run benchmark:search --on-demand` for JSON timings
including individual samples. The 1,000-document corpus contains 4,025,800
source bytes. The first search includes the QMD import. Later queries share
an open store. Each edit appends a unique term and checks that the next query
finds it. All queries use keyword mode and leave embeddings pending.

| Operation                      | Samples | Median on Apple M4, Node 24.21.0 |
| ------------------------------ | ------: | -------------------------------: |
| First search in a new wiki     |       1 |                         2,764 ms |
| Manual snapshot search         |      31 |                          2.27 ms |
| Automatic search without edits |      31 |                          2.13 ms |
| Append, refresh and search     |       7 |                        276.56 ms |

Both read paths already inspect file statistics for index notices. The small
difference on unchanged inputs is within normal run-to-run variation. An
earlier version also read and hashed every file during automatic updates.
Removing that extra pass reduced the median edit case from 303.55 ms to
276.56 ms on this machine. Explicit indexing still checks source bytes.
These figures exclude CLI startup and model work.

## Material implementation decisions

1. Search follows the approved QMD-native contract. Snippets refer to indexed
   content, totals/truncation remain unknown, and richer section/footnote output
   stays in `show`. There is no custom ranking or repeated filtered retrieval.
2. YAML document references are literal relative filenames. Markdown destinations
   decode URI escapes. This preserves filenames containing literal `%20` or `#`.
3. Status estimates currency from file statistics. Reindex to check source
   bytes. Update failures, pending embeddings and document review deadlines
   represent independent concerns.
4. The shared index/move lock never expires or gets stolen automatically. After
   interruption, verify the recorded owner stopped, remove the abandoned lock,
   and retry. This avoids lease timing and unsafe takeover logic.
5. Optional metadata exceeding QMD limits is omitted with diagnostics. If the
   mandatory original path cannot fit, that projection is skipped and coverage
   stays incomplete; authored document validity remains a separate question.
6. Moves patch exact spans, recheck the full relevant inventory, and use temporary
   originals for best-effort rollback. Partial failures report per-file outcomes;
   multi-file changes do not claim filesystem-wide atomicity. Moves refuse
   rewriting symlinks or their discovered targets, and reference YAML styles
   that cannot be preserved safely. Unrelated usable symlinks remain allowed.
7. GitHub resource recognition is limited to `github.com`; other hosts retain
   conservative generic URL identities. No external content is fetched.
8. A single Markdown pattern controls indexing. Omission reuses the saved
   pattern. Use `.` to select the entire root. An existing database without
   valid pattern state requires an explicit pattern and a rebuild.
9. Long-running callers own an open search store and close it at shutdown. QMD
   retains its native model lifecycle; no store pool is introduced. Ordinary
   updates remain visible, while rebuilding the SQLite file requires a reopen.

## Operational limits

Package publication and service deployment have separate read-back checks;
local checks do not establish either outcome. Search refreshes by default.
Use manual refresh for workflows with a separate publication step.
The first model-dependent operation can require substantial downloads. Interrupted
writers require the documented lock check; incomplete rollback can require manual
recovery using reported backups.

Verify GitHub CI runs separately from branch protection. A successful workflow
alone does not establish server-side enforcement.
