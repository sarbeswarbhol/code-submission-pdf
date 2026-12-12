import { describe, it, expect, beforeEach } from 'vitest';
import { compareSemver, parseGitHubRepository } from '../src/utils/validation';
import { SettingsService } from '../src/services/settingsService';
import { UpdateService, FetchLike } from '../src/services/updateService';
import { __mockState } from './mocks/vscode';

function createMockContext() {
  const workspaceMap = new Map<string, any>();
  const globalMap = new Map<string, any>();
  return {
    workspaceState: {
      get: (k: string, d?: any) => (workspaceMap.has(k) ? workspaceMap.get(k) : d),
      update: async (k: string, v: any) => {
        workspaceMap.set(k, v);
      }
    },
    globalState: {
      get: (k: string, d?: any) => (globalMap.has(k) ? globalMap.get(k) : d),
      update: async (k: string, v: any) => {
        globalMap.set(k, v);
      }
    }
  } as any;
}

describe('UpdateService & Semver Comparison', () => {
  beforeEach(() => {
    __mockState.reset();
  });

  it('compares semantic versions accurately including v-prefix and prereleases', () => {
    expect(compareSemver('1.2.0', '1.1.9')).toBeGreaterThan(0);
    expect(compareSemver('v2.0.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.0.0-beta.1', '1.0.0')).toBeLessThan(0);
    expect(compareSemver('0.9.5', '1.0.0')).toBeLessThan(0);
  });

  it('parses configurable GitHub repository formats', () => {
    expect(parseGitHubRepository('acme/code-submission-pdf')).toEqual({
      owner: 'acme',
      repo: 'code-submission-pdf'
    });
    expect(parseGitHubRepository('https://github.com/acme/code-submission-pdf.git')).toEqual({
      owner: 'acme',
      repo: 'code-submission-pdf'
    });
    expect(parseGitHubRepository('invalid-repo')).toBeNull();
  });

  it('detects newer stable GitHub release and ignores prereleases', async () => {
    const settingsSvc = new SettingsService(createMockContext());
    const mockFetch: FetchLike = async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          tag_name: 'v1.4.0',
          name: 'Release 1.4.0',
          body: 'Added new Dark PDF themes and faster WebP compression.',
          published_at: '2026-12-10T10:00:00Z',
          html_url: 'https://github.com/codesubmission/code-submission-pdf/releases/tag/v1.4.0',
          prerelease: false,
          draft: false,
          assets: [
            {
              name: 'code-submission-pdf-1.4.0.vsix',
              browser_download_url:
                'https://github.com/codesubmission/code-submission-pdf/releases/download/v1.4.0/code-submission-pdf-1.4.0.vsix',
              size: 1024
            }
          ]
        })
      }) as any;

    const updater = new UpdateService(settingsSvc, '1.0.0', mockFetch);
    const res = await updater.checkForUpdate(true);

    expect(res.status).toBe('update-available');
    expect(res.latestVersion).toBe('1.4.0');
    expect(res.vsixAsset?.name).toBe('code-submission-pdf-1.4.0.vsix');

    // Prerelease must be ignored
    const preFetch: FetchLike = async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          tag_name: 'v2.0.0-rc.1',
          prerelease: true,
          draft: false,
          assets: []
        })
      }) as any;

    const preUpdater = new UpdateService(settingsSvc, '1.0.0', preFetch);
    const preRes = await preUpdater.checkForUpdate(true);
    expect(preRes.status).toBe('up-to-date');
  });

  it('handles GitHub API failures and network errors gracefully', async () => {
    const settingsSvc = new SettingsService(createMockContext());
    const failFetch: FetchLike = async () =>
      ({
        ok: false,
        status: 403,
        statusText: 'rate limit exceeded'
      }) as any;

    const updater = new UpdateService(settingsSvc, '1.0.0', failFetch);
    const res = await updater.checkForUpdate(false);
    expect(res.status).toBe('error');
    expect(res.errorMessage).toContain('403');

    const netFetch: FetchLike = async () => {
      throw new Error('ECONNREFUSED');
    };
    const netUpdater = new UpdateService(settingsSvc, '1.0.0', netFetch);
    const netRes = await netUpdater.checkForUpdate(false);
    expect(netRes.status).toBe('error');
    expect(netRes.errorMessage).toContain('ECONNREFUSED');
  });

  it('respects user update preferences, Skip This Version, and VSIX validation', async () => {
    const settingsSvc = new SettingsService(createMockContext());
    __mockState.setConfig('codeSubmission.checkForUpdates', false);

    const updater = new UpdateService(settingsSvc, '1.0.0');
    const disabledRes = await updater.checkForUpdate(false);
    expect(disabledRes.status).toBe('disabled');

    // Verify Skip This Version avoids repeated prompts
    __mockState.setConfig('codeSubmission.checkForUpdates', true);
    const releaseFetch: FetchLike = async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          tag_name: 'v1.2.0',
          published_at: '2026-12-01T00:00:00Z',
          html_url: 'https://github.com/codesubmission/code-submission-pdf/releases/tag/v1.2.0',
          prerelease: false,
          draft: false,
          assets: []
        })
      }) as any;

    const promptUpdater = new UpdateService(settingsSvc, '1.0.0', releaseFetch);
    __mockState.nextDialogResponse = 'Skip This Version';
    await promptUpdater.checkAndPrompt(false);
    expect(__mockState.infoMessages.length).toBe(1);

    // Second automatic check for same skipped version must NOT notify again
    await promptUpdater.checkAndPrompt(false);
    expect(__mockState.infoMessages.length).toBe(1);

    // Verify VSIX validation rejects non-ZIP buffers and accepts valid PK ZIP headers
    expect(() =>
      promptUpdater.verifyVsixBuffer(Buffer.from('not-a-zip'), {
        name: 'bad.vsix',
        browser_download_url: 'https://github.com/a/b/releases/download/v1/bad.vsix',
        size: 9
      })
    ).toThrow(/not a valid VSIX/i);

    const validZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    expect(() =>
      promptUpdater.verifyVsixBuffer(validZip, {
        name: 'good.vsix',
        browser_download_url: 'https://github.com/a/b/releases/download/v1/good.vsix',
        size: 6
      })
    ).not.toThrow();

    expect(promptUpdater.isAllowedGitHubDownloadUrl('https://evil.example.com/payload.vsix')).toBe(false);
    expect(
      promptUpdater.isAllowedGitHubDownloadUrl(
        'https://objects.githubusercontent.com/github-production-release-asset/foo.vsix'
      )
    ).toBe(true);
  });
});
