export type SubmissionTemplateId =
  | 'academic'
  | 'documentation'
  | 'minimal'
  | 'code-and-output';

export type CodeThemeId =
  | 'github-light'
  | 'vs-light'
  | 'github-dark'
  | 'monokai'
  | 'atom-one-dark';

export type CodeFontFamily = 'DejaVu Sans Mono' | 'Courier';

export type ScreenshotLayout = 'one-per-page' | 'two-per-page' | 'compact-grid';

export type PageSize = 'A4' | 'Letter';

export interface PdfOptions {
  template: SubmissionTemplateId;
  pageSize: PageSize;
  pageMargins: number;
  fontSize: number;
  codeFont: CodeFontFamily;
  codeTheme: CodeThemeId;
  generateCoverPage: boolean;
  generateTableOfContents: boolean;
  generateDirectoryTree: boolean;
  clickableToc: boolean;
  syntaxHighlighting: boolean;
  includeLineNumbers: boolean;
  showHeaderFooter: boolean;
  screenshotLayout: ScreenshotLayout;
}

export interface UpdateSettings {
  checkForUpdates: boolean;
  notifyForUpdates: boolean;
  checkUpdatesOnStartup: boolean;
  checkUpdatesPeriodically: boolean;
  allowManualUpdateChecks: boolean;
  githubRepository: string;
}

export interface ExtensionSettings extends PdfOptions, UpdateSettings {
  defaultOutputDirectory: string;
  defaultFilename: string;
  excludePatterns: string[];
  includeHiddenFiles: boolean;
  maxFileSizeKb: number;
  defaultAuthorName: string;
  defaultInstitution: string;
  defaultCourse: string;
}

export const DEFAULT_EXCLUDE_PATTERNS: string[] = [
  '.git/**',
  'node_modules/**',
  '__pycache__/**',
  '.venv/**',
  'venv/**',
  'dist/**',
  'build/**',
  'out/**',
  '.idea/**',
  '.vscode/**',
  '**/__init__.pyc',
  '**/*.pyc',
  '**/*.pyo',
  '**/*.class',
  '**/*.jar',
  '**/*.war',
  '**/*.exe',
  '**/*.dll',
  '**/*.so',
  '**/*.dylib',
  '**/*.o',
  '**/*.obj',
  '**/*.zip',
  '**/*.tar',
  '**/*.gz',
  '**/*.7z',
  '**/*.rar',
  '**/*.pdf',
  '**/*.db',
  '**/*.sqlite',
  '**/*.sqlite3',
  '**/.env',
  '**/.env.*',
  '**/*.pem',
  '**/*.key',
  '**/*.p12',
  '**/*.pfx',
  '**/secrets.*',
  '**/credentials.*',
  '**/*secret*',
  '**/*credential*',
  '**/.DS_Store',
  '**/Thumbs.db'
];

export const TEMPLATE_PRESETS: Record<SubmissionTemplateId, Partial<PdfOptions>> = {
  academic: {
    template: 'academic',
    generateCoverPage: true,
    generateTableOfContents: true,
    generateDirectoryTree: true,
    syntaxHighlighting: true,
    includeLineNumbers: true,
    showHeaderFooter: true,
    clickableToc: true,
    screenshotLayout: 'one-per-page'
  },
  documentation: {
    template: 'documentation',
    generateCoverPage: true,
    generateTableOfContents: true,
    generateDirectoryTree: true,
    syntaxHighlighting: true,
    includeLineNumbers: false,
    showHeaderFooter: true,
    clickableToc: true,
    screenshotLayout: 'two-per-page'
  },
  minimal: {
    template: 'minimal',
    generateCoverPage: false,
    generateTableOfContents: false,
    generateDirectoryTree: false,
    syntaxHighlighting: true,
    includeLineNumbers: true,
    showHeaderFooter: true,
    clickableToc: false,
    screenshotLayout: 'compact-grid'
  },
  'code-and-output': {
    template: 'code-and-output',
    generateCoverPage: true,
    generateTableOfContents: true,
    generateDirectoryTree: false,
    syntaxHighlighting: true,
    includeLineNumbers: true,
    showHeaderFooter: true,
    clickableToc: true,
    screenshotLayout: 'one-per-page'
  }
};
