import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import { SubmissionTemplateId } from '../models/settings';
import { SubmissionController } from './submissionController';

export class SidebarViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly controller: SubmissionController,
    private readonly currentVersion: string
  ) {
    this.disposables.push(
      this.controller.onDidChange(() => {
        void this.postState();
      })
    );
  }

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionUri]
    };

    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.onDidDispose(() => {
      this.view = undefined;
    });

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      switch (msg?.type) {
        case 'ready':
          await this.postState();
          break;
        case 'command':
          if (typeof msg.command === 'string') {
            await vscode.commands.executeCommand(msg.command);
          }
          break;
        case 'setTemplate':
          if (msg.template) {
            await this.controller.applyTemplatePreset(msg.template as SubmissionTemplateId);
          }
          break;
      }
    });
  }

  public async postState(): Promise<void> {
    if (!this.view) {
      return;
    }
    const summary = this.controller.getSummary();
    const shots = this.controller.getScreenshots();
    const opts = this.controller.getPdfOptions();

    await this.view.webview.postMessage({
      type: 'state',
      payload: {
        projectName: this.controller.getProjectName(),
        version: this.currentVersion,
        selectedCount: summary.selectedCount,
        excludedCount: summary.excludedCount,
        totalFiles: summary.totalFiles,
        totalSelectedBytes: summary.totalSelectedBytes,
        screenshotsCount: shots.length,
        template: opts.template
      }
    });
  }

  public dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }

  private getHtml(webview: vscode.Webview): string {
    const nonce = crypto.randomBytes(16).toString('hex');
    const iconUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'resources', 'icon.png')
    );

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';" />
  <style nonce="${nonce}">
    :root {
      --bg: var(--vscode-sideBar-background);
      --card: var(--vscode-editor-background);
      --border: var(--vscode-panel-border, rgba(128, 128, 128, 0.24));
      --fg: var(--vscode-foreground);
      --muted: var(--vscode-descriptionForeground, #8c8c8c);
      --accent: var(--vscode-button-background, #2563eb);
      --accent-hover: var(--vscode-button-hoverBackground, #1d4ed8);
      --accent-fg: var(--vscode-button-foreground, #ffffff);
      --sec-bg: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.16));
      --sec-fg: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
      --hover: var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.14));
      --link: var(--vscode-textLink-foreground, #3b82f6);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 12px;
      font-family: var(--vscode-font-family, system-ui, sans-serif);
      font-size: 12.5px;
      color: var(--fg);
      background: var(--bg);
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .hero {
      background: linear-gradient(145deg, rgba(37, 99, 235, 0.14), rgba(15, 23, 42, 0.08));
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .hero-top {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .hero-icon {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      flex-shrink: 0;
    }
    .hero-title {
      font-weight: 700;
      font-size: 13.5px;
      line-height: 1.25;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .hero-sub {
      font-size: 11px;
      color: var(--muted);
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 2px;
    }
    .pill {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 10px;
      border: 1px solid var(--border);
      background: var(--card);
    }
    .btn-primary {
      width: 100%;
      padding: 8px 12px;
      border: none;
      border-radius: 7px;
      background: var(--accent);
      color: var(--accent-fg);
      font-weight: 600;
      font-size: 12.5px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      transition: background 0.14s ease, transform 0.08s ease;
    }
    .btn-primary:hover { background: var(--accent-hover); }
    .btn-primary:active { transform: scale(0.99); }
    .btn-secondary {
      width: 100%;
      padding: 6px 10px;
      border: 1px solid var(--border);
      border-radius: 7px;
      background: var(--sec-bg);
      color: var(--sec-fg);
      font-weight: 500;
      font-size: 12px;
      cursor: pointer;
    }
    .btn-secondary:hover { background: var(--hover); }
    .stats-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .stat-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 9px 10px;
      cursor: pointer;
      transition: border-color 0.14s ease, background 0.14s ease;
    }
    .stat-card:hover {
      background: var(--hover);
      border-color: var(--link);
    }
    .stat-val {
      font-size: 16px;
      font-weight: 700;
      color: var(--link);
      line-height: 1.2;
    }
    .stat-label {
      font-size: 11px;
      color: var(--muted);
      margin-top: 2px;
    }
    .section-title {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      margin-bottom: 6px;
    }
    .template-pills {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }
    .tpl-btn {
      padding: 6px 8px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--card);
      color: var(--fg);
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      text-align: left;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tpl-btn:hover { background: var(--hover); }
    .tpl-btn.active {
      border-color: var(--link);
      background: rgba(37, 99, 235, 0.16);
      font-weight: 600;
    }
    .action-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .action-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--card);
      color: var(--fg);
      cursor: pointer;
      text-align: left;
      transition: background 0.12s ease, border-color 0.12s ease;
    }
    .action-item:hover {
      background: var(--hover);
      border-color: var(--link);
    }
    .action-left {
      display: flex;
      align-items: center;
      gap: 9px;
      min-width: 0;
    }
    .action-badge {
      width: 24px;
      height: 24px;
      border-radius: 6px;
      background: rgba(59, 130, 246, 0.14);
      display: grid;
      place-items: center;
      font-size: 12px;
      flex-shrink: 0;
    }
    .action-name {
      font-weight: 600;
      font-size: 12px;
    }
    .action-desc {
      font-size: 10.5px;
      color: var(--muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .chev {
      color: var(--muted);
      font-size: 13px;
    }
    .footer-row {
      display: flex;
      gap: 6px;
      padding-top: 2px;
    }
    .footer-row button {
      flex: 1;
      padding: 6px 8px;
      font-size: 11.5px;
    }
  </style>
</head>
<body>
  <div class="hero">
    <div class="hero-top">
      <img class="hero-icon" src="${iconUri}" alt="CodeSubmission PDF" />
      <div style="min-width:0;flex:1;">
        <div class="hero-title" id="project-name">Project Workspace</div>
        <div class="hero-sub">
          <span class="pill" id="version-pill">v${this.currentVersion}</span>
          <span id="ready-text">Scanning workspace...</span>
        </div>
      </div>
    </div>
    <button class="btn-primary" id="btn-generate">
      <span>Generate Submission PDF</span>
    </button>
    <button class="btn-secondary" id="btn-studio">
      Open Submission Studio
    </button>
  </div>

  <div class="stats-grid">
    <div class="stat-card" data-cmd="codeSubmission.selectFiles">
      <div class="stat-val" id="stat-selected">0</div>
      <div class="stat-label">Selected Files</div>
    </div>
    <div class="stat-card" data-cmd="codeSubmission.manageExclusions">
      <div class="stat-val" id="stat-excluded">0</div>
      <div class="stat-label">Excluded Files</div>
    </div>
    <div class="stat-card" data-cmd="codeSubmission.addScreenshots">
      <div class="stat-val" id="stat-shots">0</div>
      <div class="stat-label">Screenshots</div>
    </div>
    <div class="stat-card" data-cmd="codeSubmission.selectFiles">
      <div class="stat-val" id="stat-size">0 B</div>
      <div class="stat-label">Code Size</div>
    </div>
  </div>

  <div>
    <div class="section-title">PDF Template</div>
    <div class="template-pills">
      <button class="tpl-btn" data-template="academic">Academic</button>
      <button class="tpl-btn" data-template="documentation">Docs</button>
      <button class="tpl-btn" data-template="minimal">Minimal</button>
      <button class="tpl-btn" data-template="code-and-output">Code + Output</button>
    </div>
  </div>

  <div>
    <div class="section-title">Workflow Steps</div>
    <div class="action-list">
      <button class="action-item" data-cmd="codeSubmission.selectFiles">
        <div class="action-left">
          <div class="action-badge">1</div>
          <div>
            <div class="action-name">Select &amp; Preview Files</div>
            <div class="action-desc">Browse workspace tree &amp; search</div>
          </div>
        </div>
        <span class="chev">›</span>
      </button>

      <button class="action-item" data-cmd="codeSubmission.manageExclusions">
        <div class="action-left">
          <div class="action-badge">2</div>
          <div>
            <div class="action-name">Manage Exclusions</div>
            <div class="action-desc">Glob patterns &amp; secret guards</div>
          </div>
        </div>
        <span class="chev">›</span>
      </button>

      <button class="action-item" data-cmd="codeSubmission.addScreenshots">
        <div class="action-left">
          <div class="action-badge">3</div>
          <div>
            <div class="action-name">Output Screenshots</div>
            <div class="action-desc">Drag &amp; drop PNG, JPG, WebP</div>
          </div>
        </div>
        <span class="chev">›</span>
      </button>

      <button class="action-item" data-cmd="codeSubmission.previewSubmission">
        <div class="action-left">
          <div class="action-badge">4</div>
          <div>
            <div class="action-name">Customize &amp; Preview</div>
            <div class="action-desc">Theme, margins, cover &amp; TOC</div>
          </div>
        </div>
        <span class="chev">›</span>
      </button>
    </div>
  </div>

  <div class="footer-row">
    <button class="btn-secondary" data-cmd="codeSubmission.openSettings">Settings</button>
    <button class="btn-secondary" data-cmd="codeSubmission.checkForUpdates">Updates</button>
  </div>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    function formatBytes(bytes) {
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
      return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
    }

    document.getElementById('btn-generate').addEventListener('click', () => {
      vscode.postMessage({ type: 'command', command: 'codeSubmission.generatePdf' });
    });
    document.getElementById('btn-studio').addEventListener('click', () => {
      vscode.postMessage({ type: 'command', command: 'codeSubmission.selectFiles' });
    });

    document.querySelectorAll('[data-cmd]').forEach((el) => {
      el.addEventListener('click', () => {
        vscode.postMessage({ type: 'command', command: el.getAttribute('data-cmd') });
      });
    });

    document.querySelectorAll('[data-template]').forEach((btn) => {
      btn.addEventListener('click', () => {
        vscode.postMessage({ type: 'setTemplate', template: btn.getAttribute('data-template') });
      });
    });

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg || msg.type !== 'state') return;
      const p = msg.payload;
      document.getElementById('project-name').textContent = p.projectName || 'Workspace';
      document.getElementById('version-pill').textContent = 'v' + p.version;
      document.getElementById('ready-text').textContent =
        p.selectedCount + ' of ' + p.totalFiles + ' files ready';
      document.getElementById('stat-selected').textContent = String(p.selectedCount);
      document.getElementById('stat-excluded').textContent = String(p.excludedCount);
      document.getElementById('stat-shots').textContent = String(p.screenshotsCount);
      document.getElementById('stat-size').textContent = formatBytes(p.totalSelectedBytes || 0);

      document.querySelectorAll('[data-template]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-template') === p.template);
      });
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
  }
}
