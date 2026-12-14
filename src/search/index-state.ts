import { readFile } from 'node:fs/promises';

import type { Diagnostic } from '../documents/types.ts';
import { atomicWrite, cacheDirectory } from '../workspace/derived.ts';
import { inspectPath, operationProblem } from '../workspace/io.ts';
import { indexPattern } from './currency.ts';
import { indexPaths } from './index-paths.ts';
import type { IndexState } from './index-types.ts';
export interface StateRead {
  readonly state: IndexState | null;
  readonly diagnostics: readonly Diagnostic[];
}

function isStatus(value: unknown): value is IndexState['qmd'] {
  if (value === null) return true;
  if (typeof value !== 'object') return false;
  return (
    'totalDocuments' in value &&
    typeof value.totalDocuments === 'number' &&
    'needsEmbedding' in value &&
    typeof value.needsEmbedding === 'number' &&
    'pendingMetadata' in value &&
    typeof value.pendingMetadata === 'number' &&
    'hasVectorIndex' in value &&
    typeof value.hasVectorIndex === 'boolean'
  );
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function header(
  value: unknown
): value is Pick<IndexState, 'version' | 'pattern' | 'complete'> {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('version' in value) ||
    value.version !== 3
  )
    return false;
  return (
    'pattern' in value &&
    typeof value.pattern === 'string' &&
    'complete' in value &&
    typeof value.complete === 'boolean'
  );
}
function parseIndexState(value: unknown): IndexState | undefined {
  if (!header(value)) return undefined;
  if (
    !('digest' in value) ||
    !('updatedAt' in value) ||
    !('qmd' in value) ||
    !isStatus(value.qmd)
  )
    return undefined;
  const { digest, updatedAt, qmd } = value;
  if (!nullableString(digest)) return undefined;
  if (!nullableString(updatedAt)) return undefined;
  return {
    version: 3,
    pattern: indexPattern(value.pattern),
    complete: value.complete,
    digest,
    updatedAt,
    qmd,
  };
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
  state: IndexState
): Promise<void> {
  await cacheDirectory(root, true);
  await atomicWrite(indexPaths(root).statePath, `${JSON.stringify(state)}\n`);
}
