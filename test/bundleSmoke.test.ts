import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRequire } from 'node:module';

describe('Bundled dist/extension.js smoke test', () => {
  it('loads dist/extension.js without import.meta.url errors and registers sidebar view and commands', async () => {
    const distPath = path.resolve(import.meta.dirname, '..', 'dist', 'extension.js');
    expect(fs.existsSync(distPath)).toBe(true);

    const req = createRequire(import.meta.url);
    const Module = req('node:module');
    const origLoad = Module._load;

    const tmpWs = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cs-bundle-ws-'));
    await fs.promises.writeFile(path.join(tmpWs, 'hello.py'), 'print("hello from bundle")\n');

    const registeredViews: Array<{ id: string; provider: any }> = [];
    const registeredCommands = new Map<string, (...args: any[]) => any>();

    Module._load = function (request: string, parent: any, isMain: boolean) {
      if (request === 'vscode') {
        return {
          ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
          ProgressLocation: { Notification: 15 },
          TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
          ThemeIcon: class {
            constructor(public readonly id: string) {}
          },
          TreeItem: class {
            constructor(public readonly label: string, public readonly collapsibleState = 0) {}
          },
          EventEmitter: class {
            private listeners: Array<(e: any) => void> = [];
            public event = (l: (e: any) => void) => {
              this.listeners.push(l);
              return { dispose: () => undefined };
            };
            public fire(d?: any) {
              this.listeners.forEach((l) => l(d));
            }
          },
          Uri: {
            file: (p: string) => ({ fsPath: p, toString: () => p }),
            parse: (s: string) => ({ fsPath: s, toString: () => s }),
            joinPath: (base: any, ...segs: string[]) => ({
              fsPath: path.join(base.fsPath, ...segs)
            })
          },
          workspace: {
            workspaceFolders: [{ uri: { fsPath: tmpWs }, name: 'BundleTestProject' }],
            getConfiguration: () => ({
              get: (_k: string, def: any) => def,
              update: async () => undefined
            })
          },
          window: {
            createOutputChannel: () => ({
              appendLine: () => undefined,
              show: () => undefined,
              dispose: () => undefined
            }),
            registerWebviewViewProvider: (id: string, provider: any) => {
              registeredViews.push({ id, provider });
              return { dispose: () => undefined };
            },
            showInformationMessage: async () => undefined,
            showWarningMessage: async () => undefined,
            showErrorMessage: async (msg: string) => {
              throw new Error(`Unexpected showErrorMessage: ${msg}`);
            },
            withProgress: async (_opts: any, task: any) =>
              task({ report: () => undefined }, { onCancellationRequested: () => undefined })
          },
          commands: {
            registerCommand: (id: string, cb: (...args: any[]) => any) => {
              registeredCommands.set(id, cb);
              return { dispose: () => undefined };
            },
            executeCommand: async () => undefined
          },
          env: {
            openExternal: async () => true
          }
        };
      }
      return origLoad.call(this, request, parent, isMain);
    };

    try {
      delete req.cache[distPath];
      const bundled = req(distPath);
      await bundled.activate({
        extensionUri: { fsPath: path.resolve(import.meta.dirname, '..') },
        extension: { packageJSON: { version: '1.0.0' } },
        subscriptions: [],
        workspaceState: { get: (_k: string, d?: any) => d, update: async () => undefined },
        globalState: { get: (_k: string, d?: any) => d, update: async () => undefined }
      });

      expect(registeredViews.map((v) => v.id)).toContain('codeSubmission.sidebarView');
      let capturedHtml = '';
      registeredViews[0].provider.resolveWebviewView({
        webview: {
          options: {},
          set html(val: string) {
            capturedHtml = val;
          },
          get html() {
            return capturedHtml;
          },
          asWebviewUri: (u: any) => u.fsPath,
          cspSource: 'vscode-resource:',
          onDidReceiveMessage: () => ({ dispose: () => undefined }),
          postMessage: async () => true
        },
        onDidDispose: () => ({ dispose: () => undefined })
      });
      expect(capturedHtml).toContain('Generate Submission PDF');
      expect(registeredCommands.has('codeSubmission.generatePdf')).toBe(true);
      expect(registeredCommands.has('codeSubmission.selectFiles')).toBe(true);
      expect(registeredCommands.has('codeSubmission.checkForUpdates')).toBe(true);

      // Wait briefly for background discovery then execute bundled generatePdf command
      await new Promise((r) => setTimeout(r, 150));
      const generateCmd = registeredCommands.get('codeSubmission.generatePdf')!;
      await generateCmd();

      const expectedPdf = path.join(tmpWs, 'BundleTestProject_Submission.pdf');
      expect(fs.existsSync(expectedPdf)).toBe(true);
      const pdfHeader = (await fs.promises.readFile(expectedPdf)).subarray(0, 5).toString('ascii');
      expect(pdfHeader).toBe('%PDF-');
    } finally {
      Module._load = origLoad;
      await fs.promises.rm(tmpWs, { recursive: true, force: true });
    }
  });
});
