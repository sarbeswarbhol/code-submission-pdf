# Contributing to CodeSubmission PDF

Thank you for your interest in contributing to **CodeSubmission PDF**!

## Development Setup

1. Clone the repository and open the `code-submission-pdf` folder.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Build the extension and webview bundles:
   ```bash
   npm run build
   ```
4. Run TypeScript checks and unit tests:
   ```bash
   npm run typecheck
   npm test
   ```
5. Press `F5` in VS Code to launch an Extension Development Host with the extension loaded.

## Coding Standards

- Write strict TypeScript (`strict: true`).
- Keep all PDF generation, file discovery, and syntax highlighting local with zero external CLI dependencies.
- Never silently include secret files (`.env`, `.pem`, `.key`, credential files) or binary files.
- Add Vitest tests under `test/` for any new services, glob rules, PDF layout options, or update logic.

## Pull Request Checklist

- `npm run typecheck` passes cleanly.
- `npm run build` succeeds.
- `npm test` passes across all suites.
- `CHANGELOG.md` and `README.md` are updated if user-facing behavior or settings changed.
