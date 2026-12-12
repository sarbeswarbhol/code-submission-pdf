import * as vscode from 'vscode';
import { SettingsService } from './services/settingsService';
import { UpdateService } from './services/updateService';
import { SubmissionController } from './providers/submissionController';
import { SubmissionViewProvider } from './providers/submissionViewProvider';
import { SidebarViewProvider } from './providers/sidebarViewProvider';
import { runGeneratePdfCommand } from './commands/generatePdf';
import { runSelectFilesCommand } from './commands/selectFiles';
import { runManageExclusionsCommand } from './commands/manageExclusions';
import { runManageScreenshotsCommand } from './commands/manageScreenshots';
import { runCheckUpdatesCommand } from './commands/checkUpdates';
import { logger } from './utils/logger';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const outputChannel = logger.init('CodeSubmission PDF');
  context.subscriptions.push(outputChannel);

  const settingsService = new SettingsService(context);
  const currentVersion = String(context.extension.packageJSON?.version ?? '1.0.0');
  const updateService = new UpdateService(settingsService, currentVersion);
  const controller = new SubmissionController(settingsService);

  let viewProvider: SubmissionViewProvider;
  viewProvider = new SubmissionViewProvider(
    context.extensionUri,
    controller,
    () => runGeneratePdfCommand(controller, viewProvider),
    () => runCheckUpdatesCommand(updateService)
  );

  const sidebarProvider = new SidebarViewProvider(
    context.extensionUri,
    controller,
    currentVersion
  );
  const sidebarRegistration = vscode.window.registerWebviewViewProvider(
    'codeSubmission.sidebarView',
    sidebarProvider
  );

  context.subscriptions.push(
    sidebarRegistration,
    sidebarProvider,
    viewProvider,
    updateService,
    vscode.commands.registerCommand('codeSubmission.generatePdf', () =>
      runGeneratePdfCommand(controller, viewProvider)
    ),
    vscode.commands.registerCommand('codeSubmission.selectFiles', () =>
      runSelectFilesCommand(controller, viewProvider)
    ),
    vscode.commands.registerCommand('codeSubmission.manageExclusions', () =>
      runManageExclusionsCommand(controller, viewProvider)
    ),
    vscode.commands.registerCommand('codeSubmission.addScreenshots', () =>
      runManageScreenshotsCommand(viewProvider)
    ),
    vscode.commands.registerCommand('codeSubmission.previewSubmission', () =>
      viewProvider.open('settings')
    ),
    vscode.commands.registerCommand('codeSubmission.openSettings', () =>
      vscode.commands.executeCommand('workbench.action.openSettings', 'codeSubmission')
    ),
    vscode.commands.registerCommand('codeSubmission.checkForUpdates', () =>
      runCheckUpdatesCommand(updateService)
    ),
    vscode.commands.registerCommand('codeSubmission.includeResource', async (uri: vscode.Uri) => {
      if (uri) {
        await controller.includeResourceFromExplorer(uri);
        vscode.window.showInformationMessage('Updated CodeSubmission PDF file inclusion.');
      }
    }),
    vscode.commands.registerCommand('codeSubmission.excludeResource', async (uri: vscode.Uri) => {
      if (uri) {
        await controller.excludeResourceFromExplorer(uri);
        vscode.window.showInformationMessage('Excluded resource from CodeSubmission PDF.');
      }
    })
  );

  // Hydrate saved screenshots and discover workspace files in the background
  // so extension activation and Sidebar view registration return immediately.
  void controller.initialize().catch((err) => {
    logger.error('Background workspace initialization failed', err);
  });
  updateService.startBackgroundScheduler();
  logger.info(`CodeSubmission PDF v${currentVersion} activated.`);
}

export function deactivate(): void {
  logger.dispose();
}
