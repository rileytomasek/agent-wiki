import { resolve } from 'node:path';

import { OperationError } from '../operations/errors.ts';
import { inspectPath } from '../workspace/io.ts';
import { acquireWorkspaceLock } from '../workspace/write-lock.ts';
import { indexPattern, allMarkdown } from './currency.ts';
import { indexPaths } from './index-paths.ts';
import { runIndex } from './index-run.ts';
import { readIndexState } from './index-state.ts';
import type { IndexOptions, IndexResult } from './index-types.ts';

/** Indexing is explicit; readers and status never call this coordinator. */
export async function indexWiki(
  root: string,
  options: IndexOptions = {}
): Promise<IndexResult> {
  const absolute = resolve(root);
  const lock = await acquireWorkspaceLock(absolute);
  try {
    const previous = await readIndexState(absolute);
    if ('selections' in options)
      throw new OperationError(
        'index.pattern-invalid',
        'Use pattern instead of selections.'
      );
    if (
      previous.state === null &&
      (options.pattern === undefined || options.rebuild !== true) &&
      (previous.diagnostics.length > 0 ||
        (await inspectPath(indexPaths(absolute).dbPath)) !== null)
    )
      throw new OperationError(
        'index.pattern-unknown',
        'Index pattern unavailable. Run wiki index --rebuild <pattern> (. selects the whole wiki).'
      );
    const pattern = indexPattern(
      defaultPattern(options.pattern, previous.state)
    );
    return await runIndex(absolute, options, pattern);
  } finally {
    await lock.release();
  }
}

function defaultPattern(
  pattern: string | undefined,
  state: { readonly pattern: string } | null
): string {
  if (pattern !== undefined) return pattern;
  return state?.pattern ?? allMarkdown;
}
