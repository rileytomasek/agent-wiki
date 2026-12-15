import { readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { showDocument } from '../src/operations/show.ts';
import { indexPaths } from '../src/search/index-paths.ts';
import { indexWiki } from '../src/search/index.ts';
import { searchWiki } from '../src/search/search.ts';
import { deferEmbeddings } from './fixtures/index.ts';
import {
  firstDocument,
  lexicalSearch,
  prepareSearch,
  searchClock,
} from './fixtures/search.ts';
import { inWorkspace } from './fixtures/workspace.ts';

test('manual searches after edits, deletions and moves keep indexed paths, titles, snippets and review dates usable', async () => {
  await inWorkspace(async (fixture) => {
    await prepareSearch(fixture);
    const before = await searchWiki(fixture.root, 'orchid', {
      refresh: 'manual',
      search: lexicalSearch,
      clock: searchClock,
    });
    const recorded = await readFile(indexPaths(fixture.root).statePath, 'utf8');
    await fixture.write(
      'guides/literal %20# café.md',
      '---\nstale_after: 2999-01-01\n---\n# Changed title\n\nCobalt current body.\n'
    );
    await rm(join(fixture.root, 'guides/old.md'));
    await rename(
      join(fixture.root, 'guides/future.md'),
      join(fixture.root, 'guides/moved.md')
    );
    const after = await searchWiki(fixture.root, 'orchid', {
      refresh: 'manual',
      search: lexicalSearch,
      clock: searchClock,
    });
    expect(after.documents).toEqual(before.documents);
    expect(after.indexNotice?.message).toContain('source currency is stale');
    expect(after.indexNotice?.recoveryCommand).toBe('wiki index');
    expect(after.complete).toBe(true);
    expect(await readFile(indexPaths(fixture.root).statePath, 'utf8')).toBe(
      recorded
    );
    const current = await showDocument(
      fixture.root,
      'guides/literal %20# café.md',
      { clock: searchClock }
    );
    expect(current.document.title).toBe('Changed title');
    expect(current.document.review.stale).toBe(false);
    expect(current.content).toContain('Cobalt current body.');
  });
});

test.each(['auto', 'manual'] as const)(
  '%s search refuses missing or incompatible state before opening the database',
  async (refresh) => {
    await inWorkspace(async (fixture) => {
      await prepareSearch(fixture);
      const { statePath, dbPath } = indexPaths(fixture.root);
      const database = await readFile(dbPath);
      await fixture.write('.agent-wiki/cache/index-state.json', '{invalid');
      await expect(
        searchWiki(fixture.root, 'orchid', { mode: 'keyword', refresh })
      ).rejects.toMatchObject({ code: 'search.index-unavailable' });
      await rm(statePath);
      await expect(
        searchWiki(fixture.root, 'orchid', { mode: 'keyword', refresh })
      ).rejects.toMatchObject({ code: 'search.index-unavailable' });
      expect(await readFile(dbPath)).toEqual(database);
    });
  }
);

test('tolerantly indexed content uses native metadata-only snippets and omits custom enrichment', async () => {
  await inWorkspace(async (fixture) => {
    await fixture.write(
      'notes.md',
      '---\ntype: doc/guide\naliases: [sentinelmetadata]\nemail: invalid\nunknown: value\n---\n# Usable notes\n\nOrdinary text.\n'
    );
    await indexWiki(fixture.root, { embed: deferEmbeddings });
    const result = await searchWiki(fixture.root, 'sentinelmetadata', {
      mode: 'keyword',
      filters: { type: 'doc/guide' },
    });
    const document = firstDocument(result.documents);
    expect(document.metadata['email']).toBeUndefined();
    expect(document.metadata['unknown']).toBeUndefined();
    expect(document.snippet.source).toBe('index');
    expect(document.snippet.text).toContain('sentinelmetadata');
    expect(document).not.toHaveProperty('headingContext');
    expect(document).not.toHaveProperty('footnotes');
    expect(document).not.toHaveProperty('line');
    expect(document).not.toHaveProperty('body');
  });
});
