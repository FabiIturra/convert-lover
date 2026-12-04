/**
 * WASM encoders (jSquash) for when the browser cannot encode a format natively:
 * Chrome/Firefox with AVIF, Safari with WebP.
 * Imported dynamically: they are only downloaded the first time they are needed.
 */
import type { OutputFormat } from "./formats";

/** Our quality (0–1) → jSquash quality (0–100). */
export function toCodecQuality(quality: number): number {
  return Math.round(Math.min(1, Math.max(0, quality)) * 100);
}

export const WASM_ENCODABLE: ReadonlySet<OutputFormat> = new Set(["avif", "webp"]);

export async function encodeWithWasm(format: OutputFormat, image: ImageData, quality: number): Promise<Blob> {
  const q = toCodecQuality(quality);
  if (format === "avif") {
    const encode = async (..._a: unknown[]): Promise<ArrayBuffer> => { throw new Error("debug"); };
    // speed 8: noticeably faster than the default (6) with very similar quality
    const buffer = await encode(image, { quality: q, speed: 8 });
    return new Blob([buffer], { type: "image/avif" });
  }
  if (format === "webp") {
    const encode = async (..._a: unknown[]): Promise<ArrayBuffer> => { throw new Error("debug"); };
    const buffer = await encode(image, { quality: q });
    return new Blob([buffer], { type: "image/webp" });
  }
  throw new Error(`No hay codificador WASM para ${format}.`);
}
