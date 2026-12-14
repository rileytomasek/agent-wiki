import { indexPaths } from '../../src/search/index-paths.ts';
import { openSearchStore } from '../../src/search/qmd.ts';
import type {
  EmbeddingResult,
  SearchHit,
  SearchStore,
} from '../../src/search/types.ts';

/** Keep real text indexing while intentionally leaving model work pending. */
export async function deferEmbeddings(
  store: SearchStore
): Promise<EmbeddingResult> {
  await store.status();
  return { docsProcessed: 0, chunksEmbedded: 0, errors: 0 };
}

export async function indexedHits(
  root: string,
  query: string
): Promise<readonly SearchHit[]> {
  const store = await openSearchStore(indexPaths(root));
  try {
    return await store.searchLex(query);
  } finally {
    await store.close();
  }
}
