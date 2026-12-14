import { isDeepStrictEqual } from 'node:util';

import type { SearchHit, SearchOptions, SearchStore } from './types.ts';
import { databaseStamp } from './verification.ts';

interface Previous {
  readonly query: string;
  readonly options: SearchOptions;
  readonly stamp: string;
  readonly hits: readonly SearchHit[];
}

/** Keep only the last small inference result for the lifetime of this store. */
export function modelSearch(
  dbPath: string,
  run: SearchStore['search'],
  close: SearchStore['close']
): Pick<SearchStore, 'search' | 'close'> {
  let cache: { last?: Previous } | undefined = {};
  return {
    async search(query, options = {}) {
      if (options.mode === 'keyword') return run(query, options);
      const request = structuredClone(options);
      const stamp = await databaseStamp(dbPath);
      const current = cache;
      if (current === undefined) return run(query, options);
      const { last } = current;
      if (
        last?.query === query &&
        last.stamp === stamp &&
        isDeepStrictEqual(last.options, request)
      )
        return structuredClone(last.hits);
      const hits = await run(query, request);
      if (hits.length <= 10 && stamp === (await databaseStamp(dbPath)))
        current.last = {
          query,
          options: request,
          stamp,
          hits: structuredClone(hits),
        };
      return hits;
    },
    close() {
      cache = undefined;
      return close();
    },
  };
}
