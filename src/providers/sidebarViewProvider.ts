import * as vscode from 'vscode';
import { SubmissionController } from './submissionController';

class SidebarNode extends vscode.TreeItem {
  constructor(
    label: string,
    description: string,
    iconId: string,
    command?: vscode.Command
  ) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.description = description;
    this.iconPath = new vscode.ThemeIcon(iconId);
    this.command = command;
  }
}

export class SidebarViewProvider implements vscode.TreeDataProvider<SidebarNode> {
  private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<void>();
  public readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;

  constructor(private readonly controller: SubmissionController) {
    controller.onDidChange(() => this.refresh());
  }

  public refresh(): void {
    this.onDidChangeTreeDataEmitter.fire();
  }

  public getTreeItem(element: SidebarNode): vscode.TreeItem {
    return element;
  }

  public getChildren(): SidebarNode[] {
    const summary = this.controller.getSummary();
    const shots = this.controller.getScreenshots();
    const opts = this.controller.getPdfOptions();

    return [
      new SidebarNode(
        'Generate PDF',
        `${summary.selectedCount} files, ${shots.length} screenshots`,
        'file-pdf',
        { command: 'codeSubmission.generatePdf', title: 'Generate PDF' }
      ),
      new SidebarNode(
        'Select Files',
        `${summary.selectedCount} selected / ${summary.totalFiles} total`,
        'checklist',
        { command: 'codeSubmission.selectFiles', title: 'Select Files' }
      ),
      new SidebarNode(
        'Manage Excluded Files',
        `${summary.excludedCount} excluded`,
        'filter',
        { command: 'codeSubmission.manageExclusions', title: 'Manage Excluded Files' }
      ),
      new SidebarNode(
        'Add Output Screenshots',
        `${shots.length} attached`,
        'file-media',
        { command: 'codeSubmission.addScreenshots', title: 'Add Output Screenshots' }
      ),
      new SidebarNode(
        'Preview Submission',
        `Template: ${opts.template}`,
        'open-preview',
        { command: 'codeSubmission.previewSubmission', title: 'Preview Submission' }
      ),
      new SidebarNode(
        'Open Settings',
        'Configure defaults & styles',
        'settings-gear',
        { command: 'codeSubmission.openSettings', title: 'Open Settings' }
      ),
      new SidebarNode(
        'Check for Updates',
        'GitHub Releases',
        'cloud-download',
        { command: 'codeSubmission.checkForUpdates', title: 'Check for Updates' }
      )
    ];
  }
}
