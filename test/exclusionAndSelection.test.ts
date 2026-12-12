import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ExclusionService } from '../src/services/exclusionService';
import { FileDiscoveryService } from '../src/services/fileDiscoveryService';
import { FileSelectionService } from '../src/services/fileSelectionService';
import { DEFAULT_EXCLUDE_PATTERNS } from '../src/models/settings';
import { FileSelectionState } from '../src/models/fileEntry';
import { resolveSafeWorkspacePath } from '../src/utils/pathUtils';

describe('ExclusionService & FileSelectionService', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cs-sel-test-'));
  });

  afterEach(async () => {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  });

  it('excludes default directories, compiled artifacts, archives, databases, and secrets', () => {
    const svc = new ExclusionService(DEFAULT_EXCLUDE_PATTERNS, false);

    expect(svc.evaluate('.git/config', false).excluded).toBe(true);
    expect(svc.evaluate('node_modules/pkg/index.js', false).excluded).toBe(true);
    expect(svc.evaluate('__pycache__/app.cpython-311.pyc', false).excluded).toBe(true);
    expect(svc.evaluate('dist/extension.js', false).excluded).toBe(true);
    expect(svc.evaluate('.venv/bin/python', false).excluded).toBe(true);
    expect(svc.evaluate('app/build/Main.class', false).excluded).toBe(true);
    expect(svc.evaluate('out/app.exe', false).excluded).toBe(true);
    expect(svc.evaluate('data/local.sqlite3', false).excluded).toBe(true);
    expect(svc.evaluate('backup.zip', false).excluded).toBe(true);
    expect(svc.evaluate('report.pdf', false).excluded).toBe(true);
    expect(svc.evaluate('.env', false).excluded).toBe(true);
    expect(svc.evaluate('.env.production', false).excluded).toBe(true);
    expect(svc.evaluate('config/credentials.json', false).excluded).toBe(true);
    expect(svc.evaluate('keys/private.pem', false).excluded).toBe(true);

    // Valid source files across languages must NOT be excluded
    expect(svc.evaluate('src/main.py', false).excluded).toBe(false);
    expect(svc.evaluate('src/App.tsx', false).excluded).toBe(false);
    expect(svc.evaluate('Main.java', false).excluded).toBe(false);
    expect(svc.evaluate('src/core.cpp', false).excluded).toBe(false);
    expect(svc.evaluate('app/MainActivity.kt', false).excluded).toBe(false);
    expect(svc.evaluate('public/index.html', false).excluded).toBe(false);
  });

  it('supports user custom glob exclusion and inclusion patterns', () => {
    const svc = new ExclusionService([...DEFAULT_EXCLUDE_PATTERNS, '**/*.log', 'fixtures/**'], false, [
      'src/**/*.ts'
    ]);
    expect(svc.evaluate('logs/server.log', false).excluded).toBe(true);
    expect(svc.evaluate('fixtures/sample.json', false).excluded).toBe(true);
    expect(svc.matchesIncludePattern('src/utils/helper.ts')).toBe(true);
    expect(svc.matchesIncludePattern('src/utils/helper.py')).toBe(false);
  });

  it('detects conflicts when explicitly selecting a normally excluded file and allows force-inclusion', async () => {
    await fs.promises.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.promises.writeFile(path.join(tmpDir, 'src', 'app.ts'), 'export const x = 1;\n');
    await fs.promises.writeFile(path.join(tmpDir, '.env'), 'API_KEY=demo\n');

    const exclusionSvc = new ExclusionService(DEFAULT_EXCLUDE_PATTERNS, false);
    const discoverySvc = new FileDiscoveryService(exclusionSvc);
    const selectionSvc = new FileSelectionService(exclusionSvc);

    const discovered = await discoverySvc.discoverWorkspace(tmpDir, { maxFileSizeKb: 512 });
    let state: FileSelectionState = {
      includedPaths: [],
      excludedPaths: [],
      includePatterns: [],
      excludePatterns: [...DEFAULT_EXCLUDE_PATTERNS],
      forceIncludedPaths: []
    };

    const applied1 = selectionSvc.applySelectionState(discovered.tree, state);
    expect(applied1.summary.selectedCount).toBe(1);
    expect(applied1.summary.excludedCount).toBe(1);

    // Attempt to select .env without force -> returns conflict
    const attempt = selectionSvc.toggleFileSelection(applied1.flatFiles, state, '.env', true, false);
    expect(attempt.conflict).toBeDefined();
    expect(attempt.conflict?.isSensitive).toBe(true);

    // Force include after user confirmation
    const forced = selectionSvc.toggleFileSelection(applied1.flatFiles, state, '.env', true, true);
    expect(forced.conflict).toBeUndefined();
    const applied2 = selectionSvc.applySelectionState(discovered.tree, forced.nextState);
    expect(applied2.summary.selectedCount).toBe(2);
    expect(applied2.summary.forceIncludedCount).toBe(1);
  });

  it('supports folder selection, Select All, and Deselect All', async () => {
    await fs.promises.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.promises.mkdir(path.join(tmpDir, 'tests'), { recursive: true });
    await fs.promises.writeFile(path.join(tmpDir, 'src', 'a.js'), 'console.log(1);');
    await fs.promises.writeFile(path.join(tmpDir, 'src', 'b.js'), 'console.log(2);');
    await fs.promises.writeFile(path.join(tmpDir, 'tests', 'a.test.js'), 'test();');

    const exclusionSvc = new ExclusionService(DEFAULT_EXCLUDE_PATTERNS, false);
    const discoverySvc = new FileDiscoveryService(exclusionSvc);
    const selectionSvc = new FileSelectionService(exclusionSvc);
    const discovered = await discoverySvc.discoverWorkspace(tmpDir, { maxFileSizeKb: 512 });

    let state: FileSelectionState = {
      includedPaths: [],
      excludedPaths: [],
      includePatterns: [],
      excludePatterns: [...DEFAULT_EXCLUDE_PATTERNS],
      forceIncludedPaths: []
    };

    // Deselect all
    state = selectionSvc.setFolderSelection(discovered.flatFiles, state, null, false);
    let res = selectionSvc.applySelectionState(discovered.tree, state);
    expect(res.summary.selectedCount).toBe(0);

    // Select only 'src' folder
    state = selectionSvc.setFolderSelection(discovered.flatFiles, state, 'src', true);
    res = selectionSvc.applySelectionState(discovered.tree, state);
    expect(res.summary.selectedCount).toBe(2);

    // Select all
    state = selectionSvc.setFolderSelection(discovered.flatFiles, state, null, true);
    res = selectionSvc.applySelectionState(discovered.tree, state);
    expect(res.summary.selectedCount).toBe(3);
  });

  it('blocks directory traversal outside workspace root', () => {
    expect(resolveSafeWorkspacePath(tmpDir, '../outside.txt')).toBeNull();
    expect(resolveSafeWorkspacePath(tmpDir, 'subdir/../../etc/passwd')).toBeNull();
    expect(resolveSafeWorkspacePath(tmpDir, 'safe/file.ts')).not.toBeNull();
  });

  it('sets, validates, applies, and clears per-file line range snippets', async () => {
    await fs.promises.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.promises.writeFile(path.join(tmpDir, 'src', 'long.ts'), 'l1\nl2\nl3\nl4\nl5\n');

    const exclusionSvc = new ExclusionService(DEFAULT_EXCLUDE_PATTERNS, false);
    const discoverySvc = new FileDiscoveryService(exclusionSvc);
    const selectionSvc = new FileSelectionService(exclusionSvc);
    const discovered = await discoverySvc.discoverWorkspace(tmpDir, { maxFileSizeKb: 512 });

    let state: FileSelectionState = {
      includedPaths: [],
      excludedPaths: [],
      includePatterns: [],
      excludePatterns: [...DEFAULT_EXCLUDE_PATTERNS],
      forceIncludedPaths: []
    };

    expect(() =>
      selectionSvc.setFileLineRange(state, 'src/long.ts', { startLine: 10, endLine: 3 })
    ).toThrow(/valid integers/i);

    state = selectionSvc.setFileLineRange(state, 'src/long.ts', { startLine: 2, endLine: 4 });
    let applied = selectionSvc.applySelectionState(discovered.tree, state);
    expect(applied.flatFiles[0].lineRange).toEqual({ startLine: 2, endLine: 4 });

    state = selectionSvc.setFileLineRange(state, 'src/long.ts', null);
    applied = selectionSvc.applySelectionState(discovered.tree, state);
    expect(applied.flatFiles[0].lineRange).toBeUndefined();
  });
});
