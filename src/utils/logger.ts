import * as vscode from 'vscode';

/**
 * Safe logger backed by a VS Code OutputChannel.
 * Redacts full OS user directory prefixes to avoid leaking sensitive local paths in logs.
 */
class Logger {
  private channel: vscode.OutputChannel | undefined;

  public init(channelName = 'CodeSubmission PDF'): vscode.OutputChannel {
    if (!this.channel) {
      this.channel = vscode.window.createOutputChannel(channelName);
    }
    return this.channel;
  }

  public info(message: string): void {
    this.write('INFO', message);
  }

  public warn(message: string): void {
    this.write('WARN', message);
  }

  public error(message: string, err?: unknown): void {
    const detail = err instanceof Error ? err.message : err ? String(err) : '';
    this.write('ERROR', detail ? `${message}: ${detail}` : message);
  }

  public show(): void {
    this.channel?.show(true);
  }

  public dispose(): void {
    this.channel?.dispose();
    this.channel = undefined;
  }

  private write(level: string, message: string): void {
    const timestamp = new Date().toISOString();
    const sanitized = this.redact(message);
    this.channel?.appendLine(`[${timestamp}] [${level}] ${sanitized}`);
  }

  private redact(text: string): string {
    return text
      .replace(/([A-Za-z]:\\Users\\)[^\\]+/g, '$1<user>')
      .replace(/(\/Users\/)[^/]+/g, '$1<user>')
      .replace(/(\/home\/)[^/]+/g, '$1<user>');
  }
}

export const logger = new Logger();
