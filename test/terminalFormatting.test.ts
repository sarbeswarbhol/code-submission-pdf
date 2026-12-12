import { describe, it, expect } from 'vitest';
import { formatTerminalOutput, TERMINAL_THEMES } from '../src/webview/shared/terminalFormatting';

describe('terminalFormatting', () => {
  it('parses ANSI SGR colors and resets cleanly without leaking escape sequences', () => {
    const raw = '\x1b[32mPASS\x1b[0m src/app.test.ts\n\x1b[1;31mFAIL\x1b[0m error line';
    const res = formatTerminalOutput(raw, 'vscode-dark', 96);

    expect(res.lines.length).toBe(2);
    expect(res.lines[0][0].text).toBe('PASS');
    expect(res.lines[0][0].color).toBe('#4ADE80');
    expect(res.lines[0][1].text).toBe(' src/app.test.ts');
    expect(res.lines[0][1].color).toBe(TERMINAL_THEMES['vscode-dark'].fg);

    expect(res.lines[1][0].text).toBe('FAIL');
    expect(res.lines[1][0].bold).toBe(true);
    expect(res.lines[1][0].color).toBe('#F87171');
  });

  it('strips OSC and cursor control sequences and wraps long terminal lines', () => {
    const longLine = 'A'.repeat(150);
    const raw = `\x1b]0;bash\x07\x1b[?25h${longLine}\tB`;
    const res = formatTerminalOutput(raw, 'light', 80);

    expect(res.lines.length).toBe(2);
    expect(res.lines[0].map((s) => s.text).join('').length).toBe(80);
    expect(res.lines[1].map((s) => s.text).join('')).toBe('A'.repeat(70) + '  B');
    expect(res.maxLineChars).toBe(80);
  });
});
