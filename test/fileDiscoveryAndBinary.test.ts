import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ExclusionService } from '../src/services/exclusionService';
import { FileDiscoveryService } from '../src/services/fileDiscoveryService';
import { DEFAULT_EXCLUDE_PATTERNS } from '../src/models/settings';
import { isBinaryBuffer, isBinaryFile } from '../src/utils/validation';

describe('FileDiscoveryService & Binary Detection', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cs-disc-test-'));
  });

  afterEach(async () => {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  });

  it('detects binary content by null bytes and extensions while allowing UTF-8 code', async () => {
    const binBuf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x00, 0x01, 0x02]);
    expect(isBinaryBuffer(binBuf)).toBe(true);

    const textBuf = Buffer.from('def greet(name: str) -> str:\n    return f"Hello, {name} → 世界"\n', 'utf8');
    expect(isBinaryBuffer(textBuf)).toBe(false);

    const customBinPath = path.join(tmpDir, 'blob.dat');
    await fs.promises.writeFile(customBinPath, binBuf);
    expect(isBinaryFile(customBinPath)).toBe(true);
  });

  it('discovers multi-language projects and excludes binaries and node_modules', async () => {
    const files: Record<string, string | Buffer> = {
      'main.py': 'print("hello")\n',
      'src/app.tsx': 'export const App = () => <div/>;\n',
      'cpp/engine.cpp': '#include <iostream>\nint main() { return 0; }\n',
      'java/Main.java': 'public class Main { public static void main(String[] a) {} }\n',
      'web/styles.css': 'body { color: #111; }\n',
      'node_modules/leftpad/index.js': 'module.exports = {};\n',
      'assets/unknown.dat': Buffer.from([0x00, 0xff, 0x10, 0x00, 0x20])
    };

    for (const [rel, content] of Object.entries(files)) {
      const abs = path.join(tmpDir, rel);
      await fs.promises.mkdir(path.dirname(abs), { recursive: true });
      await fs.promises.writeFile(abs, content);
    }

    const exclusionSvc = new ExclusionService(DEFAULT_EXCLUDE_PATTERNS, false);
    const discoverySvc = new FileDiscoveryService(exclusionSvc);
    const res = await discoverySvc.discoverWorkspace(tmpDir, { maxFileSizeKb: 512 });

    const selected = res.flatFiles
      .filter((f) => f.selected)
      .map((f) => f.relativePath)
      .sort();
    expect(selected).toEqual([
      'cpp/engine.cpp',
      'java/Main.java',
      'main.py',
      'src/app.tsx',
      'web/styles.css'
    ]);

    const dat = res.flatFiles.find((f) => f.relativePath === 'assets/unknown.dat');
    expect(dat?.isBinary).toBe(true);
    expect(dat?.selected).toBe(false);
  });

  it('handles large projects (600 files) cleanly and quickly', async () => {
    for (let d = 0; d < 12; d++) {
      const dir = path.join(tmpDir, `module_${d}`);
      await fs.promises.mkdir(dir, { recursive: true });
      for (let f = 0; f < 50; f++) {
        await fs.promises.writeFile(
          path.join(dir, `file_${f}.ts`),
          `export const value_${d}_${f} = ${f};\n`
        );
      }
    }

    const exclusionSvc = new ExclusionService(DEFAULT_EXCLUDE_PATTERNS, false);
    const discoverySvc = new FileDiscoveryService(exclusionSvc);
    const start = Date.now();
    const res = await discoverySvc.discoverWorkspace(tmpDir, { maxFileSizeKb: 512 });
    const elapsed = Date.now() - start;

    expect(res.flatFiles.length).toBe(600);
    expect(res.flatFiles.every((f) => f.selected)).toBe(true);
    expect(elapsed).toBeLessThan(10000);
  });
});
