import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { PNG } from 'pngjs';
import * as jpegJs from 'jpeg-js';
import { ScreenshotItem, ScreenshotSection } from '../models/screenshot';

export interface PreparedPdfImage {
  buffer: Buffer;
  width: number;
  height: number;
  format: 'png' | 'jpeg';
}

const SUPPORTED_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

type WebpDecodeFn = (buffer: ArrayBuffer) => Promise<{
  width: number;
  height: number;
  data: Uint8ClampedArray;
}>;

export class ScreenshotService {
  private webpDecoder: WebpDecodeFn | undefined;

  /**
   * Detect image MIME type from magic bytes and filename fallback.
   */
  public detectMimeType(buffer: Buffer, fileName: string): ScreenshotItem['mimeType'] | null {
    if (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return 'image/png';
    }
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg';
    }
    if (
      buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
      return 'image/webp';
    }

    const ext = path.extname(fileName).toLowerCase();
    if (ext === '.png') return 'image/png';
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.webp') return 'image/webp';
    return null;
  }

  public isSupportedExtension(filePath: string): boolean {
    return SUPPORTED_EXTENSIONS.has(path.extname(filePath).toLowerCase());
  }

  /**
   * Create a ScreenshotItem from a local file path.
   */
  public async createFromFile(
    filePath: string,
    section: ScreenshotSection = 'Program Output',
    order = 0
  ): Promise<ScreenshotItem> {
    const buffer = await fs.promises.readFile(filePath);
    const fileName = path.basename(filePath);
    const mimeType = this.detectMimeType(buffer, fileName);
    if (!mimeType) {
      throw new Error(`Unsupported image format for "${fileName}". Supported: PNG, JPG, JPEG, WebP.`);
    }

    const dims = await this.getImageDimensions(buffer, mimeType);
    return {
      id: crypto.randomUUID(),
      fileName,
      sourcePath: filePath,
      mimeType,
      base64Data: `data:${mimeType};base64,${buffer.toString('base64')}`,
      sizeBytes: buffer.length,
      width: dims?.width,
      height: dims?.height,
      caption: path.parse(fileName).name.replace(/[_-]+/g, ' '),
      section,
      order
    };
  }

  /**
   * Create a ScreenshotItem from a drag-and-drop base64 data URL or raw base64 string.
   */
  public async createFromBase64(
    fileName: string,
    base64OrDataUrl: string,
    section: ScreenshotSection = 'Program Output',
    order = 0
  ): Promise<ScreenshotItem> {
    const cleaned = base64OrDataUrl.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleaned, 'base64');
    if (buffer.length === 0) {
      throw new Error(`Empty image payload for "${fileName}".`);
    }

    const mimeType = this.detectMimeType(buffer, fileName);
    if (!mimeType) {
      throw new Error(`Unsupported image format for "${fileName}". Supported: PNG, JPG, JPEG, WebP.`);
    }

    const dims = await this.getImageDimensions(buffer, mimeType);
    return {
      id: crypto.randomUUID(),
      fileName,
      mimeType,
      base64Data: `data:${mimeType};base64,${buffer.toString('base64')}`,
      sizeBytes: buffer.length,
      width: dims?.width,
      height: dims?.height,
      caption: path.parse(fileName).name.replace(/[_-]+/g, ' '),
      section,
      order
    };
  }

  /**
   * Ensure preview base64Data is populated when reloading persisted items from workspaceState.
   */
  public async hydrateForPreview(items: ScreenshotItem[]): Promise<ScreenshotItem[]> {
    const hydrated: ScreenshotItem[] = [];
    for (const item of items) {
      if (item.base64Data) {
        hydrated.push(item);
        continue;
      }
      if (item.sourcePath && fs.existsSync(item.sourcePath)) {
        try {
          const buf = await fs.promises.readFile(item.sourcePath);
          hydrated.push({
            ...item,
            base64Data: `data:${item.mimeType};base64,${buf.toString('base64')}`
          });
        } catch {
          // Skip missing unreadable file gracefully
        }
      }
    }
    return hydrated;
  }

  /**
   * Prepare an image buffer compatible with PDFKit (PNG or JPEG), converting WebP
   * and optimizing oversized high-DPI screenshots while preserving aspect ratio and clarity.
   */
  public async prepareImageForPdf(item: ScreenshotItem, maxPixelWidth = 1800): Promise<PreparedPdfImage> {
    const rawBuffer = await this.loadRawBuffer(item);

    if (item.mimeType === 'image/webp') {
      const decodeWebp = await this.ensureWebpInit();
      const ab = rawBuffer.buffer.slice(
        rawBuffer.byteOffset,
        rawBuffer.byteOffset + rawBuffer.byteLength
      );
      const imageData = await decodeWebp(ab as ArrayBuffer);
      const rgba = Buffer.from(
        imageData.data.buffer,
        imageData.data.byteOffset,
        imageData.data.byteLength
      );
      const png = new PNG({ width: imageData.width, height: imageData.height });
      rgba.copy(png.data);
      const pngBuffer = PNG.sync.write(png, { deflateLevel: 6 });
      return this.maybeOptimizePng(pngBuffer, maxPixelWidth);
    }

    if (item.mimeType === 'image/png') {
      return this.maybeOptimizePng(rawBuffer, maxPixelWidth);
    }

    // JPEG
    return this.maybeOptimizeJpeg(rawBuffer, maxPixelWidth);
  }

  /**
   * Compute aspect-ratio-preserving width and height inside maxWidth x maxHeight.
   */
  public computeFitDimensions(
    imgWidth: number,
    imgHeight: number,
    maxWidth: number,
    maxHeight: number
  ): { width: number; height: number } {
    if (imgWidth <= 0 || imgHeight <= 0) {
      return { width: maxWidth, height: Math.min(maxHeight, maxWidth * 0.6) };
    }
    const widthRatio = maxWidth / imgWidth;
    const heightRatio = maxHeight / imgHeight;
    const scale = Math.min(widthRatio, heightRatio, 1.5); // Avoid excessive upscaling of tiny screenshots
    return {
      width: Math.max(24, Math.round(imgWidth * scale)),
      height: Math.max(24, Math.round(imgHeight * scale))
    };
  }

  public reorderScreenshots(items: ScreenshotItem[], orderedIds: string[]): ScreenshotItem[] {
    const map = new Map(items.map((item) => [item.id, item]));
    const reordered: ScreenshotItem[] = [];
    let idx = 0;
    for (const id of orderedIds) {
      const found = map.get(id);
      if (found) {
        reordered.push({ ...found, order: idx++ });
        map.delete(id);
      }
    }
    for (const remaining of map.values()) {
      reordered.push({ ...remaining, order: idx++ });
    }
    return reordered;
  }

  private async loadRawBuffer(item: ScreenshotItem): Promise<Buffer> {
    if (item.sourcePath && fs.existsSync(item.sourcePath)) {
      return fs.promises.readFile(item.sourcePath);
    }
    if (item.base64Data) {
      const cleaned = item.base64Data.replace(/^data:[^;]+;base64,/, '');
      return Buffer.from(cleaned, 'base64');
    }
    throw new Error(`Screenshot "${item.fileName}" has no readable image data.`);
  }

  private async getImageDimensions(
    buffer: Buffer,
    mimeType: ScreenshotItem['mimeType']
  ): Promise<{ width: number; height: number } | null> {
    try {
      if (mimeType === 'image/png' && buffer.length >= 24) {
        return {
          width: buffer.readUInt32BE(16),
          height: buffer.readUInt32BE(20)
        };
      }
      if (mimeType === 'image/jpeg') {
        const decoded = jpegJs.decode(buffer, { useTArray: true });
        return { width: decoded.width, height: decoded.height };
      }
      if (mimeType === 'image/webp') {
        const decodeWebp = await this.ensureWebpInit();
        const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
        const decoded = await decodeWebp(ab as ArrayBuffer);
        return { width: decoded.width, height: decoded.height };
      }
    } catch {
      return null;
    }
    return null;
  }

  private maybeOptimizePng(buffer: Buffer, maxPixelWidth: number): PreparedPdfImage {
    const parsed = PNG.sync.read(buffer);
    if (parsed.width <= maxPixelWidth) {
      return {
        buffer,
        width: parsed.width,
        height: parsed.height,
        format: 'png'
      };
    }

    const scale = maxPixelWidth / parsed.width;
    const targetW = Math.round(parsed.width * scale);
    const targetH = Math.max(1, Math.round(parsed.height * scale));
    const resized = this.bilinearResizeRgba(parsed.data, parsed.width, parsed.height, targetW, targetH);
    const outPng = new PNG({ width: targetW, height: targetH });
    resized.copy(outPng.data);
    return {
      buffer: PNG.sync.write(outPng, { deflateLevel: 6 }),
      width: targetW,
      height: targetH,
      format: 'png'
    };
  }

  private maybeOptimizeJpeg(buffer: Buffer, maxPixelWidth: number): PreparedPdfImage {
    const decoded = jpegJs.decode(buffer, { useTArray: true, formatAsRGBA: true });
    if (decoded.width <= maxPixelWidth) {
      return {
        buffer,
        width: decoded.width,
        height: decoded.height,
        format: 'jpeg'
      };
    }

    const scale = maxPixelWidth / decoded.width;
    const targetW = Math.round(decoded.width * scale);
    const targetH = Math.max(1, Math.round(decoded.height * scale));
    const srcBuf = Buffer.from(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength);
    const resized = this.bilinearResizeRgba(srcBuf, decoded.width, decoded.height, targetW, targetH);
    const encoded = jpegJs.encode({ data: resized, width: targetW, height: targetH }, 88);
    return {
      buffer: encoded.data,
      width: targetW,
      height: targetH,
      format: 'jpeg'
    };
  }

  private bilinearResizeRgba(
    src: Buffer,
    srcW: number,
    srcH: number,
    dstW: number,
    dstH: number
  ): Buffer {
    const dst = Buffer.alloc(dstW * dstH * 4);
    const xRatio = srcW / dstW;
    const yRatio = srcH / dstH;

    for (let y = 0; y < dstH; y++) {
      const sy = Math.min(srcH - 1, y * yRatio);
      const y0 = Math.floor(sy);
      const y1 = Math.min(srcH - 1, y0 + 1);
      const fy = sy - y0;

      for (let x = 0; x < dstW; x++) {
        const sx = Math.min(srcW - 1, x * xRatio);
        const x0 = Math.floor(sx);
        const x1 = Math.min(srcW - 1, x0 + 1);
        const fx = sx - x0;

        const i00 = (y0 * srcW + x0) * 4;
        const i10 = (y0 * srcW + x1) * 4;
        const i01 = (y1 * srcW + x0) * 4;
        const i11 = (y1 * srcW + x1) * 4;
        const outIdx = (y * dstW + x) * 4;

        for (let c = 0; c < 4; c++) {
          const top = src[i00 + c] * (1 - fx) + src[i10 + c] * fx;
          const bot = src[i01 + c] * (1 - fx) + src[i11 + c] * fx;
          dst[outIdx + c] = Math.round(top * (1 - fy) + bot * fy);
        }
      }
    }

    return dst;
  }

  private async ensureWebpInit(): Promise<WebpDecodeFn> {
    if (this.webpDecoder) {
      return this.webpDecoder;
    }

    const webpMod = await import('@jsquash/webp/decode');
    const candidateWasmPaths = [
      path.join(__dirname, 'assets', 'webp_dec.wasm'),
      path.join(__dirname, '..', 'dist', 'assets', 'webp_dec.wasm'),
      path.join(process.cwd(), 'dist', 'assets', 'webp_dec.wasm'),
      path.join(
        process.cwd(),
        'node_modules',
        '@jsquash',
        'webp',
        'codec',
        'dec',
        'webp_dec.wasm'
      )
    ];

    for (const wasmPath of candidateWasmPaths) {
      if (fs.existsSync(wasmPath)) {
        const wasmBytes = await fs.promises.readFile(wasmPath);
        const wasmModule = await WebAssembly.compile(wasmBytes);
        await webpMod.init(wasmModule);
        this.webpDecoder = webpMod.default;
        return webpMod.default;
      }
    }

    throw new Error('WebP decoder WASM asset (webp_dec.wasm) not found.');
  }
}
