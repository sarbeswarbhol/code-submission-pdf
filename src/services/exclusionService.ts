import picomatch from 'picomatch';
import { DEFAULT_EXCLUDE_PATTERNS } from '../models/settings';
import { ExclusionReason } from '../models/fileEntry';
import { isSensitivePath } from '../utils/validation';
import { toPosixPath } from '../utils/pathUtils';

export interface ExclusionEvaluation {
  excluded: boolean;
  reason?: ExclusionReason;
  matchedRule?: string;
  isSensitive: boolean;
}

interface CompiledRule {
  raw: string;
  isDefault: boolean;
  matcher: (input: string) => boolean;
}

/**
 * Normalizes a glob pattern so folder patterns like ".git/" match both ".git" and ".git/..."
 * and basename patterns like "*.pyc" match at any depth.
 */
export function normalizeGlobPattern(pattern: string): string[] {
  const trimmed = toPosixPath(pattern.trim());
  if (!trimmed) {
    return [];
  }

  // Strip trailing slash for folder patterns and expand to folder + descendants
  if (trimmed.endsWith('/')) {
    const dir = trimmed.slice(0, -1);
    if (!dir) {
      return [];
    }
    if (dir.includes('/')) {
      return [dir, `${dir}/**`];
    }
    return [dir, `${dir}/**`, `**/${dir}`, `**/${dir}/**`];
  }

  // If pattern ends with /**, also match the folder itself
  if (trimmed.endsWith('/**')) {
    const dir = trimmed.slice(0, -3);
    if (dir && !dir.includes('/')) {
      return [dir, trimmed, `**/${dir}`, `**/${dir}/**`];
    }
    return [dir, trimmed];
  }

  // Basename pattern without slash (e.g. "*.pyc" or ".env") should match anywhere
  if (!trimmed.includes('/')) {
    return [trimmed, `**/${trimmed}`];
  }

  return [trimmed];
}

export class ExclusionService {
  private readonly defaultRules: CompiledRule[];
  private userRules: CompiledRule[] = [];
  private includeRules: Array<(input: string) => boolean> = [];
  private includeHiddenFiles = false;

  constructor(
    userExcludePatterns: string[] = DEFAULT_EXCLUDE_PATTERNS,
    includeHiddenFiles = false,
    includePatterns: string[] = []
  ) {
    this.defaultRules = this.compilePatterns(DEFAULT_EXCLUDE_PATTERNS, true);
    this.updateRules(userExcludePatterns, includeHiddenFiles, includePatterns);
  }

  public updateRules(
    excludePatterns: string[],
    includeHiddenFiles: boolean,
    includePatterns: string[] = []
  ): void {
    this.includeHiddenFiles = includeHiddenFiles;
    const defaultSet = new Set(DEFAULT_EXCLUDE_PATTERNS);
    const customPatterns = excludePatterns.filter((p) => !defaultSet.has(p));
    const activeDefaultPatterns = excludePatterns.filter((p) => defaultSet.has(p));

    // Only apply default patterns that remain enabled in excludePatterns
    this.userRules = [
      ...this.compilePatterns(activeDefaultPatterns, true),
      ...this.compilePatterns(customPatterns, false)
    ];

    this.includeRules = includePatterns
      .flatMap((p) => normalizeGlobPattern(p))
      .map((g) => picomatch(g, { dot: true, nocase: process.platform === 'win32' }));
  }

  public matchesIncludePattern(relativePath: string): boolean {
    const posix = toPosixPath(relativePath);
    return this.includeRules.some((fn) => fn(posix));
  }

  public evaluate(
    relativePath: string,
    isDirectory: boolean,
    options?: {
      explicitExcludedPaths?: Set<string>;
      isBinary?: boolean;
      isOversized?: boolean;
    }
  ): ExclusionEvaluation {
    const posix = toPosixPath(relativePath);
    const isSensitive = !isDirectory && isSensitivePath(posix);

    // 1. Explicit exclusion paths (exact or folder prefix)
    if (options?.explicitExcludedPaths) {
      for (const ex of options.explicitExcludedPaths) {
        const normEx = toPosixPath(ex).replace(/\/+$/, '');
        if (posix === normEx || posix.startsWith(`${normEx}/`)) {
          return {
            excluded: true,
            reason: 'explicit-exclude',
            matchedRule: normEx,
            isSensitive
          };
        }
      }
    }

    // 2. Glob exclusion patterns (default or user-defined)
    for (const rule of this.userRules) {
      if (rule.matcher(posix)) {
        return {
          excluded: true,
          reason: rule.isDefault ? 'default-rule' : 'user-rule',
          matchedRule: rule.raw,
          isSensitive
        };
      }
    }

    // 3. Sensitive file safeguard (even if user removed default patterns)
    if (isSensitive) {
      return {
        excluded: true,
        reason: 'default-rule',
        matchedRule: 'sensitive-credentials-guard',
        isSensitive: true
      };
    }

    // 4. Hidden files/folders when includeHiddenFiles is false
    if (!this.includeHiddenFiles) {
      const segments = posix.split('/');
      if (segments.some((seg) => seg.startsWith('.') && seg !== '.' && seg !== '..')) {
        return {
          excluded: true,
          reason: 'hidden',
          matchedRule: '.*',
          isSensitive
        };
      }
    }

    // 5. Binary check
    if (options?.isBinary) {
      return {
        excluded: true,
        reason: 'binary',
        isSensitive
      };
    }

    // 6. Oversized check
    if (options?.isOversized) {
      return {
        excluded: true,
        reason: 'oversized',
        isSensitive
      };
    }

    return {
      excluded: false,
      isSensitive
    };
  }

  public isHeavyExcludedDir(relativePath: string): boolean {
    const posix = toPosixPath(relativePath);
    const base = posix.split('/').pop() || '';
    const heavyDirs = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', '.next', '.nuxt']);
    if (!heavyDirs.has(base)) {
      return false;
    }
    return this.evaluate(posix, true).excluded;
  }

  public getDefaultPatterns(): string[] {
    return [...DEFAULT_EXCLUDE_PATTERNS];
  }

  private compilePatterns(patterns: string[], isDefault: boolean): CompiledRule[] {
    const compiled: CompiledRule[] = [];
    const nocase = process.platform === 'win32';
    for (const raw of patterns) {
      const expanded = normalizeGlobPattern(raw);
      if (expanded.length === 0) {
        continue;
      }
      const matchers = expanded.map((g) => picomatch(g, { dot: true, nocase }));
      compiled.push({
        raw,
        isDefault,
        matcher: (input: string) => matchers.some((m) => m(input))
      });
    }
    return compiled;
  }
}
