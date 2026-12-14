import { isAbsolute } from 'node:path';

import type { extractSnippet } from '@tobilu/qmd';

import { inspectPath } from '../workspace/io.ts';
import { allMarkdown, checkBase, indexPattern } from './currency.ts';
import { indexPaths } from './index-paths.ts';
import { readIndexState } from './index-state.ts';
import type { Metadata } from './metadata.ts';
import { wikiProcessor } from './processor.ts';
import { qmdSearch } from './qmd-search.ts';
import type { SearchHit, SearchStore, StorePaths } from './types.ts';

interface NativeHit {
  readonly title: string;
  readonly score: number;
  readonly metadata: Metadata;
  readonly body?: string;
  readonly bestChunk?: string;
  readonly bestChunkPos?: number;
}

function mapHit(
  hit: NativeHit,
  query: string,
  snippet: typeof extractSnippet
): SearchHit {
  const path = hit.metadata['source_path'];
  if (typeof path !== 'string' || path.length === 0) {
    throw new Error('Indexed document is missing qmd.metadata.source_path');
  }
  if (hit.body === undefined)
    throw new Error('QMD search result is missing indexed content');
  const title = hit.metadata['title'];
  return {
    path,
    title: typeof title === 'string' ? title : hit.title,
    score: hit.score,
    metadata: hit.metadata,
    body: hit.body,
    ...(hit.bestChunk === undefined ? {} : { bestChunk: hit.bestChunk }),
    ...(hit.bestChunkPos === undefined
      ? {}
      : { bestChunkPos: hit.bestChunkPos }),
    snippet: snippet(
      hit.body,
      query,
      undefined,
      hit.bestChunkPos,
      hit.bestChunk?.length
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
  const pattern =
    scope === undefined ? await savedPattern(paths) : indexPattern(scope);
  const { createStore, extractSnippet: snippet } = await import('@tobilu/qmd');
  const store = await createStore({
    dbPath: paths.dbPath,
    config: {
      collections: { wiki: { path: paths.root, pattern } },
    },
  });
  return {
    // Always scan the whole collection: QMD infers deletions from missing paths.
    update: async (diagnostics = []) => {
      await checkBase(paths.root, pattern);
      return store.update({ processors: { wiki: wikiProcessor(diagnostics) } });
    },
    embed: () => store.embed(),
    searchLex: async (query, options) => {
      const hits = await store.searchLex(query, options);
      return hits.map((hit) => mapHit(hit, query, snippet));
    },
    search: async (query, options) => {
      const hits = await qmdSearch(store, query, options);
      return hits.map((hit) => mapHit(hit, query, snippet));
    },
    status: () => store.getStatus(),
    close: () => store.close(),
  };
}

async function savedPattern(paths: StorePaths): Promise<string> {
  if (paths.dbPath !== indexPaths(paths.root).dbPath) return allMarkdown;
  const saved = await readIndexState(paths.root);
  if (saved.state !== null) return saved.state.pattern;
  if (
    saved.diagnostics.length > 0 ||
    (await inspectPath(paths.dbPath)) !== null
  )
    throw new Error(
      'Missing or invalid saved index. Run wiki index --rebuild <pattern>.'
    );
  return allMarkdown;
}
