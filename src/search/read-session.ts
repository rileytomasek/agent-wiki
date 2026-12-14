import { resolve } from 'node:path';

import { indexPaths } from './index-paths.ts';
import type { IndexStatusResult } from './index-types.ts';
import { openIndexedStore } from './qmd.ts';
import { indexStatus } from './status.ts';
import type { SearchStore } from './types.ts';

interface Session {
  readonly root: string;
  readonly status: Promise<IndexStatusResult>;
  store?: Promise<SearchStore>;
  readers: number;
}

const pending = new Map<string, Session>();

/** Searches started together share one inspection. Never reuse it across an await. */
export function joinSearch(
  root: string,
  store: SearchStore | undefined
): Session {
  const key = resolve(root);
  const readers = store === undefined ? 1 : 0;
  const session = pending.get(key);
  if (session !== undefined) {
    session.readers += readers;
    return session;
  }
  const created = { root: key, status: indexStatus(key), readers };
  pending.set(key, created);
  queueMicrotask(() => {
    pending.delete(key);
  });
  return created;
}

export async function withSearchStore<T>(
  session: Session,
  borrowed: SearchStore | undefined,
  read: (store: SearchStore) => Promise<T>
): Promise<T> {
  if (borrowed !== undefined) return read(borrowed);
  session.store ??= openIndexedStore(indexPaths(session.root));
  const store = await session.store;
  try {
    return await read(store);
  } finally {
    session.readers -= 1;
    if (session.readers === 0) await store.close();
  }
}
