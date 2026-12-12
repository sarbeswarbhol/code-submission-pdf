import * as esbuild from 'esbuild';
import * as fs from 'node:fs';
import * as path from 'node:path';

const isWatch = process.argv.includes('--watch');
const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');

function copyStaticAssets() {
  const assetsDir = path.join(distDir, 'assets');
  const fontsDir = path.join(assetsDir, 'fonts');
  const pdfkitDataDir = path.join(distDir, 'data');

  fs.mkdirSync(fontsDir, { recursive: true });
  fs.mkdirSync(pdfkitDataDir, { recursive: true });

  // Copy DejaVu TTF fonts for full Unicode support in PDFKit
  const fontFiles = [
    'DejaVuSans.ttf',
    'DejaVuSans-Bold.ttf',
    'DejaVuSans-Oblique.ttf',
    'DejaVuSansMono.ttf',
    'DejaVuSansMono-Bold.ttf',
    'DejaVuSansMono-Oblique.ttf'
  ];
  for (const file of fontFiles) {
    const src = path.join(rootDir, 'node_modules', 'dejavu-fonts-ttf', 'ttf', file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(fontsDir, file));
    }
  }

  // Copy WebP WASM decoder
  const wasmSrc = path.join(rootDir, 'node_modules', '@jsquash', 'webp', 'codec', 'dec', 'webp_dec.wasm');
  if (fs.existsSync(wasmSrc)) {
    fs.copyFileSync(wasmSrc, path.join(assetsDir, 'webp_dec.wasm'));
  }

  // Copy webview stylesheet
  const webviewCssSrc = path.join(rootDir, 'src', 'webview', 'client', 'styles.css');
  if (fs.existsSync(webviewCssSrc)) {
    fs.copyFileSync(webviewCssSrc, path.join(distDir, 'webview.css'));
  }

  // Copy PDFKit ICC data directory and standard-fonts
  const pdfkitSrcData = path.join(rootDir, 'node_modules', 'pdfkit', 'js', 'data');
  if (fs.existsSync(pdfkitSrcData)) {
    fs.cpSync(pdfkitSrcData, pdfkitDataDir, { recursive: true });
  }

  const pdfkitSrcFonts = path.join(rootDir, 'node_modules', 'pdfkit', 'js', 'standard-fonts');
  const pdfkitStdFontsDir = path.join(distDir, 'standard-fonts');
  if (fs.existsSync(pdfkitSrcFonts)) {
    fs.cpSync(pdfkitSrcFonts, pdfkitStdFontsDir, { recursive: true });
  }

  // Copy unicode-properties data.trie required by pdfkit/fontkit/linebreak at runtime
  const trieSrc = path.join(rootDir, 'node_modules', 'unicode-properties', 'data.trie');
  if (fs.existsSync(trieSrc)) {
    fs.copyFileSync(trieSrc, path.join(distDir, 'data.trie'));
  }
}

async function build() {
  fs.mkdirSync(distDir, { recursive: true });
  copyStaticAssets();

  const extensionCtx = await esbuild.context({
    entryPoints: ['src/extension.ts'],
    bundle: true,
    format: 'cjs',
    minify: !isWatch,
    sourcemap: isWatch,
    sourcesContent: false,
    platform: 'node',
    target: 'node18',
    outfile: 'dist/extension.js',
    external: ['vscode'],
    banner: {
      js: "const __importMetaUrl = require('node:url').pathToFileURL(__filename).href;"
    },
    define: {
      'import.meta.url': '__importMetaUrl'
    },
    logLevel: 'info'
  });

  const webviewCtx = await esbuild.context({
    entryPoints: ['src/webview/client/main.ts'],
    bundle: true,
    format: 'iife',
    minify: !isWatch,
    sourcemap: isWatch,
    platform: 'browser',
    target: 'es2022',
    outfile: 'dist/webview.js',
    logLevel: 'info'
  });

  if (isWatch) {
    await Promise.all([extensionCtx.watch(), webviewCtx.watch()]);
    console.log('Watching extension and webview bundles...');
  } else {
    await Promise.all([extensionCtx.rebuild(), webviewCtx.rebuild()]);
    await Promise.all([extensionCtx.dispose(), webviewCtx.dispose()]);
  }
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
