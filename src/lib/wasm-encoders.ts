/**
 * WASM encoders (jSquash) for when the browser cannot encode a format natively:
 * Chrome/Firefox with AVIF, Safari with WebP.
 *
 * Served from /public/vendor (scripts/copy-vendor.mjs) and NOT bundled: Turbopack hangs
 * while processing jSquash. Loaded with a dynamic import() only the first time they are needed.
 */
import type { OutputFormat } from "./formats";

/** Our quality (0–1) → jSquash quality (0–100). */
export function toCodecQuality(quality: number): number {
  return Math.round(Math.min(1, Math.max(0, quality)) * 100);
}

export const WASM_ENCODABLE: ReadonlySet<OutputFormat> = new Set(["avif", "webp"]);

const ENCODER_URLS: Partial<Record<OutputFormat, string>> = {
  avif: "/vendor/jsquash-avif/encode.js",
  webp: "/vendor/jsquash-webp/encode.js",
};

type Encoder = (data: ImageData, options?: Record<string, unknown>) => Promise<ArrayBuffer>;
const cache = new Map<string, Promise<Encoder>>();

function loadEncoder(url: string): Promise<Encoder> {
  let p = cache.get(url);
  if (!p) {
    p = import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url).then((m: { default: Encoder }) => m.default);
    p.catch(() => cache.delete(url)); // retry on the next attempt if loading failed
    cache.set(url, p);
  }
  return p;
}

export async function encodeWithWasm(format: OutputFormat, image: ImageData, quality: number): Promise<Blob> {
  const url = ENCODER_URLS[format];
  if (!url) throw new Error(`No hay codificador WASM para ${format}.`);
  const encode = await loadEncoder(url);
  const q = toCodecQuality(quality);
  // AVIF speed 8: noticeably faster than the default (6) with very similar quality
  const options = format === "avif" ? { quality: q, speed: 8 } : { quality: q };
  const buffer = await encode(image, options);
  return new Blob([buffer], { type: OUTPUT_MIME[format] });
}

const OUTPUT_MIME: Partial<Record<OutputFormat, string>> = { avif: "image/avif", webp: "image/webp" };
