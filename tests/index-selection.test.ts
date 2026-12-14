import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import {
  indexPaths,
  indexStatus,
  openSearchStore,
  indexWiki,
  readDocument,
  validate,
} from '../src/index.ts';
import { deferEmbeddings, indexedHits } from './fixtures/index.ts';
import { inWorkspace } from './fixtures/workspace.ts';

const pattern = 'records/**/*.md';

test('a scoped index retains repository-relative identities and the full reference boundary', async () => {
  await inWorkspace(async (fixture) => {
    await fixture.write('docs/guide.md', '# Guide\n\nOrchid documentation.\n');
    await fixture.write('assets/chart.svg', '<svg/>');
    const source =
      '---\nabout: [../docs/guide.md]\n---\n# Record\n\nOrchid record. [Chart](../assets/chart.svg)\n';
    await fixture.write('records/one.md', source);
    const result = await indexWiki(fixture.root, {
      pattern,
      embed: deferEmbeddings,
    });
    expect(result.update).toMatchObject({ indexed: 1 });
    expect(result.state).toMatchObject({
      pattern,
      qmd: { totalDocuments: 1 },
    });
    const hits = await indexedHits(fixture.root, 'orchid');
    expect(hits.map((hit) => hit.path)).toEqual(['records/one.md']);
    expect(hits[0]?.metadata['about']).toEqual(['docs/guide.md']);
    expect((await validate(fixture.root, ['records'])).valid).toBe(true);
    expect((await readDocument(fixture.root, 'records/one.md')).source).toBe(
      source
    );
    expect(
      (await readDocument(fixture.root, 'docs/guide.md')).source
    ).toContain('documentation');
  });
});

test('unselected edits, additions and deletions do not change index currency', async () => {
  await inWorkspace(async (fixture) => {
    await fixture.write('records/one.md', '# Record\n\nOrchid record.\n');
    await fixture.write('docs/guide.md');
    await fixture.write('removed.md');
    await indexWiki(fixture.root, { pattern, embed: deferEmbeddings });
    await fixture.write('docs/guide.md', '# Changed\n');
    await fixture.write('added.md');
    await rm(join(fixture.root, 'removed.md'));
    expect(await indexStatus(fixture.root)).toMatchObject({
      pattern,
      currency: 'current',
      complete: true,
    });
    const repeated = await indexWiki(fixture.root, { embed: deferEmbeddings });
    expect(repeated.update).toMatchObject({
      unchanged: 1,
      indexed: 0,
      removed: 0,
    });
    expect(repeated.state.qmd?.totalDocuments).toBe(1);
  });
});

test('the saved pattern refreshes changed records and removes the final matching record', async () => {
  await inWorkspace(async (fixture) => {
    await fixture.write('records/one.md', '# Record\n\nOrchid original.\n');
    await fixture.write('outside.md', '# Outside\n\nOrchid excluded.\n');
    await indexWiki(fixture.root, { pattern, embed: deferEmbeddings });
    await fixture.write('records/one.md', '# Record\n\nAmber replacement.\n');
    expect((await indexStatus(fixture.root)).currency).toBe('stale');
    expect(
      (await readDocument(fixture.root, 'records/one.md')).source
    ).toContain('Amber');
    expect(await indexedHits(fixture.root, 'amber')).toEqual([]);
    expect(
      (await indexWiki(fixture.root, { embed: deferEmbeddings })).update
        ?.updated
    ).toBe(1);
    const rebuilt = await indexWiki(fixture.root, {
      rebuild: true,
      embed: deferEmbeddings,
    });
    expect(rebuilt.state.pattern).toBe(pattern);
    expect(rebuilt.update?.indexed).toBe(1);
    expect(await indexedHits(fixture.root, 'orchid')).toEqual([]);
    await rm(join(fixture.root, 'records/one.md'));
    expect((await indexStatus(fixture.root)).currency).toBe('stale');
    const empty = await indexWiki(fixture.root);
    expect(empty).toMatchObject({ complete: true, update: { removed: 1 } });
    expect(empty.state.pattern).toBe(pattern);
    expect(await indexedHits(fixture.root, 'orchid')).toEqual([]);
    await fixture.write('records/new.md', '# New\n\nViolet addition.\n');
    expect((await indexStatus(fixture.root)).currency).toBe('stale');
    expect(
      (await indexWiki(fixture.root, { embed: deferEmbeddings })).update
        ?.indexed
    ).toBe(1);
  });
});

test('scope changes remove out-of-scope hits and dot restores the whole collection', async () => {
  await inWorkspace(async (fixture) => {
    await fixture.write('records/one.md', '# Record\n\nOrchid record.\n');
    await fixture.write('docs/guide.md', '# Guide\n\nOrchid guide.\n');
    await fixture.write('notes.md', '# Notes\n\nOrchid notes.\n');
    await indexWiki(fixture.root, {
      pattern,
      embed: deferEmbeddings,
    });
    const changed = await indexWiki(fixture.root, {
      pattern: 'docs/**/*.md',
      embed: deferEmbeddings,
    });
    expect(changed.state.pattern).toBe('docs/**/*.md');
    expect(changed.update).toMatchObject({ indexed: 1, removed: 1 });
    expect(
      (await indexedHits(fixture.root, 'orchid'))
        .map((hit) => hit.path)
        .toSorted()
    ).toEqual(['docs/guide.md']);
    expect((await indexStatus(fixture.root)).currency).toBe('current');
    const all = await indexWiki(fixture.root, {
      pattern: '.',
      embed: deferEmbeddings,
    });
    expect(all.update).toMatchObject({ indexed: 2, unchanged: 1 });
    expect(all.state.pattern).toBe('**/*.md');
    expect(await indexedHits(fixture.root, 'orchid')).toHaveLength(3);
  });
});

test('an open store respects a later narrowing of the QMD collection', async () => {
  await inWorkspace(async ({ root, write }) => {
    await write('records/one.md');
    await write('outside.md');
    await indexWiki(root, { embed: deferEmbeddings });
    const store = await openSearchStore(indexPaths(root));
    try {
      await indexWiki(root, { pattern, embed: deferEmbeddings });
      expect(await store.update()).toMatchObject({ unchanged: 1, indexed: 0 });
      expect((await store.status()).totalDocuments).toBe(1);
    } finally {
      await store.close();
    }
  });
});
