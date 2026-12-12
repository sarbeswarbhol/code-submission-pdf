import * as path from 'node:path';
import hljs from 'highlight.js';
import { CodeThemeId } from '../models/settings';

export interface StyledToken {
  text: string;
  color: string;
  bold?: boolean;
  italic?: boolean;
}

export interface CodeThemePalette {
  id: CodeThemeId;
  name: string;
  isDark: boolean;
  background: string;
  border: string;
  gutterBg: string;
  gutterText: string;
  defaultText: string;
  headerBg: string;
  headerText: string;
  tokens: Record<string, { color: string; bold?: boolean; italic?: boolean }>;
}

export const CODE_THEMES: Record<CodeThemeId, CodeThemePalette> = {
  'github-light': {
    id: 'github-light',
    name: 'GitHub Light',
    isDark: false,
    background: '#F8FAFC',
    border: '#CBD5E1',
    gutterBg: '#F1F5F9',
    gutterText: '#64748B',
    defaultText: '#1E293B',
    headerBg: '#E2E8F0',
    headerText: '#0F172A',
    tokens: {
      keyword: { color: '#CF222E', bold: true },
      built_in: { color: '#953800' },
      type: { color: '#953800', bold: true },
      literal: { color: '#0550AE' },
      number: { color: '#0550AE' },
      string: { color: '#0A3069' },
      regexp: { color: '#116329' },
      symbol: { color: '#0550AE' },
      comment: { color: '#6E7781', italic: true },
      doctag: { color: '#6E7781', bold: true },
      meta: { color: '#0550AE' },
      title: { color: '#8250DF', bold: true },
      'title.function': { color: '#8250DF', bold: true },
      'title.class': { color: '#953800', bold: true },
      params: { color: '#24292F' },
      variable: { color: '#953800' },
      attr: { color: '#0550AE' },
      attribute: { color: '#116329' },
      tag: { color: '#116329' },
      name: { color: '#116329', bold: true },
      operator: { color: '#CF222E' },
      punctuation: { color: '#475569' }
    }
  },
  'vs-light': {
    id: 'vs-light',
    name: 'VS Code Light+',
    isDark: false,
    background: '#FFFFFF',
    border: '#D4D4D4',
    gutterBg: '#F5F5F5',
    gutterText: '#6E7681',
    defaultText: '#1F2328',
    headerBg: '#ECECEC',
    headerText: '#1F2328',
    tokens: {
      keyword: { color: '#0000FF', bold: true },
      built_in: { color: '#267F99' },
      type: { color: '#267F99' },
      literal: { color: '#0000FF' },
      number: { color: '#098658' },
      string: { color: '#A31515' },
      regexp: { color: '#811F3F' },
      comment: { color: '#008000', italic: true },
      meta: { color: '#AF00DB' },
      title: { color: '#795E26', bold: true },
      'title.function': { color: '#795E26' },
      'title.class': { color: '#267F99', bold: true },
      variable: { color: '#001080' },
      attr: { color: '#FF0000' },
      tag: { color: '#800000' },
      name: { color: '#800000' },
      operator: { color: '#000000' },
      punctuation: { color: '#3B3B3B' }
    }
  },
  'github-dark': {
    id: 'github-dark',
    name: 'GitHub Dark',
    isDark: true,
    background: '#0D1117',
    border: '#30363D',
    gutterBg: '#161B22',
    gutterText: '#6E7681',
    defaultText: '#E6EDF3',
    headerBg: '#161B22',
    headerText: '#F0F6FC',
    tokens: {
      keyword: { color: '#FF7B72', bold: true },
      built_in: { color: '#FFA657' },
      type: { color: '#FFA657' },
      literal: { color: '#79C0FF' },
      number: { color: '#79C0FF' },
      string: { color: '#A5D6FF' },
      regexp: { color: '#7EE787' },
      comment: { color: '#8B949E', italic: true },
      meta: { color: '#79C0FF' },
      title: { color: '#D2A8FF', bold: true },
      'title.function': { color: '#D2A8FF' },
      'title.class': { color: '#FFA657', bold: true },
      variable: { color: '#FFA657' },
      attr: { color: '#79C0FF' },
      tag: { color: '#7EE787' },
      name: { color: '#7EE787' },
      operator: { color: '#FF7B72' },
      punctuation: { color: '#C9D1D9' }
    }
  },
  monokai: {
    id: 'monokai',
    name: 'Monokai',
    isDark: true,
    background: '#272822',
    border: '#3E3D32',
    gutterBg: '#2E2F29',
    gutterText: '#90908A',
    defaultText: '#F8F8F2',
    headerBg: '#1E1F1C',
    headerText: '#F8F8F2',
    tokens: {
      keyword: { color: '#F92672', bold: true },
      built_in: { color: '#66D9EF', italic: true },
      type: { color: '#66D9EF' },
      literal: { color: '#AE81FF' },
      number: { color: '#AE81FF' },
      string: { color: '#E6DB74' },
      regexp: { color: '#E6DB74' },
      comment: { color: '#75715E', italic: true },
      title: { color: '#A6E22E', bold: true },
      'title.function': { color: '#A6E22E' },
      'title.class': { color: '#A6E22E', bold: true },
      variable: { color: '#FD971F' },
      attr: { color: '#A6E22E' },
      tag: { color: '#F92672' },
      name: { color: '#F92672' },
      operator: { color: '#F92672' },
      punctuation: { color: '#F8F8F2' }
    }
  },
  'atom-one-dark': {
    id: 'atom-one-dark',
    name: 'Atom One Dark',
    isDark: true,
    background: '#282C34',
    border: '#3E4451',
    gutterBg: '#21252B',
    gutterText: '#636D83',
    defaultText: '#ABB2BF',
    headerBg: '#21252B',
    headerText: '#E5E9F0',
    tokens: {
      keyword: { color: '#C678DD', bold: true },
      built_in: { color: '#E6C07B' },
      type: { color: '#E5C07B' },
      literal: { color: '#56B6C2' },
      number: { color: '#D19A66' },
      string: { color: '#98C379' },
      regexp: { color: '#98C379' },
      comment: { color: '#7F848E', italic: true },
      title: { color: '#61AFEF', bold: true },
      'title.function': { color: '#61AFEF' },
      'title.class': { color: '#E5C07B', bold: true },
      variable: { color: '#E06C75' },
      attr: { color: '#D19A66' },
      tag: { color: '#E06C75' },
      name: { color: '#E06C75' },
      operator: { color: '#56B6C2' },
      punctuation: { color: '#ABB2BF' }
    }
  }
};

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  '.py': 'python',
  '.pyw': 'python',
  '.c': 'c',
  '.h': 'c',
  '.cpp': 'cpp',
  '.cc': 'cpp',
  '.cxx': 'cpp',
  '.hpp': 'cpp',
  '.hh': 'cpp',
  '.java': 'java',
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascript',
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.tsx': 'typescript',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.html': 'xml',
  '.htm': 'xml',
  '.xhtml': 'xml',
  '.xml': 'xml',
  '.svg': 'xml',
  '.css': 'css',
  '.scss': 'scss',
  '.less': 'less',
  '.json': 'json',
  '.jsonc': 'json',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.toml': 'ini',
  '.ini': 'ini',
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.sh': 'bash',
  '.bash': 'bash',
  '.zsh': 'bash',
  '.ps1': 'powershell',
  '.bat': 'dos',
  '.cmd': 'dos',
  '.sql': 'sql',
  '.rs': 'rust',
  '.go': 'go',
  '.rb': 'ruby',
  '.php': 'php',
  '.cs': 'csharp',
  '.fs': 'fsharp',
  '.swift': 'swift',
  '.dart': 'dart',
  '.r': 'r',
  '.lua': 'lua',
  '.perl': 'perl',
  '.pl': 'perl',
  '.scala': 'scala',
  '.groovy': 'groovy',
  '.gradle': 'gradle',
  '.tex': 'latex',
  '.dockerfile': 'dockerfile',
  '.vue': 'xml',
  '.svelte': 'xml'
};

const BASENAME_LANGUAGE_MAP: Record<string, string> = {
  dockerfile: 'dockerfile',
  makefile: 'makefile',
  cmakelists: 'cmake',
  gemfile: 'ruby',
  rakefile: 'ruby',
  podfile: 'ruby',
  '.gitignore': 'plaintext',
  '.editorconfig': 'ini'
};

export class SyntaxHighlightService {
  public detectLanguage(filePath: string): string {
    const base = path.basename(filePath).toLowerCase();
    if (BASENAME_LANGUAGE_MAP[base]) {
      return BASENAME_LANGUAGE_MAP[base];
    }
    const ext = path.extname(base);
    if (ext && EXTENSION_LANGUAGE_MAP[ext]) {
      return EXTENSION_LANGUAGE_MAP[ext];
    }
    return 'plaintext';
  }

  public getTheme(themeId: CodeThemeId): CodeThemePalette {
    return CODE_THEMES[themeId] ?? CODE_THEMES['github-light'];
  }

  /**
   * Tokenize source code into per-line styled runs suitable for PDFKit or custom renderers.
   */
  public highlightToLines(
    rawCode: string,
    filePath: string,
    themeId: CodeThemeId,
    syntaxHighlighting: boolean
  ): { language: string; lines: StyledToken[][] } {
    const theme = this.getTheme(themeId);
    const normalized = rawCode.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\t/g, '  ');
    const rawLines = normalized.split('\n');
    const detectedLang = this.detectLanguage(filePath);

    // Performance guard: for massive files (>5000 lines), avoid slow full-file regex passes
    if (!syntaxHighlighting || detectedLang === 'plaintext' || rawLines.length > 5000) {
      return {
        language: detectedLang,
        lines: rawLines.map((line) => [
          {
            text: line,
            color: theme.defaultText
          }
        ])
      };
    }

    let highlightedHtml = '';
    try {
      if (hljs.getLanguage(detectedLang)) {
        highlightedHtml = hljs.highlight(normalized, {
          language: detectedLang,
          ignoreIllegals: true
        }).value;
      } else {
        highlightedHtml = hljs.highlightAuto(normalized).value;
      }
    } catch {
      return {
        language: detectedLang,
        lines: rawLines.map((line) => [{ text: line, color: theme.defaultText }])
      };
    }

    const lines = this.parseHljsHtmlToLines(highlightedHtml, theme);
    return { language: detectedLang, lines };
  }

  /**
   * Render syntax-highlighted HTML snippet for Webview file preview.
   */
  public highlightToHtml(code: string, filePath: string, themeId: CodeThemeId): string {
    const { lines } = this.highlightToLines(code, filePath, themeId, true);
    return lines
      .map((tokens) =>
        tokens
          .map((t) => {
            const escaped = t.text
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;');
            const styles = [`color:${t.color}`];
            if (t.bold) styles.push('font-weight:600');
            if (t.italic) styles.push('font-style:italic');
            return `<span style="${styles.join(';')}">${escaped}</span>`;
          })
          .join('')
      )
      .join('\n');
  }

  private parseHljsHtmlToLines(html: string, theme: CodeThemePalette): StyledToken[][] {
    const lines: StyledToken[][] = [[]];
    const styleStack: Array<{ color: string; bold?: boolean; italic?: boolean }> = [
      { color: theme.defaultText }
    ];

    const tagRegex = /<span class="([^"]+)">|<\/span>|([^<]+)/g;
    let match: RegExpExecArray | null;

    while ((match = tagRegex.exec(html)) !== null) {
      if (match[1]) {
        const classes = match[1].split(/\s+/);
        const current = styleStack[styleStack.length - 1];
        let nextStyle = { ...current };
        for (const cls of classes) {
          if (cls.startsWith('hljs-')) {
            const key = cls.slice(5);
            const mapped = theme.tokens[key] ?? theme.tokens[key.split('.')[0]];
            if (mapped) {
              nextStyle = {
                color: mapped.color,
                bold: mapped.bold ?? nextStyle.bold,
                italic: mapped.italic ?? nextStyle.italic
              };
            }
          }
        }
        styleStack.push(nextStyle);
      } else if (match[0] === '</span>') {
        if (styleStack.length > 1) {
          styleStack.pop();
        }
      } else if (match[2]) {
        const decoded = this.decodeHtmlEntities(match[2]);
        const style = styleStack[styleStack.length - 1];
        const parts = decoded.split('\n');
        for (let i = 0; i < parts.length; i++) {
          if (i > 0) {
            lines.push([]);
          }
          if (parts[i].length > 0) {
            lines[lines.length - 1].push({
              text: parts[i],
              color: style.color,
              bold: style.bold,
              italic: style.italic
            });
          }
        }
      }
    }

    return lines.map((line) => (line.length > 0 ? line : [{ text: '', color: theme.defaultText }]));
  }

  private decodeHtmlEntities(input: string): string {
    return input
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  }
}
