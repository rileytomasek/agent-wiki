import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';

import manifest from '../package.json' with { type: 'json' };
import { packWiki } from './package-artifact.ts';

assert.ok(
  Object.values(manifest.dependencies).every((value) =>
    /^\d+\.\d+\.\d+$/u.test(value)
  ),
  'Release dependencies must use pinned registry packages'
);
console.log(await packWiki(resolve('.cache/release/agent-wiki')));
