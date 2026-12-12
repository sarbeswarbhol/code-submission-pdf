import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PNG } from 'pngjs';
import { SyntaxHighlightService } from '../src/services/syntaxHighlightService';
import { ScreenshotService } from '../src/services/screenshotService';
import { PdfGenerationService } from '../src/services/pdfGenerationService';
import { ExclusionService } from '../src/services/exclusionService';
import { FileDiscoveryService } from '../src/services/fileDiscoveryService';
import { DEFAULT_EXCLUDE_PATTERNS, PdfOptions } from '../src/models/settings';

function createDefaultPdfOptions(overrides?: Partial<PdfOptions>): PdfOptions {
  return {
    template: 'academic',
    pageSize: 'A4',
    pageMargins: 48,
    fontSize: 9.5,
    codeFont: 'DejaVu Sans Mono',
    codeTheme: 'github-light',
    generateCoverPage: true,
    generateTableOfContents: true,
    generateDirectoryTree: true,
    clickableToc: true,
    syntaxHighlighting: true,
    includeLineNumbers: true,
    showHeaderFooter: true,
    screenshotLayout: 'one-per-page',
    ...overrides
  };
}

describe('PdfGenerationService & SyntaxHighlightService', () => {
  let tmpDir: string;
  let outDir: string;

  beforeEach(async () => {
    tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cs-pdf-proj-'));
    outDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cs-pdf-out-'));
  });

  afterEach(async () => {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
    await fs.promises.rm(outDir, { recursive: true, force: true });
  });

  it('highlights multi-language source code into themed tokens', () => {
    const hl = new SyntaxHighlightService();
    const py = hl.highlightToLines('def solve(n):\n    return n * 2\n', 'solve.py', 'github-light', true);
    expect(py.language).toBe('python');
    expect(py.lines.length).toBe(3);

    const ts = hl.highlightToLines('export interface User { id: string; }\n', 'user.ts', 'atom-one-dark', true);
    expect(ts.language).toBe('typescript');
    expect(ts.lines[0].some((t) => t.color !== '#ABB2BF')).toBe(true);
  });

  it('generates a complete multi-language PDF with cover, TOC, tree, wrapped long lines, and screenshots', async () => {
    await fs.promises.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.promises.writeFile(
      path.join(tmpDir, 'src', 'solver.py'),
      'def fibonacci(n: int) -> int:\n    return n if n <= 1 else fibonacci(n - 1) + fibonacci(n - 2)\n' +
        `# Very long comment line: ${'abcdefghij'.repeat(20)}\n`
    );
    await fs.promises.writeFile(
      path.join(tmpDir, 'src', 'Main.java'),
      'public class Main {\n  public static void main(String[] args) {\n    System.out.println("Hello");\n  }\n}\n'
    );

    const png = new PNG({ width: 320, height: 180 });
    for (let i = 0; i < png.data.length; i += 4) {
      png.data[i] = 20;
      png.data[i + 1] = 160;
      png.data[i + 2] = 90;
      png.data[i + 3] = 255;
    }
    const shotPath = path.join(outDir, 'terminal.png');
    await fs.promises.writeFile(shotPath, PNG.sync.write(png));

    const exclusionSvc = new ExclusionService(DEFAULT_EXCLUDE_PATTERNS, false);
    const discoverySvc = new FileDiscoveryService(exclusionSvc);
    const discovered = await discoverySvc.discoverWorkspace(tmpDir, { maxFileSizeKb: 512 });

    const shotSvc = new ScreenshotService();
    const shot = await shotSvc.createFromFile(shotPath, 'Program Output', 0);
    shot.caption = 'Fibonacci execution output';

    const pdfSvc = new PdfGenerationService(new SyntaxHighlightService(), shotSvc);
    const result = await pdfSvc.generatePdf({
      workspaceRoot: tmpDir,
      metadata: {
        projectName: 'AlgoAssignment',
        assignmentTitle: 'Assignment 1: Algorithms',
        studentName: 'Jane Doe',
        registrationNumber: 'CS2026-09',
        courseName: 'CS301 Algorithms',
        institutionName: 'Tech Institute',
        submissionDate: '2026-12-12',
        projectDescription: 'Recursive and iterative algorithm implementations.',
        additionalNotes: 'Compiled with Python 3.12 and JDK 21.'
      },
      files: discovered.flatFiles,
      selectionState: {
        includedPaths: [],
        excludedPaths: [],
        includePatterns: [],
        excludePatterns: [...DEFAULT_EXCLUDE_PATTERNS],
        forceIncludedPaths: []
      },
      screenshots: [shot],
      pdfOptions: createDefaultPdfOptions(),
      output: {
        outputDirectory: outDir,
        filename: 'AlgoAssignment_Submission.pdf',
        overwriteExisting: false
      }
    });

    expect(fs.existsSync(result.outputPath)).toBe(true);
    expect(result.includedFilesCount).toBe(2);
    expect(result.screenshotsCount).toBe(1);
    expect(result.pageCount).toBeGreaterThanOrEqual(6);

    const pdfBytes = await fs.promises.readFile(result.outputPath);
    expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBytes.subarray(pdfBytes.length - 16).toString('ascii')).toContain('%%EOF');

    // Generate again with overwriteExisting: false -> must create non-colliding copy
    const second = await pdfSvc.generatePdf({
      workspaceRoot: tmpDir,
      metadata: {
        projectName: 'AlgoAssignment',
        assignmentTitle: 'Assignment 1',
        studentName: 'Jane Doe',
        registrationNumber: '',
        courseName: '',
        institutionName: '',
        submissionDate: '2026-12-12',
        projectDescription: '',
        additionalNotes: ''
      },
      files: discovered.flatFiles,
      selectionState: {
        includedPaths: [],
        excludedPaths: [],
        includePatterns: [],
        excludePatterns: [...DEFAULT_EXCLUDE_PATTERNS],
        forceIncludedPaths: []
      },
      screenshots: [],
      pdfOptions: createDefaultPdfOptions({ template: 'minimal', generateCoverPage: false, generateTableOfContents: false, generateDirectoryTree: false }),
      output: {
        outputDirectory: outDir,
        filename: 'AlgoAssignment_Submission.pdf',
        overwriteExisting: false
      }
    });

    expect(second.outputPath).not.toBe(result.outputPath);
    expect(path.basename(second.outputPath)).toBe('AlgoAssignment_Submission_1.pdf');
    // Minimal export packs both small files onto a single page with zero phantom footer blank pages
    expect(second.pageCount).toBe(1);
    expect(result.pageCount).toBe(6);
  });

  it('supports cancellation via AbortSignal and handles larger 100-file projects', async () => {
    for (let i = 0; i < 100; i++) {
      await fs.promises.writeFile(
        path.join(tmpDir, `mod_${i}.js`),
        `export function fn${i}(x) {\n  return x + ${i};\n}\n`
      );
    }

    const exclusionSvc = new ExclusionService(DEFAULT_EXCLUDE_PATTERNS, false);
    const discoverySvc = new FileDiscoveryService(exclusionSvc);
    const discovered = await discoverySvc.discoverWorkspace(tmpDir, { maxFileSizeKb: 512 });

    const pdfSvc = new PdfGenerationService(new SyntaxHighlightService(), new ScreenshotService());
    const result = await pdfSvc.generatePdf({
      workspaceRoot: tmpDir,
      metadata: {
        projectName: 'LargeProject',
        assignmentTitle: 'Large Project Export',
        studentName: 'Tester',
        registrationNumber: '',
        courseName: '',
        institutionName: '',
        submissionDate: '2026-12-12',
        projectDescription: '',
        additionalNotes: ''
      },
      files: discovered.flatFiles,
      selectionState: {
        includedPaths: [],
        excludedPaths: [],
        includePatterns: [],
        excludePatterns: [...DEFAULT_EXCLUDE_PATTERNS],
        forceIncludedPaths: []
      },
      screenshots: [],
      pdfOptions: createDefaultPdfOptions(),
      output: {
        outputDirectory: outDir,
        filename: 'LargeProject_Submission.pdf',
        overwriteExisting: true
      }
    });

    expect(result.includedFilesCount).toBe(100);
    expect(result.pageCount).toBeGreaterThan(100);

    // Verify AbortSignal cancellation
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    await expect(
      pdfSvc.generatePdf(
        {
          workspaceRoot: tmpDir,
          metadata: {
            projectName: 'Cancelled',
            assignmentTitle: 'Cancelled',
            studentName: '',
            registrationNumber: '',
            courseName: '',
            institutionName: '',
            submissionDate: '2026-12-12',
            projectDescription: '',
            additionalNotes: ''
          },
          files: discovered.flatFiles,
          selectionState: {
            includedPaths: [],
            excludedPaths: [],
            includePatterns: [],
            excludePatterns: [...DEFAULT_EXCLUDE_PATTERNS],
            forceIncludedPaths: []
          },
          screenshots: [],
          pdfOptions: createDefaultPdfOptions(),
          output: {
            outputDirectory: outDir,
            filename: 'Cancelled.pdf',
            overwriteExisting: true
          }
        },
        { signal: abortCtrl.signal }
      )
    ).rejects.toThrow(/cancelled/i);
  });

  it('renders only the selected line range snippet while preserving original line numbers', async () => {
    const bigContent = Array.from({ length: 120 }, (_, i) => `console.log("line_${i + 1}");`).join('\n');
    await fs.promises.writeFile(path.join(tmpDir, 'big.js'), bigContent);

    const exclusionSvc = new ExclusionService(DEFAULT_EXCLUDE_PATTERNS, false);
    const discoverySvc = new FileDiscoveryService(exclusionSvc);
    const discovered = await discoverySvc.discoverWorkspace(tmpDir, { maxFileSizeKb: 512 });
    discovered.flatFiles[0].lineRange = { startLine: 45, endLine: 60 };

    const pdfSvc = new PdfGenerationService(new SyntaxHighlightService(), new ScreenshotService());
    const result = await pdfSvc.generatePdf({
      workspaceRoot: tmpDir,
      metadata: {
        projectName: 'SnippetDemo',
        assignmentTitle: 'Snippet Demo',
        studentName: 'Tester',
        registrationNumber: '',
        courseName: '',
        institutionName: '',
        submissionDate: '2026-12-13',
        projectDescription: '',
        additionalNotes: ''
      },
      files: discovered.flatFiles,
      selectionState: {
        includedPaths: [],
        excludedPaths: [],
        includePatterns: [],
        excludePatterns: [...DEFAULT_EXCLUDE_PATTERNS],
        forceIncludedPaths: [],
        lineRanges: { 'big.js': { startLine: 45, endLine: 60 } }
      },
      screenshots: [],
      pdfOptions: createDefaultPdfOptions({
        template: 'minimal',
        generateCoverPage: false,
        generateTableOfContents: false,
        generateDirectoryTree: false
      }),
      output: {
        outputDirectory: outDir,
        filename: 'SnippetDemo.pdf',
        overwriteExisting: true
      }
    });

    // 16 lines fit cleanly on a single page (whereas all 120 lines would span 3 pages)
    expect(result.pageCount).toBe(1);
    expect(result.includedFilesCount).toBe(1);
    expect(fs.existsSync(result.outputPath)).toBe(true);
  });
});
