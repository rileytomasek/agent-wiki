import { invocationDate, reviewStatus } from '../documents/dates.ts';
import { OperationError } from '../operations/errors.ts';
import { nativeOptions } from './query-options.ts';
import type {
  SearchDocument,
  WikiSearchOptions,
  WikiSearchResult,
} from './query-types.ts';
import { joinSearch, withSearchStore } from './read-session.ts';
import { indexNotice, requireIndex } from './recovery.ts';
import type { SearchHit, SearchStore } from './types.ts';

function searchDocument(hit: SearchHit, today: string): SearchDocument {
  const deadline = hit.metadata['stale_after'];
  return {
    path: hit.path,
    title: hit.title,
    score: hit.score,
    metadata: hit.metadata,
    review: reviewStatus(
      typeof deadline === 'string' ? deadline : undefined,
      today
    ),
    snippet: { text: hit.snippet, source: 'index' },
  };
}

/** Refresh on demand before native retrieval unless the caller requests a snapshot. */
export async function searchWiki(
  root: string,
  query: string,
  options: WikiSearchOptions = {}
): Promise<WikiSearchResult> {
  const today = invocationDate(options.clock);
  if (query.trim() === '')
    throw new OperationError(
      'search.query-empty',
      'Search query must not be empty'
    );
  const native = nativeOptions(options, today);
  const { store: borrowed, search } = options;
  const session = joinSearch(root, borrowed, options.refresh, native.mode);
  const status = await session.status;
  requireIndex(status);
  try {
    const read = (store: SearchStore) =>
      search === undefined
        ? store.search(query, native)
        : search(store, query, native);
    const hits = await withSearchStore(session, borrowed, read);
    return {
      documents: hits.map((hit) => searchDocument(hit, today)),
      total: null,
      truncated: null,
      indexNotice: indexNotice(status, options.refresh !== 'manual'),
      complete: status.complete,
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new OperationError(
      'search.failed',
      `Search failed: ${detail}. Run wiki status to inspect the index; wiki index updates it.`
    );
  }
}
