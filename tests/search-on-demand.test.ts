import { once } from 'node:events';
import { rename, rm, truncate } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test, vi } from 'vitest';

import {
  indexPaths,
  indexStatus,
  indexWiki,
  openSearchStore,
  searchWiki,
} from '../src/index.ts';
import { deferEmbeddings } from './fixtures/index.ts';
import { inWorkspace } from './fixtures/workspace.ts';

const keyword = { mode: 'keyword' } as const;

test('concurrent requests share a refresh and current reads skip indexing, including pending vectors', async () => {
  await inWorkspace(async ({ root, write }) => {
    const runs = vi.spyOn(
      await import('../src/search/index-run.ts'),
      'runIndex'
    );
    const proof = vi.spyOn(
      await import('../src/search/verification.ts'),
      'contentHash'
    );
    try {
      await write('first.md', '# Orchid\n');
      const batch = () =>
        Promise.all(
          Array.from({ length: 32 }, () => searchWiki(root, 'orchid', keyword))
        );
      const first = await batch();
      expect(first.every((hit) => hit.documents.length === 1)).toBe(true);
      expect(first[0]?.indexNotice?.message).toContain(
        'next automatic semantic or hybrid'
      );
      await batch();
      expect(runs).toHaveBeenCalledTimes(1);
      await write('second.md', '# Orchid garden\n');
      expect((await batch()).every((hit) => hit.documents.length === 2)).toBe(
        true
      );
      expect(runs).toHaveBeenCalledTimes(2);
      expect(proof).not.toHaveBeenCalled();
    } finally {
      proof.mockRestore();
      runs.mockRestore();
    }
  });
});

test('automatic searches recheck scope after waiting for an explicit writer', async () => {
  await inWorkspace(async ({ root, write }) => {
    await write('private.md', '# Orchid\n');
    await write('records/public.md', '# Orchid\n');
    const writer = new EventTarget();
    const indexing = indexWiki(root, {
      pattern: 'records/**/*.md',
      async embed(store) {
        writer.dispatchEvent(new Event('entered'));
        await once(writer, 'finish');
        return deferEmbeddings(store);
      },
    });
    await once(writer, 'entered');
    const locks = vi.spyOn(
      await import('../src/workspace/write-lock.ts'),
      'acquireWorkspaceLock'
    );
    const query = searchWiki(root, 'orchid', keyword);
    try {
      await vi.waitFor(() => {
        expect(locks).toHaveBeenCalled();
      });
    } finally {
      writer.dispatchEvent(new Event('finish'));
      locks.mockRestore();
    }
    await indexing;
    expect((await query).documents.map((hit) => hit.path)).toEqual([
      'records/public.md',
    ]);
    expect((await indexStatus(root)).pattern).toBe('records/**/*.md');
  });
});

test('an open store sees renames and deletions within the saved scope', async () => {
  await inWorkspace(async ({ root, write }) => {
    await write('draft.md', '# Orchid\n');
    await write('notes/a.md', '# Orchid\n');
    await indexWiki(root, { pattern: 'notes/**/*.md', embed: deferEmbeddings });
    const store = await openSearchStore(indexPaths(root));
    try {
      await rename(join(root, 'notes/a.md'), join(root, 'notes/b.md'));
      const query = () => searchWiki(root, 'orchid', { ...keyword, store });
      expect((await query()).documents.map((hit) => hit.path)).toEqual([
        'notes/b.md',
      ]);
      await rm(join(root, 'notes/b.md'));
      expect((await query()).documents).toEqual([]);
      expect(await store.searchLex('orchid')).toEqual([]);
    } finally {
      await store.close();
    }
  });
});

test('a partial text update rejects the search and retries after repair', async () => {
  await inWorkspace(async ({ root, write }) => {
    await write('a.md', '# Orchid\n');
    const query = () => searchWiki(root, 'orchid', keyword);
    await query();
    await truncate(join(root, 'a.md'), 10 * 1024 * 1024 + 1);
    await expect(query()).rejects.toMatchObject({
      code: 'search.refresh-failed',
    });
    await write('a.md', '# Iris\n');
    expect((await query()).documents).toEqual([]);
    expect((await indexStatus(root)).currency).toBe('current');
  });
});
