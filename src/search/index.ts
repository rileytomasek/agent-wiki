import { resolve } from 'node:path';

import { OperationError } from '../operations/errors.ts';
import { acquireWorkspaceLock } from '../workspace/write-lock.ts';
import { allMarkdown, indexPattern } from './currency.ts';
import { runIndex } from './index-run.ts';
import { savedIndex } from './index-state.ts';
import type { IndexOptions, IndexResult } from './index-types.ts';

/** Indexing is explicit; readers and status never call this coordinator. */
export async function indexWiki(
  root: string,
  options: IndexOptions = {}
): Promise<IndexResult> {
  const absolute = resolve(root);
  const lock = await acquireWorkspaceLock(absolute);
  try {
    if ('selections' in options)
      throw new OperationError(
        'index.pattern-invalid',
        'Use pattern instead of selections.'
      );
    const { pattern, rebuild } = options;
    const previous =
      rebuild === true && pattern !== undefined
        ? null
        : await savedIndex(absolute);
    const scope =
      pattern === undefined
        ? (previous?.pattern ?? allMarkdown)
        : indexPattern(pattern);
    return await runIndex(absolute, options, scope, previous);
  } finally {
    await lock.release();
  }
}
