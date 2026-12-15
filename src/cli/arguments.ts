import { parseArgs } from 'node:util';
import type { ParseArgsOptionsConfig } from 'node:util';

const options = {
  root: { type: 'string' },
  json: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
  version: { type: 'boolean', short: 'v', default: false },
  type: { type: 'string' },
  category: { type: 'string' },
  name: { type: 'string' },
  about: { type: 'string' },
  path: { type: 'string' },
  stale: { type: 'boolean', default: false },
  limit: { type: 'string' },
  mode: { type: 'string' },
  'no-refresh': { type: 'boolean', default: false },
  rebuild: { type: 'boolean', default: false },
  'dry-run': { type: 'boolean', default: false },
} satisfies ParseArgsOptionsConfig;

/** Read output mode even when strict parsing will subsequently report an error. */
export function jsonMode(args: readonly string[]): boolean {
  const boundary = args.indexOf('--');
  return args
    .slice(0, boundary < 0 ? args.length : boundary)
    .includes('--json');
}

export interface Arguments {
  readonly command: string | undefined;
  readonly operands: readonly string[];
  readonly root: string | undefined;
  readonly json: boolean;
  readonly help: boolean;
  readonly version: boolean;
  readonly type: string | undefined;
  readonly category: string | undefined;
  readonly name: string | undefined;
  readonly about: string | undefined;
  readonly path: string | undefined;
  readonly stale: boolean;
  readonly limit: string | undefined;
  readonly noRefresh: boolean;
  readonly mode: string | undefined;
  readonly rebuild: boolean;
  readonly dryRun: boolean;
}

/** Node's parser accepts globals on either side of a command and honors --. */
export function parseArguments(args: readonly string[]): Arguments {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    strict: true,
    options,
  });
  const [command, ...operands] = positionals;
  if (
    command !== 'search' &&
    (values.mode !== undefined || values['no-refresh'])
  )
    throw new Error('--mode and --no-refresh are supported only by search');
  return {
    command,
    operands,
    ...values,
    noRefresh: values['no-refresh'],
    mode: values.mode,
    dryRun: values['dry-run'],
    root: values.root,
    type: values.type,
    category: values.category,
    name: values.name,
    about: values.about,
    path: values.path,
    limit: values.limit,
  };
}
