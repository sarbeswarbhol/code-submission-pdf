import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import { SubmissionController } from './submissionController';
import { WebviewTab } from '../webview/shared/protocol';

export class SubmissionViewProvider {
  private panel: vscode.WebviewPanel | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly controller: SubmissionController,
    private readonly onGeneratePdfRequested: () => Promise<void>,
    private readonly onCheckUpdatesRequested: () => Promise<void>
  ) {
    this.disposables.push(
      this.controller.onDidChange(() => {
        void this.postState();
      })
    );
  }

  public async open(initialTab?: WebviewTab, openRules?: boolean): Promise<void> {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.One);
      if (initialTab) {
        await this.panel.webview.postMessage({
          type: 'switchTab',
          tab: initialTab,
          openRules
        });
      }
      return;
    }

    this.panel = vscode.window.createWebviewPanel(
      'codeSubmission.studio',
      'CodeSubmission PDF Studio',
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist')]
      }
    );

    this.panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'resources', 'icon.png');
    this.panel.webview.html = this.getHtml(this.panel.webview);

    this.panel.onDidDispose(() => {
      this.panel = undefined;
    });

    this.panel.webview.onDidReceiveMessage(async (msg) => {
      await this.handleMessage(msg, initialTab, openRules);
    });
  }

  public postProgress(active: boolean, percent: number, message: string): void {
    void this.panel?.webview.postMessage({ type: 'progress', active, percent, message });
  }

  public async postState(): Promise<void> {
    if (!this.panel) return;
    const payload = await this.controller.buildWebviewState();
    await this.panel.webview.postMessage({ type: 'state', payload });
  }

  private async handleMessage(
    msg: any,
    initialTab?: WebviewTab,
    openRules?: boolean
  ): Promise<void> {
    try {
      switch (msg.type) {
        case 'ready':
          await this.postState();
          if (initialTab) {
            await this.panel?.webview.postMessage({
              type: 'switchTab',
              tab: initialTab,
              openRules
            });
          }
          break;

        case 'refreshFiles':
          await this.controller.refreshFiles();
          break;

        case 'selectAll':
          await this.controller.toggleFolder(null, true);
          break;

        case 'deselectAll':
          await this.controller.toggleFolder(null, false);
          break;

        case 'toggleFolder':
          await this.controller.toggleFolder(msg.folderPath ?? null, Boolean(msg.selected));
          break;

        case 'toggleFile': {
          const res = await this.controller.toggleFile(
            msg.relativePath,
            Boolean(msg.selected),
            Boolean(msg.force)
          );
          if (res.conflict) {
            await this.panel?.webview.postMessage({
              type: 'conflictPrompt',
              conflict: res.conflict
            });
            await this.postState();
          }
          break;
        }

        case 'previewFile': {
          const preview = await this.controller.previewFile(msg.relativePath);
          await this.panel?.webview.postMessage({
            type: 'filePreview',
            ...preview
          });
          break;
        }

        case 'setFileLineRange':
          await this.controller.setFileLineRange(msg.relativePath, msg.range ?? null);
          break;

        case 'addExcludePattern':
          await this.controller.addExcludePattern(msg.pattern);
          break;

        case 'removeExcludePattern':
          await this.controller.removeExcludePattern(msg.pattern);
          break;

        case 'resetExcludePatterns':
          await this.controller.resetExcludePatterns();
          break;

        case 'addIncludePattern':
          await this.controller.addIncludePattern(msg.pattern);
          break;

        case 'removeIncludePattern':
          await this.controller.removeIncludePattern(msg.pattern);
          break;

        case 'pickScreenshots': {
          const uris = await vscode.window.showOpenDialog({
            canSelectMany: true,
            openLabel: 'Add Output Screenshots',
            filters: {
              Images: ['png', 'jpg', 'jpeg', 'webp']
            }
          });
          if (uris && uris.length > 0) {
            await this.controller.addScreenshotsFromPaths(uris.map((u) => u.fsPath));
          }
          break;
        }

        case 'dropScreenshot':
          await this.controller.addScreenshotFromDrop(
            msg.fileName,
            msg.dataUrl,
            msg.section,
            msg.caption
          );
          break;

        case 'updateScreenshot':
          await this.controller.updateScreenshot(msg.id, {
            caption: msg.caption,
            section: msg.section
          });
          break;

        case 'reorderScreenshots':
          await this.controller.reorderScreenshots(msg.orderedIds);
          break;

        case 'removeScreenshot':
          await this.controller.removeScreenshot(msg.id);
          break;

        case 'updateMetadata':
          await this.controller.updateMetadata(msg.metadata);
          break;

        case 'rememberAuthorDefaults':
          await this.controller.rememberAuthorDefaults(msg.metadata);
          break;

        case 'saveProfile':
          await this.controller.saveProfile(msg.name, msg.metadata, msg.pdfOptions);
          break;

        case 'loadProfile':
          await this.controller.loadProfile(msg.id);
          break;

        case 'browseOutputDirectory': {
          const picked = await vscode.window.showOpenDialog({
            canSelectFolders: true,
            canSelectFiles: false,
            canSelectMany: false,
            openLabel: 'Select Output Folder'
          });
          if (picked?.[0]) {
            await this.controller.updateOutputConfig({ outputDirectory: picked[0].fsPath });
          }
          break;
        }

        case 'updateOutputConfig':
          await this.controller.updateOutputConfig(msg.outputConfig);
          break;

        case 'applyTemplatePreset':
          await this.controller.applyTemplatePreset(msg.template);
          break;

        case 'updatePdfOptions':
          await this.controller.updatePdfOptions(msg.pdfOptions);
          break;

        case 'generatePdf':
          await this.onGeneratePdfRequested();
          break;

        case 'checkForUpdates':
          await this.onCheckUpdatesRequested();
          break;
      }
    } catch (err) {
      await this.panel?.webview.postMessage({
        type: 'error',
        message: err instanceof Error ? err.message : String(err)
      });
    }
  }

  public dispose(): void {
    this.panel?.dispose();
    this.disposables.forEach((d) => d.dispose());
  }

  private getHtml(webview: vscode.Webview): string {
    const nonce = crypto.randomBytes(16).toString('hex');
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview.js')
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview.css')
    );

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data: blob:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <title>CodeSubmission PDF Studio</title>
  <link rel="stylesheet" href="${styleUri}" />
</head>
<body>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <div class="brand-badge">PDF</div>
        <div>
          <div class="brand-title">CodeSubmission PDF</div>
          <div class="brand-sub" id="project-sub">Workspace</div>
        </div>
      </div>

      <div class="stats-row">
        <span class="stat-pill"><strong id="stat-selected">0</strong> selected</span>
        <span class="stat-pill"><strong id="stat-excluded">0</strong> excluded</span>
        <span class="stat-pill"><strong id="stat-screenshots">0</strong> screenshots</span>
        <span class="stat-pill"><strong id="stat-size">0 B</strong> code</span>
      </div>

      <div class="topbar-actions">
        <button class="btn-secondary" id="btn-check-updates" title="Check GitHub Releases for updates">Check Updates</button>
        <button class="btn-primary" id="btn-generate-pdf">Generate PDF</button>
      </div>
    </header>

    <div class="progress-banner" id="progress-banner">
      <span id="progress-label" style="font-size:12px;min-width:190px;">Generating PDF...</span>
      <div class="progress-track"><div class="progress-fill" id="progress-fill"></div></div>
    </div>

    <div class="banner-error" id="error-banner">
      <span id="error-text"></span>
      <button class="btn-sm btn-secondary" id="btn-error-close">Dismiss</button>
    </div>

    <nav class="tabs" role="tablist">
      <button class="tab-btn active" data-tab="files" role="tab">1. Files &amp; Exclusions</button>
      <button class="tab-btn" data-tab="screenshots" role="tab">2. Output Screenshots</button>
      <button class="tab-btn" data-tab="details" role="tab">3. Submission Details</button>
      <button class="tab-btn" data-tab="settings" role="tab">4. PDF Settings &amp; Preview</button>
    </nav>

    <main class="content-area">
      <!-- TAB 1: FILES -->
      <section class="tab-panel active" id="tab-files">
        <div class="card">
          <div class="card-body">
            <div class="toolbar">
              <input type="text" id="file-search" class="toolbar-grow" placeholder="Search files by name, path, or extension (.py, .ts, .java...)" />
              <select id="file-filter" style="width:140px;">
                <option value="all">All Files</option>
                <option value="selected">Selected Only</option>
                <option value="excluded">Excluded Only</option>
              </select>
              <button class="btn-secondary" id="btn-select-all">Select All</button>
              <button class="btn-secondary" id="btn-deselect-all">Deselect All</button>
              <button class="btn-secondary" id="btn-toggle-rules">Include / Exclude Rules</button>
              <button class="btn-secondary" id="btn-refresh-files">Refresh</button>
            </div>

            <div id="rules-drawer" style="display:none;margin-top:12px;padding-top:12px;border-top:1px solid var(--cs-border);">
              <div class="form-grid">
                <div>
                  <div style="font-weight:600;margin-bottom:6px;">Include Patterns (Glob)</div>
                  <div class="toolbar">
                    <input type="text" id="new-include-pattern" class="toolbar-grow" placeholder="e.g. src/**/*.ts or *.py" />
                    <button class="btn-secondary" id="btn-add-include">Add Include</button>
                  </div>
                  <div class="rules-box" id="include-rules-list"></div>
                </div>
                <div>
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                    <span style="font-weight:600;">Exclude Patterns (Glob)</span>
                    <button class="btn-secondary btn-sm" id="btn-reset-excludes">Reset Defaults</button>
                  </div>
                  <div class="toolbar">
                    <input type="text" id="new-exclude-pattern" class="toolbar-grow" placeholder="e.g. **/*.log or temp/**" />
                    <button class="btn-secondary" id="btn-add-exclude">Add Exclude</button>
                  </div>
                  <div class="rules-box" id="exclude-rules-list"></div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="files-layout">
          <div class="card">
            <div class="card-header">
              <span>Workspace File Tree</span>
              <span style="font-weight:400;color:var(--cs-muted);font-size:11px;">Click file to preview • Check box to include</span>
            </div>
            <div class="card-body tree-list" id="file-tree-container"></div>
          </div>

          <div class="card">
            <div class="card-header" style="flex-wrap:wrap;gap:6px;">
              <span id="preview-file-path" style="flex:1;min-width:140px;overflow:hidden;text-overflow:ellipsis;">File Preview</span>
              <div id="line-range-bar" style="display:none;align-items:center;gap:5px;font-weight:400;font-size:11.5px;">
                <span style="color:var(--cs-muted);">Lines:</span>
                <input type="number" id="range-start" min="1" style="width:66px;padding:3px 6px;" title="Start line (1-based)" />
                <span>–</span>
                <input type="number" id="range-end" min="1" style="width:66px;padding:3px 6px;" title="End line (inclusive)" />
                <button class="btn-secondary btn-sm" id="btn-apply-range">Apply Range</button>
                <button class="btn-secondary btn-sm" id="btn-clear-range" title="Reset to full file">Full File</button>
              </div>
            </div>
            <div class="card-body">
              <pre class="code-preview" id="preview-code-box">Select a file from the tree on the left to inspect its contents before including it.</pre>
            </div>
          </div>
        </div>
      </section>

      <!-- TAB 2: SCREENSHOTS -->
      <section class="tab-panel" id="tab-screenshots">
        <div class="dropzone" id="screenshot-dropzone">
          <div style="font-weight:600;font-size:14px;margin-bottom:6px;">Add Program Output &amp; Execution Screenshots</div>
          <div style="color:var(--cs-muted);margin-bottom:12px;">
            Drag &amp; drop PNG, JPG, JPEG, or WebP images here, press <strong>Ctrl+V</strong> (or <strong>Cmd+V</strong>) to paste a screenshot from clipboard, or browse files.
          </div>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
            <button class="btn-primary" id="btn-add-screenshots">Browse &amp; Add Screenshots</button>
            <button class="btn-secondary" id="btn-toggle-terminal-gen">Terminal Text → Screenshot Image</button>
          </div>
        </div>

        <div class="card" id="terminal-gen-card" style="display:none;">
          <div class="card-header">
            <span>Generate Terminal Screenshot from Output Text</span>
            <button class="btn-sm btn-secondary" id="btn-close-terminal-gen">Close</button>
          </div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:10px;">
            <div class="form-grid">
              <div class="field">
                <label for="term-title">Terminal Title / Command (Optional)</label>
                <input type="text" id="term-title" value="Terminal — Program Output" placeholder="e.g. Terminal — python main.py" />
              </div>
              <div class="field">
                <label for="term-theme">Terminal Theme</label>
                <select id="term-theme">
                  <option value="vscode-dark">VS Code Dark+</option>
                  <option value="github-dark">GitHub Dark</option>
                  <option value="light">Clean Light</option>
                </select>
              </div>
            </div>
            <div class="field">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                <label for="term-output-text">Paste Copied Terminal Output (from Ctrl+C in VS Code Terminal)</label>
                <button class="btn-sm btn-secondary" id="btn-paste-term-text">Paste Clipboard Text</button>
              </div>
              <textarea id="term-output-text" rows="6" placeholder="$ python main.py&#10;Hello, World!&#10;Process finished with exit code 0"></textarea>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:8px;">
              <button class="btn-primary" id="btn-render-terminal-ss">Render &amp; Attach Terminal PNG</button>
            </div>
          </div>
        </div>

        <div class="screenshot-grid" id="screenshots-grid"></div>
      </section>

      <!-- TAB 3: SUBMISSION DETAILS -->
      <section class="tab-panel" id="tab-details">
        <div class="card">
          <div class="card-header">
            <span>Submission Templates</span>
            <div style="display:flex;gap:8px;align-items:center;">
              <select id="profile-select" style="width:220px;"></select>
            </div>
          </div>
          <div class="card-body">
            <div class="toolbar">
              <input type="text" id="new-profile-name" class="toolbar-grow" placeholder="Save current metadata & PDF settings as reusable template (e.g. CS101 Lab)" />
              <button class="btn-secondary" id="btn-save-profile">Save Template</button>
              <button class="btn-secondary" id="btn-remember-author">Remember My Name &amp; Institution</button>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><span>Assignment &amp; Author Details</span></div>
          <div class="card-body">
            <div class="form-grid">
              <div class="field">
                <label for="meta-title">Assignment Title</label>
                <input type="text" id="meta-title" placeholder="e.g. Lab 4: Binary Search Tree" />
              </div>
              <div class="field">
                <label for="meta-student">Student / Author Name</label>
                <input type="text" id="meta-student" placeholder="e.g. Alex Johnson" />
              </div>
              <div class="field">
                <label for="meta-reg">Registration / Roll Number (Optional)</label>
                <input type="text" id="meta-reg" placeholder="e.g. 2026CS1042" />
              </div>
              <div class="field">
                <label for="meta-course">Course / Subject (Optional)</label>
                <input type="text" id="meta-course" placeholder="e.g. Data Structures & Algorithms" />
              </div>
              <div class="field">
                <label for="meta-inst">Institution Name (Optional)</label>
                <input type="text" id="meta-inst" placeholder="e.g. State University" />
              </div>
              <div class="field">
                <label for="meta-date">Submission Date</label>
                <input type="date" id="meta-date" />
              </div>
            </div>
            <div class="form-grid" style="margin-top:12px;">
              <div class="field">
                <label for="meta-desc">Project Description (Optional)</label>
                <textarea id="meta-desc" rows="3" placeholder="Brief summary of the project architecture, objectives, or implementation approach..."></textarea>
              </div>
              <div class="field">
                <label for="meta-notes">Additional Notes (Optional)</label>
                <textarea id="meta-notes" rows="3" placeholder="Build/run instructions, assumptions, or acknowledgments..."></textarea>
              </div>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><span>Output File Destination</span></div>
          <div class="card-body">
            <div class="form-grid">
              <div class="field">
                <label for="out-filename">PDF Filename</label>
                <input type="text" id="out-filename" placeholder="ProjectName_Submission.pdf" />
              </div>
              <div class="field">
                <label for="out-dir">Output Directory</label>
                <div class="toolbar">
                  <input type="text" id="out-dir" class="toolbar-grow" readonly />
                  <button class="btn-secondary" id="btn-browse-outdir">Browse...</button>
                </div>
              </div>
            </div>
            <label class="checkbox-row" style="margin-top:8px;">
              <input type="checkbox" id="out-overwrite" />
              <span>Overwrite existing PDF if filename already exists (unchecked creates a numbered copy)</span>
            </label>
          </div>
        </div>
      </section>

      <!-- TAB 4: PDF SETTINGS & LIVE PREVIEW -->
      <section class="tab-panel" id="tab-settings">
        <div class="template-grid">
          <div class="template-card" data-template="academic">
            <div class="template-card-title">Academic Submission</div>
            <div class="template-card-desc">Cover page, clickable TOC, directory tree, line-numbered code &amp; screenshots.</div>
          </div>
          <div class="template-card" data-template="documentation">
            <div class="template-card-title">Code Documentation</div>
            <div class="template-card-desc">Clean technical reference with cover, TOC, tree &amp; 2-per-page figures.</div>
          </div>
          <div class="template-card" data-template="minimal">
            <div class="template-card-title">Minimal Code Export</div>
            <div class="template-card-desc">Compact source-only export without cover page, TOC, or directory tree.</div>
          </div>
          <div class="template-card" data-template="code-and-output">
            <div class="template-card-title">Code + Output</div>
            <div class="template-card-desc">Cover, TOC, highlighted code &amp; full-page output screenshot showcases.</div>
          </div>
        </div>

        <div class="preview-split">
          <div class="card">
            <div class="card-header"><span>Layout &amp; Typography Options</span></div>
            <div class="card-body">
              <div class="form-grid">
                <div class="field">
                  <label for="opt-pageSize">Page Size</label>
                  <select id="opt-pageSize">
                    <option value="A4">A4 (Default)</option>
                    <option value="Letter">US Letter</option>
                  </select>
                </div>
                <div class="field">
                  <label for="opt-margins">Margins (pt)</label>
                  <input type="number" id="opt-margins" min="24" max="96" step="4" />
                </div>
                <div class="field">
                  <label for="opt-fontSize">Code Font Size (pt)</label>
                  <input type="number" id="opt-fontSize" min="6.5" max="16" step="0.5" />
                </div>
                <div class="field">
                  <label for="opt-codeFont">Code Font</label>
                  <select id="opt-codeFont">
                    <option value="DejaVu Sans Mono">DejaVu Sans Mono (Unicode)</option>
                    <option value="Courier">Courier (Classic)</option>
                  </select>
                </div>
                <div class="field">
                  <label for="opt-codeTheme">Code Theme</label>
                  <select id="opt-codeTheme">
                    <option value="github-light">GitHub Light</option>
                    <option value="vs-light">VS Code Light+</option>
                    <option value="github-dark">GitHub Dark</option>
                    <option value="monokai">Monokai</option>
                    <option value="atom-one-dark">Atom One Dark</option>
                  </select>
                </div>
                <div class="field">
                  <label for="opt-screenshotLayout">Screenshot Layout</label>
                  <select id="opt-screenshotLayout">
                    <option value="one-per-page">1 per page (Detailed)</option>
                    <option value="two-per-page">2 per page (Balanced)</option>
                    <option value="compact-grid">2×2 Compact Grid</option>
                  </select>
                </div>
              </div>

              <div style="margin-top:12px;display:grid;grid-template-columns:1fr 1fr;gap:4px;">
                <label class="checkbox-row"><input type="checkbox" id="opt-cover" /><span>Cover Page</span></label>
                <label class="checkbox-row"><input type="checkbox" id="opt-toc" /><span>Table of Contents</span></label>
                <label class="checkbox-row"><input type="checkbox" id="opt-tree" /><span>Directory Tree</span></label>
                <label class="checkbox-row"><input type="checkbox" id="opt-clickableToc" /><span>Clickable TOC Links</span></label>
                <label class="checkbox-row"><input type="checkbox" id="opt-syntax" /><span>Syntax Highlighting</span></label>
                <label class="checkbox-row"><input type="checkbox" id="opt-lineNumbers" /><span>Line Numbers</span></label>
                <label class="checkbox-row"><input type="checkbox" id="opt-headerFooter" /><span>Headers &amp; Footers</span></label>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><span>Live Submission Preview</span></div>
            <div class="card-body">
              <div class="paper-preview" id="live-pdf-preview"></div>
            </div>
          </div>
        </div>
      </section>
    </main>
  </div>

  <!-- Confirmation / Conflict Modal -->
  <div class="modal-backdrop" id="confirm-modal">
    <div class="modal" role="dialog" aria-modal="true">
      <div style="font-weight:700;font-size:15px;" id="modal-title">Confirm</div>
      <div style="white-space:pre-line;line-height:1.45;" id="modal-body"></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
        <button class="btn-secondary" id="modal-cancel">Cancel</button>
        <button class="btn-primary" id="modal-confirm">Confirm</button>
      </div>
    </div>
  </div>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}
