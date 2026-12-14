import { createHash } from 'node:crypto';
import { join } from 'node:path';

import glob, { type Entry } from 'fast-glob';

import { PARSER_VERSION } from '../documents/parse.ts';
import type { Diagnostic } from '../documents/types.ts';
import { OperationError } from '../operations/errors.ts';
import { inspectPath } from '../workspace/io.ts';
import { PROJECTION_VERSION, QMD_BUILD } from './projection.ts';

export const fingerprint = [PARSER_VERSION, PROJECTION_VERSION, QMD_BUILD].join(
  ':'
);
export const allMarkdown = '**/*.md';

export function indexPattern(input: string): string {
  if (input === '.') return allMarkdown;
  if (
    typeof input !== 'string' ||
    !input.endsWith('.md') ||
    input.trim() !== input ||
    /[\\,:!{}()[\]]|\p{Cc}/u.test(input) ||
    input.split('/').some((part) => !part || part.startsWith('.'))
  )
    throw new OperationError(
      'index.pattern-invalid',
      'Expected one root-relative Markdown pattern such as records/**/*.md or .'
    );
  return input;
}

// fast-glob can descend through a symlink in a literal base even with followSymbolicLinks disabled.
export async function checkBase(root: string, pattern: string): Promise<void> {
  const paths: string[] = [];
  for (const segment of pattern.split('/').slice(0, -1)) {
    if (glob.isDynamicPattern(segment)) break;
    paths.push(join(paths.at(-1) ?? root, segment));
  }
  const bases = await Promise.all(paths.map((path) => inspectPath(path)));
  if (bases.some((base) => base?.isSymbolicLink() === true))
    throw new Error('Index pattern cannot descend through a symlink');
}

export async function scanSources(
  root: string,
  pattern: string,
  diagnostics?: Diagnostic[]
): Promise<{ digest: string; files: readonly Entry[] }> {
  await checkBase(root, pattern);
  const entries = await glob(pattern, {
    cwd: root,
    stats: true,
    followSymbolicLinks: false,
    onlyFiles: false,
    dot: false,
    ignore: ['**/node_modules/**', '**/vendor/**', '**/dist/**', '**/build/**'],
  });
  const files = entries.filter((entry) => {
    if (entry.dirent.isSymbolicLink())
      diagnostics?.push({
        code: 'index.symlink',
        severity: 'warning',
        path: entry.path,
        message: 'QMD excludes symbolic links from search.',
      });
    return entry.dirent.isFile();
  });
  const rows = files
    .map((entry) =>
      JSON.stringify([
        entry.path,
        entry.stats?.size,
        entry.stats?.mtimeMs,
        entry.stats?.ctimeMs,
      ])
    )
    .toSorted();
  const digest = createHash('sha256')
    .update(JSON.stringify([fingerprint, pattern, rows]))
    .digest('hex');
  return { digest, files };
}

/** Offline currency is a hint. Index reuse additionally verifies all source bytes. */
export async function sourceDigest(
  root: string,
  pattern: string
): Promise<string> {
  return (await scanSources(root, pattern)).digest;
}
