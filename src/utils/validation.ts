import * as fs from 'node:fs';
import * as path from 'node:path';

const KNOWN_BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.tiff', '.avif',
  '.pdf', '.zip', '.tar', '.gz', '.bz2', '.xz', '.7z', '.rar',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.o', '.obj', '.a', '.lib',
  '.class', '.jar', '.war', '.ear', '.pyc', '.pyo', '.pyd', '.wasm',
  '.db', '.sqlite', '.sqlite3', '.mdb', '.parquet',
  '.mp3', '.wav', '.ogg', '.flac', '.mp4', '.mkv', '.avi', '.mov', '.webm',
  '.ttf', '.otf', '.woff', '.woff2', '.eot',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx'
]);

const SENSITIVE_BASENAME_PATTERNS = [
  /^\.env(\..+)?$/i,
  /^secrets?\..+$/i,
  /^credentials?\..+$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /^\.npmrc$/i,
  /^\.pypirc$/i,
  /^\.netrc$/i,
  /^service[-_]?account.*\.json$/i,
  /^firebase.*\.json$/i,
  /.*(secret|credential|private[-_]?key|apikey|api[-_]?key).*/i
];

const SENSITIVE_EXTENSIONS = new Set([
  '.pem', '.key', '.p12', '.pfx', '.jks', '.keystore', '.kdbx'
]);

/**
 * Inspect file extension and leading bytes to determine whether a file is binary.
 */
export function isBinaryFile(filePath: string, sampleBuffer?: Buffer): boolean {
  const ext = path.extname(filePath).toLowerCase();
  if (KNOWN_BINARY_EXTENSIONS.has(ext)) {
    return true;
  }

  let buf = sampleBuffer;
  if (!buf) {
    try {
      const fd = fs.openSync(filePath, 'r');
      try {
        const probe = Buffer.alloc(8192);
        const bytesRead = fs.readSync(fd, probe, 0, probe.length, 0);
        buf = probe.subarray(0, bytesRead);
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return false;
    }
  }

  return isBinaryBuffer(buf);
}

/**
 * Pure buffer binary detection: checks for null bytes and suspicious control characters.
 */
export function isBinaryBuffer(buf: Buffer): boolean {
  if (buf.length === 0) {
    return false;
  }

  const limit = Math.min(buf.length, 8192);
  let nonPrintable = 0;

  for (let i = 0; i < limit; i++) {
    const byte = buf[i];
    if (byte === 0) {
      return true; // Null byte is an unambiguous binary marker (UTF-16 excluded unless BOM)
    }
    // Control characters outside tab(9), LF(10), CR(13), FF(12)
    if (byte < 7 || (byte > 13 && byte < 32 && byte !== 27)) {
      nonPrintable++;
    }
  }

  return nonPrintable / limit > 0.15;
}

/**
 * Detect whether a relative path represents a secret, key, or credential file.
 */
export function isSensitivePath(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/');
  const segments = normalized.split('/');
  const baseName = segments[segments.length - 1] || '';
  const ext = path.extname(baseName).toLowerCase();

  if (SENSITIVE_EXTENSIONS.has(ext)) {
    return true;
  }

  return SENSITIVE_BASENAME_PATTERNS.some((pattern) => pattern.test(baseName));
}

/**
 * Parse a GitHub repository configuration ("owner/repo" or "https://github.com/owner/repo")
 * into normalized `{ owner, repo }`, or null if invalid.
 */
export function parseGitHubRepository(input: string): { owner: string; repo: string } | null {
  const trimmed = (input || '').trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!trimmed) {
    return null;
  }

  let slug = trimmed;
  if (trimmed.startsWith('https://github.com/') || trimmed.startsWith('http://github.com/')) {
    slug = trimmed.replace(/^https?:\/\/github\.com\//i, '');
  }

  const parts = slug.split('/').filter(Boolean);
  if (parts.length !== 2) {
    return null;
  }

  const [owner, repo] = parts;
  const validPart = /^[A-Za-z0-9_.-]+$/;
  if (!validPart.test(owner) || !validPart.test(repo)) {
    return null;
  }

  return { owner, repo };
}

/**
 * Validate semantic version string (supports optional leading 'v') and return numeric tuple.
 */
export function parseSemver(version: string): { major: number; minor: number; patch: number; prerelease: string | null } | null {
  const cleaned = (version || '').trim().replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/);
  if (!match) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null
  };
}

/**
 * Compare two semantic versions. Returns:
 *  > 0 if a > b
 *    0 if a == b
 *  < 0 if a < b
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    return 0;
  }
  if (pa.major !== pb.major) {
    return pa.major - pb.major;
  }
  if (pa.minor !== pb.minor) {
    return pa.minor - pb.minor;
  }
  if (pa.patch !== pb.patch) {
    return pa.patch - pb.patch;
  }
  if (pa.prerelease === pb.prerelease) {
    return 0;
  }
  // Stable release > prerelease
  if (pa.prerelease === null) {
    return 1;
  }
  if (pb.prerelease === null) {
    return -1;
  }
  return pa.prerelease.localeCompare(pb.prerelease);
}
