import type { Diagnostic } from '../documents/types.ts';
import { operationProblem } from '../workspace/io.ts';
import { scanSources, sourceDigest } from './currency.ts';
import { databaseExists, indexPaths } from './index-paths.ts';
import { type SavedState, writeIndexState } from './index-state.ts';
import type { IndexOptions, IndexResult, IndexState } from './index-types.ts';
import { openSearchStore } from './qmd.ts';
import { rebuildSearch } from './rebuild.ts';
import { contentHash, verification } from './verification.ts';

export async function runIndex(
  root: string,
  options: IndexOptions,
  pattern: string,
  previous: SavedState | null
): Promise<IndexResult> {
  const diagnostics: Diagnostic[] = [];
  const { digest, files } = await scanSources(root, pattern, diagnostics);
  await prepareDatabase(root, options.rebuild);
  // Overlap verification reads with QMD when the file stats already require an update.
  const content = contentHash(root, files);
  const unchanged =
    options.rebuild === true
      ? null
      : await verifiedUpdate(root, previous, digest, content);
  let state = initialState(pattern);
  let update: IndexResult['update'] = null;
  let embedding: IndexResult['embedding'] = null;
  // An interrupted writer must never leave a success marker for a partial update.
  await writeIndexState(root, state);
  try {
    const store = await openSearchStore(indexPaths(root), pattern);
    try {
      update = unchanged ?? (await store.update(diagnostics));
      if (update.skipped > 0)
        throw new Error(
          `QMD skipped ${update.skipped} sources. Check file access and the 10 MiB input limit.`
        );
      if ((await sourceDigest(root, pattern)) !== digest)
        throw new Error('Sources changed during indexing. Retry wiki index.');
      state = { ...state, digest };
      embedding = await (options.embed?.(store) ?? store.embed());
      if (embedding.errors > 0)
        throw new Error(`QMD reported ${embedding.errors} embedding errors`);
    } finally {
      try {
        const qmd = await store.status();
        state = {
          ...state,
          qmd,
          updatedAt: timestamp(options),
        };
      } finally {
        await store.close();
      }
    }
    requireComplete(state.qmd);
    state = { ...state, complete: true };
  } catch (error) {
    diagnostics.push(operationProblem('index.update', '', error));
  }
  await saveOutcome(root, state, await content);
  return {
    root,
    complete: state.complete,
    state,
    update,
    embedding,
    diagnostics,
  };
}

function initialState(pattern: string): IndexState {
  return {
    version: 3,
    pattern,
    complete: false,
    digest: null,
    updatedAt: null,
    qmd: null,
  };
}

function timestamp(options: IndexOptions) {
  return (options.clock?.() ?? new Date()).toISOString();
}
async function prepareDatabase(root: string, rebuild?: boolean) {
  if (rebuild === true) await rebuildSearch(root);
  else await databaseExists(root);
}
function requireComplete(qmd: IndexState['qmd']) {
  if (qmd?.needsEmbedding !== 0 || qmd.pendingMetadata !== 0)
    throw new Error(
      'Embeddings or metadata remain incomplete. Retry wiki index.'
    );
}

async function verifiedUpdate(
  root: string,
  previous: SavedState | null,
  digest: string,
  content: Promise<string | null>
) {
  if (
    previous?.digest !== digest ||
    previous.verification === undefined ||
    previous.qmd?.pendingMetadata !== 0 ||
    previous.verification !== (await verification(root, await content, digest))
  )
    return null;
  return {
    indexed: 0,
    updated: 0,
    removed: 0,
    skipped: 0,
    unchanged: previous.qmd.totalDocuments,
    needsEmbedding: previous.qmd.needsEmbedding,
  };
}

async function saveOutcome(
  root: string,
  state: IndexState,
  content: string | null
) {
  const proof =
    state.digest === null
      ? undefined
      : await verification(root, content, state.digest);
  await writeIndexState(
    root,
    proof === undefined ? state : { ...state, verification: proof }
  );
}
