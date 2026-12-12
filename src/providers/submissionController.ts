import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import { FileEntry, FileSelectionState, LineRange, SelectionSummary } from '../models/fileEntry';
import { ScreenshotItem, ScreenshotSection } from '../models/screenshot';
import {
  DEFAULT_EXCLUDE_PATTERNS,
  PdfOptions,
  SubmissionTemplateId,
  TEMPLATE_PRESETS
} from '../models/settings';
import {
  PdfGenerationResult,
  SavedSubmissionProfile,
  SubmissionMetadata,
  SubmissionOutputConfig
} from '../models/submission';
import { ExclusionService } from '../services/exclusionService';
import { FileDiscoveryService } from '../services/fileDiscoveryService';
import { FileSelectionService } from '../services/fileSelectionService';
import { PdfGenerationService } from '../services/pdfGenerationService';
import { ScreenshotService } from '../services/screenshotService';
import { SettingsService } from '../services/settingsService';
import { SyntaxHighlightService } from '../services/syntaxHighlightService';
import { expandFilenameTemplate, toPosixPath } from '../utils/pathUtils';
import { logger } from '../utils/logger';
import { WebviewStatePayload } from '../webview/shared/protocol';

export class SubmissionController {
  private readonly onDidChangeEmitter = new vscode.EventEmitter<void>();
  public readonly onDidChange = this.onDidChangeEmitter.event;

  private rawTree: FileEntry[] = [];
  private tree: FileEntry[] = [];
  private flatFiles: FileEntry[] = [];
  private summary: SelectionSummary = {
    totalFiles: 0,
    selectedCount: 0,
    excludedCount: 0,
    forceIncludedCount: 0,
    totalSelectedBytes: 0
  };
  private selectionState: FileSelectionState;
  private screenshots: ScreenshotItem[] = [];
  private metadata: SubmissionMetadata;
  private pdfOptions: PdfOptions;
  private outputConfig: SubmissionOutputConfig;

  private readonly exclusionService: ExclusionService;
  private readonly discoveryService: FileDiscoveryService;
  private readonly selectionService: FileSelectionService;
  private readonly syntaxService: SyntaxHighlightService;
  private readonly screenshotService: ScreenshotService;
  private readonly pdfService: PdfGenerationService;

  constructor(private readonly settingsService: SettingsService) {
    const settings = this.settingsService.getSettings();
    this.selectionState = this.settingsService.getSelectionState();
    this.exclusionService = new ExclusionService(
      this.selectionState.excludePatterns,
      settings.includeHiddenFiles,
      this.selectionState.includePatterns
    );
    this.discoveryService = new FileDiscoveryService(this.exclusionService);
    this.selectionService = new FileSelectionService(this.exclusionService);
    this.syntaxService = new SyntaxHighlightService();
    this.screenshotService = new ScreenshotService();
    this.pdfService = new PdfGenerationService(this.syntaxService, this.screenshotService);

    const projectName = this.getProjectName();
    this.metadata = this.settingsService.getSavedMetadata(projectName);
    this.pdfOptions = this.settingsService.getPdfOptions();
    this.outputConfig = {
      outputDirectory: settings.defaultOutputDirectory || this.getWorkspaceRoot() || '',
      filename: expandFilenameTemplate(settings.defaultFilename, projectName),
      overwriteExisting: false
    };
  }

  public getWorkspaceRoot(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }

  public getProjectName(): string {
    const folder = vscode.workspace.workspaceFolders?.[0];
    return folder ? folder.name : 'Project';
  }

  public getSummary(): SelectionSummary {
    return this.summary;
  }

  public getScreenshots(): ScreenshotItem[] {
    return this.screenshots;
  }

  public getPdfOptions(): PdfOptions {
    return this.pdfOptions;
  }

  public async initialize(): Promise<void> {
    const savedShots = this.settingsService.getSavedScreenshots();
    this.screenshots = await this.screenshotService.hydrateForPreview(savedShots);
    await this.refreshFiles();
  }

  public async refreshFiles(signal?: AbortSignal): Promise<void> {
    const root = this.getWorkspaceRoot();
    if (!root) {
      this.rawTree = [];
      this.tree = [];
      this.flatFiles = [];
      this.summary = {
        totalFiles: 0,
        selectedCount: 0,
        excludedCount: 0,
        forceIncludedCount: 0,
        totalSelectedBytes: 0
      };
      this.onDidChangeEmitter.fire();
      return;
    }

    const settings = this.settingsService.getSettings();
    this.exclusionService.updateRules(
      this.selectionState.excludePatterns,
      settings.includeHiddenFiles,
      this.selectionState.includePatterns
    );

    const discovered = await this.discoveryService.discoverWorkspace(root, {
      maxFileSizeKb: settings.maxFileSizeKb,
      explicitExcludedPaths: new Set(this.selectionState.excludedPaths),
      forceIncludedPaths: new Set(this.selectionState.forceIncludedPaths),
      signal
    });

    this.rawTree = discovered.tree;
    this.recomputeSelection();
  }

  private recomputeSelection(): void {
    const settings = this.settingsService.getSettings();
    this.exclusionService.updateRules(
      this.selectionState.excludePatterns,
      settings.includeHiddenFiles,
      this.selectionState.includePatterns
    );
    const applied = this.selectionService.applySelectionState(this.rawTree, this.selectionState);
    this.tree = applied.tree;
    this.flatFiles = applied.flatFiles;
    this.summary = applied.summary;
    this.onDidChangeEmitter.fire();
  }

  public async toggleFile(relativePath: string, selected: boolean, force = false) {
    const res = this.selectionService.toggleFileSelection(
      this.flatFiles,
      this.selectionState,
      relativePath,
      selected,
      force
    );
    if (res.conflict) {
      return { conflict: res.conflict };
    }
    this.selectionState = res.nextState;
    await this.settingsService.saveSelectionState(this.selectionState);
    this.recomputeSelection();
    return { conflict: undefined };
  }

  public async toggleFolder(folderPath: string | null, selected: boolean): Promise<void> {
    this.selectionState = this.selectionService.setFolderSelection(
      this.flatFiles,
      this.selectionState,
      folderPath,
      selected
    );
    await this.settingsService.saveSelectionState(this.selectionState);
    this.recomputeSelection();
  }

  public async includeResourceFromExplorer(uri: vscode.Uri): Promise<void> {
    const root = this.getWorkspaceRoot();
    if (!root) return;
    const rel = toPosixPath(path.relative(root, uri.fsPath));
    if (!rel || rel.startsWith('..')) return;

    const targetFile = this.flatFiles.find((f) => f.relativePath === rel);
    if (targetFile) {
      const res = await this.toggleFile(rel, true, false);
      if (res.conflict) {
        const choice = await vscode.window.showWarningMessage(
          `${res.conflict.message} Include "${rel}" anyway?`,
          { modal: true },
          'Include Anyway'
        );
        if (choice === 'Include Anyway') {
          await this.toggleFile(rel, true, true);
        }
      }
    } else {
      await this.toggleFolder(rel, true);
    }
  }

  public async excludeResourceFromExplorer(uri: vscode.Uri): Promise<void> {
    const root = this.getWorkspaceRoot();
    if (!root) return;
    const rel = toPosixPath(path.relative(root, uri.fsPath));
    if (!rel || rel.startsWith('..')) return;

    const targetFile = this.flatFiles.find((f) => f.relativePath === rel);
    if (targetFile) {
      await this.toggleFile(rel, false);
    } else {
      const excluded = new Set(this.selectionState.excludedPaths);
      excluded.add(rel);
      this.selectionState = {
        ...this.selectionState,
        excludedPaths: Array.from(excluded)
      };
      await this.toggleFolder(rel, false);
    }
  }

  public async addExcludePattern(pattern: string): Promise<void> {
    const trimmed = pattern.trim();
    if (!trimmed) return;
    const current = this.selectionState.excludePatterns;
    if (!current.includes(trimmed)) {
      this.selectionState = {
        ...this.selectionState,
        excludePatterns: [...current, trimmed]
      };
      await this.settingsService.saveSelectionState(this.selectionState);
      await this.settingsService.addExcludePattern(trimmed);
      await this.refreshFiles();
    }
  }

  public async removeExcludePattern(pattern: string): Promise<void> {
    this.selectionState = {
      ...this.selectionState,
      excludePatterns: this.selectionState.excludePatterns.filter((p) => p !== pattern)
    };
    await this.settingsService.saveSelectionState(this.selectionState);
    await this.settingsService.removeExcludePattern(pattern);
    await this.refreshFiles();
  }

  public async resetExcludePatterns(): Promise<void> {
    this.selectionState = {
      ...this.selectionState,
      excludePatterns: [...DEFAULT_EXCLUDE_PATTERNS],
      excludedPaths: []
    };
    await this.settingsService.saveSelectionState(this.selectionState);
    await this.settingsService.updateExcludePatterns([...DEFAULT_EXCLUDE_PATTERNS]);
    await this.refreshFiles();
  }

  public async addIncludePattern(pattern: string): Promise<void> {
    const trimmed = pattern.trim();
    if (!trimmed) return;
    if (!this.selectionState.includePatterns.includes(trimmed)) {
      this.selectionState = {
        ...this.selectionState,
        includePatterns: [...this.selectionState.includePatterns, trimmed]
      };
      await this.settingsService.saveSelectionState(this.selectionState);
      this.recomputeSelection();
    }
  }

  public async removeIncludePattern(pattern: string): Promise<void> {
    this.selectionState = {
      ...this.selectionState,
      includePatterns: this.selectionState.includePatterns.filter((p) => p !== pattern)
    };
    await this.settingsService.saveSelectionState(this.selectionState);
    this.recomputeSelection();
  }

  public async setFileLineRange(relativePath: string, range: LineRange | null): Promise<void> {
    this.selectionState = this.selectionService.setFileLineRange(
      this.selectionState,
      relativePath,
      range
    );
    await this.settingsService.saveSelectionState(this.selectionState);
    this.recomputeSelection();
  }

  public async previewFile(relativePath: string) {
    const root = this.getWorkspaceRoot();
    const theme = this.syntaxService.getTheme(this.pdfOptions.codeTheme);
    if (!root) {
      return { relativePath, html: '', lineCount: 0, theme, error: 'No workspace open.' };
    }
    const preview = await this.selectionService.readFilePreview(root, relativePath);
    if (preview.error) {
      return { relativePath, html: '', lineCount: 0, theme, error: preview.error };
    }
    const html = this.syntaxService.highlightToHtml(
      preview.content,
      relativePath,
      this.pdfOptions.codeTheme
    );
    const posix = toPosixPath(relativePath);
    return {
      relativePath,
      html: preview.truncated ? `${html}\n\n/* ... preview truncated at 128 KB ... */` : html,
      lineCount: preview.lineCount,
      lineRange: this.selectionState.lineRanges?.[posix],
      theme: {
        background: theme.background,
        border: theme.border,
        defaultText: theme.defaultText,
        gutterText: theme.gutterText
      },
      error: undefined
    };
  }

  public async addScreenshotsFromPaths(
    filePaths: string[],
    section: ScreenshotSection = 'Program Output'
  ): Promise<void> {
    let order = this.screenshots.length;
    for (const fp of filePaths) {
      const item = await this.screenshotService.createFromFile(fp, section, order++);
      this.screenshots.push(item);
    }
    await this.settingsService.saveScreenshots(this.screenshots);
    this.onDidChangeEmitter.fire();
  }

  public async addScreenshotFromDrop(
    fileName: string,
    dataUrl: string,
    section: ScreenshotSection = 'Program Output',
    caption?: string
  ): Promise<void> {
    const item = await this.screenshotService.createFromBase64(
      fileName,
      dataUrl,
      section,
      this.screenshots.length
    );
    if (caption && caption.trim()) {
      item.caption = caption.trim();
    }

    // Persist dropped/pasted/terminal image to extension storage so workspaceState stays lightweight
    try {
      const cacheDir = this.settingsService.getScreenshotCacheDir();
      await fs.promises.mkdir(cacheDir, { recursive: true });
      const ext =
        item.mimeType === 'image/jpeg' ? '.jpg' : item.mimeType === 'image/webp' ? '.webp' : '.png';
      const diskPath = path.join(cacheDir, `${item.id}${ext}`);
      const rawBase64 = (item.base64Data || '').replace(/^data:[^;]+;base64,/, '');
      await fs.promises.writeFile(diskPath, Buffer.from(rawBase64, 'base64'));
      item.sourcePath = diskPath;
    } catch (err) {
      logger.warn(`Unable to cache screenshot to disk: ${(err as Error).message}`);
    }

    this.screenshots = [...this.screenshots, item];
    await this.settingsService.saveScreenshots(this.screenshots);
    this.onDidChangeEmitter.fire();
  }

  public async updateScreenshot(
    id: string,
    patch: { caption?: string; section?: ScreenshotSection }
  ): Promise<void> {
    this.screenshots = this.screenshots.map((s) => (s.id === id ? { ...s, ...patch } : s));
    await this.settingsService.saveScreenshots(this.screenshots);
    this.onDidChangeEmitter.fire();
  }

  public async reorderScreenshots(orderedIds: string[]): Promise<void> {
    this.screenshots = this.screenshotService.reorderScreenshots(this.screenshots, orderedIds);
    await this.settingsService.saveScreenshots(this.screenshots);
    this.onDidChangeEmitter.fire();
  }

  public async removeScreenshot(id: string): Promise<void> {
    this.screenshots = this.screenshots
      .filter((s) => s.id !== id)
      .map((s, idx) => ({ ...s, order: idx }));
    await this.settingsService.saveScreenshots(this.screenshots);
    this.onDidChangeEmitter.fire();
  }

  public async updateMetadata(next: Partial<SubmissionMetadata>): Promise<void> {
    this.metadata = { ...this.metadata, ...next };
    await this.settingsService.saveMetadata(this.metadata);
    this.onDidChangeEmitter.fire();
  }

  public async rememberAuthorDefaults(next: Partial<SubmissionMetadata>): Promise<void> {
    await this.updateMetadata(next);
    await this.settingsService.rememberAuthorDefaults(next);
    vscode.window.showInformationMessage('Saved default student/institution details to VS Code settings.');
  }

  public async applyTemplatePreset(template: SubmissionTemplateId): Promise<void> {
    const preset = TEMPLATE_PRESETS[template] ?? TEMPLATE_PRESETS.academic;
    this.pdfOptions = { ...this.pdfOptions, ...preset, template };
    this.onDidChangeEmitter.fire();
  }

  public async updatePdfOptions(patch: Partial<PdfOptions>): Promise<void> {
    this.pdfOptions = { ...this.pdfOptions, ...patch };
    this.onDidChangeEmitter.fire();
  }

  public async updateOutputConfig(patch: Partial<SubmissionOutputConfig>): Promise<void> {
    this.outputConfig = { ...this.outputConfig, ...patch };
    this.onDidChangeEmitter.fire();
  }

  public async saveProfile(
    name: string,
    metadata: Partial<SubmissionMetadata>,
    pdfOptions: Partial<PdfOptions>
  ): Promise<void> {
    const profile: SavedSubmissionProfile = {
      id: crypto.randomUUID(),
      name,
      updatedAt: new Date().toISOString(),
      metadata,
      pdfOptions
    };
    await this.settingsService.saveProfile(profile);
    this.onDidChangeEmitter.fire();
    vscode.window.showInformationMessage(`Saved submission template "${name}".`);
  }

  public async loadProfile(id: string): Promise<void> {
    const found = this.settingsService.getSavedProfiles().find((p) => p.id === id);
    if (!found) return;
    this.metadata = { ...this.metadata, ...found.metadata };
    this.pdfOptions = { ...this.pdfOptions, ...found.pdfOptions };
    await this.settingsService.saveMetadata(this.metadata);
    this.onDidChangeEmitter.fire();
  }

  public async buildWebviewState(): Promise<WebviewStatePayload> {
    const projectName = this.getProjectName();
    const root = this.getWorkspaceRoot() || '';
    const selectedFiles = this.flatFiles
      .filter((f) => f.selected && !f.isDirectory)
      .sort((a, b) => a.relativePath.localeCompare(b.relativePath));

    const asciiTreePreview =
      selectedFiles.length > 0
        ? this.pdfService.buildAsciiTreeLines(projectName, selectedFiles)
        : [];

    let sampleCodePreview: WebviewStatePayload['sampleCodePreview'];
    if (selectedFiles.length > 0 && root) {
      const sampleFile = selectedFiles[0];
      const preview = await this.selectionService.readFilePreview(root, sampleFile.relativePath, 16384);
      if (!preview.error) {
        const theme = this.syntaxService.getTheme(this.pdfOptions.codeTheme);
        const allLines = preview.content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
        const range = sampleFile.lineRange;
        const startLine = range
          ? Math.max(1, Math.min(allLines.length, range.startLine))
          : 1;
        const endLine = range
          ? Math.min(allLines.length, Math.max(startLine, Math.min(range.endLine, startLine + 24)))
          : Math.min(allLines.length, 22);

        let html = '';
        if (this.pdfOptions.syntaxHighlighting) {
          const fullHtmlLines = this.syntaxService
            .highlightToHtml(
              allLines.slice(0, endLine).join('\n'),
              sampleFile.relativePath,
              this.pdfOptions.codeTheme
            )
            .split('\n');
          html = fullHtmlLines.slice(startLine - 1, endLine).join('\n');
        } else {
          html = allLines
            .slice(startLine - 1, endLine)
            .map((line) => {
              const escaped = line
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
              return `<span style="color:${theme.defaultText}">${escaped}</span>`;
            })
            .join('\n');
        }

        sampleCodePreview = {
          relativePath: sampleFile.relativePath,
          html,
          lineCount: preview.lineCount,
          startLine,
          endLine,
          hasLineRange: Boolean(range),
          theme: {
            background: theme.background,
            border: theme.border,
            gutterBg: theme.gutterBg,
            gutterText: theme.gutterText,
            defaultText: theme.defaultText,
            headerBg: theme.headerBg,
            headerText: theme.headerText
          }
        };
      }
    }

    return {
      projectName,
      workspaceRoot: root,
      tree: this.tree,
      summary: this.summary,
      selectionState: this.selectionState,
      screenshots: this.screenshots,
      metadata: { ...this.metadata },
      pdfOptions: { ...this.pdfOptions },
      outputConfig: { ...this.outputConfig },
      savedProfiles: this.settingsService.getSavedProfiles(),
      asciiTreePreview,
      sampleCodePreview
    };
  }

  public async generatePdfWithProgress(
    onWebviewProgress?: (percent: number, message: string) => void
  ): Promise<PdfGenerationResult | undefined> {
    const root = this.getWorkspaceRoot();
    if (!root) {
      vscode.window.showErrorMessage('Open a workspace folder before generating a submission PDF.');
      return undefined;
    }

    return vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'CodeSubmission PDF',
        cancellable: true
      },
      async (progress, token) => {
        const abortController = new AbortController();
        token.onCancellationRequested(() => abortController.abort());

        let lastPct = 0;
        const result = await this.pdfService.generatePdf(
          {
            workspaceRoot: root,
            metadata: this.metadata,
            files: this.flatFiles,
            selectionState: this.selectionState,
            screenshots: this.screenshots,
            pdfOptions: this.pdfOptions,
            output: this.outputConfig
          },
          {
            signal: abortController.signal,
            onProgress: (percent, message) => {
              const delta = Math.max(0, percent - lastPct);
              lastPct = percent;
              progress.report({ increment: delta, message });
              onWebviewProgress?.(percent, message);
            }
          }
        );

        logger.info(
          `Generated PDF (${result.pageCount} pages, ${result.includedFilesCount} files, ${result.screenshotsCount} screenshots) in ${result.durationMs}ms.`
        );
        return result;
      }
    );
  }
}
