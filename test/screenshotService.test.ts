import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PNG } from 'pngjs';
import * as jpegJs from 'jpeg-js';
import { ScreenshotService } from '../src/services/screenshotService';

function makePngBuffer(width: number, height: number): Buffer {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 30;
    png.data[i + 1] = 100;
    png.data[i + 2] = 220;
    png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
}

function makeJpegBuffer(width: number, height: number): Buffer {
  const data = Buffer.alloc(width * height * 4, 200);
  return jpegJs.encode({ data, width, height }, 85).data;
}

describe('ScreenshotService', () => {
  let tmpDir: string;
  let service: ScreenshotService;

  beforeEach(async () => {
    tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cs-shot-test-'));
    service = new ScreenshotService();
  });

  afterEach(async () => {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  });

  it('imports PNG and JPEG screenshots with accurate dimensions and prepares them for PDF', async () => {
    const pngPath = path.join(tmpDir, 'terminal_output.png');
    const jpgPath = path.join(tmpDir, 'app_ui.jpg');
    await fs.promises.writeFile(pngPath, makePngBuffer(640, 360));
    await fs.promises.writeFile(jpgPath, makeJpegBuffer(800, 600));

    const item1 = await service.createFromFile(pngPath, 'Program Output', 0);
    const item2 = await service.createFromFile(jpgPath, 'Application Screenshots', 1);

    expect(item1.mimeType).toBe('image/png');
    expect(item1.width).toBe(640);
    expect(item1.height).toBe(360);

    expect(item2.mimeType).toBe('image/jpeg');
    expect(item2.width).toBe(800);
    expect(item2.height).toBe(600);

    const prep1 = await service.prepareImageForPdf(item1);
    const prep2 = await service.prepareImageForPdf(item2);
    expect(prep1.format).toBe('png');
    expect(prep2.format).toBe('jpeg');
  });

  it('creates screenshot from drag-and-drop base64 payload and downscales oversized screenshots', async () => {
    const bigPng = makePngBuffer(2400, 1200);
    const item = await service.createFromBase64(
      'high_dpi.png',
      `data:image/png;base64,${bigPng.toString('base64')}`,
      'Execution Result',
      0
    );

    const optimized = await service.prepareImageForPdf(item, 1200);
    expect(optimized.width).toBe(1200);
    expect(optimized.height).toBe(600);
  });

  it('preserves aspect ratio in computeFitDimensions and reorders items', async () => {
    const fit = service.computeFitDimensions(1600, 900, 400, 400);
    expect(fit.width).toBe(400);
    expect(fit.height).toBe(225);

    const p1 = path.join(tmpDir, 'one.png');
    const p2 = path.join(tmpDir, 'two.png');
    await fs.promises.writeFile(p1, makePngBuffer(100, 100));
    await fs.promises.writeFile(p2, makePngBuffer(100, 100));
    const a = await service.createFromFile(p1, 'Program Output', 0);
    const b = await service.createFromFile(p2, 'Program Output', 1);

    const reordered = service.reorderScreenshots([a, b], [b.id, a.id]);
    expect(reordered[0].id).toBe(b.id);
    expect(reordered[0].order).toBe(0);
    expect(reordered[1].id).toBe(a.id);
    expect(reordered[1].order).toBe(1);
  });

  it('decodes WebP screenshots via bundled WASM decoder and converts to PNG for PDF embedding', async () => {
    const encodeMod = await import('@jsquash/webp/encode');
    const wasmEncBytes = await fs.promises.readFile(
      path.join(process.cwd(), 'node_modules', '@jsquash', 'webp', 'codec', 'enc', 'webp_enc.wasm')
    );
    const wasmEncModule = await WebAssembly.compile(wasmEncBytes);
    await encodeMod.init(wasmEncModule);

    const width = 120;
    const height = 80;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = 40;
      rgba[i + 1] = 180;
      rgba[i + 2] = 240;
      rgba[i + 3] = 255;
    }

    const webpArrayBuf = await encodeMod.default({ data: rgba, width, height, colorSpace: 'srgb' });
    const webpPath = path.join(tmpDir, 'browser_result.webp');
    await fs.promises.writeFile(webpPath, Buffer.from(webpArrayBuf));

    const item = await service.createFromFile(webpPath, 'Application Screenshots', 0);
    expect(item.mimeType).toBe('image/webp');
    expect(item.width).toBe(120);
    expect(item.height).toBe(80);

    const prepared = await service.prepareImageForPdf(item);
    expect(prepared.format).toBe('png');
    expect(prepared.width).toBe(120);
    expect(prepared.height).toBe(80);
  });
});
