export type WebviewTab = 'files' | 'screenshots' | 'details' | 'settings';

export interface WebviewStatePayload {
  projectName: string;
  workspaceRoot: string;
  tree: any[];
  summary: {
    totalFiles: number;
    selectedCount: number;
    excludedCount: number;
    forceIncludedCount: number;
    totalSelectedBytes: number;
  };
  selectionState: {
    includedPaths: string[];
    excludedPaths: string[];
    includePatterns: string[];
    excludePatterns: string[];
    forceIncludedPaths: string[];
    lineRanges?: Record<string, { startLine: number; endLine: number }>;
  };
  screenshots: any[];
  metadata: Record<string, string>;
  pdfOptions: Record<string, any>;
  outputConfig: {
    outputDirectory: string;
    filename: string;
    overwriteExisting: boolean;
  };
  savedProfiles: any[];
  asciiTreePreview: string[];
  sampleCodePreview?: {
    relativePath: string;
    html: string;
    lineCount: number;
    startLine: number;
    endLine: number;
    hasLineRange: boolean;
    theme: {
      background: string;
      border: string;
      gutterBg: string;
      gutterText: string;
      defaultText: string;
      headerBg: string;
      headerText: string;
    };
  };
}
