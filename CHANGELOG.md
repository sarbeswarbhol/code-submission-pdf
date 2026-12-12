# Changelog

All notable changes to **CodeSubmission PDF** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
