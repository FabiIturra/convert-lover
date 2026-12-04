import type { OutputFormat } from "./formats";

export interface ConvertOptions {
  format: OutputFormat;
  /** 0–1, only for lossy formats. */
  quality: number;
  /** Maximum long side in px; null = keep the original size. */
  maxSide: number | null;
  /** Background for formats without transparency (JPG). */
  background: string;
}

export interface ConvertRequest {
  id: string;
  /** The original file, or an ImageBitmap already rasterized (SVG). */
  source: Blob | ImageBitmap;
  options: ConvertOptions;
}

export type ConvertResponse =
  | { id: string; ok: true; blob: Blob; width: number; height: number }
  | { id: string; ok: false; error: string };
