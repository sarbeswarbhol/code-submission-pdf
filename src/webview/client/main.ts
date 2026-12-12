import { WebviewStatePayload, WebviewTab } from '../shared/protocol';
import {
  formatTerminalOutput,
  TERMINAL_THEMES,
  TerminalThemeId
} from '../shared/terminalFormatting';

declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};

const vscode = acquireVsCodeApi();

let state: WebviewStatePayload | null = null;
let activeTab: WebviewTab = 'files';
let searchQuery = '';
let fileFilter: 'all' | 'selected' | 'excluded' = 'all';
let expandedFolders = new Set<string>();
let activePreviewPath: string | null = null;
let showRulesPanel = false;
let pendingConfirmAction: (() => void) | null = null;
let prevScreenshotCount = 0;

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function switchTab(tab: WebviewTab): void {
  activeTab = tab;
  document.querySelectorAll<HTMLElement>('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.querySelectorAll<HTMLElement>('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tab}`);
  });
  if (tab === 'settings') {
    renderLivePreview();
  }
}

function showError(msg: string): void {
  const banner = byId('error-banner');
  byId('error-text').textContent = msg;
  banner.classList.add('active');
}

function clearError(): void {
  byId('error-banner').classList.remove('active');
}

function openModal(title: string, body: string, confirmLabel: string, onConfirm: () => void): void {
  byId('modal-title').textContent = title;
  byId('modal-body').textContent = body;
  const confirmBtn = byId<HTMLButtonElement>('modal-confirm');
  confirmBtn.textContent = confirmLabel;
  pendingConfirmAction = onConfirm;
  byId('confirm-modal').classList.add('open');
}

function closeModal(): void {
  byId('confirm-modal').classList.remove('open');
  pendingConfirmAction = null;
}

function renderTopStats(): void {
  if (!state) return;
  byId('project-sub').textContent = state.projectName;
  byId('stat-selected').textContent = String(state.summary.selectedCount);
  byId('stat-excluded').textContent = String(state.summary.excludedCount);
  byId('stat-screenshots').textContent = String(state.screenshots.length);
  byId('stat-size').textContent = formatBytes(state.summary.totalSelectedBytes);
}

function matchesFilter(node: any): boolean {
  const q = searchQuery.trim().toLowerCase();
  if (!node.isDirectory) {
    if (fileFilter === 'selected' && !node.selected) return false;
    if (fileFilter === 'excluded' && node.selected) return false;
    if (!q) return true;
    return (
      node.relativePath.toLowerCase().includes(q) ||
      node.name.toLowerCase().includes(q) ||
      node.extension.toLowerCase().includes(q)
    );
  }

  if (!node.children || node.children.length === 0) {
    if (fileFilter === 'selected') return false;
    if (q) return node.relativePath.toLowerCase().includes(q);
    return true;
  }

  return node.children.some((child: any) => matchesFilter(child));
}

function renderFileTree(): void {
  if (!state) return;
  const container = byId('file-tree-container');
  const rows: string[] = [];

  const visit = (nodes: any[], depth: number) => {
    for (const node of nodes) {
      if (!matchesFilter(node)) continue;

      const pad = depth * 16 + 6;
      if (node.isDirectory) {
        const hasChildren = Array.isArray(node.children) && node.children.length > 0;
        const isExpanded = searchQuery.trim().length > 0 || expandedFolders.has(node.relativePath);
        const arrow = hasChildren ? (isExpanded ? '▼' : '▶') : '•';
        const excludedTag = node.isExcludedByRule
          ? `<span class="badge badge-warn">excluded</span>`
          : '';

        rows.push(`
          <div class="tree-row ${node.isExcludedByRule ? 'is-excluded' : ''}" data-folder="${escapeHtml(node.relativePath)}" style="padding-left:${pad}px">
            <span class="tree-toggle" data-toggle-folder="${escapeHtml(node.relativePath)}">${arrow}</span>
            <input type="checkbox" data-folder-check="${escapeHtml(node.relativePath)}" ${node.selected ? 'checked' : ''} title="Select/deselect folder" />
            <span class="tree-name">📁 ${escapeHtml(node.name)}</span>
            ${excludedTag}
          </div>
        `);

        if (isExpanded && hasChildren) {
          visit(node.children, depth + 1);
        }
      } else {
        const isActive = activePreviewPath === node.relativePath;
        let statusBadge = '';
        if (node.forceIncluded) {
          statusBadge = `<span class="badge badge-warn" title="Explicitly force-included">forced</span>`;
        } else if (node.isSensitive) {
          statusBadge = `<span class="badge badge-danger" title="Sensitive file excluded by security guard">secret</span>`;
        } else if (node.isBinary) {
          statusBadge = `<span class="badge" title="Binary file">binary</span>`;
        } else if (node.isExcludedByRule) {
          statusBadge = `<span class="badge" title="Excluded: ${escapeHtml(node.matchedRule || node.exclusionReason || 'rule')}">excluded</span>`;
        }

        const rangeBadge = node.lineRange
          ? `<span class="badge badge-ok" title="Snippet lines ${node.lineRange.startLine}-${node.lineRange.endLine}">L${node.lineRange.startLine}–${node.lineRange.endLine}</span>`
          : '';

        rows.push(`
          <div class="tree-row ${node.isExcludedByRule && !node.forceIncluded ? 'is-excluded' : ''} ${isActive ? 'active-preview' : ''}" data-file="${escapeHtml(node.relativePath)}" style="padding-left:${pad + 18}px">
            <input type="checkbox" data-file-check="${escapeHtml(node.relativePath)}" ${node.selected ? 'checked' : ''} />
            <span class="tree-name" title="${escapeHtml(node.relativePath)}">${escapeHtml(node.name)}</span>
            ${rangeBadge}
            ${statusBadge}
            <span class="badge">${formatBytes(node.sizeBytes)}</span>
          </div>
        `);
      }
    }
  };

  visit(state.tree, 0);
  container.innerHTML =
    rows.length > 0
      ? rows.join('')
      : `<div style="padding:18px;color:var(--cs-muted);text-align:center;">No files match the current filter.</div>`;

  // Bind tree interactions
  container.querySelectorAll<HTMLElement>('[data-toggle-folder]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const folder = el.dataset.toggleFolder!;
      if (expandedFolders.has(folder)) expandedFolders.delete(folder);
      else expandedFolders.add(folder);
      renderFileTree();
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-folder-check]').forEach((cb) => {
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', () => {
      vscode.postMessage({
        type: 'toggleFolder',
        folderPath: cb.dataset.folderCheck,
        selected: cb.checked
      });
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-file-check]').forEach((cb) => {
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', () => {
      vscode.postMessage({
        type: 'toggleFile',
        relativePath: cb.dataset.fileCheck,
        selected: cb.checked
      });
    });
  });

  container.querySelectorAll<HTMLElement>('[data-file]').forEach((row) => {
    row.addEventListener('click', () => {
      const rel = row.dataset.file!;
      activePreviewPath = rel;
      renderFileTree();
      vscode.postMessage({ type: 'previewFile', relativePath: rel });
    });
  });
}

function renderRulesDrawer(): void {
  if (!state) return;
  const drawer = byId('rules-drawer');
  drawer.style.display = showRulesPanel ? 'block' : 'none';

  const exContainer = byId('exclude-rules-list');
  exContainer.innerHTML = state.selectionState.excludePatterns
    .map(
      (pat) => `
      <span class="rule-chip">
        <span>${escapeHtml(pat)}</span>
        <button data-remove-exclude="${escapeHtml(pat)}" title="Remove rule">✕</button>
      </span>
    `
    )
    .join('');

  exContainer.querySelectorAll<HTMLButtonElement>('[data-remove-exclude]').forEach((btn) => {
    btn.addEventListener('click', () => {
      vscode.postMessage({ type: 'removeExcludePattern', pattern: btn.dataset.removeExclude });
    });
  });

  const incContainer = byId('include-rules-list');
  incContainer.innerHTML = state.selectionState.includePatterns
    .map(
      (pat) => `
      <span class="rule-chip">
        <span>${escapeHtml(pat)}</span>
        <button data-remove-include="${escapeHtml(pat)}" title="Remove include pattern">✕</button>
      </span>
    `
    )
    .join('');

  incContainer.querySelectorAll<HTMLButtonElement>('[data-remove-include]').forEach((btn) => {
    btn.addEventListener('click', () => {
      vscode.postMessage({ type: 'removeIncludePattern', pattern: btn.dataset.removeInclude });
    });
  });
}

function renderScreenshots(): void {
  if (!state) return;
  const grid = byId('screenshots-grid');
  const items = [...state.screenshots].sort((a, b) => a.order - b.order);

  if (items.length === 0) {
    grid.innerHTML = `<div style="grid-column:1/-1;padding:24px;text-align:center;color:var(--cs-muted);">
      No output screenshots added yet. Use "Add Screenshots" or drag & drop PNG, JPG, JPEG, or WebP images above.
    </div>`;
    return;
  }

  const sections = [
    'Program Output',
    'Execution Result',
    'Application Screenshots',
    'Additional Evidence'
  ];

  grid.innerHTML = items
    .map((item, idx) => {
      const dims = item.width && item.height ? `${item.width}×${item.height}px` : '';
      return `
      <div class="screenshot-card" data-shot-id="${escapeHtml(item.id)}">
        <img class="screenshot-thumb" src="${item.base64Data || ''}" alt="${escapeHtml(item.fileName)}" />
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--cs-muted);">
          <span>#${idx + 1} • ${escapeHtml(item.fileName)}</span>
          <span>${dims} ${formatBytes(item.sizeBytes)}</span>
        </div>
        <div class="field">
          <label>Section</label>
          <select data-shot-section="${escapeHtml(item.id)}">
            ${sections
              .map(
                (sec) =>
                  `<option value="${sec}" ${item.section === sec ? 'selected' : ''}>${sec}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="field">
          <label>Caption / Description</label>
          <input type="text" data-shot-caption="${escapeHtml(item.id)}" value="${escapeHtml(item.caption || '')}" placeholder="Describe this output screenshot..." />
        </div>
        <div style="display:flex;gap:6px;justify-content:space-between;">
          <div style="display:flex;gap:4px;">
            <button class="btn-secondary btn-sm" data-shot-up="${escapeHtml(item.id)}" ${idx === 0 ? 'disabled' : ''}>↑ Up</button>
            <button class="btn-secondary btn-sm" data-shot-down="${escapeHtml(item.id)}" ${idx === items.length - 1 ? 'disabled' : ''}>↓ Down</button>
          </div>
          <button class="btn-danger btn-sm" data-shot-del="${escapeHtml(item.id)}">Remove</button>
        </div>
      </div>`;
    })
    .join('');

  grid.querySelectorAll<HTMLSelectElement>('[data-shot-section]').forEach((sel) => {
    sel.addEventListener('change', () => {
      vscode.postMessage({
        type: 'updateScreenshot',
        id: sel.dataset.shotSection,
        section: sel.value
      });
    });
  });

  grid.querySelectorAll<HTMLInputElement>('[data-shot-caption]').forEach((inp) => {
    inp.addEventListener('change', () => {
      vscode.postMessage({
        type: 'updateScreenshot',
        id: inp.dataset.shotCaption,
        caption: inp.value
      });
    });
  });

  grid.querySelectorAll<HTMLButtonElement>('[data-shot-up]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.shotUp!;
      const idx = items.findIndex((i) => i.id === id);
      if (idx > 0) {
        const ids = items.map((i) => i.id);
        [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
        vscode.postMessage({ type: 'reorderScreenshots', orderedIds: ids });
      }
    });
  });

  grid.querySelectorAll<HTMLButtonElement>('[data-shot-down]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.shotDown!;
      const idx = items.findIndex((i) => i.id === id);
      if (idx >= 0 && idx < items.length - 1) {
        const ids = items.map((i) => i.id);
        [ids[idx + 1], ids[idx]] = [ids[idx], ids[idx + 1]];
        vscode.postMessage({ type: 'reorderScreenshots', orderedIds: ids });
      }
    });
  });

  grid.querySelectorAll<HTMLButtonElement>('[data-shot-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.shotDel!;
      openModal(
        'Remove Screenshot',
        'Are you sure you want to remove this screenshot from the submission?',
        'Remove',
        () => vscode.postMessage({ type: 'removeScreenshot', id })
      );
    });
  });

  if (items.length > prevScreenshotCount && prevScreenshotCount > 0) {
    const cards = grid.querySelectorAll<HTMLElement>('.screenshot-card');
    cards[cards.length - 1]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  prevScreenshotCount = items.length;
}

function syncDetailsInputs(): void {
  if (!state) return;
  const m = state.metadata;
  (byId('meta-title') as HTMLInputElement).value = m.assignmentTitle || '';
  (byId('meta-student') as HTMLInputElement).value = m.studentName || '';
  (byId('meta-reg') as HTMLInputElement).value = m.registrationNumber || '';
  (byId('meta-course') as HTMLInputElement).value = m.courseName || '';
  (byId('meta-inst') as HTMLInputElement).value = m.institutionName || '';
  (byId('meta-date') as HTMLInputElement).value = m.submissionDate || '';
  (byId('meta-desc') as HTMLTextAreaElement).value = m.projectDescription || '';
  (byId('meta-notes') as HTMLTextAreaElement).value = m.additionalNotes || '';

  (byId('out-filename') as HTMLInputElement).value = state.outputConfig.filename || '';
  (byId('out-dir') as HTMLInputElement).value = state.outputConfig.outputDirectory || '';
  (byId('out-overwrite') as HTMLInputElement).checked = Boolean(
    state.outputConfig.overwriteExisting
  );

  const profileSel = byId<HTMLSelectElement>('profile-select');
  profileSel.innerHTML =
    `<option value="">-- Load saved submission template --</option>` +
    state.savedProfiles
      .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`)
      .join('');
}

function syncSettingsInputs(): void {
  if (!state) return;
  const p = state.pdfOptions;

  document.querySelectorAll<HTMLElement>('.template-card').forEach((card) => {
    card.classList.toggle('selected', card.dataset.template === p.template);
  });

  (byId('opt-pageSize') as HTMLSelectElement).value = p.pageSize || 'A4';
  (byId('opt-margins') as HTMLInputElement).value = String(p.pageMargins ?? 48);
  (byId('opt-fontSize') as HTMLInputElement).value = String(p.fontSize ?? 9.5);
  (byId('opt-codeFont') as HTMLSelectElement).value = p.codeFont || 'DejaVu Sans Mono';
  (byId('opt-codeTheme') as HTMLSelectElement).value = p.codeTheme || 'github-light';
  (byId('opt-screenshotLayout') as HTMLSelectElement).value = p.screenshotLayout || 'one-per-page';

  (byId('opt-cover') as HTMLInputElement).checked = Boolean(p.generateCoverPage);
  (byId('opt-toc') as HTMLInputElement).checked = Boolean(p.generateTableOfContents);
  (byId('opt-tree') as HTMLInputElement).checked = Boolean(p.generateDirectoryTree);
  (byId('opt-clickableToc') as HTMLInputElement).checked = Boolean(p.clickableToc);
  (byId('opt-syntax') as HTMLInputElement).checked = Boolean(p.syntaxHighlighting);
  (byId('opt-lineNumbers') as HTMLInputElement).checked = Boolean(p.includeLineNumbers);
  (byId('opt-headerFooter') as HTMLInputElement).checked = Boolean(p.showHeaderFooter);
}

function estimatePreviewPages(): number {
  if (!state) return 1;
  const p = state.pdfOptions;
  let pages = 0;
  if (p.generateCoverPage) pages += 1;
  if (p.generateTableOfContents && (state.summary.selectedCount > 0 || state.screenshots.length > 0)) {
    pages += Math.max(1, Math.ceil((state.summary.selectedCount + state.screenshots.length + 2) / 30));
  }
  if (p.generateDirectoryTree && state.asciiTreePreview.length > 0) {
    pages += Math.max(1, Math.ceil(state.asciiTreePreview.length / 42));
  }
  if (state.summary.selectedCount > 0) {
    pages += p.template === 'minimal'
      ? Math.max(1, Math.ceil(state.summary.selectedCount / 3))
      : state.summary.selectedCount;
  }
  if (state.screenshots.length > 0) {
    const perPage = p.screenshotLayout === 'compact-grid' ? 4 : p.screenshotLayout === 'two-per-page' ? 2 : 1;
    pages += Math.max(1, Math.ceil(state.screenshots.length / perPage));
  }
  return Math.max(1, pages);
}

function renderLivePreview(): void {
  if (!state) return;
  const container = byId('live-pdf-preview');
  const m = state.metadata;
  const p = state.pdfOptions;
  const estPages = estimatePreviewPages();
  const scaledMargin = Math.max(10, Math.round((Number(p.pageMargins) || 48) * 0.42));
  container.style.padding = `${scaledMargin}px`;

  const sectionsHtml: string[] = [];

  // Document summary bar
  sectionsHtml.push(`
    <div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;color:#475569;border-bottom:1px solid #e2e8f0;padding-bottom:6px;">
      <span><strong>${escapeHtml(p.pageSize || 'A4')}</strong> • ${Number(p.pageMargins) || 48}pt margins • ${escapeHtml(p.codeFont || 'DejaVu Sans Mono')} (${Number(p.fontSize) || 9.5}pt)</span>
      <span>Est. <strong>~${estPages}</strong> page${estPages === 1 ? '' : 's'}</span>
    </div>
  `);

  if (p.generateCoverPage) {
    const eyebrow = [m.institutionName, m.courseName].filter(Boolean).join(' • ') || 'COURSE SUBMISSION';
    const metaRows: Array<[string, string]> = [];
    if (m.studentName) metaRows.push(['Submitted By', m.studentName]);
    if (m.registrationNumber) metaRows.push(['Roll / Reg No.', m.registrationNumber]);
    if (m.courseName) metaRows.push(['Course', m.courseName]);
    if (m.institutionName) metaRows.push(['Institution', m.institutionName]);
    metaRows.push(['Date', m.submissionDate || '']);
    metaRows.push(['Files Included', `${state.summary.selectedCount} file${state.summary.selectedCount === 1 ? '' : 's'}`]);
    if (state.screenshots.length > 0) {
      metaRows.push(['Screenshots', `${state.screenshots.length} image${state.screenshots.length === 1 ? '' : 's'}`]);
    }

    sectionsHtml.push(`
      <div class="paper-cover" style="border:1px solid #cbd5e1;border-top:6px solid #1d4ed8;">
        <div style="font-size:9.5px;color:#1d4ed8;font-weight:700;text-transform:uppercase;">
          ${escapeHtml(eyebrow)}
        </div>
        <div style="font-size:17px;font-weight:700;margin:5px 0 3px;color:#0f172a;">
          ${escapeHtml(m.assignmentTitle || `${state.projectName} Submission`)}
        </div>
        <div style="font-size:11px;color:#475569;margin-bottom:8px;">
          Project: ${escapeHtml(state.projectName)}
        </div>
        ${m.projectDescription?.trim() ? `<div style="font-size:10px;color:#334155;margin-bottom:8px;line-height:1.35;">${escapeHtml(m.projectDescription.trim())}</div>` : ''}
        <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:4px;padding:6px 8px;font-size:10px;">
          ${metaRows
            .map(
              ([k, v]) =>
                `<div style="display:flex;justify-content:space-between;gap:8px;padding:2px 0;border-bottom:1px solid #f1f5f9;"><strong style="color:#475569;">${escapeHtml(k)}</strong><span style="color:#0f172a;">${escapeHtml(v)}</span></div>`
            )
            .join('')}
        </div>
        ${m.additionalNotes?.trim() ? `<div style="font-size:9.5px;color:#64748b;margin-top:6px;"><strong>Notes:</strong> ${escapeHtml(m.additionalNotes.trim())}</div>` : ''}
      </div>
    `);
  }

  if (p.showHeaderFooter) {
    sectionsHtml.push(`
      <div style="display:flex;justify-content:space-between;font-size:9px;color:#64748b;border-bottom:1px solid #e2e8f0;padding-bottom:3px;">
        <span>${escapeHtml(m.assignmentTitle || `${state.projectName} Submission`)}</span>
        <span>${escapeHtml(m.studentName || '')}</span>
      </div>
    `);
  }

  if (p.generateTableOfContents) {
    const tocPageBase = p.generateCoverPage ? 2 : 1;
    sectionsHtml.push(`
      <div style="border:1px solid #e2e8f0;padding:10px;border-radius:3px;">
        <div style="font-weight:700;font-size:12px;margin-bottom:4px;">Table of Contents ${p.clickableToc ? '<span style="color:#1d4ed8;font-weight:500;font-size:10px;">(Clickable Links)</span>' : ''}</div>
        <div style="font-size:10.5px;color:#334155;display:flex;flex-direction:column;gap:2px;">
          ${p.generateDirectoryTree ? `<div style="display:flex;justify-content:space-between;"><span>• Project Directory Structure</span><span>p. ${tocPageBase + 1}</span></div>` : ''}
          <div style="display:flex;justify-content:space-between;"><span>• Source Code Files (${state.summary.selectedCount})</span><span>p. ${tocPageBase + (p.generateDirectoryTree ? 2 : 1)}</span></div>
          ${state.screenshots.length > 0 ? `<div style="display:flex;justify-content:space-between;"><span>• Output Screenshots (${state.screenshots.length})</span><span>p. ${estPages}</span></div>` : ''}
        </div>
      </div>
    `);
  }

  if (p.generateDirectoryTree && state.asciiTreePreview.length > 0) {
    sectionsHtml.push(`
      <div style="border:1px solid #e2e8f0;padding:10px;border-radius:3px;">
        <div style="font-weight:700;font-size:12px;margin-bottom:4px;">Project Directory Structure</div>
        <pre style="margin:0;font-size:9.5px;line-height:1.35;color:#1e293b;overflow:auto;">${escapeHtml(state.asciiTreePreview.slice(0, 12).join('\n'))}${state.asciiTreePreview.length > 12 ? '\n...' : ''}</pre>
      </div>
    `);
  }

  if (state.sampleCodePreview) {
    const sc = state.sampleCodePreview;
    const t = sc.theme;
    const htmlLines = sc.html.split('\n');
    const gutterWidth = Math.max(2, String(sc.endLine).length);
    const renderedCode = htmlLines
      .map((lineHtml, i) => {
        const ln = sc.startLine + i;
        const gutter = p.includeLineNumbers
          ? `<span style="display:inline-block;min-width:${gutterWidth * 8 + 8}px;padding-right:8px;margin-right:8px;text-align:right;background:${t.gutterBg};color:${t.gutterText};border-right:1px solid ${t.border};user-select:none;">${ln}</span>`
          : '';
        return `<div>${gutter}${lineHtml || ' '}</div>`;
      })
      .join('');

    const rangeLabel = sc.hasLineRange ? ` (lines ${sc.startLine}-${sc.endLine})` : '';
    const fontFamily = p.codeFont === 'Courier' ? '"Courier New", Courier, monospace' : 'Consolas, "DejaVu Sans Mono", monospace';

    sectionsHtml.push(`
      <div style="border:1px solid ${t.border};border-radius:4px;overflow:hidden;">
        <div style="background:${t.headerBg};padding:5px 8px;font-size:10.5px;font-weight:600;color:${t.headerText};display:flex;justify-content:space-between;border-bottom:1px solid ${t.border};">
          <span>${escapeHtml(sc.relativePath)}${escapeHtml(rangeLabel)}</span>
          <span style="font-weight:400;color:${t.gutterText};">${p.syntaxHighlighting ? 'Highlighted' : 'Plain'} • ${p.includeLineNumbers ? 'Lines ON' : 'Lines OFF'}</span>
        </div>
        <div style="padding:6px 0;background:${t.background};color:${t.defaultText};font-family:${fontFamily};font-size:${Math.max(8, Number(p.fontSize || 9.5))}px;line-height:1.4;overflow:auto;max-height:200px;white-space:pre;">${renderedCode}</div>
      </div>
    `);
  }

  if (state.screenshots.length > 0) {
    const orderedShots = [...state.screenshots].sort((a, b) => a.order - b.order);
    const isGrid = p.screenshotLayout === 'compact-grid';
    const colsStyle = isGrid ? 'display:grid;grid-template-columns:1fr 1fr;gap:8px;' : 'display:flex;flex-direction:column;gap:8px;';
    const previewShots = orderedShots.slice(0, isGrid ? 4 : 2);
    const thumbH = p.screenshotLayout === 'one-per-page' ? '130px' : '90px';

    sectionsHtml.push(`
      <div style="border:1px solid #e2e8f0;padding:10px;border-radius:3px;">
        <div style="font-weight:700;font-size:12px;margin-bottom:6px;">Output Screenshots (${escapeHtml(p.screenshotLayout || 'one-per-page')})</div>
        <div style="${colsStyle}">
          ${previewShots
            .map(
              (s, i) => `
              <div style="border:1px solid #cbd5e1;border-radius:4px;padding:6px;background:#f8fafc;">
                <img src="${s.base64Data || ''}" style="width:100%;height:${thumbH};object-fit:contain;background:#0f172a;border-radius:2px;" />
                <div style="font-size:9.5px;font-weight:600;color:#0f172a;margin-top:4px;">Figure ${i + 1}: ${escapeHtml(s.caption || s.fileName)}</div>
              </div>
            `
            )
            .join('')}
        </div>
        ${orderedShots.length > previewShots.length ? `<div style="font-size:9.5px;color:#64748b;margin-top:6px;">+ ${orderedShots.length - previewShots.length} more screenshot(s) in final PDF</div>` : ''}
      </div>
    `);
  }

  if (p.showHeaderFooter) {
    sectionsHtml.push(`
      <div style="display:flex;justify-content:space-between;font-size:9px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:4px;">
        <span>${escapeHtml(state.projectName)}</span>
        <span><strong>Page 2 of ${estPages}</strong></span>
      </div>
    `);
  }

  container.innerHTML =
    sectionsHtml.join('') ||
    `<div style="color:#64748b;text-align:center;padding:24px;">Select files or enable sections to preview the PDF layout.</div>`;
}

function collectMetadataFromForm(): Record<string, string> {
  return {
    projectName: state?.projectName || 'Project',
    assignmentTitle: (byId('meta-title') as HTMLInputElement).value,
    studentName: (byId('meta-student') as HTMLInputElement).value,
    registrationNumber: (byId('meta-reg') as HTMLInputElement).value,
    courseName: (byId('meta-course') as HTMLInputElement).value,
    institutionName: (byId('meta-inst') as HTMLInputElement).value,
    submissionDate: (byId('meta-date') as HTMLInputElement).value,
    projectDescription: (byId('meta-desc') as HTMLTextAreaElement).value,
    additionalNotes: (byId('meta-notes') as HTMLTextAreaElement).value
  };
}

function collectPdfOptionsFromForm(): Record<string, any> {
  const activeTemplate =
    document.querySelector<HTMLElement>('.template-card.selected')?.dataset.template || 'academic';
  return {
    template: activeTemplate,
    pageSize: (byId('opt-pageSize') as HTMLSelectElement).value,
    pageMargins: Number((byId('opt-margins') as HTMLInputElement).value) || 48,
    fontSize: Number((byId('opt-fontSize') as HTMLInputElement).value) || 9.5,
    codeFont: (byId('opt-codeFont') as HTMLSelectElement).value,
    codeTheme: (byId('opt-codeTheme') as HTMLSelectElement).value,
    screenshotLayout: (byId('opt-screenshotLayout') as HTMLSelectElement).value,
    generateCoverPage: (byId('opt-cover') as HTMLInputElement).checked,
    generateTableOfContents: (byId('opt-toc') as HTMLInputElement).checked,
    generateDirectoryTree: (byId('opt-tree') as HTMLInputElement).checked,
    clickableToc: (byId('opt-clickableToc') as HTMLInputElement).checked,
    syntaxHighlighting: (byId('opt-syntax') as HTMLInputElement).checked,
    includeLineNumbers: (byId('opt-lineNumbers') as HTMLInputElement).checked,
    showHeaderFooter: (byId('opt-headerFooter') as HTMLInputElement).checked
  };
}

function bindEvents(): void {
  // Tabs
  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab as WebviewTab));
  });

  // Topbar actions
  byId('btn-generate-pdf').addEventListener('click', () => {
    clearError();
    vscode.postMessage({ type: 'generatePdf' });
  });
  byId('btn-check-updates').addEventListener('click', () => {
    vscode.postMessage({ type: 'checkForUpdates' });
  });
  byId('btn-error-close').addEventListener('click', clearError);

  // Modal actions
  byId('modal-cancel').addEventListener('click', closeModal);
  byId('modal-confirm').addEventListener('click', () => {
    const fn = pendingConfirmAction;
    closeModal();
    fn?.();
  });

  // Files toolbar
  byId('file-search').addEventListener('input', (e) => {
    searchQuery = (e.target as HTMLInputElement).value;
    renderFileTree();
  });
  byId('file-filter').addEventListener('change', (e) => {
    fileFilter = (e.target as HTMLSelectElement).value as any;
    renderFileTree();
  });
  byId('btn-select-all').addEventListener('click', () => {
    vscode.postMessage({ type: 'selectAll' });
  });
  byId('btn-deselect-all').addEventListener('click', () => {
    vscode.postMessage({ type: 'deselectAll' });
  });
  byId('btn-refresh-files').addEventListener('click', () => {
    vscode.postMessage({ type: 'refreshFiles' });
  });
  byId('btn-apply-range').addEventListener('click', () => {
    if (!activePreviewPath) return;
    clearError();
    const startLine = Number((byId('range-start') as HTMLInputElement).value);
    const endLine = Number((byId('range-end') as HTMLInputElement).value);
    if (!Number.isInteger(startLine) || !Number.isInteger(endLine) || startLine < 1 || endLine < startLine) {
      showError('Enter a valid line range (Start >= 1 and End >= Start).');
      return;
    }
    vscode.postMessage({
      type: 'setFileLineRange',
      relativePath: activePreviewPath,
      range: { startLine, endLine }
    });
    vscode.postMessage({ type: 'previewFile', relativePath: activePreviewPath });
  });
  byId('btn-clear-range').addEventListener('click', () => {
    if (!activePreviewPath) return;
    clearError();
    vscode.postMessage({
      type: 'setFileLineRange',
      relativePath: activePreviewPath,
      range: null
    });
    vscode.postMessage({ type: 'previewFile', relativePath: activePreviewPath });
  });
  byId('btn-toggle-rules').addEventListener('click', () => {
    showRulesPanel = !showRulesPanel;
    renderRulesDrawer();
  });
  byId('btn-add-exclude').addEventListener('click', () => {
    const inp = byId<HTMLInputElement>('new-exclude-pattern');
    if (inp.value.trim()) {
      vscode.postMessage({ type: 'addExcludePattern', pattern: inp.value.trim() });
      inp.value = '';
    }
  });
  byId('btn-add-include').addEventListener('click', () => {
    const inp = byId<HTMLInputElement>('new-include-pattern');
    if (inp.value.trim()) {
      vscode.postMessage({ type: 'addIncludePattern', pattern: inp.value.trim() });
      inp.value = '';
    }
  });
  byId('btn-reset-excludes').addEventListener('click', () => {
    openModal(
      'Reset Exclusion Rules',
      'Restore the default exclusion patterns (.git/, node_modules/, .env, binary files, etc.)?',
      'Reset Defaults',
      () => vscode.postMessage({ type: 'resetExcludePatterns' })
    );
  });

  // Screenshots
  byId('btn-add-screenshots').addEventListener('click', () => {
    vscode.postMessage({ type: 'pickScreenshots' });
  });

  // Toggle Terminal Text -> Screenshot Image generator card
  byId('btn-toggle-terminal-gen').addEventListener('click', () => {
    const card = byId('terminal-gen-card');
    card.style.display = card.style.display === 'none' ? 'flex' : 'none';
  });
  byId('btn-close-terminal-gen').addEventListener('click', () => {
    byId('terminal-gen-card').style.display = 'none';
  });
  byId('btn-paste-term-text').addEventListener('click', async () => {
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText) {
        (byId('term-output-text') as HTMLTextAreaElement).value = clipText;
      } else {
        showError('Clipboard has no text. Copy terminal text with Ctrl+C and paste into the box.');
      }
    } catch {
      showError('Clipboard read blocked—click inside the text box and press Ctrl+V directly.');
    }
  });
  byId('btn-render-terminal-ss').addEventListener('click', () => {
    clearError();
    const text = (byId('term-output-text') as HTMLTextAreaElement).value;
    if (!text.trim()) {
      showError('Paste or enter terminal output text first.');
      return;
    }
    const title = (byId('term-title') as HTMLInputElement).value.trim() || 'Terminal Output';
    const themeId = ((byId('term-theme') as HTMLSelectElement).value || 'vscode-dark') as TerminalThemeId;
    const dataUrl = renderTerminalToPngDataUrl(text, title, themeId);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    vscode.postMessage({
      type: 'dropScreenshot',
      fileName: `terminal_${stamp}.png`,
      dataUrl,
      section: 'Program Output',
      caption: title
    });
    (byId('term-output-text') as HTMLTextAreaElement).value = '';
    byId('terminal-gen-card').style.display = 'none';
  });

  // Direct Clipboard Image Paste (Ctrl+V / Cmd+V)
  document.addEventListener('paste', (e: ClipboardEvent) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageItem = items.find((item) => item.type.startsWith('image/'));
    const directImageFile = Array.from(e.clipboardData?.files ?? []).find((f) =>
      f.type.startsWith('image/')
    );
    const blob = imageItem?.getAsFile() ?? directImageFile;
    if (!blob) {
      return; // Allow normal text pasting in inputs/textareas
    }
    e.preventDefault();
    const mimeType = imageItem?.type || blob.type || 'image/png';
    const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        vscode.postMessage({
          type: 'dropScreenshot',
          fileName: `clipboard_${stamp}.${ext}`,
          dataUrl: reader.result,
          section: 'Program Output'
        });
        if (activeTab !== 'screenshots') {
          switchTab('screenshots');
        }
      }
    };
    reader.readAsDataURL(blob);
  });

  const dropzone = byId('screenshot-dropzone');
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('drag-over');
  });
  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('drag-over');
  });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    const files = Array.from(e.dataTransfer?.files ?? []);
    for (const file of files) {
      if (!/\.(png|jpe?g|webp)$/i.test(file.name)) {
        showError(`Unsupported dropped file "${file.name}". Please drop PNG, JPG, JPEG, or WebP.`);
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          vscode.postMessage({
            type: 'dropScreenshot',
            fileName: file.name,
            dataUrl: reader.result
          });
        }
      };
      reader.readAsDataURL(file);
    }
  });

  // Metadata form
  const metadataIds = [
    'meta-title',
    'meta-student',
    'meta-reg',
    'meta-course',
    'meta-inst',
    'meta-date',
    'meta-desc',
    'meta-notes'
  ];
  for (const id of metadataIds) {
    byId(id).addEventListener('change', () => {
      vscode.postMessage({ type: 'updateMetadata', metadata: collectMetadataFromForm() });
    });
  }

  byId('btn-remember-author').addEventListener('click', () => {
    vscode.postMessage({ type: 'rememberAuthorDefaults', metadata: collectMetadataFromForm() });
  });

  byId('btn-save-profile').addEventListener('click', () => {
    const nameInp = byId<HTMLInputElement>('new-profile-name');
    const name = nameInp.value.trim();
    if (!name) {
      showError('Enter a template name before saving.');
      return;
    }
    vscode.postMessage({
      type: 'saveProfile',
      name,
      metadata: collectMetadataFromForm(),
      pdfOptions: collectPdfOptionsFromForm()
    });
    nameInp.value = '';
  });

  byId('profile-select').addEventListener('change', (e) => {
    const id = (e.target as HTMLSelectElement).value;
    if (id) {
      vscode.postMessage({ type: 'loadProfile', id });
    }
  });

  byId('btn-browse-outdir').addEventListener('click', () => {
    vscode.postMessage({ type: 'browseOutputDirectory' });
  });
  byId('out-filename').addEventListener('change', () => {
    vscode.postMessage({
      type: 'updateOutputConfig',
      outputConfig: {
        filename: (byId('out-filename') as HTMLInputElement).value,
        outputDirectory: (byId('out-dir') as HTMLInputElement).value,
        overwriteExisting: (byId('out-overwrite') as HTMLInputElement).checked
      }
    });
  });
  byId('out-overwrite').addEventListener('change', () => {
    vscode.postMessage({
      type: 'updateOutputConfig',
      outputConfig: {
        filename: (byId('out-filename') as HTMLInputElement).value,
        outputDirectory: (byId('out-dir') as HTMLInputElement).value,
        overwriteExisting: (byId('out-overwrite') as HTMLInputElement).checked
      }
    });
  });

  // PDF settings
  document.querySelectorAll<HTMLElement>('.template-card').forEach((card) => {
    card.addEventListener('click', () => {
      vscode.postMessage({ type: 'applyTemplatePreset', template: card.dataset.template });
    });
  });

  const settingIds = [
    'opt-pageSize',
    'opt-margins',
    'opt-fontSize',
    'opt-codeFont',
    'opt-codeTheme',
    'opt-screenshotLayout',
    'opt-cover',
    'opt-toc',
    'opt-tree',
    'opt-clickableToc',
    'opt-syntax',
    'opt-lineNumbers',
    'opt-headerFooter'
  ];
  for (const id of settingIds) {
    const el = byId(id);
    el.addEventListener('input', () => {
      if (state) {
        state.pdfOptions = collectPdfOptionsFromForm();
        renderLivePreview();
      }
    });
    el.addEventListener('change', () => {
      vscode.postMessage({ type: 'updatePdfOptions', pdfOptions: collectPdfOptionsFromForm() });
    });
  }
}

window.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg) return;

  switch (msg.type) {
    case 'state':
      state = msg.payload;
      renderTopStats();
      renderFileTree();
      renderRulesDrawer();
      renderScreenshots();
      syncDetailsInputs();
      syncSettingsInputs();
      if (activeTab === 'settings') renderLivePreview();
      if (activePreviewPath) {
        vscode.postMessage({ type: 'previewFile', relativePath: activePreviewPath });
      }
      break;

    case 'switchTab':
      switchTab(msg.tab);
      if (msg.openRules) {
        showRulesPanel = true;
        renderRulesDrawer();
      }
      break;

    case 'filePreview': {
      byId('preview-file-path').textContent = msg.relativePath;
      const rangeBar = byId('line-range-bar');
      const codeBox = byId('preview-code-box');
      if (msg.theme) {
        codeBox.style.background = msg.theme.background;
        codeBox.style.color = msg.theme.defaultText;
        codeBox.style.borderColor = msg.theme.border;
      }
      if (msg.error) {
        rangeBar.style.display = 'none';
        codeBox.innerHTML = `<span style="color:var(--cs-muted);">${escapeHtml(msg.error)}</span>`;
      } else {
        rangeBar.style.display = 'flex';
        const total = Number(msg.lineCount) || 1;
        const activeRange =
          msg.lineRange || state?.selectionState?.lineRanges?.[msg.relativePath] || null;
        (byId('range-start') as HTMLInputElement).value = String(activeRange?.startLine ?? 1);
        (byId('range-end') as HTMLInputElement).value = String(activeRange?.endLine ?? total);

        const gutterColor = msg.theme?.gutterText || '#64748B';
        const htmlLines = String(msg.html || '').split('\n');
        const gutterW = Math.max(2, String(htmlLines.length).length);
        codeBox.innerHTML = htmlLines
          .map((lineHtml: string, idx: number) => {
            const ln = idx + 1;
            const inRange = !activeRange || (ln >= activeRange.startLine && ln <= activeRange.endLine);
            const dimStyle = inRange ? '' : 'opacity:0.35;';
            const numLabel = String(ln).padStart(gutterW, ' ');
            return `<span style="${dimStyle}"><span style="color:${gutterColor};user-select:none;margin-right:10px;">${numLabel}</span>${lineHtml}</span>`;
          })
          .join('\n');
      }
      break;
    }

    case 'conflictPrompt': {
      const c = msg.conflict;
      openModal(
        'Normally Excluded File Selected',
        `${c.message}\n\nDo you want to override the exclusion rule and include "${c.relativePath}" in the PDF?`,
        'Include Anyway',
        () =>
          vscode.postMessage({
            type: 'toggleFile',
            relativePath: c.relativePath,
            selected: true,
            force: true
          })
      );
      break;
    }

    case 'progress': {
      const banner = byId('progress-banner');
      if (msg.active) {
        banner.classList.add('active');
        byId('progress-fill').style.width = `${msg.percent ?? 0}%`;
        byId('progress-label').textContent = msg.message || 'Working...';
        (byId('btn-generate-pdf') as HTMLButtonElement).disabled = true;
      } else {
        banner.classList.remove('active');
        (byId('btn-generate-pdf') as HTMLButtonElement).disabled = false;
      }
      break;
    }

    case 'error':
      showError(msg.message);
      break;
  }
});

function renderTerminalToPngDataUrl(
  rawText: string,
  title: string,
  themeId: TerminalThemeId
): string {
  const theme = TERMINAL_THEMES[themeId] ?? TERMINAL_THEMES['vscode-dark'];
  const { lines, maxLineChars } = formatTerminalOutput(rawText, themeId, 96);

  const scale = 2; // High-DPI 2x PNG for crisp PDF text
  const fontSize = 14;
  const lineHeight = 21;
  const padX = 20;
  const padY = 16;
  const titleBarH = 34;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = `${fontSize}px Consolas, "DejaVu Sans Mono", "Courier New", monospace`;
  const charW = ctx.measureText('M').width || 8.4;

  const minWidth = 560;
  const maxWidth = 1040;
  const logicalW = Math.min(
    maxWidth,
    Math.max(minWidth, Math.ceil(Math.max(maxLineChars, title.length + 10) * charW + padX * 2))
  );
  const logicalH = titleBarH + padY * 2 + Math.max(1, lines.length) * lineHeight;

  canvas.width = logicalW * scale;
  canvas.height = logicalH * scale;
  ctx.scale(scale, scale);

  // Outer terminal background
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, logicalW, logicalH);

  // Title bar
  ctx.fillStyle = theme.headerBg;
  ctx.fillRect(0, 0, logicalW, titleBarH);
  ctx.fillStyle = theme.border;
  ctx.fillRect(0, titleBarH - 1, logicalW, 1);

  // Window control dots
  const dots = ['#FF5F56', '#FFBD2E', '#27C93F'];
  dots.forEach((color, idx) => {
    ctx.beginPath();
    ctx.arc(16 + idx * 18, titleBarH / 2, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  });

  // Title text
  ctx.font = `600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  ctx.fillStyle = theme.titleFg;
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 76, titleBarH / 2, logicalW - 96);

  // Terminal lines
  ctx.textBaseline = 'top';
  let y = titleBarH + padY;
  for (const row of lines) {
    let x = padX;
    for (const span of row) {
      if (!span.text) continue;
      ctx.font = `${span.bold ? '700 ' : ''}${fontSize}px Consolas, "DejaVu Sans Mono", "Courier New", monospace`;
      ctx.fillStyle = span.color;
      ctx.fillText(span.text, x, y);
      x += ctx.measureText(span.text).width;
    }
    y += lineHeight;
  }

  return canvas.toDataURL('image/png');
}

document.addEventListener('DOMContentLoaded', () => {
  bindEvents();
  vscode.postMessage({ type: 'ready' });
});
