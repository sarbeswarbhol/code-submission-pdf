import * as path from 'node:path';

export enum ConfigurationTarget {
  Global = 1,
  Workspace = 2,
  WorkspaceFolder = 3
}

export enum ProgressLocation {
  SourceControl = 1,
  Window = 10,
  Notification = 15
}

export enum TreeItemCollapsibleState {
  None = 0,
  Collapsed = 1,
  Expanded = 2
}

export class ThemeIcon {
  constructor(public readonly id: string) {}
}

export class TreeItem {
  public description?: string;
  public iconPath?: ThemeIcon;
  public command?: any;
  constructor(
    public readonly label: string,
    public readonly collapsibleState: TreeItemCollapsibleState = TreeItemCollapsibleState.None
  ) {}
}

export class EventEmitter<T> {
  private listeners: Array<(e: T) => void> = [];
  public readonly event = (listener: (e: T) => void) => {
    this.listeners.push(listener);
    return {
      dispose: () => {
        this.listeners = this.listeners.filter((l) => l !== listener);
      }
    };
  };
  public fire(data: T): void {
    for (const l of this.listeners) {
      l(data);
    }
  }
}

export class Uri {
  constructor(public readonly fsPath: string, public readonly scheme = 'file') {}
  static file(fsPath: string): Uri {
    return new Uri(path.resolve(fsPath), 'file');
  }
  static parse(value: string): Uri {
    return new Uri(value, 'https');
  }
  static joinPath(base: Uri, ...segments: string[]): Uri {
    return new Uri(path.join(base.fsPath, ...segments), base.scheme);
  }
  toString(): string {
    return this.fsPath;
  }
}

const configStore = new Map<string, any>();

export const __mockState = {
  infoMessages: [] as string[],
  warningMessages: [] as string[],
  errorMessages: [] as string[],
  nextDialogResponse: undefined as string | undefined,
  executedCommands: [] as Array<{ command: string; args: any[] }>,
  openedExternal: [] as string[],
  reset() {
    configStore.clear();
    this.infoMessages = [];
    this.warningMessages = [];
    this.errorMessages = [];
    this.nextDialogResponse = undefined;
    this.executedCommands = [];
    this.openedExternal = [];
  },
  setConfig(key: string, value: any) {
    configStore.set(key, value);
  }
};

export const workspace = {
  workspaceFolders: [] as Array<{ uri: Uri; name: string }>,
  getConfiguration(section?: string) {
    return {
      get<T>(key: string, defaultValue?: T): T {
        const fullKey = section ? `${section}.${key}` : key;
        return configStore.has(fullKey) ? configStore.get(fullKey) : (defaultValue as T);
      },
      async update(key: string, value: any): Promise<void> {
        const fullKey = section ? `${section}.${key}` : key;
        configStore.set(fullKey, value);
      }
    };
  }
};

export const window = {
  createOutputChannel(name: string) {
    return {
      name,
      appendLine: () => undefined,
      show: () => undefined,
      dispose: () => undefined
    };
  },
  async showInformationMessage(message: string, ...items: any[]) {
    __mockState.infoMessages.push(message);
    if (__mockState.nextDialogResponse) {
      const resp = __mockState.nextDialogResponse;
      __mockState.nextDialogResponse = undefined;
      return resp;
    }
    const stringItems = items.filter((i) => typeof i === 'string');
    return stringItems[0];
  },
  async showWarningMessage(message: string, ...items: any[]) {
    __mockState.warningMessages.push(message);
    if (__mockState.nextDialogResponse) {
      const resp = __mockState.nextDialogResponse;
      __mockState.nextDialogResponse = undefined;
      return resp;
    }
    return undefined;
  },
  async showErrorMessage(message: string) {
    __mockState.errorMessages.push(message);
    return undefined;
  },
  async withProgress<T>(
    _options: any,
    task: (progress: { report: (v: any) => void }, token: { onCancellationRequested: (cb: () => void) => void }) => Promise<T>
  ): Promise<T> {
    return task({ report: () => undefined }, { onCancellationRequested: () => undefined });
  }
};

export const commands = {
  async executeCommand(command: string, ...args: any[]) {
    __mockState.executedCommands.push({ command, args });
    return undefined;
  }
};

export const env = {
  async openExternal(uri: Uri) {
    __mockState.openedExternal.push(uri.toString());
    return true;
  }
};
