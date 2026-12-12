import * as fs from 'node:fs';
import * as path from 'node:path';
import { FileEntry } from '../models/fileEntry';
import { ExclusionService } from './exclusionService';
import { isBinaryFile } from '../utils/validation';
import { isSymlinkInsideWorkspace, toPosixPath } from '../utils/pathUtils';
import { logger } from '../utils/logger';

export interface DiscoveryOptions {
  maxFileSizeKb: number;
  maxTotalEntries?: number;
  explicitExcludedPaths?: Set<string>;
  forceIncludedPaths?: Set<string>;
  signal?: AbortSignal;
}

export interface DiscoveryResult {
  tree: FileEntry[];
  flatFiles: FileEntry[];
  truncatedByLimit: boolean;
}

export class FileDiscoveryService {
  constructor(private readonly exclusionService: ExclusionService) {}

  /**
   * Discover all files and folders in workspaceRoot safely and asynchronously.
   */
  public async discoverWorkspace(
    workspaceRoot: string,
    options: DiscoveryOptions
  ): Promise<DiscoveryResult> {
    const normalizedRoot = path.resolve(workspaceRoot);
    const flatFiles: FileEntry[] = [];
    const visitedRealDirs = new Set<string>();
    const maxEntries = options.maxTotalEntries ?? 25000;
    let entryCount = 0;
    let truncatedByLimit = false;

    try {
      visitedRealDirs.add(await fs.promises.realpath(normalizedRoot));
    } catch {
      return { tree: [], flatFiles: [], truncatedByLimit: false };
    }

    const walk = async (dirAbs: string, dirRel: string): Promise<FileEntry[]> => {
      if (options.signal?.aborted) {
        throw new Error('File discovery cancelled.');
      }
      if (entryCount >= maxEntries) {
        truncatedByLimit = true;
        return [];
      }

      let dirents: fs.Dirent[];
      try {
        dirents = await fs.promises.readdir(dirAbs, { withFileTypes: true });
      } catch (err) {
        logger.warn(`Unable to read directory ${dirRel || '.'}: ${(err as Error).message}`);
        return [];
      }

      // Sort directories first, then files alphabetically
      dirents.sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) {
          return a.isDirectory() ? -1 : 1;
        }
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      });

      const nodes: FileEntry[] = [];

      for (const dirent of dirents) {
        if (options.signal?.aborted) {
          throw new Error('File discovery cancelled.');
        }
        if (entryCount >= maxEntries) {
          truncatedByLimit = true;
          break;
        }

        const absPath = path.join(dirAbs, dirent.name);
        const relPath = toPosixPath(dirRel ? `${dirRel}/${dirent.name}` : dirent.name);
        const isSymlink = dirent.isSymbolicLink();

        let isDir = dirent.isDirectory();
        let isFile = dirent.isFile();

        if (isSymlink) {
          if (!isSymlinkInsideWorkspace(normalizedRoot, absPath)) {
            nodes.push({
              relativePath: relPath,
              name: dirent.name,
              extension: path.extname(dirent.name).toLowerCase(),
              sizeBytes: 0,
              isDirectory: false,
              isBinary: false,
              isSensitive: false,
              isOversized: false,
              isExcludedByRule: true,
              exclusionReason: 'symlink-outside',
              forceIncluded: false,
              selected: false
            });
            entryCount++;
            continue;
          }

          try {
            const stat = await fs.promises.stat(absPath);
            isDir = stat.isDirectory();
            isFile = stat.isFile();
          } catch {
            continue;
          }
        }

        if (isDir) {
          try {
            const realDir = await fs.promises.realpath(absPath);
            if (visitedRealDirs.has(realDir)) {
              continue; // Prevent symlink loop
            }
            visitedRealDirs.add(realDir);
          } catch {
            continue;
          }

          const dirEval = this.exclusionService.evaluate(relPath, true, {
            explicitExcludedPaths: options.explicitExcludedPaths
          });

          const hasForceIncludedChild = Array.from(options.forceIncludedPaths ?? []).some(
            (p) => p === relPath || p.startsWith(`${relPath}/`)
          );

          // Avoid crawling massive dependency/VCS directories unless user forced something inside
          const skipChildren =
            this.exclusionService.isHeavyExcludedDir(relPath) && !hasForceIncludedChild;

          const children = skipChildren ? [] : await walk(absPath, relPath);

          const dirNode: FileEntry = {
            relativePath: relPath,
            name: dirent.name,
            extension: '',
            sizeBytes: 0,
            isDirectory: true,
            isBinary: false,
            isSensitive: false,
            isOversized: false,
            isExcludedByRule: dirEval.excluded,
            exclusionReason: dirEval.reason,
            matchedRule: dirEval.matchedRule,
            forceIncluded: false,
            selected: false,
            children
          };
          nodes.push(dirNode);
          entryCount++;
        } else if (isFile) {
          let sizeBytes = 0;
          let unreadable = false;
          try {
            const stat = await fs.promises.stat(absPath);
            sizeBytes = stat.size;
            // Verify read access
            await fs.promises.access(absPath, fs.constants.R_OK);
          } catch {
            unreadable = true;
          }

          const isOversized = sizeBytes > options.maxFileSizeKb * 1024;
          // Only probe file header if it's readable and not already oversized/excluded by name
          const preEval = this.exclusionService.evaluate(relPath, false, {
            explicitExcludedPaths: options.explicitExcludedPaths,
            isOversized
          });

          const binary = unreadable
            ? false
            : isBinaryFile(absPath);

          const finalEval = unreadable
            ? {
                excluded: true,
                reason: 'unreadable' as const,
                isSensitive: preEval.isSensitive
              }
            : this.exclusionService.evaluate(relPath, false, {
                explicitExcludedPaths: options.explicitExcludedPaths,
                isBinary: binary,
                isOversized
              });

          const forceIncluded = options.forceIncludedPaths?.has(relPath) ?? false;
          const fileEntry: FileEntry = {
            relativePath: relPath,
            name: dirent.name,
            extension: path.extname(dirent.name).toLowerCase(),
            sizeBytes,
            isDirectory: false,
            isBinary: binary,
            isSensitive: finalEval.isSensitive,
            isOversized,
            isExcludedByRule: finalEval.excluded,
            exclusionReason: finalEval.reason,
            matchedRule: finalEval.matchedRule,
            forceIncluded,
            selected: forceIncluded || !finalEval.excluded
          };

          nodes.push(fileEntry);
          flatFiles.push(fileEntry);
          entryCount++;
        }
      }

      return nodes;
    };

    const tree = await walk(normalizedRoot, '');
    return { tree, flatFiles, truncatedByLimit };
  }
}
