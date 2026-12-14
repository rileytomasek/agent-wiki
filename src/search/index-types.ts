import type { Clock } from '../documents/dates.ts';
import type { Diagnostic } from '../documents/types.ts';
import type {
  EmbeddingResult,
  SearchStatus,
  SearchStore,
  UpdateResult,
} from './types.ts';

export interface IndexState {
  readonly version: 3;
  readonly pattern: string;
  readonly complete: boolean;
  readonly digest: string | null;
  readonly updatedAt: string | null;
  readonly qmd: SearchStatus | null;
}

export interface IndexOptions {
  /** One root-relative QMD Markdown glob. Omit to reuse, '.' for the whole wiki. */
  readonly pattern?: string;
  readonly rebuild?: boolean;
  readonly clock?: Clock;
  readonly embed?: (store: SearchStore) => Promise<EmbeddingResult>;
}

export interface IndexResult {
  readonly root: string;
  readonly complete: boolean;
  readonly update: UpdateResult | null;
  readonly embedding: EmbeddingResult | null;
  readonly state: IndexState;
  readonly diagnostics: readonly Diagnostic[];
}

export interface IndexStatusResult {
  readonly root: string;
  readonly pattern: string | null;
  readonly status: 'absent' | 'current' | 'stale' | 'unknown' | 'incomplete';
  readonly availability: 'absent' | 'present' | 'unknown';
  readonly currency: 'current' | 'stale' | 'unknown';
  readonly complete: boolean;
  readonly indexComplete: boolean;
  readonly pendingEmbeddings: number | null;
  readonly updatedAt: string | null;
  readonly diagnostics: readonly Diagnostic[];
}
