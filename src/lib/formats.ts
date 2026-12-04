/** Output formats. "canvas" = the browser encodes natively (with a WASM fallback where needed); "custom" = our own encoder. */
export type OutputFormat = "webp" | "avif" | "jpeg" | "png" | "gif" | "bmp" | "svg-trace" | "svg-embed";

export interface OutputFormatSpec {
  label: string;
  mime: string;
  ext: string;
  /** Accepts a quality setting (0–1). */
  lossy: boolean;
  /** Keeps transparency; if not, the background is filled with a solid color. */
  transparency: boolean;
  encoder: "canvas" | "custom";
  /** Note shown under the options when this format is chosen. */
  note?: string;
}

export const OUTPUT_FORMATS: Record<OutputFormat, OutputFormatSpec> = {
  webp: { label: "WebP", mime: "image/webp", ext: "webp", lossy: true, transparency: true, encoder: "canvas" },
  avif: {
    label: "AVIF", mime: "image/avif", ext: "avif", lossy: true, transparency: true, encoder: "canvas",
    note: "AVIF es el que más comprime, pero tarda más en convertir.",
  },
  jpeg: {
    label: "JPG", mime: "image/jpeg", ext: "jpg", lossy: true, transparency: false, encoder: "canvas",
    note: "JPG no admite transparencia: las zonas transparentes quedan en blanco.",
  },
  png: { label: "PNG", mime: "image/png", ext: "png", lossy: false, transparency: true, encoder: "canvas" },
  gif: {
    label: "GIF", mime: "image/gif", ext: "gif", lossy: false, transparency: true, encoder: "custom",
    note: "GIF admite máximo 256 colores (las fotos pierden algo de calidad). Un GIF animado se convierte solo en su primer cuadro.",
  },
  bmp: {
    label: "BMP", mime: "image/bmp", ext: "bmp", lossy: false, transparency: false, encoder: "custom",
    note: "BMP no comprime: los archivos pesan mucho más. Las zonas transparentes quedan en blanco.",
  },
  "svg-trace": {
    label: "SVG vectorizado", mime: "image/svg+xml", ext: "svg", lossy: false, transparency: true, encoder: "custom",
    note: "Vectorizado: traza la imagen en formas (16 colores). Ideal para logos e íconos; las fotos quedan estilo póster.",
  },
  "svg-embed": {
    label: "SVG con imagen", mime: "image/svg+xml", ext: "svg", lossy: false, transparency: true, encoder: "custom",
    note: "SVG que contiene la imagen tal cual (PNG incrustado): se ve idéntica, pero no es un vector editable.",
  },
};

/** How the formats are shown in the selector. */
export const FORMAT_GROUPS: { label: string; formats: OutputFormat[] }[] = [
  { label: "Web y fotos", formats: ["webp", "avif", "jpeg", "png"] },
  { label: "Compatibilidad", formats: ["gif", "bmp"] },
  { label: "Vectorial", formats: ["svg-trace", "svg-embed"] },
];

/** Per-file limits, against memory exhaustion and "decompression bombs". */
export const MAX_FILE_BYTES = 200 * 1024 * 1024; // 200 MB
export const MAX_PIXELS = 50_000_000; // 50 MP (e.g. 8660 × 5773)

/** Long side to which an image is scaled down before vectorizing (tracing is O(pixels × colors)). */
export const TRACE_MAX_SIDE = 800;

/** Bytes read to get the dimensions: JPEGs can carry large EXIF blocks before the SOF marker. */
export const DIMENSIONS_PROBE_BYTES = 256 * 1024;
