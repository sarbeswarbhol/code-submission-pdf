# Changelog

All notable changes to **CodeSubmission PDF** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.5] - 2026-12-13

### Improved
- Upgraded **Live Submission Preview** in **4. PDF Settings & Preview** with a real-time page size/margin/page-count estimator bar, full cover page metadata table, running header/footer preview, theme-matched syntax/plain code preview with line numbers & line-range support, screenshot layout preview (`one-per-page`, `two-per-page`, `compact-grid`), and instant `input` updates.

## [1.0.4] - 2026-12-13

### Added
- **Direct Clipboard Image Paste (`Ctrl+V` / `Cmd+V`)**: Paste snipped or copied screenshots directly into **2. Output Screenshots** without saving temporary files first.
- **Terminal Text → Terminal Screenshot PNG Generator**: Convert copied terminal output text into 2× high-DPI PNG screenshots with SGR ANSI color parsing, line wrapping, and 3 themes (`VS Code Dark+`, `GitHub Dark`, `Clean Light`).
- **File Line-Range / Snippet Selection**: Select custom 1-based line ranges (`Start`–`End`) per file in the File Preview pane with dimmed out-of-range preview lines, tree badges, and original line numbers preserved in generated PDFs.

### Fixed
- Fixed flexbox layout collapsing multiple screenshots and the terminal generator card in **2. Output Screenshots**, and cached pasted/dropped/terminal images under `globalStorageUri/screenshots`.
- Fixed File Preview contrast on dark VS Code themes by applying the active `codeTheme` background, border, gutter, and text colors.
- Excluded generated `*.pdf` files from `.gitignore` and `.vscodeignore`.

## [1.0.3] - 2026-12-12

### Added
- Upgraded the Activity Bar **Submission Studio** sidebar into a styled, VS Code theme-aware Webview dashboard (`WebviewViewProvider`) featuring a hero header card, live 2×2 stat tiles (selected files, excluded files, screenshots, code size), 1-click PDF template switcher, numbered workflow step cards, and quick Settings/Updates actions.
- Updated bundled extension smoke test to verify `registerWebviewViewProvider` registration and sidebar HTML rendering.

## [1.0.2] - 2026-12-12

### Fixed
- Eliminated phantom blank extra pages caused by PDFKit's implicit bottom-margin auto-pagination when stamping headers and footers.
- Updated **Minimal Code Export** (`minimal` template) to flow source files continuously across pages instead of forcing a page break before every file.

## [1.0.1] - 2026-12-12

### Fixed
- Fixed GitHub Actions release workflow expression for optional VS Code Marketplace publishing (`VSCE_PAT`).
- Configured default GitHub repository update source to `sarbeswarbhol/code-submission-pdf`.
- Fixed bundled CommonJS `import.meta.url` resolution for `pdfkit`/`unicode-properties` runtime assets and non-blocking sidebar activation.

## [1.0.0] - 2026-12-12

### Added
- Universal workspace file discovery supporting Python, C, C++, Java, JavaScript, TypeScript, Kotlin, HTML, CSS, React, Go, Rust, SQL, and 180+ languages.
- Interactive File Selection Studio with full workspace tree, folder/file selection, Select All/Deselect All, glob include/exclude rules, live file preview, and explicit conflict warnings for sensitive/binary/excluded files.
- Dedicated Output Screenshot Manager supporting PNG, JPG, JPEG, and WebP (via bundled WASM decoder), drag-and-drop import, reordering, captions, and section grouping.
- Pure JavaScript/TypeScript PDF generation engine (`pdfkit` + `highlight.js` + bundled `DejaVu Sans` / `DejaVu Sans Mono` TTF Unicode fonts) requiring zero external CLIs or Python dependencies.
- Cover page, clickable Table of Contents with accurate page numbers, ASCII/Unicode directory tree, line-numbered syntax-highlighted code with graceful line wrapping, running headers/footers, and 4 built-in templates.
- Submission metadata editor with reusable saved templates and VS Code settings integration.
- Optional GitHub Releases update checker with semantic version comparison, user notification controls, VSIX signature & SHA-256 verification, and confirmation-gated installation.
- Cross-platform CI and automated GitHub Release workflow.
