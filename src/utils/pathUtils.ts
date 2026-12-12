import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Convert OS path separators to POSIX forward slashes for consistent glob matching and PDF headings.
 */
export function toPosixPath(inputPath: string): string {
  return inputPath.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Resolve a workspace-relative path safely, preventing directory traversal outside workspaceRoot.
 * Returns null if the path escapes workspaceRoot or resolves via symlink outside workspaceRoot.
 */
export function resolveSafeWorkspacePath(workspaceRoot: string, relativePath: string): string | null {
  if (!workspaceRoot || !relativePath) {
    return null;
  }

  const normalizedRoot = path.resolve(workspaceRoot);
  const cleanedRelative = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');

  if (cleanedRelative.includes('\0')) {
    return null;
  }

  const resolvedTarget = path.resolve(normalizedRoot, cleanedRelative);
  const rel = path.relative(normalizedRoot, resolvedTarget);

  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }

  try {
    const realRoot = fs.realpathSync(normalizedRoot);
    if (fs.existsSync(resolvedTarget)) {
      const realTarget = fs.realpathSync(resolvedTarget);
      const realRel = path.relative(realRoot, realTarget);
      if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
        return null;
      }
      return realTarget;
    }
  } catch {
    return null;
  }

  return resolvedTarget;
}

/**
 * Check whether a symlink target remains strictly inside the workspace root.
 */
export function isSymlinkInsideWorkspace(workspaceRoot: string, entryPath: string): boolean {
  try {
    const realRoot = fs.realpathSync(path.resolve(workspaceRoot));
    const realTarget = fs.realpathSync(entryPath);
    const rel = path.relative(realRoot, realTarget);
    return !rel.startsWith('..') && !path.isAbsolute(rel);
  } catch {
    return false;
  }
}

/**
 * Resolve an output directory safely and generate a non-colliding PDF path unless overwrite is true.
 */
export function resolveUniqueOutputPath(
  outputDirectory: string,
  filename: string,
  overwriteExisting: boolean
): string {
  const safeDir = path.resolve(outputDirectory);
  const baseName = sanitizeOutputFilename(filename);
  const parsed = path.parse(baseName);
  const stem = parsed.name || 'Submission';
  const ext = parsed.ext.toLowerCase() === '.pdf' ? '.pdf' : '.pdf';

  let candidate = path.join(safeDir, `${stem}${ext}`);
  if (overwriteExisting || !fs.existsSync(candidate)) {
    return candidate;
  }

  let counter = 1;
  while (fs.existsSync(candidate) && counter < 10000) {
    candidate = path.join(safeDir, `${stem}_${counter}${ext}`);
    counter++;
  }
  return candidate;
}

/**
 * Sanitize a user-provided filename to avoid path injection or invalid OS characters.
 */
export function sanitizeOutputFilename(filename: string): string {
  const stripped = path.basename(filename.trim() || 'Submission.pdf');
  const cleaned = stripped.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/^\.+/, '');
  const base = cleaned || 'Submission.pdf';
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

/**
 * Expand template variables like ${projectName} and ${date} in filename templates.
 */
export function expandFilenameTemplate(template: string, projectName: string, dateStr?: string): string {
  const safeProject = (projectName || 'Project').replace(/[^a-zA-Z0-9._-]+/g, '_');
  const safeDate = (dateStr || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, '');
  const expanded = (template || '${projectName}_Submission.pdf')
    .replace(/\$\{projectName\}/g, safeProject)
    .replace(/\$\{date\}/g, safeDate);
  return sanitizeOutputFilename(expanded);
}
