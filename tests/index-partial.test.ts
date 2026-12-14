import { rm, symlink, truncate } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { indexStatus, indexWiki, readDocument } from '../src/index.ts';
import { deferEmbeddings, indexedHits } from './fixtures/index.ts';
import { inWorkspace } from './fixtures/workspace.ts';

const options = { embed: deferEmbeddings };

test('processor failures retain the previous searchable record while other sources reconcile', async () => {
  await inWorkspace(async (fixture) => {
    await fixture.write('retained.md', '# Retained\n\nOrchid original.\n');
    await fixture.write('gone.md', '# Gone\n\nCobalt removed.\n');
    await indexWiki(fixture.root, options);
    await rm(join(fixture.root, 'gone.md'));
    const path = join(fixture.root, 'retained.md');
    await truncate(path, 10 * 1024 * 1024 + 1);
    await fixture.write('added.md', '# Added\n\nNew violet copy.\n');
    const result = await indexWiki(fixture.root, options);
    expect(result.complete).toBe(false);
    expect(result.update).toMatchObject({ indexed: 1, removed: 1, skipped: 1 });
    expect(result.diagnostics[0]?.message).toContain('10 MiB');
    expect((await indexStatus(fixture.root)).currency).not.toBe('current');
    expect((await indexedHits(fixture.root, 'orchid'))[0]?.path).toBe(
      'retained.md'
    );
    expect((await indexedHits(fixture.root, 'violet'))[0]?.path).toBe(
      'added.md'
    );
    expect(await indexedHits(fixture.root, 'cobalt')).toEqual([]);
    await fixture.write('retained.md', '# Recovered\n\nAmber replacement.\n');
    expect((await indexWiki(fixture.root, options)).update).toMatchObject({
      skipped: 0,
      updated: 1,
    });
    expect((await indexedHits(fixture.root, 'amber'))[0]?.path).toBe(
      'retained.md'
    );
    expect(await indexedHits(fixture.root, 'orchid')).toEqual([]);
    expect((await indexStatus(fixture.root)).currency).toBe('current');
  });
});

test('direct indexing skips symlinks and hidden files while current reads can still use in-root file links', async () => {
  await inWorkspace(async (fixture) => {
    const root = join(fixture.root, 'wiki');
    await fixture.write('wiki/actual.md', '# Orchid\n');
    await fixture.write('wiki/.hidden/doc.md', '# Orchid\n');
    await fixture.write('wiki/vendor/doc.md', '# Orchid\n');
    await fixture.write('outside/doc.md', '# Orchid\n');
    await symlink('actual.md', join(root, 'inside.md'));
    await symlink('../outside/doc.md', join(root, 'outside.md'));
    await symlink('../outside', join(root, 'external'));
    expect((await readDocument(root, 'inside.md')).source).toBe('# Orchid\n');
    const refreshed = await indexWiki(root, options);
    expect(refreshed.update?.indexed).toBe(1);
    expect(
      refreshed.diagnostics
        .filter((d) => d.code === 'index.symlink')
        .map((d) => d.path)
        .toSorted()
    ).toEqual(['inside.md', 'outside.md']);
    expect((await indexedHits(root, 'orchid')).map((hit) => hit.path)).toEqual([
      'actual.md',
    ]);
    expect((await indexStatus(root)).currency).toBe('current');
  });
});
