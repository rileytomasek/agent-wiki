import { strict as assert } from 'node:assert';
import { hash } from 'node:crypto';
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

import {
  indexPaths,
  indexWiki,
  openSearchStore,
  searchWiki,
} from '../src/index.ts';
import {
  benchmarkDocuments,
  writeBenchmarkCorpus,
} from './benchmark-corpus.ts';

const options = {
  embed: () =>
    Promise.resolve({ docsProcessed: 0, chunksEmbedded: 0, errors: 0 }),
};
const queries = Array.from({ length: 32 }, (_, i) => String(400 + i));

async function measure(run: () => Promise<unknown>, samples = 11) {
  const times: number[] = [];
  async function sample(): Promise<void> {
    const start = performance.now();
    await run();
    times.push(performance.now() - start);
    if (times.length < samples) await sample();
  }
  await sample();
  const sorted = times.toSorted((a, b) => a - b);
  return { medianMs: sorted[Math.floor(samples / 2)], samplesMs: times };
}

async function queriesBenchmark(root: string) {
  const store = await openSearchStore(indexPaths(root));
  const keyword = { mode: 'keyword', limit: 5 } as const;
  const batch = (borrow: boolean) =>
    Promise.all(
      queries.map((query) =>
        searchWiki(root, query, borrow ? { ...keyword, store } : keyword)
      )
    );
  try {
    const expected = await batch(false);
    assert.ok(expected.every((result) => result.documents.length > 0));
    assert.deepEqual(await batch(true), expected);
    return {
      resultHash: hash('sha256', JSON.stringify(expected)),
      singleKeyword: await measure(() => searchWiki(root, '409', keyword)),
      parallelKeyword: await measure(() => batch(false)),
      parallelKeywordBorrowed: await measure(() => batch(true)),
    };
  } finally {
    await store.close();
  }
}

async function onDemandBenchmark(root: string) {
  const keyword = { mode: 'keyword', limit: 5 } as const;
  const first = await measure(async () => {
    const hits = await searchWiki(root, '409', keyword);
    assert.equal(hits.documents[0]?.path, 'group-4/note-409.md');
  }, 1);
  const store = await openSearchStore(indexPaths(root));
  try {
    const query = (refresh: 'manual' | 'auto') =>
      searchWiki(root, '409', { ...keyword, store, refresh });
    const expected = await query('manual');
    assert.deepEqual((await query('auto')).documents, expected.documents);
    const manual = await measure(() => query('manual'), 31);
    const current = await measure(() => query('auto'), 31);
    let sequence = 0;
    const edited = await measure(async () => {
      const term = 'freshnessprobe' + String(sequence++);
      await appendFile(join(root, 'group-0/note-0.md'), '\n' + term + '\n');
      const hits = await searchWiki(root, term, { ...keyword, store });
      assert.equal(hits.documents[0]?.path, 'group-0/note-0.md');
    }, 7);
    return { first, manual, current, edited };
  } finally {
    await store.close();
  }
}

async function indexBenchmark(root: string) {
  const cold = await measure(async () => {
    const result = await indexWiki(root, {
      ...options,
      rebuild: true,
      pattern: '.',
    });
    assert.equal(result.update?.indexed, benchmarkDocuments);
  }, 3);
  const unchanged = await measure(async () => {
    const result = await indexWiki(root, options);
    assert.equal(result.update?.unchanged, benchmarkDocuments);
  });
  const edit = await measure(async () => {
    await appendFile(join(root, 'group-0/note-0.md'), '\nNew growth.\n');
    const result = await indexWiki(root, options);
    assert.equal(result.update?.updated, 1);
  }, 5);
  return { cold, unchanged, edit };
}

async function modelBenchmark(root: string) {
  process.env['XDG_CACHE_HOME'] = resolve('.cache/model-smoke');
  const documents = [
    'Winter orchids need indirect daylight. Keep roots warm in the cold.',
    'Store a daily backup of SQLite data.',
    'Piano lessons need a metronome.',
  ];
  await Promise.all(
    documents.map((body, i) =>
      writeFile(
        join(root, String(i) + '.md'),
        '# Topic ' + String(i) + '\n\n' + body
      )
    )
  );
  assert.equal((await indexWiki(root)).complete, true);
  const store = await openSearchStore(indexPaths(root));
  try {
    const probe = async (mode: 'semantic' | 'hybrid') => {
      const query = () =>
        searchWiki(root, 'winter orchids in cold weather', {
          store,
          mode,
          limit: 2,
        });
      const first = await query();
      assert.equal(first.documents[0]?.path, '0.md');
      const repeat = await measure(async () => {
        assert.deepEqual(await query(), first);
      }, 5);
      return { repeat, paths: first.documents.map((hit) => hit.path) };
    };
    return { semantic: await probe('semantic'), hybrid: await probe('hybrid') };
  } finally {
    await store.close();
  }
}

const root = await mkdtemp(join(tmpdir(), 'agent-wiki-perf-'));
try {
  if (process.argv.includes('--on-demand')) {
    const sourceBytes = await writeBenchmarkCorpus(root);
    const timings = await onDemandBenchmark(root);
    console.log(
      JSON.stringify(
        {
          node: process.version,
          cpu: cpus()[0]?.model,
          documents: benchmarkDocuments,
          sourceBytes,
          method:
            'Keyword. First includes QMD import and index creation. Manual and current use an open store. Edited includes appending one unique term and checking its retrieval.',
          timings,
        },
        null,
        2
      )
    );
  } else if (process.argv.includes('--models')) {
    console.log(JSON.stringify(await modelBenchmark(root), null, 2));
  } else {
    const sourceBytes = await writeBenchmarkCorpus(root);
    const indexing = await indexBenchmark(root);
    const search = await queriesBenchmark(root);
    console.log(
      JSON.stringify(
        {
          node: process.version,
          cpu: cpus()[0]?.model,
          platform: process.platform,
          corpus: { documents: benchmarkDocuments, sourceBytes },
          method:
            'Text indexing with embeddings deferred. Single request and concurrent distinct keyword queries. Milliseconds per operation or entire batch. No inference.',
          queries,
          indexing,
          search,
        },
        null,
        2
      )
    );
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
