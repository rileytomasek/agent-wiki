import { Buffer } from 'node:buffer';

import type { DocumentProcessor } from '@tobilu/qmd';

import { parseDocument } from '../documents/parse.ts';
import type { Diagnostic } from '../documents/types.ts';
import { fingerprint } from './currency.ts';
import { projectDocument } from './projection.ts';

/** One stable child per source. QMD keeps the previous output on processor failure. */
export function wikiProcessor(diagnostics: Diagnostic[]): DocumentProcessor {
  return {
    fingerprint,
    process(input) {
      const source = Buffer.from(input.bytes).toString('utf8');
      const document = parseDocument({
        source,
        path: input.relativePath,
        sourceHash: input.hash,
      });
      const projection = projectDocument({ source, document });
      diagnostics.push(...document.diagnostics, ...projection.diagnostics);
      if (projection.content === undefined)
        throw new Error('Missing wiki document identity');
      return Promise.resolve([{ key: '_.md', markdown: projection.content }]);
    },
  };
}
