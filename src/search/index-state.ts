import { readFile } from 'node:fs/promises';

import type { Diagnostic } from '../documents/types.ts';
import { OperationError } from '../operations/errors.ts';
import { isRecord } from '../workspace/cache-shapes.ts';
import { atomicWrite, cacheDirectory } from '../workspace/derived.ts';
import { inspectPath, operationProblem } from '../workspace/io.ts';
import { indexPattern } from './currency.ts';
import { indexPaths } from './index-paths.ts';
import type { IndexState } from './index-types.ts';

export type SavedState = IndexState & { readonly verification?: string };

interface StateRead {
  readonly state: SavedState | null;
  readonly diagnostics: readonly Diagnostic[];
}

function isStatus(value: unknown): value is IndexState['qmd'] {
  return (
    value === null ||
    (isRecord(value) &&
      typeof value['totalDocuments'] === 'number' &&
      typeof value['needsEmbedding'] === 'number' &&
      typeof value['pendingMetadata'] === 'number' &&
      typeof value['hasVectorIndex'] === 'boolean')
  );
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function parseIndexState(value: unknown): SavedState | undefined {
  if (!isRecord(value)) return undefined;
  const { version, pattern, complete, digest, updatedAt, qmd } = value;
  if (
    version !== 3 ||
    typeof pattern !== 'string' ||
    typeof complete !== 'boolean' ||
    !nullableString(digest) ||
    !nullableString(updatedAt) ||
    !isStatus(qmd)
  )
    return undefined;
  return {
    version,
    pattern: indexPattern(pattern),
    ...(typeof value['verification'] === 'string'
      ? { verification: value['verification'] }
      : {}),
    complete,
    digest,
    updatedAt,
    qmd,
  };
}

/** Never infer whole-wiki scope from an unreadable or legacy managed index. */
export async function savedIndex(root: string): Promise<SavedState | null> {
  const saved = await readIndexState(root);
  if (saved.state !== null) return saved.state;
  if (
    saved.diagnostics.length > 0 ||
    (await inspectPath(indexPaths(root).dbPath)) !== null
  )
    throw new OperationError(
      'index.pattern-unknown',
      'Index pattern unavailable. Run wiki index --rebuild <pattern> (. selects the whole wiki).'
    );
  return null;
}

export async function readIndexState(root: string): Promise<StateRead> {
  const path = indexPaths(root).statePath;
  try {
    if ((await cacheDirectory(root, false)) === null)
      return { state: null, diagnostics: [] };
    const info = await inspectPath(path);
    if (info === null) return { state: null, diagnostics: [] };
    if (!info.isFile()) throw new Error('Index state must be a regular file');
    const value: unknown = JSON.parse(await readFile(path, 'utf8'));
    const state = parseIndexState(value);
    if (state === undefined)
      throw new Error('Index state is invalid or incompatible');
    return { state, diagnostics: [] };
  } catch (error) {
    return {
      state: null,
      diagnostics: [operationProblem('index.state', path, error)],
    };
  }
}

export async function writeIndexState(
  root: string,
  state: SavedState
): Promise<void> {
  await cacheDirectory(root, true);
  await atomicWrite(indexPaths(root).statePath, `${JSON.stringify(state)}\n`);
}
