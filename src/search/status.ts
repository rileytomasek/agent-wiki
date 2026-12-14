import { resolve } from 'node:path';

import type { Diagnostic } from '../documents/types.ts';
import { operationProblem } from '../workspace/io.ts';
import { sourceDigest } from './currency.ts';
import { databaseExists } from './index-paths.ts';
import { readIndexState } from './index-state.ts';
import type { IndexStatusResult, IndexState } from './index-types.ts';

function summary(
  availability: IndexStatusResult['availability'],
  currency: IndexStatusResult['currency'],
  complete: boolean
): IndexStatusResult['status'] {
  if (availability === 'absent') return 'absent';
  if (availability === 'unknown') return 'unknown';
  return complete ? currency : 'incomplete';
}

/** Inspect the last refresh without starting QMD or loading models. */
export async function indexStatus(root: string): Promise<IndexStatusResult> {
  const absolute = resolve(root);
  const record = await readIndexState(absolute);
  const { state } = record;
  const diagnostics = [...record.diagnostics];
  const { availability, currency } = await inspectIndex(
    absolute,
    state,
    diagnostics
  );
  const indexComplete = availability === 'present' && state?.complete === true;
  return {
    root: absolute,
    availability,
    currency,
    indexComplete,
    status:
      diagnostics.length > 0
        ? 'unknown'
        : summary(availability, currency, indexComplete),
    complete: diagnostics.length === 0,
    ...recorded(state),
    diagnostics,
  };
}

async function inspectIndex(
  absolute: string,
  state: IndexState | null,
  diagnostics: Diagnostic[]
) {
  let availability: IndexStatusResult['availability'] = 'unknown';
  let currency: IndexStatusResult['currency'] = 'unknown';
  try {
    availability = (await databaseExists(absolute)) ? 'present' : 'absent';
    if (availability === 'present' && !state)
      throw new Error(
        'Missing index state. Run wiki index --rebuild <pattern>.'
      );
    if (state !== null && state.digest !== null && availability === 'present')
      currency =
        (await sourceDigest(absolute, state.pattern)) === state.digest
          ? 'current'
          : 'stale';
  } catch (error) {
    diagnostics.push(operationProblem('index.status', absolute, error));
  }
  return { availability, currency };
}

function recorded(state: IndexState | null) {
  return {
    pattern: state?.pattern ?? null,
    pendingEmbeddings: state?.qmd?.needsEmbedding ?? null,
    updatedAt: state?.updatedAt ?? null,
  };
}
