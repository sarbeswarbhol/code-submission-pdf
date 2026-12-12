import { PdfOptions } from './settings';
import { ScreenshotItem } from './screenshot';
import { FileEntry, FileSelectionState } from './fileEntry';

export interface SubmissionMetadata {
  projectName: string;
  assignmentTitle: string;
  studentName: string;
  registrationNumber: string;
  courseName: string;
  institutionName: string;
  submissionDate: string;
  projectDescription: string;
  additionalNotes: string;
}

export interface SavedSubmissionProfile {
  id: string;
  name: string;
  updatedAt: string;
  metadata: Partial<SubmissionMetadata>;
  pdfOptions: Partial<PdfOptions>;
}

export interface SubmissionOutputConfig {
  outputDirectory: string;
  filename: string;
  overwriteExisting: boolean;
}

export interface SubmissionRequest {
  workspaceRoot: string;
  metadata: SubmissionMetadata;
  files: FileEntry[];
  selectionState: FileSelectionState;
  screenshots: ScreenshotItem[];
  pdfOptions: PdfOptions;
  output: SubmissionOutputConfig;
}

export interface PdfGenerationResult {
  outputPath: string;
  pageCount: number;
  includedFilesCount: number;
  screenshotsCount: number;
  fileSizeBytes: number;
  durationMs: number;
  skippedFiles: Array<{ relativePath: string; reason: string }>;
}
