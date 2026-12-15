import { hash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';

import type { Entry } from 'fast-glob';

import { inspectPath } from '../workspace/io.ts';
import { readFiles } from '../workspace/read-files.ts';
import { indexPaths } from './index-paths.ts';

// Never substitute stat equality for a byte check. Bound reads and leave
// unreadable or oversize inputs to QMD's normal skip and recovery logic.
export async function contentHash(
  root: string,
  files: readonly Entry[]
): Promise<string | null> {
  if (files.some((file) => (file.stats?.size ?? Infinity) > 10 * 1024 * 1024))
    return null;
  const hashes = await readFiles(
    files.map((file) => file.path).toSorted(),
    async (path) => {
      try {
        const file = await open(
          join(root, path),
          constants.O_RDONLY | constants.O_NOFOLLOW
        );
        try {
          return hash('sha256', await file.readFile());
        } finally {
          await file.close();
        }
      } catch {
        return null;
      }
    }
  );
  return hashes.includes(null) ? null : hash('sha256', hashes.join(''));
}

// Include SQLite's WAL: an open reader can keep committed writes there.
export async function databaseStamp(dbPath: string): Promise<string> {
  const [database, wal] = await Promise.all([
    inspectPath(dbPath),
    inspectPath(dbPath + '-wal'),
  ]);
  return JSON.stringify([
    dbPath,
    ...[database, wal?.size === 0 ? null : wal].map(
      (file) =>
        file && [file.dev, file.ino, file.size, file.ctimeMs, file.mtimeMs]
    ),
  ]);
}

export async function verification(
  root: string,
  content: string | null,
  digest: string
): Promise<string | undefined> {
  return content === null
    ? undefined
    : hash(
        'sha256',
        digest + content + (await databaseStamp(indexPaths(root).dbPath))
      );
}
