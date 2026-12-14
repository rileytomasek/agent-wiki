import { Buffer } from 'node:buffer';

import { normalizeDocumentPath, typeSegments } from '../documents/paths.ts';
import type { Diagnostic, ParsedDocument } from '../documents/types.ts';
import type { Metadata } from './metadata.ts';

type Value = string | number | readonly string[];

export interface ProjectionMetadata {
  readonly metadata: Metadata;
  readonly diagnostics: readonly Diagnostic[];
}

// Pinned QMD metadata contract; prove acceptance through its public store API.
const limits = {
  frontmatterBytes: 65_536,
  stringLength: 1024,
  arrayLength: 128,
};

export function metadataYaml(metadata: Metadata): string {
  // JSON scalar/array syntax is YAML 1.2, with dates and control bytes quoted.
  return `qmd:\n  metadata: ${JSON.stringify(metadata)}\n`;
}

// Fixed keys and stable insertion order keep projection bytes independent of YAML order.
function candidates({ path, body, title, metadata }: ParsedDocument) {
  const paths = (values: readonly string[] = []) => {
    const normalized = values.map((value) =>
      normalizeDocumentPath(path, value)
    );
    return normalized.every((item) => item !== undefined)
      ? normalized
      : undefined;
  };
  return {
    source_path: path,
    source_body_line: body.line,
    title,
    ...typeSegments(metadata.type),
    type: metadata.type,
    about: paths(metadata.about),
    stale_after: metadata.stale_after,
    aliases: metadata.aliases,
    url: metadata.url,
    email: metadata.email,
    phone: metadata.phone,
    address: metadata.address,
    starts_at: metadata.starts_at,
    ends_at: metadata.ends_at,
    published_at: metadata.published_at,
    authors: paths(metadata.authors),
    participants: paths(metadata.participants),
    location:
      metadata.location === undefined
        ? undefined
        : normalizeDocumentPath(path, metadata.location),
  };
}

function valueProblem(value: Value): string | undefined {
  if (typeof value === 'number') return undefined;
  if (typeof value === 'string')
    return value.length <= limits.stringLength
      ? undefined
      : `string exceeds ${limits.stringLength} UTF-16 units`;
  if (value.length > limits.arrayLength)
    return `array exceeds ${limits.arrayLength} values`;
  if (value.some((item) => item.length > limits.stringLength))
    return `array string exceeds ${limits.stringLength} UTF-16 units`;
  return undefined;
}

function admissionProblem(
  key: string,
  value: Value,
  metadata: Metadata
): string | undefined {
  if (key === 'source_path' && value === '') return 'source identity is empty';
  const invalid = valueProblem(value);
  if (invalid !== undefined) return invalid;
  const expanded = { ...metadata, [key]: value };
  if (
    Buffer.byteLength(metadataYaml(expanded), 'utf8') > limits.frontmatterBytes
  )
    return `frontmatter exceeds ${limits.frontmatterBytes} UTF-8 bytes`;
  return undefined;
}

function omittedField(
  document: ParsedDocument,
  field: string,
  reason: string
): Diagnostic {
  const required = field === 'source_path';
  return {
    code: required ? 'projection-identity' : 'projection-metadata',
    severity: required ? 'error' : 'warning',
    path: document.path,
    message: `Omitted search metadata ${field}: ${reason}.`,
  };
}

/** Reserve source identity before optional fields and omit whole unusable values. */
export function projectionMetadata(
  document: ParsedDocument
): ProjectionMetadata {
  const metadata: Record<string, Metadata[string]> = {};
  const diagnostics: Diagnostic[] = [];
  for (const [key, value] of Object.entries(candidates(document))) {
    if (
      value === undefined ||
      (typeof value === 'object' && value.length === 0)
    )
      continue;
    const problem = admissionProblem(key, value, metadata);
    if (problem === undefined) metadata[key] = value;
    else diagnostics.push(omittedField(document, key, problem));
  }
  return { metadata, diagnostics };
}
