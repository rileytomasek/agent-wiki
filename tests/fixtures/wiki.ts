import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { WikiFrontmatter } from '../../src/index.ts';

export async function createFixture() {
  const directory = await mkdtemp(join(tmpdir(), 'agent-wiki-'));
  const root = join(directory, 'sources');
  await mkdir(root);
  return {
    directory,
    paths: { dbPath: join(directory, 'index.sqlite'), root },
    async write(
      path: string,
      metadata: WikiFrontmatter = {},
      body = 'Orchid knowledge'
    ) {
      const target = join(root, path);
      await mkdir(dirname(target), { recursive: true });
      const content = `---\n${JSON.stringify(metadata)}\n---\n# ${path}\n\n${body}\n`;
      await writeFile(target, content);
    },
    async remove(path: string) {
      await rm(join(root, path));
    },
    async dispose() {
      await rm(directory, { recursive: true, force: true });
    },
  };
}
