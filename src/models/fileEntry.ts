export type ExclusionReason =
  | 'default-rule'
  | 'user-rule'
  | 'explicit-exclude'
  | 'hidden'
  | 'binary'
  | 'oversized'
  | 'unreadable'
  | 'symlink-outside';

export interface LineRange {
  startLine: number;
  endLine: number;
}

export interface FileEntry {
  /** Normalized workspace-relative POSIX path, e.g. "src/main.ts" */
  relativePath: string;
  /** File or folder basename */
  name: string;
  /** Lowercase extension including dot (e.g. ".ts"), or "" for none/folders */
  extension: string;
  /** File size in bytes (0 for directories) */
  sizeBytes: number;
  /** Whether this entry is a directory */
  isDirectory: boolean;
  /** Whether the file appears to contain binary content */
  isBinary: boolean;
  /** Whether the path matches sensitive/secret heuristics (.env, keys, credentials) */
  isSensitive: boolean;
  /** Whether the file exceeds configured maxFileSizeKb */
  isOversized: boolean;
  /** Whether the file matched an exclusion pattern or rule */
  isExcludedByRule: boolean;
  /** Human-readable reason if excluded by default or rule */
  exclusionReason?: ExclusionReason;
  /** Matched glob rule if excluded by pattern */
  matchedRule?: string;
  /** Whether the user explicitly forced inclusion despite an exclusion rule */
  forceIncluded: boolean;
  /** Whether this file is currently selected for PDF inclusion */
  selected: boolean;
  /** Optional 1-based inclusive line range snippet for partial file export */
  lineRange?: LineRange;
  /** Children if directory */
  children?: FileEntry[];
}

export interface SelectionConflict {
  relativePath: string;
  reason: ExclusionReason;
  matchedRule?: string;
  isSensitive: boolean;
  isBinary: boolean;
  message: string;
}

export interface SelectionSummary {
  totalFiles: number;
  selectedCount: number;
  excludedCount: number;
  forceIncludedCount: number;
  totalSelectedBytes: number;
}

export interface FileSelectionState {
  /** Whether non-excluded files are included by default before explicit deselection */
  defaultIncludeAll?: boolean;
  includedPaths: string[];
  excludedPaths: string[];
  includePatterns: string[];
  excludePatterns: string[];
  forceIncludedPaths: string[];
  /** Optional per-file 1-based inclusive line range snippets */
  lineRanges?: Record<string, LineRange>;
}
