import { expect, test, vi } from 'vitest';

import {
  indexPaths,
  indexWiki,
  openSearchStore,
  searchWiki,
} from '../src/index.ts';
import { deferEmbeddings } from './fixtures/index.ts';
import { firstDocument, prepareSearch } from './fixtures/search.ts';
import { inWorkspace } from './fixtures/workspace.ts';

test('same-turn searches share inspection and owned store only until the last read', async () => {
  await inWorkspace(async (fixture) => {
    await prepareSearch(fixture);
    const borrowed = await openSearchStore(indexPaths(fixture.root));
    const adapter = await import('../src/search/qmd.ts');
    const status = await import('../src/search/status.ts');
    const owned = await openSearchStore(indexPaths(fixture.root));
    const closed = vi.spyOn(owned, 'close');
    const opening = vi
      .spyOn(adapter, 'openIndexedStore')
      .mockResolvedValueOnce(owned);
    const inspection = vi.spyOn(status, 'indexStatus');
    try {
      const search = (query: string) =>
        searchWiki(fixture.root, query, { mode: 'keyword', refresh: 'manual' });
      const [one, two, other] = await Promise.all([
        search('orchid'),
        search('missingword'),
        searchWiki(fixture.root, 'orchid', {
          store: borrowed,
          refresh: 'manual',
          mode: 'keyword',
        }),
      ]);
      expect(one).toEqual(other);
      expect(one.documents.length).toBeGreaterThan(0);
      expect(two.documents).toEqual([]);
      expect(inspection).toHaveBeenCalledTimes(1);
      expect(opening).toHaveBeenCalledTimes(1);
      expect(closed).toHaveBeenCalledTimes(1);
      await fixture.write('new.md');
      expect((await search('orchid')).indexNotice?.currency).toBe('stale');
      expect(inspection).toHaveBeenCalledTimes(2);
      expect(await borrowed.searchLex('orchid')).toHaveLength(
        one.documents.length
      );
    } finally {
      inspection.mockRestore();
      opening.mockRestore();
      await borrowed.close();
    }
  });
});

test('one failing query leaves its sibling and other roots independent', async () => {
  await inWorkspace(async (fixture) => {
    await prepareSearch(fixture);
    const other = fixture.root + '/other';
    await fixture.write('other/single.md', '# Orchid\n');
    await indexWiki(other, { embed: deferEmbeddings });
    const [bad, good, isolated] = await Promise.all([
      searchWiki(fixture.root, 'orchid -cold', {
        refresh: 'manual',
        mode: 'semantic',
      }).catch(() => null),
      searchWiki(fixture.root, 'orchid', {
        mode: 'keyword',
        refresh: 'manual',
      }),
      searchWiki(other, 'orchid', { mode: 'keyword', refresh: 'manual' }),
    ]);
    expect(bad).toBeNull();
    expect(good.documents.length).toBeGreaterThan(1);
    expect(isolated.documents.map((hit) => hit.path)).toEqual(['single.md']);
  });
});

test('repeated semantic hits are isolated, keep live notices and expire across an external update', async () => {
  await inWorkspace(async (fixture) => {
    await fixture.write('one.md', '# Orchid\n');
    await indexWiki(fixture.root, { embed: deferEmbeddings });
    const store = await openSearchStore(indexPaths(fixture.root));
    const search = () =>
      searchWiki(fixture.root, 'orchid', {
        refresh: 'manual',
        mode: 'semantic',
        store,
      });
    try {
      const first = await search();
      const hit = firstDocument(first.documents);
      expect(hit).toBeDefined();
      Object.assign(hit.metadata, { title: 'changed by caller' });
      await fixture.write('one.md', '# Cobalt\n');
      const stale = await search();
      expect(stale.documents[0]?.metadata['title']).toBe('Orchid');
      expect(stale.indexNotice?.currency).toBe('stale');
      await indexWiki(fixture.root, { embed: deferEmbeddings });
      expect((await search()).documents).toEqual([]);
    } finally {
      await store.close();
    }
    await expect(search()).rejects.toMatchObject({ code: 'search.failed' });
  });
});

test('only identical model requests reuse a result and keyword stays native', async () => {
  await inWorkspace(async (fixture) => {
    await prepareSearch(fixture);
    const store = await openSearchStore(indexPaths(fixture.root));
    const sdk = await import('../src/search/qmd-search.ts');
    const calls = vi.spyOn(sdk, 'qmdSearch');
    try {
      const query = (type: string, limit: number) =>
        store.search('orchid', {
          mode: 'semantic',
          limit,
          filter: { field: 'type', operator: 'eq', value: type },
        });
      const initial = await query('doc/guide', 2);
      expect(initial).toHaveLength(2);
      expect(await query('doc/guide', 2)).toEqual(initial);
      expect(calls).toHaveBeenCalledTimes(1);
      expect(await query('doc/guide', 1)).toHaveLength(1);
      expect((await query('doc/note', 1))[0]?.path).toBe('notes/note.md');
      await store.searchLex('orchid');
      await store.searchLex('orchid');
      expect(calls).toHaveBeenCalledTimes(5);
    } finally {
      calls.mockRestore();
      await store.close();
    }
  });
});
