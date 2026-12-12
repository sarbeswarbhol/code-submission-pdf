import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import { SettingsService } from './settingsService';
import { compareSemver, parseGitHubRepository, parseSemver } from '../utils/validation';
import { logger } from '../utils/logger';

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
  content_type?: string;
}

export interface GitHubRelease {
  tag_name: string;
  name: string;
  body: string;
  published_at: string;
  html_url: string;
  prerelease: boolean;
  draft: boolean;
  assets: GitHubReleaseAsset[];
}

export interface UpdateCheckResult {
  status: 'up-to-date' | 'update-available' | 'disabled' | 'error';
  currentVersion: string;
  latestVersion?: string;
  releaseDate?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  vsixAsset?: GitHubReleaseAsset;
  checksumAsset?: GitHubReleaseAsset;
  errorMessage?: string;
}

export type FetchLike = typeof fetch;

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export class UpdateService {
  private lastNotifiedVersion: string | undefined;
  private periodicTimer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly settingsService: SettingsService,
    private readonly currentVersion: string,
    private readonly fetchFn: FetchLike = globalThis.fetch
  ) {}

  public startBackgroundScheduler(): void {
    const prefs = this.settingsService.getUpdateSettings();
    if (prefs.checkForUpdates && prefs.checkUpdatesOnStartup) {
      setTimeout(() => {
        void this.checkAndPrompt(false);
      }, 4000);
    }

    if (prefs.checkForUpdates && prefs.checkUpdatesPeriodically) {
      this.periodicTimer = setInterval(() => {
        void this.checkAndPrompt(false);
      }, TWENTY_FOUR_HOURS_MS);
    }
  }

  public dispose(): void {
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = undefined;
    }
  }

  /**
   * Query GitHub Releases API for the latest stable release and compare semantic versions.
   */
  public async checkForUpdate(manual: boolean): Promise<UpdateCheckResult> {
    const prefs = this.settingsService.getUpdateSettings();

    if (manual && !prefs.allowManualUpdateChecks) {
      return {
        status: 'disabled',
        currentVersion: this.currentVersion,
        errorMessage: 'Manual update checks are disabled by extension settings.'
      };
    }

    if (!manual && !prefs.checkForUpdates) {
      return { status: 'disabled', currentVersion: this.currentVersion };
    }

    const repo = parseGitHubRepository(prefs.githubRepository);
    if (!repo) {
      return {
        status: 'error',
        currentVersion: this.currentVersion,
        errorMessage: `Invalid GitHub repository setting: "${prefs.githubRepository}". Expected "owner/repo".`
      };
    }

    const apiUrl = `https://api.github.com/repos/${repo.owner}/${repo.repo}/releases/latest`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      const response = await this.fetchFn(apiUrl, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `CodeSubmission-PDF/${this.currentVersion}`
        },
        signal: controller.signal
      });

      if (!response.ok) {
        return {
          status: 'error',
          currentVersion: this.currentVersion,
          errorMessage: `GitHub API returned HTTP ${response.status} (${response.statusText}).`
        };
      }

      const release = (await response.json()) as GitHubRelease;
      if (!release || release.draft || release.prerelease) {
        return { status: 'up-to-date', currentVersion: this.currentVersion };
      }

      const parsedLatest = parseSemver(release.tag_name);
      if (!parsedLatest || parsedLatest.prerelease !== null) {
        return { status: 'up-to-date', currentVersion: this.currentVersion };
      }

      const latestVersion = `${parsedLatest.major}.${parsedLatest.minor}.${parsedLatest.patch}`;
      if (compareSemver(latestVersion, this.currentVersion) <= 0) {
        return {
          status: 'up-to-date',
          currentVersion: this.currentVersion,
          latestVersion
        };
      }

      const vsixAsset = (release.assets || []).find(
        (a) =>
          a.name.toLowerCase().endsWith('.vsix') &&
          this.isAllowedGitHubDownloadUrl(a.browser_download_url)
      );

      const checksumAsset = (release.assets || []).find(
        (a) =>
          /sha256|checksum/i.test(a.name) &&
          this.isAllowedGitHubDownloadUrl(a.browser_download_url)
      );

      return {
        status: 'update-available',
        currentVersion: this.currentVersion,
        latestVersion,
        releaseDate: release.published_at ? release.published_at.slice(0, 10) : 'Unknown',
        releaseNotes: this.summarizeNotes(release.body),
        releaseUrl: release.html_url,
        vsixAsset,
        checksumAsset
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`Update check failed: ${msg}`);
      return {
        status: 'error',
        currentVersion: this.currentVersion,
        errorMessage: `Network error while checking updates: ${msg}`
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Check for updates and show user notification with actionable choices when appropriate.
   */
  public async checkAndPrompt(manual: boolean): Promise<UpdateCheckResult> {
    const result = await this.checkForUpdate(manual);
    const prefs = this.settingsService.getUpdateSettings();

    if (result.status === 'disabled') {
      if (manual && result.errorMessage) {
        vscode.window.showInformationMessage(result.errorMessage);
      }
      return result;
    }

    if (result.status === 'error') {
      if (manual) {
        vscode.window.showWarningMessage(
          `CodeSubmission PDF update check failed: ${result.errorMessage}`
        );
      }
      return result;
    }

    if (result.status === 'up-to-date') {
      if (manual) {
        vscode.window.showInformationMessage(
          `CodeSubmission PDF is up to date (v${result.currentVersion}).`
        );
      }
      return result;
    }

    if (!manual) {
      if (!prefs.notifyForUpdates) {
        return result;
      }
      const skipped = this.settingsService.getSkippedReleaseVersion();
      if (skipped === result.latestVersion) {
        return result;
      }
      if (Date.now() < this.settingsService.getRemindAfterTimestamp()) {
        return result;
      }
      if (this.lastNotifiedVersion === result.latestVersion) {
        return result;
      }
    }

    this.lastNotifiedVersion = result.latestVersion;
    const summary =
      `CodeSubmission PDF v${result.latestVersion} is available (installed: v${result.currentVersion}, released: ${result.releaseDate}).` +
      (result.releaseNotes ? ` Notes: ${result.releaseNotes}` : '');

    const choice = await vscode.window.showInformationMessage(
      summary,
      'Download Update',
      'View Release Notes',
      'Remind Me Later',
      'Skip This Version'
    );

    if (choice === 'View Release Notes' && result.releaseUrl) {
      await vscode.env.openExternal(vscode.Uri.parse(result.releaseUrl));
    } else if (choice === 'Remind Me Later') {
      await this.settingsService.setRemindAfterTimestamp(Date.now() + TWENTY_FOUR_HOURS_MS);
    } else if (choice === 'Skip This Version' && result.latestVersion) {
      await this.settingsService.setSkippedReleaseVersion(result.latestVersion);
    } else if (choice === 'Download Update') {
      await this.downloadAndInstallUpdate(result);
    }

    return result;
  }

  /**
   * Download VSIX asset from GitHub Release, verify integrity, ask confirmation, and install via VS Code API.
   */
  public async downloadAndInstallUpdate(result: UpdateCheckResult): Promise<boolean> {
    if (!result.vsixAsset) {
      if (result.releaseUrl) {
        const open = await vscode.window.showInformationMessage(
          `No .vsix asset was attached to release v${result.latestVersion}. Open release page in browser?`,
          'Open Release Page'
        );
        if (open === 'Open Release Page') {
          await vscode.env.openExternal(vscode.Uri.parse(result.releaseUrl));
        }
      }
      return false;
    }

    const asset = result.vsixAsset;
    if (!this.isAllowedGitHubDownloadUrl(asset.browser_download_url)) {
      vscode.window.showErrorMessage('Update aborted: download URL is not from an official GitHub domain.');
      return false;
    }

    let downloadedPath: string | undefined;

    try {
      downloadedPath = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Downloading CodeSubmission PDF v${result.latestVersion}...`,
          cancellable: true
        },
        async (_progress, token) => {
          const controller = new AbortController();
          token.onCancellationRequested(() => controller.abort());

          const res = await this.fetchFn(asset.browser_download_url, {
            headers: {
              'User-Agent': `CodeSubmission-PDF/${this.currentVersion}`
            },
            signal: controller.signal
          });

          if (!res.ok) {
            throw new Error(`Download failed with HTTP ${res.status}`);
          }

          const arrayBuf = await res.arrayBuffer();
          const buffer = Buffer.from(arrayBuf);

          this.verifyVsixBuffer(buffer, asset);

          if (result.checksumAsset) {
            await this.verifyOptionalChecksum(buffer, asset.name, result.checksumAsset);
          }

          const safeName = path.basename(asset.name).replace(/[^A-Za-z0-9._-]/g, '_');
          const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'codesubmission-vsix-'));
          const targetPath = path.join(tempDir, safeName);
          await fs.promises.writeFile(targetPath, buffer);
          return targetPath;
        }
      );

      const confirm = await vscode.window.showInformationMessage(
        `Verified "${asset.name}" (${(asset.size / 1024).toFixed(1)} KB). Install CodeSubmission PDF v${result.latestVersion} now?`,
        { modal: true },
        'Install Update'
      );

      if (confirm !== 'Install Update') {
        return false;
      }

      await vscode.commands.executeCommand(
        'workbench.extensions.installExtension',
        vscode.Uri.file(downloadedPath)
      );

      const reload = await vscode.window.showInformationMessage(
        `CodeSubmission PDF v${result.latestVersion} was installed. Reload VS Code to activate the updated version.`,
        'Reload Window',
        'Later'
      );

      if (reload === 'Reload Window') {
        await vscode.commands.executeCommand('workbench.action.reloadWindow');
      }

      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('Failed to download/install update', err);
      vscode.window.showErrorMessage(`Update installation failed: ${msg}`);
      return false;
    } finally {
      if (downloadedPath && fs.existsSync(downloadedPath)) {
        // Schedule cleanup after VS Code finishes reading VSIX if needed
        setTimeout(() => {
          fs.promises.rm(path.dirname(downloadedPath!), { recursive: true, force: true }).catch(() => undefined);
        }, 15000);
      }
    }
  }

  public verifyVsixBuffer(buffer: Buffer, asset: GitHubReleaseAsset): void {
    if (buffer.length < 4) {
      throw new Error('Downloaded VSIX is empty or truncated.');
    }
    // VSIX packages are ZIP archives starting with PK\x03\x04
    if (
      buffer[0] !== 0x50 ||
      buffer[1] !== 0x4b ||
      buffer[2] !== 0x03 ||
      buffer[3] !== 0x04
    ) {
      throw new Error('Verification failed: downloaded file is not a valid VSIX/ZIP package.');
    }
    if (asset.size > 0 && buffer.length !== asset.size) {
      throw new Error(
        `Verification failed: expected ${asset.size} bytes, received ${buffer.length} bytes.`
      );
    }
  }

  private async verifyOptionalChecksum(
    vsixBuffer: Buffer,
    assetName: string,
    checksumAsset: GitHubReleaseAsset
  ): Promise<void> {
    const res = await this.fetchFn(checksumAsset.browser_download_url, {
      headers: { 'User-Agent': `CodeSubmission-PDF/${this.currentVersion}` }
    });
    if (!res.ok) {
      return;
    }
    const text = await res.text();
    const lines = text.split(/\r?\n/);
    const matchingLine = lines.find((l) => l.includes(assetName));
    if (!matchingLine) {
      return;
    }
    const match = matchingLine.match(/\b([a-fA-F0-9]{64})\b/);
    if (!match) {
      return;
    }
    const expectedHash = match[1].toLowerCase();
    const actualHash = crypto.createHash('sha256').update(vsixBuffer).digest('hex').toLowerCase();
    if (expectedHash !== actualHash) {
      throw new Error('SHA-256 checksum mismatch for downloaded VSIX asset.');
    }
  }

  public isAllowedGitHubDownloadUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') return false;
      return (
        parsed.hostname === 'github.com' ||
        parsed.hostname === 'api.github.com' ||
        parsed.hostname === 'objects.githubusercontent.com' ||
        parsed.hostname.endsWith('.githubusercontent.com')
      );
    } catch {
      return false;
    }
  }

  private summarizeNotes(body: string | undefined): string {
    if (!body) return '';
    const singleLine = body
      .replace(/[#>*`]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return singleLine.length > 140 ? `${singleLine.slice(0, 137)}...` : singleLine;
  }
}
