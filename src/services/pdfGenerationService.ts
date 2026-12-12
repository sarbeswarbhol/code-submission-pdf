import * as fs from 'node:fs';
import * as path from 'node:path';
import PDFDocument from 'pdfkit';
import { FileEntry } from '../models/fileEntry';
import { SCREENSHOT_SECTIONS, ScreenshotItem } from '../models/screenshot';
import { PdfOptions } from '../models/settings';
import { PdfGenerationResult, SubmissionRequest } from '../models/submission';
import { resolveSafeWorkspacePath, resolveUniqueOutputPath } from '../utils/pathUtils';
import { logger } from '../utils/logger';
import { ScreenshotService } from './screenshotService';
import { CodeThemePalette, StyledToken, SyntaxHighlightService } from './syntaxHighlightService';

interface TocRecord {
  title: string;
  subtitle?: string;
  pageIndex: number; // 0-based page index inside PDFDocument
  destId: string;
  level: 0 | 1;
}

interface FontSet {
  sans: string;
  sansBold: string;
  sansItalic: string;
  mono: string;
  monoBold: string;
  monoItalic: string;
}

export interface PdfGenerationCallbacks {
  onProgress?: (percent: number, message: string) => void;
  signal?: AbortSignal;
}

export class PdfGenerationService {
  constructor(
    private readonly syntaxService: SyntaxHighlightService,
    private readonly screenshotService: ScreenshotService
  ) {}

  public async generatePdf(
    request: SubmissionRequest,
    callbacks?: PdfGenerationCallbacks
  ): Promise<PdfGenerationResult> {
    const startTime = Date.now();
    const { metadata, files, screenshots, pdfOptions, output, workspaceRoot } = request;

    const selectedFiles = files
      .filter((f) => !f.isDirectory && f.selected)
      .sort((a, b) => a.relativePath.localeCompare(b.relativePath));

    if (selectedFiles.length === 0 && screenshots.length === 0) {
      throw new Error('Select at least one source file or output screenshot before generating a PDF.');
    }

    const outDir = path.resolve(output.outputDirectory || workspaceRoot);
    await fs.promises.mkdir(outDir, { recursive: true });
    const finalOutputPath = resolveUniqueOutputPath(
      outDir,
      output.filename,
      output.overwriteExisting
    );
    const tempOutputPath = `${finalOutputPath}.tmp-${Date.now()}`;

    const margins = Math.max(24, Math.min(96, pdfOptions.pageMargins || 48));
    const doc = new PDFDocument({
      size: pdfOptions.pageSize === 'Letter' ? 'LETTER' : 'A4',
      margins: { top: margins, bottom: margins, left: margins, right: margins },
      bufferPages: true,
      autoFirstPage: false,
      info: {
        Title: metadata.assignmentTitle || `${metadata.projectName} Submission`,
        Author: metadata.studentName || 'CodeSubmission PDF User',
        Subject: metadata.courseName || 'Coding Assignment Submission',
        Creator: 'CodeSubmission PDF (VS Code Extension)'
      }
    });

    const writeStream = fs.createWriteStream(tempOutputPath);
    const streamFinished = new Promise<void>((resolve, reject) => {
      writeStream.on('finish', resolve);
      writeStream.on('error', reject);
      doc.on('error', reject);
    });
    doc.pipe(writeStream);

    const fonts = this.registerFonts(doc, pdfOptions);
    const theme = this.syntaxService.getTheme(pdfOptions.codeTheme);
    const tocRecords: TocRecord[] = [];
    const skippedFiles: Array<{ relativePath: string; reason: string }> = [];

    let pageNumberMap: number[] = []; // track page index creation
    let currentPageIndex = -1;
    const addManagedPage = (): number => {
      doc.addPage();
      // Disable PDFKit implicit auto-pagination margins so headers/footers never spawn blank pages
      doc.page.margins.top = 0;
      doc.page.margins.bottom = 0;
      currentPageIndex++;
      pageNumberMap.push(currentPageIndex);
      return currentPageIndex;
    };

    try {
      this.checkAborted(callbacks?.signal);
      callbacks?.onProgress?.(5, 'Preparing document layout...');

      // 1. Cover Page
      let coverPageIndex = -1;
      if (pdfOptions.generateCoverPage) {
        coverPageIndex = addManagedPage();
        this.renderCoverPage(doc, fonts, metadata, selectedFiles.length, screenshots.length, pdfOptions);
      }

      // 2. Reserve exact Table of Contents pages
      const expectedTocItems = this.estimateTocCount(selectedFiles, screenshots, pdfOptions);
      const tocPageIndices: number[] = [];
      if (pdfOptions.generateTableOfContents && expectedTocItems > 0) {
        const firstTocPage = addManagedPage();
        tocPageIndices.push(firstTocPage);
        const pageH = doc.page.height;
        const usableH = pageH - margins * 2 - 70;
        const perPage = Math.max(10, Math.floor(usableH / 18));
        const neededPages = Math.max(1, Math.ceil(expectedTocItems / perPage));
        for (let i = 1; i < neededPages; i++) {
          tocPageIndices.push(addManagedPage());
        }
      }

      // 3. Project Directory Structure
      if (pdfOptions.generateDirectoryTree && selectedFiles.length > 0) {
        this.checkAborted(callbacks?.signal);
        callbacks?.onProgress?.(12, 'Rendering project directory structure...');
        const treeStartIdx = addManagedPage();
        const destId = 'section_directory_tree';
        doc.addNamedDestination(destId);
        tocRecords.push({
          title: 'Project Directory Structure',
          pageIndex: treeStartIdx,
          destId,
          level: 0
        });
        await this.renderDirectoryTree(
          doc,
          fonts,
          metadata.projectName,
          selectedFiles,
          margins,
          pdfOptions,
          addManagedPage
        );
      }

      // 4. Source Code Files
      if (selectedFiles.length > 0) {
        const codeSectionDest = 'section_source_code';
        let addedCodeHeaderToToc = false;
        const compactFlow = pdfOptions.template === 'minimal';
        let currentCodeY: number | undefined;

        for (let idx = 0; idx < selectedFiles.length; idx++) {
          this.checkAborted(callbacks?.signal);
          const file = selectedFiles[idx];
          const progressPct = 15 + Math.round(((idx + 1) / selectedFiles.length) * 60);
          callbacks?.onProgress?.(
            progressPct,
            `Formatting (${idx + 1}/${selectedFiles.length}): ${file.relativePath}`
          );

          const safePath = resolveSafeWorkspacePath(workspaceRoot, file.relativePath);
          if (!safePath) {
            skippedFiles.push({ relativePath: file.relativePath, reason: 'Outside workspace boundary' });
            continue;
          }

          let content = '';
          try {
            content = await fs.promises.readFile(safePath, 'utf8');
          } catch (err) {
            skippedFiles.push({
              relativePath: file.relativePath,
              reason: (err as Error).message
            });
            continue;
          }

          const minHeaderAndLinesH = 26 + 6 + Math.max(6.5, pdfOptions.fontSize || 9.5) * 1.4 * 3;
          const pageH = doc.page ? doc.page.height : 841.89;
          const bottomLimit = pageH - margins - 20;
          const canReusePage =
            compactFlow &&
            currentCodeY !== undefined &&
            currentCodeY + 18 + minHeaderAndLinesH <= bottomLimit;

          const startY = canReusePage ? currentCodeY! + 18 : margins + 22;
          const filePageIdx = canReusePage ? currentPageIndex : addManagedPage();

          const destId = `file_${idx}`;
          doc.addNamedDestination(destId);

          if (!addedCodeHeaderToToc) {
            doc.addNamedDestination(codeSectionDest);
            tocRecords.push({
              title: 'Source Code Files',
              pageIndex: filePageIdx,
              destId: codeSectionDest,
              level: 0
            });
            addedCodeHeaderToToc = true;
          }

          const rangeSuffix = file.lineRange
            ? ` (L${file.lineRange.startLine}-${file.lineRange.endLine})`
            : '';
          tocRecords.push({
            title: `${file.relativePath}${rangeSuffix}`,
            subtitle: `${this.formatBytes(file.sizeBytes)}`,
            pageIndex: filePageIdx,
            destId,
            level: 1
          });

          currentCodeY = await this.renderSourceFile(
            doc,
            fonts,
            theme,
            file,
            content,
            margins,
            pdfOptions,
            addManagedPage,
            startY
          );

          // Yield periodically so VS Code extension host remains responsive on large repos
          if (idx % 3 === 0) {
            await new Promise<void>((resolve) => setImmediate(resolve));
          }
        }
      }

      // 5. Output Screenshots
      if (screenshots.length > 0) {
        this.checkAborted(callbacks?.signal);
        callbacks?.onProgress?.(80, 'Embedding output screenshots...');
        await this.renderScreenshots(
          doc,
          fonts,
          screenshots,
          margins,
          pdfOptions,
          tocRecords,
          addManagedPage,
          callbacks
        );
      }

      // 6. Populate Table of Contents into reserved pages
      if (tocPageIndices.length > 0) {
        callbacks?.onProgress?.(92, 'Generating table of contents...');
        this.populateTableOfContents(
          doc,
          fonts,
          tocPageIndices,
          tocRecords,
          margins,
          pdfOptions
        );
      }

      // 7. Stamp Headers & Footers across pages
      const totalPages = doc.bufferedPageRange().count;
      if (pdfOptions.showHeaderFooter) {
        this.stampHeadersAndFooters(
          doc,
          fonts,
          totalPages,
          coverPageIndex,
          margins,
          metadata
        );
      }

      callbacks?.onProgress?.(97, 'Writing PDF file to disk...');
      doc.end();
      await streamFinished;

      // Atomic move from temp to final path
      if (fs.existsSync(finalOutputPath)) {
        await fs.promises.unlink(finalOutputPath);
      }
      await fs.promises.rename(tempOutputPath, finalOutputPath);

      const outStat = await fs.promises.stat(finalOutputPath);
      callbacks?.onProgress?.(100, 'PDF generated successfully.');

      return {
        outputPath: finalOutputPath,
        pageCount: totalPages,
        includedFilesCount: selectedFiles.length - skippedFiles.length,
        screenshotsCount: screenshots.length,
        fileSizeBytes: outStat.size,
        durationMs: Date.now() - startTime,
        skippedFiles
      };
    } catch (err) {
      try {
        doc.end();
      } catch {
        // Ignore cleanup errors
      }
      if (fs.existsSync(tempOutputPath)) {
        await fs.promises.unlink(tempOutputPath).catch(() => undefined);
      }
      logger.error('PDF generation failed', err);
      throw err;
    }
  }

  private registerFonts(doc: PDFKit.PDFDocument, options: PdfOptions): FontSet {
    const fontDirs = [
      path.join(__dirname, 'assets', 'fonts'),
      path.join(__dirname, '..', 'dist', 'assets', 'fonts'),
      path.join(process.cwd(), 'dist', 'assets', 'fonts'),
      path.join(process.cwd(), 'node_modules', 'dejavu-fonts-ttf', 'ttf')
    ];

    const resolvedDir = fontDirs.find((dir) => fs.existsSync(path.join(dir, 'DejaVuSans.ttf')));
    if (resolvedDir) {
      doc.registerFont('Sans', path.join(resolvedDir, 'DejaVuSans.ttf'));
      doc.registerFont('SansBold', path.join(resolvedDir, 'DejaVuSans-Bold.ttf'));
      doc.registerFont('SansItalic', path.join(resolvedDir, 'DejaVuSans-Oblique.ttf'));
      doc.registerFont('Mono', path.join(resolvedDir, 'DejaVuSansMono.ttf'));
      doc.registerFont('MonoBold', path.join(resolvedDir, 'DejaVuSansMono-Bold.ttf'));
      doc.registerFont('MonoItalic', path.join(resolvedDir, 'DejaVuSansMono-Oblique.ttf'));

      if (options.codeFont === 'Courier') {
        return {
          sans: 'Sans',
          sansBold: 'SansBold',
          sansItalic: 'SansItalic',
          mono: 'Courier',
          monoBold: 'Courier-Bold',
          monoItalic: 'Courier-Oblique'
        };
      }

      return {
        sans: 'Sans',
        sansBold: 'SansBold',
        sansItalic: 'SansItalic',
        mono: 'Mono',
        monoBold: 'MonoBold',
        monoItalic: 'MonoItalic'
      };
    }

    return {
      sans: 'Helvetica',
      sansBold: 'Helvetica-Bold',
      sansItalic: 'Helvetica-Oblique',
      mono: 'Courier',
      monoBold: 'Courier-Bold',
      monoItalic: 'Courier-Oblique'
    };
  }

  private renderCoverPage(
    doc: PDFKit.PDFDocument,
    fonts: FontSet,
    metadata: SubmissionRequest['metadata'],
    fileCount: number,
    screenshotCount: number,
    options: PdfOptions
  ): void {
    const pageW = doc.page.width;
    const pageH = doc.page.height;
    const margin = Math.max(48, options.pageMargins);
    const contentW = pageW - margin * 2;

    // Top accent bar
    doc.rect(0, 0, pageW, 14).fill('#1D4ED8');
    doc.rect(0, 14, pageW, 4).fill('#60A5FA');

    let y = 78;

    // Institution & Course eyebrow
    const eyebrowParts = [metadata.institutionName, metadata.courseName].filter(Boolean);
    if (eyebrowParts.length > 0) {
      doc
        .font(fonts.sansBold)
        .fontSize(11)
        .fillColor('#1D4ED8')
        .text(eyebrowParts.join('  •  ').toUpperCase(), margin, y, {
          width: contentW
        });
      y = doc.y + 18;
    }

    // Main Assignment Title
    const title = metadata.assignmentTitle || `${metadata.projectName} Submission`;
    doc
      .font(fonts.sansBold)
      .fontSize(26)
      .fillColor('#0F172A')
      .text(title, margin, y, { width: contentW, lineGap: 4 });
    y = doc.y + 10;

    // Project subtitle
    doc
      .font(fonts.sans)
      .fontSize(13)
      .fillColor('#475569')
      .text(`Project: ${metadata.projectName}`, margin, y, { width: contentW });
    y = doc.y + 22;

    // Divider line
    doc.moveTo(margin, y).lineTo(pageW - margin, y).lineWidth(1.5).strokeColor('#CBD5E1').stroke();
    y += 24;

    // Description block if present
    if (metadata.projectDescription?.trim()) {
      doc
        .font(fonts.sansBold)
        .fontSize(11)
        .fillColor('#1E293B')
        .text('Project Overview', margin, y);
      y = doc.y + 6;
      doc
        .font(fonts.sans)
        .fontSize(10.5)
        .fillColor('#334155')
        .text(metadata.projectDescription.trim(), margin, y, {
          width: contentW,
          lineGap: 3
        });
      y = doc.y + 24;
    }

    // Metadata summary card
    const rows: Array<[string, string]> = [];
    if (metadata.studentName) rows.push(['Submitted By', metadata.studentName]);
    if (metadata.registrationNumber) rows.push(['Registration / Roll No.', metadata.registrationNumber]);
    if (metadata.courseName) rows.push(['Course / Subject', metadata.courseName]);
    if (metadata.institutionName) rows.push(['Institution', metadata.institutionName]);
    rows.push(['Submission Date', metadata.submissionDate || new Date().toISOString().slice(0, 10)]);
    rows.push(['Source Files Included', `${fileCount} file${fileCount === 1 ? '' : 's'}`]);
    if (screenshotCount > 0) {
      rows.push(['Output Screenshots', `${screenshotCount} image${screenshotCount === 1 ? '' : 's'}`]);
    }

    const rowHeight = 26;
    const cardHeight = rows.length * rowHeight + 16;
    if (y + cardHeight > pageH - 140) {
      y = Math.max(y, pageH - cardHeight - 140);
    }

    doc
      .roundedRect(margin, y, contentW, cardHeight, 6)
      .fillAndStroke('#F8FAFC', '#CBD5E1');

    let rowY = y + 10;
    for (let i = 0; i < rows.length; i++) {
      const [label, value] = rows[i];
      if (i > 0) {
        doc
          .moveTo(margin + 14, rowY - 3)
          .lineTo(margin + contentW - 14, rowY - 3)
          .lineWidth(0.5)
          .strokeColor('#E2E8F0')
          .stroke();
      }
      doc
        .font(fonts.sansBold)
        .fontSize(9.5)
        .fillColor('#475569')
        .text(label, margin + 16, rowY + 3, { width: 155 });
      doc
        .font(fonts.sans)
        .fontSize(10)
        .fillColor('#0F172A')
        .text(value, margin + 178, rowY + 3, { width: contentW - 194 });
      rowY += rowHeight;
    }

    y = y + cardHeight + 22;

    if (metadata.additionalNotes?.trim() && y < pageH - 90) {
      doc
        .font(fonts.sansBold)
        .fontSize(10.5)
        .fillColor('#1E293B')
        .text('Additional Notes', margin, y);
      doc
        .font(fonts.sans)
        .fontSize(9.5)
        .fillColor('#475569')
        .text(metadata.additionalNotes.trim(), margin, doc.y + 5, {
          width: contentW,
          lineGap: 2
        });
    }

    // Bottom footer strip on cover
    doc
      .font(fonts.sans)
      .fontSize(8.5)
      .fillColor('#64748B')
      .text(
        `Generated with CodeSubmission PDF  •  Template: ${this.formatTemplateLabel(options.template)}`,
        margin,
        pageH - 42,
        { width: contentW, align: 'center' }
      );
  }

  private estimateTocCount(
    files: FileEntry[],
    screenshots: ScreenshotItem[],
    options: PdfOptions
  ): number {
    let count = 0;
    if (options.generateDirectoryTree && files.length > 0) count += 1;
    if (files.length > 0) count += 1 + files.length;
    if (screenshots.length > 0) {
      const activeSections = SCREENSHOT_SECTIONS.filter((s) =>
        screenshots.some((item) => item.section === s)
      );
      count += 1 + activeSections.length;
    }
    return count;
  }

  private populateTableOfContents(
    doc: PDFKit.PDFDocument,
    fonts: FontSet,
    tocPageIndices: number[],
    records: TocRecord[],
    margin: number,
    options: PdfOptions
  ): void {
    const pageW = doc.page.width;
    const pageH = doc.page.height;
    const contentW = pageW - margin * 2;
    const topStart = margin + 22;
    const bottomLimit = pageH - margin - 20;

    let tocIdxPos = 0;
    doc.switchToPage(tocPageIndices[tocIdxPos]);

    doc
      .font(fonts.sansBold)
      .fontSize(18)
      .fillColor('#0F172A')
      .text('Table of Contents', margin, topStart);
    doc
      .moveTo(margin, doc.y + 6)
      .lineTo(pageW - margin, doc.y + 6)
      .lineWidth(1)
      .strokeColor('#CBD5E1')
      .stroke();

    let y = doc.y + 16;

    for (const rec of records) {
      if (y + 18 > bottomLimit) {
        tocIdxPos++;
        if (tocIdxPos >= tocPageIndices.length) {
          break;
        }
        doc.switchToPage(tocPageIndices[tocIdxPos]);
        doc
          .font(fonts.sansBold)
          .fontSize(12)
          .fillColor('#64748B')
          .text('Table of Contents (continued)', margin, topStart);
        y = doc.y + 12;
      }

      const indent = rec.level === 1 ? 16 : 0;
      const font = rec.level === 0 ? fonts.sansBold : fonts.sans;
      const fontSize = rec.level === 0 ? 10.5 : 9.5;
      const color = rec.level === 0 ? '#0F172A' : '#334155';
      const displayPageNum = String(rec.pageIndex + 1);

      const pageNumWidth = 34;
      const labelMaxW = contentW - indent - pageNumWidth - 10;

      doc.font(font).fontSize(fontSize).fillColor(color);
      const truncatedTitle = this.truncateToWidth(doc, rec.title, labelMaxW);

      doc.text(truncatedTitle, margin + indent, y, {
        width: labelMaxW,
        lineBreak: false
      });

      const titleWidth = doc.widthOfString(truncatedTitle);
      const dotStart = margin + indent + titleWidth + 6;
      const dotEnd = pageW - margin - pageNumWidth - 4;
      if (dotEnd > dotStart + 10) {
        doc
          .moveTo(dotStart, y + fontSize - 1)
          .lineTo(dotEnd, y + fontSize - 1)
          .dash(1, { space: 3 })
          .lineWidth(0.5)
          .strokeColor('#94A3B8')
          .stroke()
          .undash();
      }

      doc
        .font(fonts.sansBold)
        .fontSize(fontSize)
        .fillColor('#1D4ED8')
        .text(displayPageNum, pageW - margin - pageNumWidth, y, {
          width: pageNumWidth,
          align: 'right',
          lineBreak: false
        });

      if (options.clickableToc) {
        doc.goTo(margin + indent, y - 2, contentW - indent, 16, rec.destId);
      }

      y += 18;
    }
  }

  private async renderDirectoryTree(
    doc: PDFKit.PDFDocument,
    fonts: FontSet,
    projectName: string,
    selectedFiles: FileEntry[],
    margin: number,
    options: PdfOptions,
    addManagedPage: () => number
  ): Promise<void> {
    const pageW = doc.page.width;
    const pageH = doc.page.height;
    const contentW = pageW - margin * 2;
    const topStart = margin + 22;
    const bottomLimit = pageH - margin - 20;

    doc
      .font(fonts.sansBold)
      .fontSize(16)
      .fillColor('#0F172A')
      .text('Project Directory Structure', margin, topStart);
    doc
      .font(fonts.sans)
      .fontSize(9.5)
      .fillColor('#64748B')
      .text(`${selectedFiles.length} selected source files in "${projectName}"`, margin, doc.y + 3);

    let y = doc.y + 14;
    const treeLines = this.buildAsciiTreeLines(projectName, selectedFiles);
    const treeFontSize = Math.min(9.5, Math.max(8, options.fontSize));
    const lineHeight = treeFontSize * 1.42;

    doc.font(fonts.mono).fontSize(treeFontSize).fillColor('#1E293B');

    for (const line of treeLines) {
      if (y + lineHeight > bottomLimit) {
        addManagedPage();
        doc
          .font(fonts.sansBold)
          .fontSize(11)
          .fillColor('#64748B')
          .text('Project Directory Structure (continued)', margin, topStart);
        y = doc.y + 10;
        doc.font(fonts.mono).fontSize(treeFontSize).fillColor('#1E293B');
      }
      const wrapped = this.wrapPlainText(doc, line, contentW - 12);
      for (const seg of wrapped) {
        if (y + lineHeight > bottomLimit) {
          addManagedPage();
          y = topStart;
          doc.font(fonts.mono).fontSize(treeFontSize).fillColor('#1E293B');
        }
        doc.text(seg, margin + 6, y, { lineBreak: false });
        y += lineHeight;
      }
    }
  }

  private async renderSourceFile(
    doc: PDFKit.PDFDocument,
    fonts: FontSet,
    theme: CodeThemePalette,
    file: FileEntry,
    rawContent: string,
    margin: number,
    options: PdfOptions,
    addManagedPage: () => number,
    initialY?: number
  ): Promise<number> {
    const pageW = doc.page.width;
    const pageH = doc.page.height;
    const contentW = pageW - margin * 2;
    const topStart = margin + 22;
    const bottomLimit = pageH - margin - 20;

    const { language, lines: allLines } = this.syntaxService.highlightToLines(
      rawContent,
      file.relativePath,
      options.codeTheme,
      options.syntaxHighlighting
    );

    const totalFileLines = allLines.length;
    const startLineNum = file.lineRange
      ? Math.max(1, Math.min(totalFileLines, Math.floor(file.lineRange.startLine)))
      : 1;
    const endLineNum = file.lineRange
      ? Math.max(startLineNum, Math.min(totalFileLines, Math.floor(file.lineRange.endLine)))
      : totalFileLines;
    const lines = file.lineRange ? allLines.slice(startLineNum - 1, endLineNum) : allLines;

    const fontSize = Math.max(6.5, Math.min(16, options.fontSize || 9.5));
    const lineHeight = fontSize * 1.4;
    const showLineNums = options.includeLineNumbers;
    const gutterWidth = showLineNums ? Math.max(30, String(endLineNum).length * (fontSize * 0.65) + 14) : 10;
    const codePaddingX = 8;
    const codeAvailWidth = contentW - gutterWidth - codePaddingX * 2;

    const drawFileHeader = (continued: boolean, headerY = topStart): number => {
      const headerH = 26;
      doc
        .roundedRect(margin, headerY, contentW, headerH, 4)
        .fillAndStroke(theme.headerBg, theme.border);

      const lineSummary = file.lineRange
        ? `lines ${startLineNum}-${endLineNum} of ${totalFileLines}`
        : `${totalFileLines} lines`;
      const badge = `${language.toUpperCase()}  •  ${lineSummary}  •  ${this.formatBytes(file.sizeBytes)}`;
      doc.font(fonts.sans).fontSize(8);
      const badgeW = doc.widthOfString(badge) + 12;

      const baseLabel = file.lineRange
        ? `${file.relativePath} (lines ${startLineNum}-${endLineNum})`
        : file.relativePath;
      const labelText = continued ? `${baseLabel} (continued)` : baseLabel;
      doc.font(fonts.monoBold).fontSize(9.5).fillColor(theme.headerText);
      const titleText = this.truncateToWidth(doc, labelText, contentW - badgeW - 24);
      doc.text(titleText, margin + 10, headerY + 8, { lineBreak: false });

      doc
        .font(fonts.sans)
        .fontSize(8)
        .fillColor(theme.gutterText)
        .text(badge, margin + contentW - badgeW - 6, headerY + 9, {
          width: badgeW,
          align: 'right',
          lineBreak: false
        });

      return headerY + headerH + 6;
    };

    let y = drawFileHeader(false, initialY ?? topStart);

    // Pre-wrap lines so we know exact rows and never clip/truncate any code
    doc.font(fonts.mono).fontSize(fontSize);
    const charWidthEstimate = Math.max(4, doc.widthOfString('M'));

    const renderCodeRow = (
      rowTokens: StyledToken[],
      lineNumLabel: string,
      rowY: number
    ) => {
      // Background strip for code & gutter
      doc.rect(margin, rowY, contentW, lineHeight).fill(theme.background);
      if (showLineNums) {
        doc.rect(margin, rowY, gutterWidth, lineHeight).fill(theme.gutterBg);
        doc
          .moveTo(margin + gutterWidth, rowY)
          .lineTo(margin + gutterWidth, rowY + lineHeight)
          .lineWidth(0.5)
          .strokeColor(theme.border)
          .stroke();

        if (lineNumLabel) {
          doc
            .font(fonts.mono)
            .fontSize(Math.max(6.5, fontSize - 1))
            .fillColor(theme.gutterText)
            .text(lineNumLabel, margin + 2, rowY + (lineHeight - fontSize) * 0.35, {
              width: gutterWidth - 8,
              align: 'right',
              lineBreak: false
            });
        }
      }

      let cursorX = margin + gutterWidth + codePaddingX;
      const textY = rowY + (lineHeight - fontSize) * 0.3;

      for (const token of rowTokens) {
        if (!token.text) continue;
        const fontName = token.bold
          ? fonts.monoBold
          : token.italic
          ? fonts.monoItalic
          : fonts.mono;
        doc.font(fontName).fontSize(fontSize).fillColor(token.color);
        doc.text(token.text, cursorX, textY, { lineBreak: false });
        cursorX += doc.widthOfString(token.text);
      }
    };

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const wrappedRows = this.wrapStyledLine(
        doc,
        fonts,
        fontSize,
        lines[lineIdx],
        codeAvailWidth,
        charWidthEstimate
      );

      for (let wrapIdx = 0; wrapIdx < wrappedRows.length; wrapIdx++) {
        if (y + lineHeight > bottomLimit) {
          // Draw bottom border for closed block
          doc
            .moveTo(margin, y)
            .lineTo(margin + contentW, y)
            .lineWidth(0.5)
            .strokeColor(theme.border)
            .stroke();
          addManagedPage();
          y = drawFileHeader(true);
        }

        const label = wrapIdx === 0 ? String(startLineNum + lineIdx) : '↳';
        renderCodeRow(wrappedRows[wrapIdx], label, y);
        y += lineHeight;
      }

      if (lineIdx > 0 && lineIdx % 400 === 0) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    }

    // Bottom border of final code block
    doc
      .rect(margin, y, contentW, 2)
      .fill(theme.border);

    return y + 2;
  }

  private async renderScreenshots(
    doc: PDFKit.PDFDocument,
    fonts: FontSet,
    screenshots: ScreenshotItem[],
    margin: number,
    options: PdfOptions,
    tocRecords: TocRecord[],
    addManagedPage: () => number,
    callbacks?: PdfGenerationCallbacks
  ): Promise<void> {
    const pageW = doc.page.width;
    const pageH = doc.page.height;
    const contentW = pageW - margin * 2;
    const topStart = margin + 22;
    const bottomLimit = pageH - margin - 24;

    const ordered = [...screenshots].sort((a, b) => a.order - b.order);
    let addedMainToc = false;

    for (const section of SCREENSHOT_SECTIONS) {
      const items = ordered.filter((s) => s.section === section);
      if (items.length === 0) {
        continue;
      }

      const sectionPageIdx = addManagedPage();
      const sectionDest = `screenshots_${section.toLowerCase().replace(/\s+/g, '_')}`;
      doc.addNamedDestination(sectionDest);

      if (!addedMainToc) {
        doc.addNamedDestination('section_screenshots');
        tocRecords.push({
          title: 'Output Screenshots',
          pageIndex: sectionPageIdx,
          destId: 'section_screenshots',
          level: 0
        });
        addedMainToc = true;
      }

      tocRecords.push({
        title: section,
        subtitle: `${items.length} image${items.length === 1 ? '' : 's'}`,
        pageIndex: sectionPageIdx,
        destId: sectionDest,
        level: 1
      });

      const drawSectionBanner = (continued: boolean): number => {
        doc
          .font(fonts.sansBold)
          .fontSize(15)
          .fillColor('#0F172A')
          .text(continued ? `${section} (continued)` : section, margin, topStart);
        doc
          .moveTo(margin, doc.y + 4)
          .lineTo(pageW - margin, doc.y + 4)
          .lineWidth(1)
          .strokeColor('#CBD5E1')
          .stroke();
        return doc.y + 14;
      };

      let y = drawSectionBanner(false);
      const layout = options.screenshotLayout;

      if (layout === 'compact-grid') {
        const colGap = 14;
        const rowGap = 18;
        const cellW = (contentW - colGap) / 2;
        const cellMaxImgH = Math.max(120, (bottomLimit - topStart - 130) / 2);

        for (let i = 0; i < items.length; i += 2) {
          this.checkAborted(callbacks?.signal);
          const pair = items.slice(i, i + 2);
          const preparedPair = await Promise.all(
            pair.map((item) => this.screenshotService.prepareImageForPdf(item, 1400))
          );

          const rowBlockH = cellMaxImgH + 54;
          if (y + rowBlockH > bottomLimit) {
            addManagedPage();
            y = drawSectionBanner(true);
          }

          for (let col = 0; col < pair.length; col++) {
            const item = pair[col];
            const img = preparedPair[col];
            const cellX = margin + col * (cellW + colGap);
            const fit = this.screenshotService.computeFitDimensions(
              img.width,
              img.height,
              cellW - 12,
              cellMaxImgH
            );

            doc
              .roundedRect(cellX, y, cellW, cellMaxImgH + 46, 4)
              .fillAndStroke('#F8FAFC', '#CBD5E1');
            const imgX = cellX + (cellW - fit.width) / 2;
            const imgY = y + 8 + (cellMaxImgH - fit.height) / 2;
            doc.image(img.buffer, imgX, imgY, { width: fit.width, height: fit.height });

            const captionText = item.caption?.trim() || item.fileName;
            doc
              .font(fonts.sansBold)
              .fontSize(8.5)
              .fillColor('#0F172A')
              .text(`Figure ${i + col + 1}: ${captionText}`, cellX + 8, y + cellMaxImgH + 14, {
                width: cellW - 16,
                height: 26,
                ellipsis: true
              });
          }

          y += rowBlockH + rowGap;
        }
      } else {
        const perPage = layout === 'two-per-page' ? 2 : 1;
        const slotGap = 18;
        const availTotalH = bottomLimit - (topStart + 36);
        const slotMaxImgH =
          perPage === 2 ? Math.max(150, (availTotalH - slotGap) / 2 - 58) : Math.max(240, availTotalH - 68);

        for (let i = 0; i < items.length; i++) {
          this.checkAborted(callbacks?.signal);
          const item = items[i];
          const img = await this.screenshotService.prepareImageForPdf(item, 1800);
          const fit = this.screenshotService.computeFitDimensions(
            img.width,
            img.height,
            contentW - 20,
            slotMaxImgH
          );
          const neededH = fit.height + 58;

          if (i > 0 && (i % perPage === 0 || y + neededH > bottomLimit)) {
            addManagedPage();
            y = drawSectionBanner(true);
          }

          const cardH = fit.height + 50;
          doc
            .roundedRect(margin, y, contentW, cardH, 5)
            .fillAndStroke('#F8FAFC', '#CBD5E1');

          const imgX = margin + (contentW - fit.width) / 2;
          const imgY = y + 10;
          doc.image(img.buffer, imgX, imgY, { width: fit.width, height: fit.height });

          const caption = item.caption?.trim() || item.fileName;
          doc
            .font(fonts.sansBold)
            .fontSize(9.5)
            .fillColor('#0F172A')
            .text(`Figure ${i + 1}: ${caption}`, margin + 12, imgY + fit.height + 8, {
              width: contentW - 24
            });

          doc
            .font(fonts.sans)
            .fontSize(8)
            .fillColor('#64748B')
            .text(`${item.fileName} (${img.width}×${img.height}px)`, margin + 12, doc.y + 2, {
              width: contentW - 24
            });

          y += cardH + slotGap;
        }
      }
    }
  }

  private stampHeadersAndFooters(
    doc: PDFKit.PDFDocument,
    fonts: FontSet,
    totalPages: number,
    coverPageIndex: number,
    margin: number,
    metadata: SubmissionRequest['metadata']
  ): void {
    const title = metadata.assignmentTitle || `${metadata.projectName} Submission`;
    const author = metadata.studentName || '';

    for (let i = 0; i < totalPages; i++) {
      if (i === coverPageIndex) {
        continue;
      }

      doc.switchToPage(i);
      const pageW = doc.page.width;
      const pageH = doc.page.height;
      const contentW = pageW - margin * 2;
      const headerY = Math.max(14, margin - 26);
      const footerY = pageH - Math.max(22, margin - 18);

      // Header
      doc
        .font(fonts.sans)
        .fontSize(8)
        .fillColor('#64748B')
        .text(title, margin, headerY, { width: contentW * 0.65, ellipsis: true, lineBreak: false });

      if (author) {
        doc
          .font(fonts.sans)
          .fontSize(8)
          .fillColor('#64748B')
          .text(author, margin + contentW * 0.65, headerY, {
            width: contentW * 0.35,
            align: 'right',
            ellipsis: true,
            lineBreak: false
          });
      }

      doc
        .moveTo(margin, headerY + 13)
        .lineTo(pageW - margin, headerY + 13)
        .lineWidth(0.5)
        .strokeColor('#E2E8F0')
        .stroke();

      // Footer
      doc
        .moveTo(margin, footerY - 6)
        .lineTo(pageW - margin, footerY - 6)
        .lineWidth(0.5)
        .strokeColor('#E2E8F0')
        .stroke();

      doc
        .font(fonts.sans)
        .fontSize(8)
        .fillColor('#64748B')
        .text(metadata.projectName, margin, footerY, {
          width: contentW * 0.6,
          lineBreak: false
        });

      doc
        .font(fonts.sansBold)
        .fontSize(8)
        .fillColor('#475569')
        .text(`Page ${i + 1} of ${totalPages}`, margin + contentW * 0.6, footerY, {
          width: contentW * 0.4,
          align: 'right',
          lineBreak: false
        });
    }
  }

  private wrapStyledLine(
    doc: PDFKit.PDFDocument,
    fonts: FontSet,
    fontSize: number,
    tokens: StyledToken[],
    maxWidth: number,
    charWidthEstimate: number
  ): StyledToken[][] {
    if (tokens.length === 0) {
      return [[{ text: '', color: '#000000' }]];
    }

    const rows: StyledToken[][] = [[]];
    let currentWidth = 0;

    for (const token of tokens) {
      if (!token.text) continue;
      const fontName = token.bold
        ? fonts.monoBold
        : token.italic
        ? fonts.monoItalic
        : fonts.mono;
      doc.font(fontName).fontSize(fontSize);

      let remaining = token.text;
      while (remaining.length > 0) {
        const tokenWidth = doc.widthOfString(remaining);
        if (currentWidth + tokenWidth <= maxWidth) {
          rows[rows.length - 1].push({ ...token, text: remaining });
          currentWidth += tokenWidth;
          remaining = '';
        } else {
          // Determine split index cleanly
          const avail = Math.max(charWidthEstimate, maxWidth - currentWidth);
          let splitIdx = Math.max(1, Math.floor(avail / charWidthEstimate));
          if (splitIdx > remaining.length) splitIdx = remaining.length;

          while (splitIdx > 1 && doc.widthOfString(remaining.slice(0, splitIdx)) > avail) {
            splitIdx--;
          }
          while (
            splitIdx < remaining.length &&
            doc.widthOfString(remaining.slice(0, splitIdx + 1)) <= avail
          ) {
            splitIdx++;
          }

          if (currentWidth > 0 && doc.widthOfString(remaining.slice(0, splitIdx)) > avail) {
            // Start a fresh wrapped row
            rows.push([]);
            currentWidth = 0;
            continue;
          }

          const head = remaining.slice(0, splitIdx);
          rows[rows.length - 1].push({ ...token, text: head });
          remaining = remaining.slice(splitIdx);
          if (remaining.length > 0) {
            rows.push([]);
            currentWidth = 0;
          } else {
            currentWidth += doc.widthOfString(head);
          }
        }
      }
    }

    return rows;
  }

  private wrapPlainText(doc: PDFKit.PDFDocument, text: string, maxWidth: number): string[] {
    if (doc.widthOfString(text) <= maxWidth) {
      return [text];
    }
    const result: string[] = [];
    let current = '';
    for (const ch of text) {
      if (doc.widthOfString(current + ch) > maxWidth && current.length > 0) {
        result.push(current);
        current = '  ' + ch;
      } else {
        current += ch;
      }
    }
    if (current) result.push(current);
    return result;
  }

  private truncateToWidth(doc: PDFKit.PDFDocument, text: string, maxWidth: number): string {
    if (doc.widthOfString(text) <= maxWidth) {
      return text;
    }
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (doc.widthOfString(`${text.slice(0, mid)}...`) <= maxWidth) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return `${text.slice(0, Math.max(1, lo))}...`;
  }

  public buildAsciiTreeLines(projectName: string, files: FileEntry[]): string[] {
    interface TreeNode {
      name: string;
      isDir: boolean;
      sizeBytes: number;
      children: Map<string, TreeNode>;
    }

    const root: TreeNode = {
      name: projectName,
      isDir: true,
      sizeBytes: 0,
      children: new Map()
    };

    for (const file of files) {
      const parts = file.relativePath.split('/').filter(Boolean);
      let cur = root;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isLast = i === parts.length - 1;
        if (!cur.children.has(part)) {
          cur.children.set(part, {
            name: part,
            isDir: !isLast,
            sizeBytes: isLast ? file.sizeBytes : 0,
            children: new Map()
          });
        }
        cur = cur.children.get(part)!;
      }
    }

    const lines: string[] = [`${projectName}/`];
    const renderNode = (node: TreeNode, prefix: string) => {
      const entries = Array.from(node.children.values()).sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

      entries.forEach((child, idx) => {
        const isLast = idx === entries.length - 1;
        const connector = isLast ? '└── ' : '├── ';
        const suffix = child.isDir ? '/' : `  (${this.formatBytes(child.sizeBytes)})`;
        lines.push(`${prefix}${connector}${child.name}${suffix}`);
        if (child.isDir && child.children.size > 0) {
          renderNode(child, prefix + (isLast ? '    ' : '│   '));
        }
      });
    };

    renderNode(root, '');
    return lines;
  }

  private formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  private formatTemplateLabel(template: PdfOptions['template']): string {
    switch (template) {
      case 'academic':
        return 'Academic Submission';
      case 'documentation':
        return 'Professional Code Documentation';
      case 'minimal':
        return 'Minimal Code Export';
      case 'code-and-output':
        return 'Code + Output Screenshots';
    }
  }

  private checkAborted(signal?: AbortSignal): void {
    if (signal?.aborted) {
      throw new Error('PDF generation was cancelled by the user.');
    }
  }
}
