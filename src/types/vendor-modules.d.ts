// Minimal types for libraries that do not ship their own (only what we use).

declare module "gifenc" {
  export type Palette = number[][];
  export type QuantizeFormat = "rgb565" | "rgb444" | "rgba4444";
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    options?: { format?: QuantizeFormat; oneBitAlpha?: boolean | number; clearAlpha?: boolean },
  ): Palette;
  export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, palette: Palette, format?: QuantizeFormat): Uint8Array;
  export function GIFEncoder(opts?: { auto?: boolean }): {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      opts?: { palette?: Palette; transparent?: boolean; transparentIndex?: number; delay?: number },
    ): void;
    finish(): void;
    bytes(): Uint8Array;
  };
}

declare module "imagetracerjs" {
  const ImageTracer: {
    imagedataToSVG(imagedata: ImageData | { width: number; height: number; data: Uint8ClampedArray }, options?: Record<string, unknown> | string): string;
  };
  export default ImageTracer;
}
