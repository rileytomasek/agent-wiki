import { readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import {
  indexPaths,
  indexStatus,
  indexWiki,
  openSearchStore,
  type IndexState,
} from '../src/index.ts';
import { deferEmbeddings, indexedHits } from './fixtures/index.ts';
import { readJson } from './fixtures/read-cli.ts';
import { inWorkspace } from './fixtures/workspace.ts';

const pattern = 'records/**/*.md';

test('legacy selections and explicit null from JavaScript cannot silently index the whole wiki', async () => {
  await inWorkspace(async ({ root, write }) => {
    await write('outside.md');
    const legacy = { selections: [pattern], embed: deferEmbeddings };
    await expect(indexWiki(root, legacy)).rejects.toMatchObject({
      code: 'index.pattern-invalid',
    });
    const malformed = {
      ...readJson('{"pattern":null}'),
      embed: deferEmbeddings,
    };
    await expect(indexWiki(root, malformed)).rejects.toMatchObject({
      code: 'index.pattern-invalid',
    });
    expect((await indexStatus(root)).availability).toBe('absent');
  });
});

test('an explicit glob through a symlink cannot replace the previous index during rebuild', async () => {
  await inWorkspace(async (fixture) => {
    const root = join(fixture.root, 'wiki');
    await fixture.write('wiki/existing.md', '# Orchid\n');
    await fixture.write('outside/one.md', '# Violet\n');
    await indexWiki(root, { embed: deferEmbeddings });
    await symlink('../outside', join(root, 'records'));
    await expect(
      indexWiki(root, { pattern, rebuild: true, embed: deferEmbeddings })
    ).rejects.toThrow('symlink');
    expect((await indexedHits(root, 'orchid'))[0]?.path).toBe('existing.md');
    expect(await indexedHits(root, 'violet')).toEqual([]);
  });
});

const stateFailures: readonly {
  readonly name: string;
  readonly replace: (path: string, state: IndexState) => Promise<void>;
}[] = [
  { name: 'missing', replace: (path) => rm(path) },
  { name: 'corrupt', replace: (path) => writeFile(path, '{broken') },
  {
    name: 'legacy',
    replace: (path) =>
      writeFile(path, JSON.stringify({ version: 2, selections: [pattern] })),
  },
  {
    name: 'invalid-pattern',
    replace: (path, state) =>
      writeFile(path, JSON.stringify({ ...state, pattern: '../outside.md' })),
  },
];

test.each(stateFailures)(
  '$name saved pattern cannot silently widen the existing index',
  async ({ replace }) => {
    await inWorkspace(async (fixture) => {
      await fixture.write('records/one.md', '# Record\n\nOrchid record.\n');
      await fixture.write('outside.md', '# Outside\n\nCobalt excluded.\n');
      const first = await indexWiki(fixture.root, {
        pattern,
        embed: deferEmbeddings,
      });
      const statePath = indexPaths(fixture.root).statePath;
      await replace(statePath, first.state);
      await expect(openSearchStore(indexPaths(fixture.root))).rejects.toThrow(
        'wiki index --rebuild <pattern>'
      );
      await expect(
        indexWiki(fixture.root, { embed: deferEmbeddings })
      ).rejects.toMatchObject({ code: 'index.pattern-unknown' });
      await expect(
        indexWiki(fixture.root, { pattern, embed: deferEmbeddings })
      ).rejects.toMatchObject({ code: 'index.pattern-unknown' });
      const recovered = await indexWiki(fixture.root, {
        rebuild: true,
        pattern,
        embed: deferEmbeddings,
      });
      expect(recovered.update?.indexed).toBe(1);
      expect(recovered.state.pattern).toBe(pattern);
      expect(await indexedHits(fixture.root, 'cobalt')).toEqual([]);
    });
  }
);

test.each([
  '',
  'records',
  '../outside.md',
  '/absolute.md',
  'records/../../*.md',
  '!private.md',
  'a.md,b.md',
  '{one,two}.md',
  'records/**/*.txt',
])(
  'unsafe or unsupported pattern %j leaves existing scope and sources intact',
  async (invalid) => {
    await inWorkspace(async (fixture) => {
      const source = '# Record\n\nOrchid record.\n';
      await fixture.write('records/one.md', source);
      await indexWiki(fixture.root, { pattern, embed: deferEmbeddings });
      await expect(
        indexWiki(fixture.root, { pattern: invalid, embed: deferEmbeddings })
      ).rejects.toMatchObject({ code: 'index.pattern-invalid' });
      expect((await indexStatus(fixture.root)).pattern).toBe(pattern);
      expect(await readFile(join(fixture.root, 'records/one.md'), 'utf8')).toBe(
        source
      );
    });
  }
);
