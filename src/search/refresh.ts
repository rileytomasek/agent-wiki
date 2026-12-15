import { setTimeout as delay } from 'node:timers/promises';

import { OperationError } from '../operations/errors.ts';
import { acquireWorkspaceLock } from '../workspace/write-lock.ts';
import { allMarkdown } from './currency.ts';
import { runIndex } from './index-run.ts';
import { savedIndex } from './index-state.ts';
import type { IndexStatusResult } from './index-types.ts';
import { indexRecoveryCommand } from './recovery.ts';
import { indexStatus } from './status.ts';
import type { SearchMode } from './types.ts';

type Target = 'manual' | 'text' | 'full';

export function refreshTarget(refresh: unknown, mode?: SearchMode): Target {
  if (refresh === 'manual') return 'manual';
  if (refresh !== undefined && refresh !== 'auto')
    throw new OperationError(
      'search.refresh-invalid',
      'Refresh must be auto or manual'
    );
  return mode === 'keyword' ? 'text' : 'full';
}

function ready(status: IndexStatusResult, target: Target) {
  if (status.status === 'unknown')
    throw new OperationError(
      'search.index-unavailable',
      `Cannot verify the search index. Run wiki status for details or ${indexRecoveryCommand(status)} for recovery.`
    );
  return (
    status.currency === 'current' && (target === 'text' || status.indexComplete)
  );
}

// Another process can be indexing or moving files. Never take over a writer's lock.
async function waitForWriter(root: string, deadline: number) {
  try {
    return await acquireWorkspaceLock(root);
  } catch (error) {
    if (
      !(error instanceof OperationError) ||
      error.code !== 'workspace.locked' ||
      Date.now() >= deadline
    )
      throw error;
    await delay(100);
    return waitForWriter(root, deadline);
  }
}

async function refreshIndex(root: string, target: 'full' | 'text') {
  const lock = await waitForWriter(root, Date.now() + 60_000);
  try {
    // A writer may have finished or changed scope since our first inspection.
    const status = await indexStatus(root);
    if (ready(status, target)) return status;
    const previous = await savedIndex(root);
    const result = await runIndex(
      root,
      { auto: target },
      previous?.pattern ?? allMarkdown,
      previous
    );
    const problem = result.diagnostics.find(
      (diagnostic) => diagnostic.code === 'index.update'
    );
    if (problem)
      throw new OperationError(
        'search.refresh-failed',
        `Search refresh failed: ${problem.message}`
      );
    const updated = await indexStatus(root);
    if (!ready(updated, target))
      throw new OperationError(
        'search.refresh-failed',
        'Sources changed during refresh. Retry the search.'
      );
    return updated;
  } finally {
    await lock.release();
  }
}

const writers = new Map<string, Promise<IndexStatusResult>>();

export async function searchStatus(
  root: string,
  target: Target
): Promise<IndexStatusResult> {
  if (target === 'manual') return indexStatus(root);
  const status = await (writers.get(root) ?? indexStatus(root));
  // A first-time writer can create the database between the state and header
  // reads. Confirm unknown state under the lock before reporting lost scope.
  if (status.status !== 'unknown' && ready(status, target)) return status;
  const running = writers.get(root);
  if (running) {
    const updated = await running;
    if (ready(updated, target)) return updated;
    return searchStatus(root, target);
  }
  const task = refreshIndex(root, target);
  writers.set(root, task);
  try {
    return await task;
  } finally {
    writers.delete(root);
  }
}
