import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test, vi } from 'vitest';

import { searchWiki } from '../src/search/search.ts';
import { lexicalSearch, prepareSearch } from './fixtures/search.ts';
import { inWorkspace } from './fixtures/workspace.ts';

test('manual search reports a missing index without initializing derived state', async () => {
  await inWorkspace(async (fixture) => {
    await fixture.write('source.md');
    await expect(
      searchWiki(fixture.root, 'orchid', {
        refresh: 'manual',
        search: lexicalSearch,
      })
    ).rejects.toMatchObject({
      code: 'search.index-missing',
    });
    await expect(stat(join(fixture.root, '.agent-wiki'))).rejects.toMatchObject(
      { code: 'ENOENT' }
    );
  });
});

test('native query failures remain failures rather than successful empty results', async () => {
  await inWorkspace(async (fixture) => {
    await prepareSearch(fixture);
    const search = vi.fn<() => Promise<never>>(() =>
      Promise.reject(new Error('Native query failure'))
    );
    await expect(
      searchWiki(fixture.root, 'orchid', { refresh: 'manual', search })
    ).rejects.toMatchObject({
      code: 'search.failed',
    });
    expect(search).toHaveBeenCalledTimes(1);
  });
});
