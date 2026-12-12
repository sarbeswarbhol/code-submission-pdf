import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FileEntry,
  FileSelectionState,
  LineRange,
  SelectionConflict,
  SelectionSummary
} from '../models/fileEntry';
import { ExclusionService } from './exclusionService';
import { resolveSafeWorkspacePath, toPosixPath } from '../utils/pathUtils';
import { isBinaryBuffer } from '../utils/validation';

export interface FilePreviewResult {
  relativePath: string;
  content: string;
  lineCount: number;
  truncated: boolean;
  isBinary: boolean;
  error?: string;
}

export class FileSelectionService {
  constructor(private readonly exclusionService: ExclusionService) {}

  /**
   * Re-apply selection state onto discovered file entries without rescanning disk.
   */
  public applySelectionState(tree: FileEntry[], state: FileSelectionState): {
    tree: FileEntry[];
    flatFiles: FileEntry[];
    summary: SelectionSummary;
  } {
    const includedSet = new Set(state.includedPaths.map(toPosixPath));
    const excludedSet = new Set(state.excludedPaths.map(toPosixPath));
    const forceSet = new Set(state.forceIncludedPaths.map(toPosixPath));
    const flatFiles: FileEntry[] = [];

    const walk = (nodes: FileEntry[]): FileEntry[] => {
      return nodes.map((node) => {
        if (node.isDirectory) {
          const children = node.children ? walk(node.children) : [];
          const childFiles = children.filter((c) => !c.isDirectory || c.selected);
          const allSelected =
            children.length > 0 && childFiles.length > 0 && children.every((c) => c.selected);
          return {
            ...node,
            children,
            selected: allSelected
          };
        }

        const rel = toPosixPath(node.relativePath);
        const evalResult = this.exclusionService.evaluate(rel, false, {
          explicitExcludedPaths: excludedSet,
          isBinary: node.isBinary,
          isOversized: node.isOversized
        });

        const isExcludedByRule =
          node.exclusionReason === 'unreadable' || node.exclusionReason === 'symlink-outside'
            ? true
            : evalResult.excluded;

        const forceIncluded = forceSet.has(rel);
        const matchedIncludePattern = this.exclusionService.matchesIncludePattern(rel);

        const defaultIncludeAll = state.defaultIncludeAll ?? true;
        let selected = false;
        if (forceIncluded) {
          selected = true;
        } else if (isExcludedByRule) {
          selected = false;
        } else if (!defaultIncludeAll || includedSet.size > 0 || state.includePatterns.length > 0) {
          selected = includedSet.has(rel) || matchedIncludePattern;
        } else {
          selected = true;
        }

        const updated: FileEntry = {
          ...node,
          isExcludedByRule,
          exclusionReason:
            node.exclusionReason === 'unreadable' || node.exclusionReason === 'symlink-outside'
              ? node.exclusionReason
              : evalResult.reason,
          matchedRule: evalResult.matchedRule,
          forceIncluded,
          selected,
          lineRange: state.lineRanges?.[rel]
        };
        flatFiles.push(updated);
        return updated;
      });
    };

    const updatedTree = walk(tree);
    const summary = this.computeSummary(flatFiles);
    return { tree: updatedTree, flatFiles, summary };
  }

  public computeSummary(flatFiles: FileEntry[]): SelectionSummary {
    let selectedCount = 0;
    let excludedCount = 0;
    let forceIncludedCount = 0;
    let totalSelectedBytes = 0;

    for (const file of flatFiles) {
      if (file.selected) {
        selectedCount++;
        totalSelectedBytes += file.sizeBytes;
      } else {
        excludedCount++;
      }
      if (file.forceIncluded && file.selected) {
        forceIncludedCount++;
      }
    }

    return {
      totalFiles: flatFiles.length,
      selectedCount,
      excludedCount,
      forceIncludedCount,
      totalSelectedBytes
    };
  }

  /**
   * Detect conflicts when a user explicitly tries to include files that are normally excluded.
   */
  public detectConflicts(flatFiles: FileEntry[], targetPaths: string[]): SelectionConflict[] {
    const targetSet = new Set(targetPaths.map(toPosixPath));
    const conflicts: SelectionConflict[] = [];

    for (const file of flatFiles) {
      if (!targetSet.has(file.relativePath)) {
        continue;
      }
      if (file.isExcludedByRule && file.exclusionReason) {
        conflicts.push({
          relativePath: file.relativePath,
          reason: file.exclusionReason,
          matchedRule: file.matchedRule,
          isSensitive: file.isSensitive,
          isBinary: file.isBinary,
          message: this.formatConflictMessage(file)
        });
      }
    }

    return conflicts;
  }

  /**
   * Select or deselect all non-excluded files in a folder or the entire workspace.
   */
  public setFolderSelection(
    flatFiles: FileEntry[],
    state: FileSelectionState,
    folderPath: string | null,
    select: boolean
  ): FileSelectionState {
    const prefix = folderPath ? `${toPosixPath(folderPath).replace(/\/+$/, '')}/` : '';
    const defaultIncludeAll = state.defaultIncludeAll ?? true;
    const baseIncluded =
      !defaultIncludeAll || state.includedPaths.length > 0
        ? state.includedPaths.map(toPosixPath)
        : flatFiles.filter((f) => f.selected).map((f) => f.relativePath);

    const includedSet = new Set(baseIncluded);
    const excludedSet = new Set(state.excludedPaths.map(toPosixPath));
    const forceSet = new Set(state.forceIncludedPaths.map(toPosixPath));

    for (const file of flatFiles) {
      if (folderPath && file.relativePath !== folderPath && !file.relativePath.startsWith(prefix)) {
        continue;
      }
      if (select) {
        if (!file.isExcludedByRule || excludedSet.has(file.relativePath)) {
          excludedSet.delete(file.relativePath);
          if (
            !this.exclusionService.evaluate(file.relativePath, false, {
              explicitExcludedPaths: excludedSet,
              isBinary: file.isBinary,
              isOversized: file.isOversized
            }).excluded
          ) {
            includedSet.add(file.relativePath);
          }
        }
      } else {
        includedSet.delete(file.relativePath);
        forceSet.delete(file.relativePath);
      }
    }

    const nextDefaultIncludeAll = folderPath === null ? select : false;
    return {
      ...state,
      defaultIncludeAll: nextDefaultIncludeAll,
      includedPaths: Array.from(includedSet),
      excludedPaths: Array.from(excludedSet),
      forceIncludedPaths: Array.from(forceSet)
    };
  }

  /**
   * Toggle a single file. Returns conflicts if selecting a normally-excluded file without force=true.
   */
  public toggleFileSelection(
    flatFiles: FileEntry[],
    state: FileSelectionState,
    relativePath: string,
    select: boolean,
    force = false
  ): { nextState: FileSelectionState; conflict?: SelectionConflict } {
    const posix = toPosixPath(relativePath);
    const file = flatFiles.find((f) => f.relativePath === posix);

    if (select && file && file.isExcludedByRule && !force) {
      return {
        nextState: state,
        conflict: {
          relativePath: file.relativePath,
          reason: file.exclusionReason ?? 'default-rule',
          matchedRule: file.matchedRule,
          isSensitive: file.isSensitive,
          isBinary: file.isBinary,
          message: this.formatConflictMessage(file)
        }
      };
    }

    const defaultIncludeAll = state.defaultIncludeAll ?? true;
    const baseIncluded =
      !defaultIncludeAll || state.includedPaths.length > 0
        ? state.includedPaths.map(toPosixPath)
        : flatFiles.filter((f) => f.selected).map((f) => f.relativePath);

    const includedSet = new Set(baseIncluded);
    const excludedSet = new Set(state.excludedPaths.map(toPosixPath));
    const forceSet = new Set(state.forceIncludedPaths.map(toPosixPath));

    if (select) {
      includedSet.add(posix);
      excludedSet.delete(posix);
      if (file?.isExcludedByRule && force) {
        forceSet.add(posix);
      }
    } else {
      includedSet.delete(posix);
      forceSet.delete(posix);
      if (file && !file.isExcludedByRule) {
        excludedSet.add(posix);
      }
    }

    return {
      nextState: {
        ...state,
        defaultIncludeAll: false,
        includedPaths: Array.from(includedSet),
        excludedPaths: Array.from(excludedSet),
        forceIncludedPaths: Array.from(forceSet)
      }
    };
  }

  /**
   * Set or clear a 1-based inclusive line range snippet for a specific file.
   */
  public setFileLineRange(
    state: FileSelectionState,
    relativePath: string,
    range: LineRange | null
  ): FileSelectionState {
    const posix = toPosixPath(relativePath);
    const nextRanges: Record<string, LineRange> = { ...(state.lineRanges ?? {}) };

    if (!range) {
      delete nextRanges[posix];
      return { ...state, lineRanges: nextRanges };
    }

    const startLine = Math.floor(range.startLine);
    const endLine = Math.floor(range.endLine);
    if (!Number.isFinite(startLine) || !Number.isFinite(endLine) || startLine < 1 || endLine < startLine) {
      throw new Error('Line range must use valid integers with Start >= 1 and End >= Start.');
    }

    nextRanges[posix] = { startLine, endLine };
    return { ...state, lineRanges: nextRanges };
  }

  /**
   * Safely preview a workspace file up to maxPreviewBytes.
   */
  public async readFilePreview(
    workspaceRoot: string,
    relativePath: string,
    maxPreviewBytes = 128 * 1024
  ): Promise<FilePreviewResult> {
    const safePath = resolveSafeWorkspacePath(workspaceRoot, relativePath);
    if (!safePath) {
      return {
        relativePath,
        content: '',
        lineCount: 0,
        truncated: false,
        isBinary: false,
        error: 'Access denied: path is outside the workspace boundary.'
      };
    }

    try {
      const stat = await fs.promises.stat(safePath);
      const readLen = Math.min(stat.size, maxPreviewBytes);
      const handle = await fs.promises.open(safePath, 'r');
      try {
        const buffer = Buffer.alloc(readLen);
        await handle.read(buffer, 0, readLen, 0);
        if (isBinaryBuffer(buffer)) {
          return {
            relativePath,
            content: '',
            lineCount: 0,
            truncated: false,
            isBinary: true,
            error: 'Binary file detected. Binary files cannot be previewed as source code.'
          };
        }
        const text = buffer.toString('utf8');
        return {
          relativePath,
          content: text,
          lineCount: text.split(/\r?\n/).length,
          truncated: stat.size > maxPreviewBytes,
          isBinary: false
        };
      } finally {
        await handle.close();
      }
    } catch (err) {
      return {
        relativePath,
        content: '',
        lineCount: 0,
        truncated: false,
        isBinary: false,
        error: `Unable to read file: ${path.basename(relativePath)} (${(err as Error).message})`
      };
    }
  }

  private formatConflictMessage(file: FileEntry): string {
    if (file.isSensitive) {
      return `"${file.relativePath}" appears to contain secrets, API keys, or credentials. Including it in a PDF could expose sensitive information.`;
    }
    if (file.isBinary) {
      return `"${file.relativePath}" is detected as a binary file and cannot be cleanly rendered as source code.`;
    }
    if (file.exclusionReason === 'oversized') {
      return `"${file.relativePath}" exceeds the configured maximum file size limit.`;
    }
    if (file.exclusionReason === 'hidden') {
      return `"${file.relativePath}" is a hidden dotfile/dot-folder and is excluded by your settings.`;
    }
    if (file.exclusionReason === 'explicit-exclude') {
      return `"${file.relativePath}" was previously excluded explicitly.`;
    }
    return `"${file.relativePath}" matches exclusion rule "${file.matchedRule ?? 'default'}".`;
  }
}
