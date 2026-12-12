# CodeSubmission PDF

Convert any coding project in VS Code—Python, C, C++, Java, JavaScript, TypeScript, Kotlin, HTML, CSS, React, Django, Go, Rust, and more—into a single, professionally formatted PDF submission with syntax-highlighted source code, a project directory tree, clickable table of contents, cover page, and output screenshots.

**Zero external dependencies required:** The PDF engine, Unicode fonts, syntax highlighter, and WebP decoder are bundled directly inside the extension. Users do not need Python, ReportLab, LaTeX, or any external CLI installed.

---

## Features

- **Universal Language Support**: Automatic language detection and syntax highlighting for 180+ languages via `highlight.js`.
- **Interactive File Selection Studio**:
  - Browse the full workspace tree, select individual files or entire folders, Search, Filter (All / Selected / Excluded), Select All / Deselect All.
  - Preview any source file before including it.
  - Configure **Include** and **Exclude** glob rules. Default exclusions protect `.git/`, `node_modules/`, `__pycache__/`, `.venv/`, `dist/`, `build/`, binaries, and `.env`/credential files.
  - Explicit conflict dialog if you select a normally excluded, binary, or sensitive file.
- **Output Screenshot Management**:
  - Import PNG, JPG, JPEG, and WebP screenshots via file picker or drag-and-drop.
  - Organize into sections (`Program Output`, `Execution Result`, `Application Screenshots`, `Additional Evidence`), reorder, and add captions.
  - Automatic aspect-ratio scaling and image optimization for compact PDFs.
- **Professional PDF Engine**:
  - A4 (default) or Letter page sizes, configurable margins, font sizes, and 5 code themes (`GitHub Light`, `VS Code Light+`, `GitHub Dark`, `Monokai`, `Atom One Dark`).
  - Cover page, clickable Table of Contents, Unicode directory tree, line numbers, graceful long-line wrapping (never truncated), and running headers/footers.
  - Asynchronous generation with progress notifications, cancellation support, and non-overwrite filename numbering.
- **Submission Templates & Profiles**:
  - 4 layout presets: `Academic Submission`, `Professional Code Documentation`, `Minimal Code Export`, and `Code + Output Screenshots`.
  - Save and reuse submission metadata + layout profiles across assignments.
- **Optional GitHub Releases Update System**:
  - Configurable automatic or manual checks against a customizable GitHub repository URL, VSIX verification, and confirmation-gated installation.

---

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) or use the **CodeSubmission PDF** Activity Bar view:

| Command | Description |
| --- | --- |
| `CodeSubmission: Generate PDF` | Generate the submission PDF using current selections and settings |
| `CodeSubmission: Select Files` | Open the interactive file selection tree and preview studio |
| `CodeSubmission: Manage Excluded Files` | Open the Include/Exclude glob rules manager |
| `CodeSubmission: Add Output Screenshots` | Open the screenshot manager tab |
| `CodeSubmission: Preview Submission` | Open PDF layout settings and live submission preview |
| `CodeSubmission: Open Settings` | Open `codeSubmission.*` extension settings |
| `CodeSubmission: Check for Updates` | Manually check GitHub Releases for a newer version |

Right-click any file or folder in the VS Code Explorer to **Include in PDF Submission** or **Exclude from PDF Submission**.

---

## Extension Settings

| Setting | Default | Description |
| --- | --- | --- |
| `codeSubmission.defaultOutputDirectory` | `""` | Output folder (empty = workspace root) |
| `codeSubmission.defaultFilename` | `${projectName}_Submission.pdf` | Filename template (`${projectName}`, `${date}`) |
| `codeSubmission.excludePatterns` | *(built-in safe list)* | Glob patterns excluded by default |
| `codeSubmission.includeHiddenFiles` | `false` | Include dotfiles/dot-folders by default |
| `codeSubmission.defaultTemplate` | `academic` | `academic`, `documentation`, `minimal`, `code-and-output` |
| `codeSubmission.pageSize` | `A4` | `A4` or `Letter` |
| `codeSubmission.pageMargins` | `48` | Margin in PDF points (24–96) |
| `codeSubmission.fontSize` | `9.5` | Base code font size in pt |
| `codeSubmission.codeFont` | `DejaVu Sans Mono` | `DejaVu Sans Mono` or `Courier` |
| `codeSubmission.codeTheme` | `github-light` | `github-light`, `vs-light`, `github-dark`, `monokai`, `atom-one-dark` |
| `codeSubmission.includeLineNumbers` | `true` | Show line numbers in code blocks |
| `codeSubmission.syntaxHighlighting` | `true` | Enable syntax-aware highlighting |
| `codeSubmission.generateCoverPage` | `true` | Include cover page |
| `codeSubmission.generateTableOfContents` | `true` | Include Table of Contents |
| `codeSubmission.generateDirectoryTree` | `true` | Include directory structure tree |
| `codeSubmission.clickableToc` | `true` | Clickable TOC internal links |
| `codeSubmission.showHeaderFooter` | `true` | Running headers & footers with page numbers |
| `codeSubmission.screenshotLayout` | `one-per-page` | `one-per-page`, `two-per-page`, or `compact-grid` |
| `codeSubmission.checkForUpdates` | `true` | Enable optional update checks |
| `codeSubmission.notifyForUpdates` | `true` | Notify when a new release is available |
| `codeSubmission.checkUpdatesOnStartup` | `true` | Check for updates on VS Code startup |
| `codeSubmission.checkUpdatesPeriodically` | `false` | Periodically check while VS Code is open |
| `codeSubmission.allowManualUpdateChecks` | `true` | Allow manual `Check for Updates` command |
| `codeSubmission.githubRepository` | `sarbeswarbhol/code-submission-pdf` | GitHub `owner/repo` or URL for releases |

---

## Local Development & Building

```bash
npm install
npm run typecheck
npm run build
npm test
```

## Packaging as a `.vsix`

```bash
npm run package
```

This creates `code-submission-pdf-1.0.0.vsix` in the project root.

## Installing Locally from `.vsix`

Via VS Code CLI:

```bash
code --install-extension code-submission-pdf-1.0.0.vsix
```

Or in VS Code UI: **Extensions (`Ctrl+Shift+X`) → `...` Menu → Install from VSIX...**.

## Publishing & Automated GitHub Releases

1. **Configuring the Update Repository**:
   Update `codeSubmission.githubRepository` in `package.json` (or user Settings) to your GitHub `owner/repo` slug (for example `your-org/code-submission-pdf`).
2. **Creating a GitHub Release**:
   Tag a semantic version and push it:
   ```bash
   git tag v1.0.1
   git push origin v1.0.1
   ```
   The `.github/workflows/release.yml` workflow automatically typechecks, builds, runs tests, packages the `.vsix`, generates `checksums.txt`, and publishes a GitHub Release with the `.vsix` attached.
3. **Publishing to the VS Code Marketplace**:
   Add a `VSCE_PAT` repository secret in GitHub Settings → Secrets, or run manually:
   ```bash
   npx vsce publish
   ```
