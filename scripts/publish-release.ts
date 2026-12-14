import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import manifest from '../package.json' with { type: 'json' };
import { run } from './process.ts';
import { assertPublishedIntegrity } from './published-integrity.ts';

const filename = `${manifest.name.replace('@', '').replace('/', '-')}-${manifest.version}.tgz`;
const artifact = resolve('.cache/release/agent-wiki', filename);
const bytes = await readFile(artifact);
const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
const url = `https://registry.npmjs.org/${encodeURIComponent(manifest.name)}/${manifest.version}`;
const response = await fetch(url);
if (response.status === 404) {
  console.log(
    run('npm', [
      'publish',
      artifact,
      '--ignore-scripts',
      '--access',
      'public',
      '--tag',
      'latest',
    ])
  );
} else {
  assert.ok(response.ok, `Registry lookup failed: ${response.status}`);
  const published: unknown = await response.json();
  assertPublishedIntegrity(published, integrity);
  console.log(
    `${manifest.name}@${manifest.version} already has this exact artifact`
  );
}
