export type ScreenshotSection =
  | 'Program Output'
  | 'Execution Result'
  | 'Application Screenshots'
  | 'Additional Evidence';

export const SCREENSHOT_SECTIONS: ScreenshotSection[] = [
  'Program Output',
  'Execution Result',
  'Application Screenshots',
  'Additional Evidence'
];

export interface ScreenshotItem {
  id: string;
  /** Original filename */
  fileName: string;
  /** Absolute path on disk if imported via file picker (empty if imported via drag/drop buffer) */
  sourcePath?: string;
  /** MIME type: image/png, image/jpeg, image/webp */
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  /** Base64 encoded image data (for webview preview and drag-and-drop persistence) */
  base64Data?: string;
  /** Byte size of source image */
  sizeBytes: number;
  /** Pixel width if known */
  width?: number;
  /** Pixel height if known */
  height?: number;
  /** User-provided caption / description */
  caption: string;
  /** Section heading for grouping screenshots */
  section: ScreenshotSection;
  /** Order index */
  order: number;
}
