declare module 'jpeg-js' {
  export interface RawImageData {
    width: number;
    height: number;
    data: Uint8Array | Buffer;
  }
  export function decode(jpegData: Uint8Array | Buffer, opts?: { useTArray?: boolean; formatAsRGBA?: boolean }): RawImageData;
  export function encode(imgData: RawImageData, quality?: number): { data: Buffer; width: number; height: number };
}

declare module 'picomatch' {
  export interface PicomatchOptions {
    dot?: boolean;
    nocase?: boolean;
  }
  export default function picomatch(
    glob: string | string[],
    options?: PicomatchOptions
  ): (input: string) => boolean;
}

declare module '@jsquash/webp/decode' {
  export interface WebpDecodedImageData {
    width: number;
    height: number;
    data: Uint8ClampedArray;
  }
  export function init(module?: WebAssembly.Module): Promise<void>;
  export default function decode(buffer: ArrayBuffer): Promise<WebpDecodedImageData>;
}


