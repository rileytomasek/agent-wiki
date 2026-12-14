import { copyFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test, vi } from 'vitest';

import { indexWiki, indexPaths, openSearchStore } from '../src/index.ts';
import { deferEmbeddings, indexedHits } from './fixtures/index.ts';
import { inWorkspace } from './fixtures/workspace.ts';

const options = { embed: deferEmbeddings };

test('verified text skips the native collection update but still retries embeddings', async () => {
  await inWorkspace(async (fixture) => {
    await fixture.write('one.md', '# Orchid\n');
    await indexWiki(fixture.root, options);
    const processor = await import('../src/search/processor.ts');
    const registered = vi.spyOn(processor, 'wikiProcessor');
    const embed = vi.fn<typeof deferEmbeddings>(deferEmbeddings);
    try {
      const repeated = await indexWiki(fixture.root, { embed });
      expect(repeated.update).toMatchObject({
        unchanged: 1,
        needsEmbedding: 1,
      });
      expect(registered).not.toHaveBeenCalled();
      expect(embed).toHaveBeenCalledTimes(1);
      expect(repeated.complete).toBe(false);
      await indexWiki(fixture.root, { ...options, rebuild: true });
      expect(registered).toHaveBeenCalledTimes(1);
    } finally {
      registered.mockRestore();
    }
  });
});

test('a different database cannot inherit an unchanged source proof', async () => {
  await inWorkspace(async (fixture) => {
    await fixture.write('left/one.md', '# Orchid\n');
    await fixture.write('right/two.md', '# Cobalt\n');
    const left = join(fixture.root, 'left');
    const right = join(fixture.root, 'right');
    await indexWiki(left, options);
    await indexWiki(right, options);
    await copyFile(indexPaths(right).dbPath, indexPaths(left).dbPath);
    const refused = await indexWiki(left, options);
    expect(refused.update).toBeNull();
    expect(refused.diagnostics[0]?.message).toContain(
      'dedicated wiki database'
    );
  });
});

test('a low-level scope change invalidates text reuse even while SQLite is open', async () => {
  await inWorkspace(async (fixture) => {
    await fixture.write('one.md', '# Orchid\n');
    await indexWiki(fixture.root, options);
    const other = await openSearchStore(
      indexPaths(fixture.root),
      'other/**/*.md'
    );
    try {
      expect((await other.update()).removed).toBe(1);
      await indexWiki(fixture.root, options);
      expect(await indexedHits(fixture.root, 'orchid')).toHaveLength(1);
    } finally {
      await other.close();
    }
  });
});

test('identical stat observations cannot hide different input bytes', async () => {
  await inWorkspace(async (fixture) => {
    const currency = await import('../src/search/currency.ts');
    await fixture.write('one.md', '# Orchid\n');
    await indexWiki(fixture.root, options);
    const before = await currency.scanSources(
      fixture.root,
      currency.allMarkdown
    );
    await fixture.write('one.md', '# Cobalt\n');
    const scan = vi
      .spyOn(currency, 'scanSources')
      .mockResolvedValueOnce(before);
    try {
      const result = await indexWiki(fixture.root, options);
      expect(result.update?.updated).toBe(1);
      expect(await indexedHits(fixture.root, 'cobalt')).toHaveLength(1);
    } finally {
      scan.mockRestore();
    }
  });
});
