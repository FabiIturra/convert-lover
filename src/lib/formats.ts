/** Output formats the browser can encode natively with OffscreenCanvas.convertToBlob. */
export type OutputFormat = "png" | "jpeg" | "webp" | "avif";

export interface OutputFormatSpec {
  label: string;
  mime: string;
  ext: string;
  /** Accepts a quality setting (0–1). */
  lossy: boolean;
  /** Keeps transparency; if not, the background is filled with a solid color. */
  transparency: boolean;
}

export const OUTPUT_FORMATS: Record<OutputFormat, OutputFormatSpec> = {
  png: { label: "PNG", mime: "image/png", ext: "png", lossy: false, transparency: true },
  jpeg: { label: "JPG", mime: "image/jpeg", ext: "jpg", lossy: true, transparency: false },
  webp: { label: "WebP", mime: "image/webp", ext: "webp", lossy: true, transparency: true },
  avif: { label: "AVIF", mime: "image/avif", ext: "avif", lossy: true, transparency: true },
};

/** Per-file limits, against memory exhaustion and "decompression bombs". */
export const MAX_FILE_BYTES = 200 * 1024 * 1024; // 200 MB
export const MAX_PIXELS = 50_000_000; // 50 MP (e.g. 8660 × 5773)

/** Bytes read to get the dimensions: JPEGs can carry large EXIF blocks before the SOF marker. */
export const DIMENSIONS_PROBE_BYTES = 256 * 1024;
