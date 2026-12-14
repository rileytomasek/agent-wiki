import { isAbsolute } from 'node:path';

import type {
  extractSnippet,
  SearchResult,
  HybridQueryResult,
  QMDStore,
} from '@tobilu/qmd';

import { allMarkdown, checkBase, indexPattern } from './currency.ts';
import { indexPaths } from './index-paths.ts';
import { savedIndex } from './index-state.ts';
import { modelSearch } from './model-search.ts';
import { wikiProcessor } from './processor.ts';
import { qmdSearch } from './qmd-search.ts';
import type { SearchHit, SearchStore, StorePaths } from './types.ts';

function mapHit(
  hit: SearchResult | HybridQueryResult,
  query: string,
  snippet: typeof extractSnippet
): SearchHit {
  const path = hit.metadata['source_path'];
  if (typeof path !== 'string' || path.length === 0) {
    throw new Error('Indexed document is missing qmd.metadata.source_path');
  }
  if (hit.body === undefined)
    throw new Error('QMD search result is missing indexed content');
  const chunk =
    'bestChunk' in hit
      ? { bestChunk: hit.bestChunk, bestChunkPos: hit.bestChunkPos }
      : undefined;
  const title = hit.metadata['title'];
  return {
    path,
    title: typeof title === 'string' ? title : hit.title,
    score: hit.score,
    metadata: hit.metadata,
    body: hit.body,
    ...chunk,
    snippet: snippet(
      hit.body,
      query,
      undefined,
      chunk?.bestChunkPos,
      chunk?.bestChunk.length
    ).snippet,
  };
}

/** QMD and its native/model dependencies load only when a store is opened. */
export async function openSearchStore(
  paths: StorePaths,
  scope?: string
): Promise<SearchStore> {
  if (!isAbsolute(paths.dbPath) || !isAbsolute(paths.root)) {
    throw new Error('Search database and wiki root paths must be absolute');
  }
  if (scope !== undefined) return openIndexedStore(paths, indexPattern(scope));
  const fallback =
    paths.dbPath === indexPaths(paths.root).dbPath
      ? (await savedIndex(paths.root))?.pattern
      : undefined;
  return openIndexedStore(paths, undefined, fallback);
}

/** Open a checked index in QMD database-only mode. Readers never write configuration. */
export async function openIndexedStore(
  paths: StorePaths,
  pattern?: string,
  fallback = allMarkdown
): Promise<SearchStore> {
  const { createStore, extractSnippet: snippet } = await import('@tobilu/qmd');
  const store = await createStore({ dbPath: paths.dbPath });
  const search: SearchStore['search'] = async (query, options) => {
    const hits = await qmdSearch(store, query, options);
    return hits.map((hit) => mapHit(hit, query, snippet));
  };
  return {
    update: async (diagnostics = []) => {
      await prepareCollection(store, paths.root, pattern, fallback);
      return store.update({
        collections: ['wiki'],
        processors: { wiki: wikiProcessor(diagnostics) },
      });
    },
    embed: () => store.embed(),
    searchLex: (query, options) =>
      search(query, { ...options, mode: 'keyword' }),
    ...modelSearch(paths.dbPath, search, () => store.close()),
    status: () => store.getStatus(),
  };
}

// QMD owns the collection. Opening a reader must never rewrite its scope.
async function prepareCollection(
  store: QMDStore,
  root: string,
  scope: string | undefined,
  fallback: string
) {
  const [wiki, extra] = await store.listCollections();
  if (extra || (wiki && (wiki.name !== 'wiki' || wiki.pwd !== root)))
    throw new Error('Expected a dedicated wiki database for this root');
  const pattern = scope ?? indexPattern(wiki?.glob_pattern ?? fallback);
  await checkBase(root, pattern);
  if (pattern !== wiki?.glob_pattern)
    await store.addCollection('wiki', { path: root, pattern });
}
