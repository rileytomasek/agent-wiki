import type { Diagnostic } from '../documents/types.ts';
import type { Metadata, MetadataFilter } from './metadata.ts';

/** Absolute, caller-owned paths. The root contains authored Markdown. */
export interface StorePaths {
  readonly dbPath: string;
  readonly root: string;
}

export type SearchMode = 'keyword' | 'semantic' | 'hybrid';

export interface SearchOptions {
  /** Defaults to hybrid. Semantic skips expansion and reranking. */
  readonly mode?: SearchMode;
  readonly filter?: MetadataFilter;
  readonly limit?: number;
}

export interface SearchHit {
  /** Original path from qmd.metadata.source_path, without URL decoding. */
  readonly path: string;
  readonly title: string;
  readonly score: number;
  readonly metadata: Metadata;
  /** Indexed content retained for QMD's public snippet helper. */
  readonly body: string;
  readonly bestChunk?: string;
  readonly bestChunkPos?: number;
  /** Native QMD snippet; any positions in its header address indexed content. */
  readonly snippet: string;
}

export interface UpdateResult {
  readonly indexed: number;
  readonly updated: number;
  readonly unchanged: number;
  readonly removed: number;
  readonly skipped: number;
  readonly needsEmbedding: number;
}

export interface EmbeddingResult {
  readonly docsProcessed: number;
  readonly chunksEmbedded: number;
  readonly errors: number;
}

export interface SearchStatus {
  readonly totalDocuments: number;
  readonly needsEmbedding: number;
  readonly pendingMetadata: number;
  readonly hasVectorIndex: boolean;
}

/** Integration baseline. Workspace projection and index coordination live above it. */
export interface SearchStore {
  update(diagnostics?: Diagnostic[]): Promise<UpdateResult>;
  embed(): Promise<EmbeddingResult>;
  searchLex(
    query: string,
    options?: SearchOptions
  ): Promise<readonly SearchHit[]>;
  search(query: string, options?: SearchOptions): Promise<readonly SearchHit[]>;
  status(): Promise<SearchStatus>;
  close(): Promise<void>;
}
