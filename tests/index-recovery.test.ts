import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { indexPaths } from '../src/search/index-paths.ts';
import { indexWiki } from '../src/search/index.ts';
import { indexStatus } from '../src/search/status.ts';
import { deferEmbeddings, indexedHits } from './fixtures/index.ts';
import { inWorkspace } from './fixtures/workspace.ts';

test('rebuild replaces search-derived data while preserving sources and external observations', async () => {
  await inWorkspace(async (fixture) => {
    const source = '# Notes\n\nOrchid care.\n';
    await fixture.write('notes.md', source);
    await fixture.write('.agent-wiki/external/observation.json', 'observation');
    await indexWiki(fixture.root, { embed: deferEmbeddings });
    await writeFile(indexPaths(fixture.root).dbPath, 'corrupt database');
    const result = await indexWiki(fixture.root, {
      rebuild: true,
      embed: deferEmbeddings,
    });
    expect(result.update).toMatchObject({ indexed: 1 });
    expect((await indexStatus(fixture.root)).currency).toBe('current');
    expect((await indexedHits(fixture.root, 'orchid'))[0]?.path).toBe(
      'notes.md'
    );
    expect(await readFile(join(fixture.root, 'notes.md'), 'utf8')).toBe(source);
    expect(
      await readFile(
        join(fixture.root, '.agent-wiki/external/observation.json'),
        'utf8'
      )
    ).toBe('observation');
  });
});
