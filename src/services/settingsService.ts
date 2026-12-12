import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  DEFAULT_EXCLUDE_PATTERNS,
  ExtensionSettings,
  PdfOptions,
  TEMPLATE_PRESETS,
  SubmissionTemplateId,
  UpdateSettings
} from '../models/settings';
import { SavedSubmissionProfile, SubmissionMetadata } from '../models/submission';
import { FileSelectionState } from '../models/fileEntry';
import { ScreenshotItem } from '../models/screenshot';

const CONFIG_SECTION = 'codeSubmission';
const SELECTION_STATE_KEY = 'codeSubmission.selectionState';
const METADATA_STATE_KEY = 'codeSubmission.metadata';
const SCREENSHOTS_STATE_KEY = 'codeSubmission.screenshots';
const PROFILES_GLOBAL_KEY = 'codeSubmission.savedProfiles';
const SKIPPED_VERSION_KEY = 'codeSubmission.skippedReleaseVersion';
const REMIND_AFTER_KEY = 'codeSubmission.remindAfterTimestamp';

export class SettingsService {
  constructor(private readonly context: vscode.ExtensionContext) {}

  public getSettings(): ExtensionSettings {
    const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
    const template = cfg.get<SubmissionTemplateId>('defaultTemplate', 'academic');
    const preset = TEMPLATE_PRESETS[template] ?? TEMPLATE_PRESETS.academic;

    return {
      defaultOutputDirectory: cfg.get<string>('defaultOutputDirectory', ''),
      defaultFilename: cfg.get<string>('defaultFilename', '${projectName}_Submission.pdf'),
      excludePatterns: cfg.get<string[]>('excludePatterns', DEFAULT_EXCLUDE_PATTERNS),
      includeHiddenFiles: cfg.get<boolean>('includeHiddenFiles', false),
      maxFileSizeKb: cfg.get<number>('maxFileSizeKb', 512),
      defaultAuthorName: cfg.get<string>('defaultAuthorName', ''),
      defaultInstitution: cfg.get<string>('defaultInstitution', ''),
      defaultCourse: cfg.get<string>('defaultCourse', ''),

      template,
      pageSize: cfg.get<'A4' | 'Letter'>('pageSize', 'A4'),
      pageMargins: cfg.get<number>('pageMargins', 48),
      fontSize: cfg.get<number>('fontSize', 9.5),
      codeFont: cfg.get<'DejaVu Sans Mono' | 'Courier'>('codeFont', 'DejaVu Sans Mono'),
      codeTheme: cfg.get<ExtensionSettings['codeTheme']>('codeTheme', 'github-light'),
      generateCoverPage: cfg.get<boolean>('generateCoverPage', preset.generateCoverPage ?? true),
      generateTableOfContents: cfg.get<boolean>(
        'generateTableOfContents',
        preset.generateTableOfContents ?? true
      ),
      generateDirectoryTree: cfg.get<boolean>(
        'generateDirectoryTree',
        preset.generateDirectoryTree ?? true
      ),
      clickableToc: cfg.get<boolean>('clickableToc', preset.clickableToc ?? true),
      syntaxHighlighting: cfg.get<boolean>(
        'syntaxHighlighting',
        preset.syntaxHighlighting ?? true
      ),
      includeLineNumbers: cfg.get<boolean>(
        'includeLineNumbers',
        preset.includeLineNumbers ?? true
      ),
      showHeaderFooter: cfg.get<boolean>('showHeaderFooter', preset.showHeaderFooter ?? true),
      screenshotLayout: cfg.get<ExtensionSettings['screenshotLayout']>(
        'screenshotLayout',
        preset.screenshotLayout ?? 'one-per-page'
      ),

      checkForUpdates: cfg.get<boolean>('checkForUpdates', true),
      notifyForUpdates: cfg.get<boolean>('notifyForUpdates', true),
      checkUpdatesOnStartup: cfg.get<boolean>('checkUpdatesOnStartup', true),
      checkUpdatesPeriodically: cfg.get<boolean>('checkUpdatesPeriodically', false),
      allowManualUpdateChecks: cfg.get<boolean>('allowManualUpdateChecks', true),
      githubRepository: cfg.get<string>('githubRepository', 'sarbeswarbhol/code-submission-pdf')
    };
  }

  public getPdfOptions(): PdfOptions {
    const s = this.getSettings();
    return {
      template: s.template,
      pageSize: s.pageSize,
      pageMargins: s.pageMargins,
      fontSize: s.fontSize,
      codeFont: s.codeFont,
      codeTheme: s.codeTheme,
      generateCoverPage: s.generateCoverPage,
      generateTableOfContents: s.generateTableOfContents,
      generateDirectoryTree: s.generateDirectoryTree,
      clickableToc: s.clickableToc,
      syntaxHighlighting: s.syntaxHighlighting,
      includeLineNumbers: s.includeLineNumbers,
      showHeaderFooter: s.showHeaderFooter,
      screenshotLayout: s.screenshotLayout
    };
  }

  public getUpdateSettings(): UpdateSettings {
    const s = this.getSettings();
    return {
      checkForUpdates: s.checkForUpdates,
      notifyForUpdates: s.notifyForUpdates,
      checkUpdatesOnStartup: s.checkUpdatesOnStartup,
      checkUpdatesPeriodically: s.checkUpdatesPeriodically,
      allowManualUpdateChecks: s.allowManualUpdateChecks,
      githubRepository: s.githubRepository
    };
  }

  public async addExcludePattern(pattern: string): Promise<void> {
    const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
    const current = cfg.get<string[]>('excludePatterns', [...DEFAULT_EXCLUDE_PATTERNS]);
    if (!current.includes(pattern)) {
      await cfg.update(
        'excludePatterns',
        [...current, pattern],
        vscode.ConfigurationTarget.Workspace
      );
    }
  }

  public async removeExcludePattern(pattern: string): Promise<void> {
    const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
    const current = cfg.get<string[]>('excludePatterns', [...DEFAULT_EXCLUDE_PATTERNS]);
    const updated = current.filter((p) => p !== pattern);
    await cfg.update('excludePatterns', updated, vscode.ConfigurationTarget.Workspace);
  }

  public async updateExcludePatterns(patterns: string[]): Promise<void> {
    const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
    await cfg.update('excludePatterns', patterns, vscode.ConfigurationTarget.Workspace);
  }

  public async rememberAuthorDefaults(metadata: Partial<SubmissionMetadata>): Promise<void> {
    const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
    if (metadata.studentName !== undefined) {
      await cfg.update('defaultAuthorName', metadata.studentName, vscode.ConfigurationTarget.Global);
    }
    if (metadata.institutionName !== undefined) {
      await cfg.update(
        'defaultInstitution',
        metadata.institutionName,
        vscode.ConfigurationTarget.Global
      );
    }
    if (metadata.courseName !== undefined) {
      await cfg.update('defaultCourse', metadata.courseName, vscode.ConfigurationTarget.Workspace);
    }
  }

  public getSelectionState(): FileSelectionState {
    const settings = this.getSettings();
    const saved = this.context.workspaceState.get<Partial<FileSelectionState>>(SELECTION_STATE_KEY);
    return {
      defaultIncludeAll: saved?.defaultIncludeAll ?? true,
      includedPaths: saved?.includedPaths ?? [],
      excludedPaths: saved?.excludedPaths ?? [],
      includePatterns: saved?.includePatterns ?? [],
      excludePatterns: saved?.excludePatterns ?? settings.excludePatterns,
      forceIncludedPaths: saved?.forceIncludedPaths ?? [],
      lineRanges: saved?.lineRanges ?? {}
    };
  }

  public async saveSelectionState(state: FileSelectionState): Promise<void> {
    await this.context.workspaceState.update(SELECTION_STATE_KEY, state);
  }

  public getSavedMetadata(projectName: string): SubmissionMetadata {
    const s = this.getSettings();
    const saved = this.context.workspaceState.get<Partial<SubmissionMetadata>>(METADATA_STATE_KEY);
    return {
      projectName: saved?.projectName ?? projectName,
      assignmentTitle: saved?.assignmentTitle ?? `${projectName} Submission`,
      studentName: saved?.studentName ?? s.defaultAuthorName,
      registrationNumber: saved?.registrationNumber ?? '',
      courseName: saved?.courseName ?? s.defaultCourse,
      institutionName: saved?.institutionName ?? s.defaultInstitution,
      submissionDate: saved?.submissionDate ?? new Date().toISOString().slice(0, 10),
      projectDescription: saved?.projectDescription ?? '',
      additionalNotes: saved?.additionalNotes ?? ''
    };
  }

  public async saveMetadata(metadata: SubmissionMetadata): Promise<void> {
    await this.context.workspaceState.update(METADATA_STATE_KEY, metadata);
  }

  public getScreenshotCacheDir(): string {
    const base = this.context.globalStorageUri?.fsPath || path.join(os.tmpdir(), 'codesubmission-pdf');
    return path.join(base, 'screenshots');
  }

  public getSavedScreenshots(): ScreenshotItem[] {
    return this.context.workspaceState.get<ScreenshotItem[]>(SCREENSHOTS_STATE_KEY, []);
  }

  public async saveScreenshots(screenshots: ScreenshotItem[]): Promise<void> {
    // Store metadata + sourcePath; avoid bloating workspaceState with huge base64 strings when sourcePath exists
    const compact = screenshots.map((item) => ({
      ...item,
      base64Data: item.sourcePath ? undefined : item.base64Data
    }));
    await this.context.workspaceState.update(SCREENSHOTS_STATE_KEY, compact);
  }

  public getSavedProfiles(): SavedSubmissionProfile[] {
    return this.context.globalState.get<SavedSubmissionProfile[]>(PROFILES_GLOBAL_KEY, []);
  }

  public async saveProfile(profile: SavedSubmissionProfile): Promise<SavedSubmissionProfile[]> {
    const existing = this.getSavedProfiles().filter((p) => p.id !== profile.id);
    const updated = [profile, ...existing];
    await this.context.globalState.update(PROFILES_GLOBAL_KEY, updated);
    return updated;
  }

  public async deleteProfile(id: string): Promise<SavedSubmissionProfile[]> {
    const updated = this.getSavedProfiles().filter((p) => p.id !== id);
    await this.context.globalState.update(PROFILES_GLOBAL_KEY, updated);
    return updated;
  }

  public getSkippedReleaseVersion(): string | undefined {
    return this.context.globalState.get<string>(SKIPPED_VERSION_KEY);
  }

  public async setSkippedReleaseVersion(version: string | undefined): Promise<void> {
    await this.context.globalState.update(SKIPPED_VERSION_KEY, version);
  }

  public getRemindAfterTimestamp(): number {
    return this.context.globalState.get<number>(REMIND_AFTER_KEY, 0);
  }

  public async setRemindAfterTimestamp(ts: number): Promise<void> {
    await this.context.globalState.update(REMIND_AFTER_KEY, ts);
  }
}
