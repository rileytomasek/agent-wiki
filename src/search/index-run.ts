import type { Diagnostic } from '../documents/types.ts';
import { operationProblem } from '../workspace/io.ts';
import { sourceDigest } from './currency.ts';
import { databaseExists, indexPaths } from './index-paths.ts';
import { writeIndexState } from './index-state.ts';
import type { IndexOptions, IndexResult, IndexState } from './index-types.ts';
import { openSearchStore } from './qmd.ts';
import { rebuildSearch } from './rebuild.ts';

export async function runIndex(
  root: string,
  options: IndexOptions,
  pattern: string
): Promise<IndexResult> {
  const diagnostics: Diagnostic[] = [];
  const digest = await sourceDigest(root, pattern, diagnostics);
  let state: IndexState = {
    version: 3,
    pattern,
    complete: false,
    digest: null,
    updatedAt: null,
    qmd: null,
  };
  let update: IndexResult['update'] = null;
  let embedding: IndexResult['embedding'] = null;
  await prepareDatabase(root, options.rebuild);
  // An interrupted writer must never leave a success marker for a partial update.
  await writeIndexState(root, state);
  try {
    const store = await openSearchStore(indexPaths(root), pattern);
    try {
      update = await store.update(diagnostics);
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
  await writeIndexState(root, state);
  return {
    root,
    complete: state.complete,
    state,
    update,
    embedding,
    diagnostics,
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
