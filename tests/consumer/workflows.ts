import { strict as assert } from 'node:assert';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  indexPaths,
  indexWiki,
  moveDocument,
  openSearchStore,
  searchWiki,
  indexStatus,
  validate,
} from '@rileytomasek/agent-wiki';
import type { WikiSearchOptions } from '@rileytomasek/agent-wiki';

const root = resolve('workflow-wiki');
await mkdir(root);
const original = 'guide %20#café.md';
await writeFile(
  resolve(root, original),
  '# Guide\n\n## Care\n\nOrchid winter care.\n'
);
await writeFile(
  resolve(root, 'home.md'),
  '# Home\n\n[Care](guide%20%2520%23caf%C3%A9.md#care)\n'
);
const indexOptions = {
  embed: () =>
    Promise.resolve({ docsProcessed: 0, chunksEmbedded: 0, errors: 0 }),
};
const searchOptions: WikiSearchOptions = {
  mode: 'keyword',
};
assert.equal((await indexStatus(root)).availability, 'absent');
const initial = await searchWiki(root, 'orchid', searchOptions);
assert.equal(initial.documents[0]?.path, original);
assert.equal(initial.indexNotice?.status, 'incomplete');
assert.equal(initial.indexNotice.currency, 'current');
assert.equal((await indexStatus(root)).pendingEmbeddings, 2);
const moved = await moveDocument(root, original, 'archive/guide.md');
assert.equal(moved.complete, true);
assert.equal((await validate(root)).valid, true);
assert.match(
  await readFile(resolve(root, 'home.md'), 'utf8'),
  /archive\/guide\.md#care/u
);
const stale = await searchWiki(root, 'orchid', {
  ...searchOptions,
  refresh: 'manual',
});
assert.equal(stale.documents[0]?.path, original);
assert.equal(stale.indexNotice?.currency, 'stale');
const refreshed = await searchWiki(root, 'orchid', searchOptions);
assert.equal(refreshed.documents[0]?.path, 'archive/guide.md');
assert.equal(refreshed.documents[0].snippet.source, 'index');
const selected = await indexWiki(root, {
  ...indexOptions,
  pattern: 'archive/**/*.md',
});
assert.equal(selected.state.qmd?.totalDocuments, 1);
assert.equal(selected.state.pattern, 'archive/**/*.md');
const store = await openSearchStore(indexPaths(root));
try {
  const ownedOptions = { ...searchOptions, store };
  const first = await searchWiki(root, 'orchid', ownedOptions);
  const repeated = await searchWiki(root, 'orchid', ownedOptions);
  assert.equal(first.documents[0]?.path, 'archive/guide.md');
  assert.deepEqual(repeated, first);
  const guide = resolve(root, 'archive/guide.md');
  await writeFile(guide, '# Updated guide\n\nCobalt greenhouse.\n');
  await writeFile(resolve(root, 'outside.md'), '# Cobalt outside scope\n');
  const changed = await searchWiki(root, 'cobalt', ownedOptions);
  assert.deepEqual(
    changed.documents.map((hit) => hit.path),
    ['archive/guide.md']
  );
  assert.equal(changed.indexNotice?.currency, 'current');
  await rm(guide);
  assert.deepEqual(
    (await searchWiki(root, 'cobalt', ownedOptions)).documents,
    []
  );
  assert.equal((await indexStatus(root)).pattern, 'archive/**/*.md');
} finally {
  await store.close();
}
console.log(`Packaged on-demand search, move, scoped edit and deletion passed`);
