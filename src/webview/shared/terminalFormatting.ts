export type TerminalThemeId = 'vscode-dark' | 'github-dark' | 'light';

export interface TerminalTheme {
  id: TerminalThemeId;
  bg: string;
  headerBg: string;
  border: string;
  fg: string;
  titleFg: string;
  mutedFg: string;
}

export interface TerminalSpan {
  text: string;
  color: string;
  bold: boolean;
}

export const TERMINAL_THEMES: Record<TerminalThemeId, TerminalTheme> = {
  'vscode-dark': {
    id: 'vscode-dark',
    bg: '#1E1E1E',
    headerBg: '#2D2D2D',
    border: '#3C3C3C',
    fg: '#D4D4D4',
    titleFg: '#CCCCCC',
    mutedFg: '#858585'
  },
  'github-dark': {
    id: 'github-dark',
    bg: '#0D1117',
    headerBg: '#161B22',
    border: '#30363D',
    fg: '#E6EDF3',
    titleFg: '#F0F6FC',
    mutedFg: '#8B949E'
  },
  light: {
    id: 'light',
    bg: '#F8FAFC',
    headerBg: '#E2E8F0',
    border: '#CBD5E1',
    fg: '#0F172A',
    titleFg: '#1E293B',
    mutedFg: '#64748B'
  }
};

const ANSI_COLOR_MAP_DARK: Record<number, string> = {
  30: '#64748B',
  31: '#F87171',
  32: '#4ADE80',
  33: '#FACC15',
  34: '#60A5FA',
  35: '#C084FC',
  36: '#22D3EE',
  37: '#E2E8F0',
  90: '#94A3B8',
  91: '#FCA5A5',
  92: '#86EFAC',
  93: '#FDE047',
  94: '#93C5FD',
  95: '#D8B4FE',
  96: '#67E8F9',
  97: '#FFFFFF'
};

const ANSI_COLOR_MAP_LIGHT: Record<number, string> = {
  30: '#0F172A',
  31: '#DC2626',
  32: '#15803D',
  33: '#B45309',
  34: '#1D4ED8',
  35: '#7E22CE',
  36: '#0E7490',
  37: '#475569',
  90: '#64748B',
  91: '#EF4444',
  92: '#16A34A',
  93: '#D97706',
  94: '#2563EB',
  95: '#9333EA',
  96: '#0891B2',
  97: '#1E293B'
};

/**
 * Parse terminal output text (preserving SGR ANSI colors, stripping non-SGR control codes)
 * and wrap long lines cleanly to maxCols.
 */
export function formatTerminalOutput(
  rawText: string,
  themeId: TerminalThemeId = 'vscode-dark',
  maxCols = 96
): { lines: TerminalSpan[][]; maxLineChars: number } {
  const theme = TERMINAL_THEMES[themeId] ?? TERMINAL_THEMES['vscode-dark'];
  const colorMap = themeId === 'light' ? ANSI_COLOR_MAP_LIGHT : ANSI_COLOR_MAP_DARK;

  // Strip OSC sequences and non-SGR CSI sequences
  const cleaned = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\t/g, '  ')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-9;?]*[A-Za-ln-z]/g, '');

  const rawLines = cleaned.split('\n');
  const wrappedLines: TerminalSpan[][] = [];
  let maxLineChars = 0;

  let curColor = theme.fg;
  let curBold = false;

  const sgrRegex = /\x1b\[([0-9;]*)m/g;

  for (const rawLine of rawLines) {
    const lineSpans: TerminalSpan[] = [];
    let lastIndex = 0;
    sgrRegex.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = sgrRegex.exec(rawLine)) !== null) {
      if (match.index > lastIndex) {
        lineSpans.push({
          text: rawLine.slice(lastIndex, match.index),
          color: curColor,
          bold: curBold
        });
      }
      const codes = (match[1] || '0')
        .split(';')
        .map((n) => parseInt(n, 10))
        .filter((n) => !Number.isNaN(n));

      for (const code of codes) {
        if (code === 0) {
          curColor = theme.fg;
          curBold = false;
        } else if (code === 1) {
          curBold = true;
        } else if (code === 22) {
          curBold = false;
        } else if (code === 39) {
          curColor = theme.fg;
        } else if (colorMap[code]) {
          curColor = colorMap[code];
        }
      }
      lastIndex = sgrRegex.lastIndex;
    }

    if (lastIndex < rawLine.length) {
      lineSpans.push({
        text: rawLine.slice(lastIndex),
        color: curColor,
        bold: curBold
      });
    }

    // Wrap lineSpans to maxCols
    if (lineSpans.length === 0) {
      wrappedLines.push([{ text: '', color: theme.fg, bold: false }]);
      continue;
    }

    let currentRow: TerminalSpan[] = [];
    let colCount = 0;

    for (const span of lineSpans) {
      let rem = span.text;
      while (rem.length > 0) {
        const spaceLeft = maxCols - colCount;
        if (spaceLeft <= 0) {
          wrappedLines.push(currentRow);
          maxLineChars = Math.max(maxLineChars, colCount);
          currentRow = [];
          colCount = 0;
          continue;
        }
        const chunk = rem.slice(0, spaceLeft);
        currentRow.push({ ...span, text: chunk });
        colCount += chunk.length;
        rem = rem.slice(spaceLeft);
        if (rem.length > 0) {
          wrappedLines.push(currentRow);
          maxLineChars = Math.max(maxLineChars, colCount);
          currentRow = [];
          colCount = 0;
        }
      }
    }

    wrappedLines.push(currentRow.length > 0 ? currentRow : [{ text: '', color: theme.fg, bold: false }]);
    maxLineChars = Math.max(maxLineChars, colCount);
  }

  return {
    lines: wrappedLines.length > 0 ? wrappedLines : [[{ text: '', color: theme.fg, bold: false }]],
    maxLineChars
  };
}
