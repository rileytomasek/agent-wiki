import type { Diagnostic } from '../documents/types.ts';
import { operationProblem } from '../workspace/io.ts';
import { scanSources, sourceDigest } from './currency.ts';
import { databaseExists, indexPaths } from './index-paths.ts';
import { type SavedState, writeIndexState } from './index-state.ts';
import type { IndexOptions, IndexResult, IndexState } from './index-types.ts';
import { openSearchStore } from './qmd.ts';
import { rebuildSearch } from './rebuild.ts';
import type { SearchStore } from './types.ts';
import { contentHash, verification } from './verification.ts';

export async function runIndex(
  root: string,
  options: IndexOptions & { readonly auto?: 'text' | 'full' },
  pattern: string,
  previous: SavedState | null
): Promise<IndexResult> {
  const diagnostics: Diagnostic[] = [];
  const { digest, files } = await scanSources(root, pattern, diagnostics);
  const present = await prepareDatabase(root, options.rebuild);
  // Only explicit indexing checks every byte and saves a proof for the next explicit run.
  const content =
    options.auto === undefined ? contentHash(root, files) : undefined;
  const unchanged = present
    ? await reusableText(root, previous, digest, content)
    : null;
  const textOnly = options.auto === 'text';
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
      if (!textOnly) embedding = await embed(store, options);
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
    state = { ...state, complete: checkComplete(state.qmd, textOnly) };
  } catch (error) {
    state = failedState(state);
    diagnostics.push(operationProblem('index.update', '', error));
  }
  await saveOutcome(root, state, (await content) ?? null);
  return {
    root,
    complete: state.complete,
    state,
    update,
    embedding,
    diagnostics,
  };
}

// An embedding failure can leave usable text. Incomplete metadata cannot.
function failedState(state: IndexState) {
  return state.qmd?.pendingMetadata === 0 ? state : { ...state, digest: null };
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
  if (rebuild !== true) return databaseExists(root);
  await rebuildSearch(root);
  return false;
}

async function embed(store: SearchStore, options: IndexOptions) {
  const result = await (options.embed?.(store) ?? store.embed());
  if (result.errors > 0)
    throw new Error(`QMD reported ${result.errors} embedding errors`);
  return result;
}

function checkComplete(qmd: IndexState['qmd'], textOnly: boolean) {
  if (textOnly && qmd?.pendingMetadata === 0) return qmd.needsEmbedding === 0;
  if (qmd?.needsEmbedding !== 0 || qmd.pendingMetadata !== 0)
    throw new Error(
      'Embeddings or metadata remain incomplete. Retry wiki index.'
    );
  return true;
}

async function reusableText(
  root: string,
  previous: SavedState | null,
  digest: string,
  content: Promise<string | null> | undefined
) {
  if (previous?.digest !== digest || previous.qmd?.pendingMetadata !== 0)
    return null;
  if (
    content !== undefined &&
    (previous.verification === undefined ||
      previous.verification !==
        (await verification(root, await content, digest)))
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
