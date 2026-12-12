import * as path from 'node:path';
import * as vscode from 'vscode';
import { SubmissionController } from '../providers/submissionController';
import { SubmissionViewProvider } from '../providers/submissionViewProvider';

export async function runGeneratePdfCommand(
  controller: SubmissionController,
  viewProvider: SubmissionViewProvider
): Promise<void> {
  try {
    const result = await controller.generatePdfWithProgress((pct, msg) => {
      viewProvider.postProgress(pct < 100, pct, msg);
    });
    viewProvider.postProgress(false, 0, '');

    if (!result) {
      return;
    }

    const fileName = path.basename(result.outputPath);
    const skippedNote =
      result.skippedFiles.length > 0
        ? ` (${result.skippedFiles.length} unreadable file(s) skipped)`
        : '';

    const action = await vscode.window.showInformationMessage(
      `Generated "${fileName}" (${result.pageCount} pages, ${result.includedFilesCount} files, ${result.screenshotsCount} screenshots)${skippedNote}.`,
      'Open PDF',
      'Reveal in Explorer',
      'Generate Again'
    );

    if (action === 'Open PDF') {
      await vscode.env.openExternal(vscode.Uri.file(result.outputPath));
    } else if (action === 'Reveal in Explorer') {
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(result.outputPath));
    } else if (action === 'Generate Again') {
      await runGeneratePdfCommand(controller, viewProvider);
    }
  } catch (err) {
    viewProvider.postProgress(false, 0, '');
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('cancelled')) {
      vscode.window.showInformationMessage('PDF generation cancelled.');
    } else {
      vscode.window.showErrorMessage(`PDF generation failed: ${msg}`);
    }
  }
}
